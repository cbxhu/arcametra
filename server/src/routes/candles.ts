import { Router, type Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  isSupportedSymbol,
  isSupportedTimeframe,
  SUPPORTED_SYMBOLS,
  SUPPORTED_TIMEFRAMES,
  type SupportedTimeframe,
} from '../config/markets.js';
import {
  fetchBiquoteOhlc,
  aggregateCandles,
  fetch15mCandles,
  type CandleRow,
} from '../services/marketData.js';

export interface CandlesRouteDeps {
  getCandles?: (symbol: string, timeframe: string, limit: number) => Promise<CandleRow[]>;
}

// Shared in-memory cache for all symbols. Zero Supabase calls — candles are
// fetched from biquote.io directly. TTL expires at the next candle close.
interface CryptoCandleEntry {
  candles: CandleRow[];
  expiry: number; // ms timestamp when this entry expires
}

const cryptoCandlesCache = new Map<string, CryptoCandleEntry>();

function cacheKey(symbol: string, timeframe: string): string {
  return `${symbol}:${timeframe}`;
}

/**
 * Milliseconds until the next candle close for the given timeframe.
 * Minimum 30s so the forming candle is refreshed at least every 30 seconds.
 */
function ttlUntilNextCandleClose(timeframe: SupportedTimeframe): number {
  const intervalSec: Record<SupportedTimeframe, number> = {
    '1m': 60,
    '15m': 15 * 60,
    '1h': 60 * 60,
    '4h': 4 * 60 * 60,
    '1d': 24 * 60 * 60,
  };
  const interval = intervalSec[timeframe];
  const nowSec = Math.floor(Date.now() / 1000);
  const nextCloseSec = Math.floor(nowSec / interval) * interval + interval;
  const ttlMs = (nextCloseSec - nowSec) * 1000;
  return Math.max(ttlMs, 30 * 1000);
}

const BIQUOTE_INTERVAL: Record<SupportedTimeframe, string> = {
  '1m': '1m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

/**
 * Fetches candles from biquote.io.
 * Returns zero-Supabase-candle rows normalized to CandleRow shape.
 */
async function fetchCandlesFromBiquote(
  symbol: string,
  timeframe: SupportedTimeframe,
  limit: number
): Promise<{ candles: CandleRow[]; delayed: boolean; error?: string }> {
  const interval = BIQUOTE_INTERVAL[timeframe];
  const fetchLimit = Math.min(limit, 1000);

  try {
    const result = await fetchBiquoteOhlc(symbol, interval, fetchLimit);
    if (result.error) {
      return { candles: [], delayed: true, error: result.error };
    }
    return {
      candles: result.candles.slice(-limit).map((c) => ({
        symbol,
        timeframe,
        ts: c.ts.toISOString(),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      })),
      delayed: result.delayed,
    };
  } catch (err) {
    return { candles: [], delayed: true, error: err instanceof Error ? err.message : 'Unknown error' };
  }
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
      const entry = cryptoCandlesCache.get(key);
      if (entry && Date.now() < entry.expiry) {
        res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=10');
        return res.json({
          symbol: rawSymbol,
          timeframe: rawTimeframe,
          candles: entry.candles.slice(-limit),
          cached: true,
        });
      }
    }

    try {
      // For higher timeframes, fetch directly from biquote with the requested interval.
      const fetched = await fetchCandlesFromBiquote(
        rawSymbol,
        rawTimeframe as SupportedTimeframe,
        limit,
      );

      if (fetched.candles.length === 0) {
        return res.status(502).json({
          error: 'candles_failed',
          message: fetched.error ?? 'No candle data from provider',
        });
      }

      cryptoCandlesCache.set(key, {
        candles: fetched.candles,
        expiry: Date.now() + ttlUntilNextCandleClose(rawTimeframe as SupportedTimeframe),
      });

      res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=10');
      return res.json({
        symbol: rawSymbol,
        timeframe: rawTimeframe,
        candles: fetched.candles.slice(-limit),
        cached: false,
        delayed: fetched.delayed,
        lastCandleTime: fetched.candles.length > 0 ? fetched.candles[fetched.candles.length - 1].ts : null,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(500).json({
        error: 'candles_failed',
        message: err instanceof Error ? err.message : 'Unable to fetch candles',
      });
    }
  });

  return router;
}

/**
 * Invalidates cache for a specific symbol/timeframe.
 */
export function invalidateCandlesCache(symbol: string, timeframe: string): void {
  cryptoCandlesCache.delete(cacheKey(symbol, timeframe));
}

/**
 * Returns the number of cached candle series (useful for debugging egress).
 */
export function candlesCacheSize(): number {
  return cryptoCandlesCache.size;
}

/**
 * Clears the candle cache (useful for testing or after /tick runs).
 */
export function clearCandlesCache(): void {
  cryptoCandlesCache.clear();
}

/**
 * Clears the crypto candle cache (useful for testing).
 */
export function clearCryptoCandlesCache(): void {
  cryptoCandlesCache.clear();
}