import { Router, type Response } from 'express';
import {
  isSupportedSymbol,
  isSupportedTimeframe,
} from '../config/markets.js';
import { fetch15mCandles, aggregateCandles } from '../services/marketData.js';
import type { EngineCandle } from '../engine/ictSmc.js';
import { runBacktest } from '../lib/backtester.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { getStoredCandles } from '../lib/storedCandleCache.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

export interface BacktestRouteDeps {
  getCandles?: (symbol: string, timeframe: string, limit: number) => Promise<EngineCandle[]>;
  getStoredCandles?: (supabase: SupabaseClient, symbol: string, timeframe: string, limit: number) => Promise<EngineCandle[]>;
  getSupabase?: () => SupabaseClient | null;
}

export function createBacktestRouter(deps: BacktestRouteDeps = {}) {
  const router = Router();

  /**
   * POST /api/backtest
   * Run a historical ICT/SMC backtest on candles fetched from the exchange.
   * Auth required. Body: { symbol, timeframe, lookbackDays?, initialCapital?, riskPerTradePct? }
   * Returns backtest metrics (win rate, RR, drawdown, trade list, etc.).
   */
  router.post('/backtest', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const { symbol, timeframe, lookbackDays, initialCapital, riskPerTradePct, useNewsLayer } = req.body as {
      symbol?: string;
      timeframe?: string;
      lookbackDays?: number;
      initialCapital?: number;
      riskPerTradePct?: number;
      useNewsLayer?: boolean;
    };

    if (!symbol || !isSupportedSymbol(symbol)) {
      res.status(400).json({ error: 'invalid_symbol', message: 'Unsupported or missing symbol' });
      return;
    }
    if (!timeframe || !isSupportedTimeframe(timeframe)) {
      res.status(400).json({ error: 'invalid_timeframe', message: 'Unsupported or missing timeframe' });
      return;
    }

    const requestedLookbackDays = Number.isFinite(lookbackDays) && Number(lookbackDays) > 0
      ? Math.min(Math.floor(Number(lookbackDays)), 3650)
      : 30;
    const defaultLimit = timeframe === '1d' ? 5000 : 10000;

    try {
      let candles: EngineCandle[] = [];
      const supabase = (deps.getSupabase ?? getSupabaseAdmin)();
      let dataSource: 'supabase' | 'live_provider' | 'unavailable' = supabase ? 'supabase' : 'unavailable';

      // Prefer the accumulated candle archive. Live provider windows are only
      // a fallback and must never be presented as the requested historical range.
      if (supabase) {
        candles = await (deps.getStoredCandles ?? getStoredCandles)(
          supabase,
          symbol,
          timeframe,
          defaultLimit,
        );
      }

      if (candles.length < 100 && deps.getCandles) {
        const fallback = await deps.getCandles(symbol, timeframe, defaultLimit);
        if (fallback.length > candles.length) {
          candles = fallback;
          dataSource = 'live_provider';
        }
      } else if (candles.length < 100 && !deps.getCandles && timeframe !== '1m') {
        // The live endpoint is based on 15m candles. It cannot provide genuine
        // 1m history, so 1m backtests rely exclusively on stored 1m rows.
        const source = await fetch15mCandles(symbol as any, 5000);
        if (source.candles.length > 0) {
          const tf = timeframe as '15m' | '1h' | '4h' | '1d';
          const aggregated = tf === '15m' ? source.candles : aggregateCandles(source.candles, tf);
          const fallback = aggregated.map((c) => ({
            ts: c.ts,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume,
          }));
          if (fallback.length > candles.length) {
            candles = fallback;
            dataSource = 'live_provider';
          }
        }
      }

      candles = candles
        .filter((c) => Number.isFinite(c.ts.getTime()))
        .sort((a, b) => a.ts.getTime() - b.ts.getTime());

      if (candles.length > 0) {
        const cutoff = Date.now() - requestedLookbackDays * 24 * 60 * 60 * 1000;
        candles = candles.filter((c) => c.ts.getTime() >= cutoff);
      }

      const earliestCandleTime = candles[0]?.ts.toISOString() ?? null;
      const latestCandleTime = candles[candles.length - 1]?.ts.toISOString() ?? null;
      const coverageDays = candles.length > 1
        ? Number(((candles[candles.length - 1].ts.getTime() - candles[0].ts.getTime()) / 86400000).toFixed(2))
        : 0;

      if (candles.length < 100) {
        res.status(400).json({
          error: 'insufficient_data',
          message: `Need at least 100 candles within the requested ${requestedLookbackDays}-day window; found ${candles.length}. Historical coverage is not sufficient for this backtest.`,
          dataCoverage: {
            source: dataSource,
            candleCount: candles.length,
            earliestCandleTime,
            latestCandleTime,
            coverageDays,
            requestedLookbackDays,
          },
        });
        return;
      }

      const metrics = runBacktest(candles, symbol, timeframe, {
        minLookback: 100,
        initialCapital,
        riskPerTradePct,
        useNewsLayer: useNewsLayer ?? false,
      });

      const { symbol: _mSymbol, timeframe: _mTimeframe, ...restMetrics } = metrics;

      res.json({
        symbol,
        timeframe,
        lookbackDays: requestedLookbackDays,
        dataCoverage: {
          source: dataSource,
          candleCount: candles.length,
          earliestCandleTime,
          latestCandleTime,
          coverageDays,
          requestedLookbackDays,
        },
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
