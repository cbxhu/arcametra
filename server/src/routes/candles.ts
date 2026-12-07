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
import { aggregateCandles, bootstrapCandles, type CandleRow, type RawCandle } from '../services/marketData.js';
import { incrementSupabaseCalls } from '../lib/supabaseCounter.js';

// Number of 15m source candles to fetch when aggregating to higher timeframes.
// 1d needs ~96 candles/day; 5000 covers ~52 days of daily bars.
const AGGREGATE_SOURCE_LIMIT = 5000;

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

// In-memory cache for candles. One shared entry per symbol/timeframe (never per user).
// No TTL — entries live until invalidated by the cron tick after it stores fresh candles.
// This avoids per-user and per-30s Supabase reads for market data.
const candlesCache = new Map<string, CandleResponse>();

function cacheKey(symbol: string, timeframe: string): string {
  return `${symbol}:${timeframe}`;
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

    const key = cacheKey(rawSymbol, rawTimeframe);
    const forceFresh = req.query.force === '1';

    if (!forceFresh) {
      const cached = candlesCache.get(key);
      if (cached) {
        // Slice the cached full series to the requested limit.
        const sliced = {
          ...cached,
          candles: cached.candles.slice(-limit),
        };
        res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
        res.json({ ...sliced, cached: true });
        return;
      }
    }

    try {
      const supabase = deps.getCandles ? null : getSupabaseAdmin();

      if (!deps.getCandles && !supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      let candles: CandleRow[];
      let delayed = false;

      if (deps.getCandles) {
        candles = await deps.getCandles(rawSymbol, rawTimeframe, limit);
        delayed = candles.some((c) => c.delayed === true);
      } else if (rawTimeframe === '15m') {
        // 15m: read directly from Supabase (tick stores only 15m).
        incrementSupabaseCalls('candles');
        const { data, error } = await supabase!
          .from('candles')
          .select('symbol, timeframe, ts, open, high, low, close, volume, delayed')
          .eq('symbol', rawSymbol)
          .eq('timeframe', rawTimeframe)
          .order('ts', { ascending: false })
          .limit(AGGREGATE_SOURCE_LIMIT);

        if (error) {
          throw new Error(`Failed to fetch candles: ${error.message}`);
        }

        candles = (data ?? [])
          .map((row) => ({
            symbol: row.symbol,
            timeframe: row.timeframe,
            ts: row.ts,
            open: row.open,
            high: row.high,
            low: row.low,
            close: row.close,
            volume: row.volume,
            delayed: row.delayed,
          }))
          .reverse(); // Return chronological order

        delayed = candles.some((c) => c.delayed === true);

        // Bootstrap empty series on first load.
        if (candles.length === 0) {
          candles = await bootstrapCandles(
            supabase!,
            rawSymbol as SupportedSymbol,
            rawTimeframe as SupportedTimeframe,
            limit,
          );
          delayed = candles.some((c) => c.delayed === true);
        }
      } else {
        // Higher timeframes (1h, 4h, 1d): aggregate from stored 15m candles.
        incrementSupabaseCalls('candles');
        const { data, error } = await supabase!
          .from('candles')
          .select('symbol, timeframe, ts, open, high, low, close, volume, delayed')
          .eq('symbol', rawSymbol)
          .eq('timeframe', '15m')
          .order('ts', { ascending: false })
          .limit(AGGREGATE_SOURCE_LIMIT);

        if (error) {
          throw new Error(`Failed to fetch 15m candles for aggregation: ${error.message}`);
        }

        const sourceCandles: Array<RawCandle & { delayed?: boolean }> = (data ?? [])
          .map((row) => ({
            ts: new Date(row.ts),
            open: row.open,
            high: row.high,
            low: row.low,
            close: row.close,
            volume: row.volume,
            delayed: row.delayed,
          }))
          .reverse();

        if (sourceCandles.length === 0) {
          // Bootstrap from 15m source, then aggregate.
          const bootstrapped = await bootstrapCandles(
            supabase!,
            rawSymbol as SupportedSymbol,
            '15m',
            AGGREGATE_SOURCE_LIMIT,
          );
          sourceCandles.push(
            ...bootstrapped.map((c) => ({
              ts: new Date(c.ts),
              open: c.open,
              high: c.high,
              low: c.low,
              close: c.close,
              volume: c.volume,
            })),
          );
        }

        delayed = sourceCandles.some((c) => c.delayed === true);

        const aggregated = aggregateCandles(sourceCandles, rawTimeframe as SupportedTimeframe);
        candles = aggregated.map((c) => ({
          symbol: rawSymbol,
          timeframe: rawTimeframe,
          ts: c.ts.toISOString(),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
          delayed,
        }));
      }

      const response: CandleResponse = {
        symbol: rawSymbol,
        timeframe: rawTimeframe,
        candles, // Store full series in cache
        cached: false,
        delayed,
      };

      // Update cache (full series, no TTL — invalidated by cron tick)
      candlesCache.set(key, response);

      // Slice to requested limit for the response
      const sliced = {
        ...response,
        candles: response.candles.slice(-limit),
      };

      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      res.json({ ...sliced, cached: false });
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
  candlesCache.delete(cacheKey(symbol, timeframe));
}

/**
 * Returns the number of cached candle series (useful for debugging egress).
 */
export function candlesCacheSize(): number {
  return candlesCache.size;
}