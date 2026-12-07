import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  isSupportedSymbol,
  isSupportedTimeframe,
  SUPPORTED_SYMBOLS,
  SUPPORTED_TIMEFRAMES,
  type SupportedSymbol,
  type SupportedTimeframe,
} from '../config/markets.js';
import { bootstrapCandles, type CandleRow } from '../services/marketData.js';

interface CandleResponse {
  symbol: string;
  timeframe: string;
  candles: CandleRow[];
  cached: boolean;
  delayed?: boolean;
}

export interface CandlesRouteDeps {
  getCandles?: (symbol: string, timeframe: string, limit: number) => Promise<CandleRow[]>;
}

// In-memory cache for candles (short TTL so market data stays fresh)
const candlesCache = new Map<string, { data: CandleResponse; expires: number }>();
const CACHE_TTL_MS = 30 * 1000; // 30 seconds

function cacheKey(symbol: string, timeframe: string, limit: number): string {
  return `${symbol}:${timeframe}:${limit}`;
}

export function createCandlesRouter(deps: CandlesRouteDeps = {}) {
  const router = Router();

  router.get('/candles', async (req: AuthenticatedRequest, res: Response) => {
    const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol.trim().toUpperCase() : '';
    const rawTimeframe =
      typeof req.query.timeframe === 'string' ? req.query.timeframe.trim().toLowerCase() : '';

    if (!isSupportedSymbol(rawSymbol)) {
      res.status(400).json({
        error: 'invalid_symbol',
        message: `Symbol must be one of: ${SUPPORTED_SYMBOLS.join(', ')}`,
      });
      return;
    }

    if (!isSupportedTimeframe(rawTimeframe)) {
      res.status(400).json({
        error: 'invalid_timeframe',
        message: `Timeframe must be one of: ${SUPPORTED_TIMEFRAMES.join(', ')}`,
      });
      return;
    }

    const parsedLimit = Number(req.query.limit);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0
      ? Math.min(Math.floor(parsedLimit), 500)
      : 300;

    const key = cacheKey(rawSymbol, rawTimeframe, limit);
    const cached = candlesCache.get(key);
    const now = Date.now();
    const forceFresh = req.query.force === '1';

    if (!forceFresh && cached && cached.expires > now) {
      res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=10');
      res.json({ ...cached.data, cached: true });
      return;
    }

    try {
      const supabase = deps.getCandles ? null : getSupabaseAdmin();

      if (!deps.getCandles && !supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      let candles: CandleRow[];

      if (deps.getCandles) {
        candles = await deps.getCandles(rawSymbol, rawTimeframe, limit);
      } else {
        const { data, error } = await supabase!
          .from('candles')
          .select('symbol, timeframe, ts, open, high, low, close, volume, delayed')
          .eq('symbol', rawSymbol)
          .eq('timeframe', rawTimeframe)
          .order('ts', { ascending: false })
          .limit(limit);

        if (error) {
          throw new Error(`Failed to fetch candles: ${error.message}`);
        }

        candles = (data ?? []).reverse(); // Return chronological order

        // The first cron run may not have happened yet. Bootstrap only an empty
        // requested series, so users can see crypto candles immediately while
        // the scheduled tick continues to maintain all markets.
        if (candles.length === 0) {
          candles = await bootstrapCandles(
            supabase!,
            rawSymbol as SupportedSymbol,
            rawTimeframe as SupportedTimeframe,
            limit,
          );
        }
      }

      const delayed = candles.some((c) => c.delayed === true);

      const response: CandleResponse = {
        symbol: rawSymbol,
        timeframe: rawTimeframe,
        candles,
        cached: false,
        delayed,
      };

      // Update cache
      candlesCache.set(key, { data: response, expires: now + CACHE_TTL_MS });

      res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=10');
      res.json(response);
    } catch (err) {
      res.status(500).json({
        error: 'candles_failed',
        message: err instanceof Error ? err.message : 'Unable to fetch candles',
      });
    }
  });

  return router;
}

/**
 * Clears the candles cache (useful for testing or after /tick runs).
 */
export function clearCandlesCache(): void {
  candlesCache.clear();
}

/**
 * Invalidates cache for a specific symbol/timeframe.
 */
export function invalidateCandlesCache(symbol: string, timeframe: string): void {
  const prefix = `${symbol}:${timeframe}:`;
  for (const key of candlesCache.keys()) {
    if (key.startsWith(prefix)) {
      candlesCache.delete(key);
    }
  }
}