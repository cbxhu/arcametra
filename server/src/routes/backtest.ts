import { Router, type Response } from 'express';
import {
  isSupportedSymbol,
  isSupportedTimeframe,
  SUPPORTED_SYMBOLS,
  SUPPORTED_TIMEFRAMES,
} from '../config/markets.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { incrementSupabaseCalls } from '../lib/supabaseCounter.js';
import { analyzeIctSmc, type EngineCandle } from '../engine/ictSmc.js';
import { runBacktest } from '../lib/backtester.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

export interface BacktestRouteDeps {
  getCandles?: (symbol: string, timeframe: string, limit: number) => Promise<EngineCandle[]>;
}

export function createBacktestRouter(deps: BacktestRouteDeps = {}) {
  const router = Router();

  /**
   * POST /api/backtest
   * Run a historical ICT/SMC backtest on stored candles.
   * Auth required. Body: { symbol, timeframe, lookbackDays?, initialCapital?, riskPerTradePct? }
   * Returns backtest metrics (win rate, RR, drawdown, trade list, etc.).
   */
  router.post('/backtest', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const { symbol, timeframe, lookbackDays, initialCapital, riskPerTradePct } = req.body as {
      symbol?: string;
      timeframe?: string;
      lookbackDays?: number;
      initialCapital?: number;
      riskPerTradePct?: number;
    };

    if (!symbol || !isSupportedSymbol(symbol)) {
      res.status(400).json({ error: 'invalid_symbol', message: 'Unsupported or missing symbol' });
      return;
    }
    if (!timeframe || !isSupportedTimeframe(timeframe)) {
      res.status(400).json({ error: 'invalid_timeframe', message: 'Unsupported or missing timeframe' });
      return;
    }

    // Default limit: enough history for a meaningful backtest.
    // 1d needs more lookback; 15m/1h/4h use fewer candles.
    const defaultLimit = timeframe === '1d' ? 500 : timeframe === '4h' ? 750 : 2000;
    const limit = Math.min(defaultLimit, 5000);

    try {
      let candles: EngineCandle[];

      if (deps.getCandles) {
        const rows = await deps.getCandles(symbol as any, timeframe as any, limit);
        candles = rows.map((row) => ({
          ts: new Date(row.ts),
          open: row.open,
          high: row.high,
          low: row.low,
          close: row.close,
          volume: row.volume,
        }));
      } else {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'supabase_not_configured' });
          return;
        }

        // Read directly from Supabase (gold/XAUUSD path). Crypto symbols use
        // deps.getCandles injected from the candles route which fetches from
        // Binance/Coinbase directly (zero Supabase).
        incrementSupabaseCalls('candles');
        const { data, error } = await supabase!
          .from('candles')
          .select('ts, open, high, low, close, volume')
          .eq('symbol', symbol)
          .eq('timeframe', timeframe)
          .order('ts', { ascending: true })
          .limit(limit);

        if (error) {
          throw new Error(`Failed to fetch candles: ${error.message}`);
        }

        candles = (data ?? []).map((row) => ({
          ts: new Date(row.ts),
          open: row.open,
          high: row.high,
          low: row.low,
          close: row.close,
          volume: row.volume,
        }));
      }

      if (candles.length < 100) {
        res.status(400).json({
          error: 'insufficient_data',
          message: `Need at least 100 candles for backtesting, got ${candles.length}`,
        });
        return;
      }

      const metrics = runBacktest(candles, symbol, timeframe, {
        minLookback: 100,
        initialCapital,
        riskPerTradePct,
      });

      const { symbol: _mSymbol, timeframe: _mTimeframe, ...restMetrics } = metrics;

      res.json({
        symbol,
        timeframe,
        lookbackDays,
        ...restMetrics,
      });    } catch (err) {
      res.status(500).json({
        error: 'backtest_failed',
        message: err instanceof Error ? err.message : 'Backtest failed',
      });
    }
  });

  return router;
}
