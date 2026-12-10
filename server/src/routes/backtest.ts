import { Router, type Response } from 'express';
import {
  isSupportedSymbol,
  isSupportedTimeframe,
} from '../config/markets.js';
import { fetch15mCandles, aggregateCandles } from '../services/marketData.js';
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

    // Default limit: enough history for a meaningful backtest.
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
        // Fetch 15m from Binance/Coinbase and aggregate to the requested timeframe.
        const sourceLimit = 5000;
        const source = await fetch15mCandles(symbol as any, sourceLimit);
        if (source.candles.length === 0) {
          res.status(502).json({
            error: 'insufficient_data',
            message: source.error ?? 'No candle data from provider',
          });
          return;
        }
        const tf = timeframe as '15m' | '1h' | '4h' | '1d';
        const aggregated = tf === '15m' ? source.candles : aggregateCandles(source.candles, tf);
        candles = aggregated.slice(-limit).map((c) => ({
          ts: c.ts,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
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
        useNewsLayer: useNewsLayer ?? false,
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
