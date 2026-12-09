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
  parseBinanceKlines,
  parseCoinbaseCandles,
  toCoinbaseProductId,
  aggregateCandles,
  fetch15mCandles,
  type CandleRow,
  type RawCandle,
} from '../services/marketData.js';

export interface CandlesRouteDeps {
  getCandles?: (symbol: string, timeframe: string, limit: number) => Promise<CandleRow[]>;
}

// Shared in-memory cache for all symbols. Zero Supabase calls — candles are
// fetched from Binance/Coinbase directly. TTL expires at the next candle close.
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

const BINANCE_HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com'];
const BINANCE_INTERVAL: Record<SupportedTimeframe, string> = {
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

/**
 * Fetches crypto candles from Binance (primary) with Coinbase fallback.
 * Returns zero-Supabase-candle rows normalized to CandleRow shape.
 */
async function fetchCryptoCandlesFromProvider(
  symbol: string,
  timeframe: SupportedTimeframe,
  limit: number
): Promise<{ candles: CandleRow[]; delayed: boolean; error?: string }> {
  let delayed = false;
  let lastError: string | undefined;
  const interval = BINANCE_INTERVAL[timeframe];

  // Try Binance hosts (data-api first, then main)
  for (const host of BINANCE_HOSTS) {
    const url = new URL(`${host}/api/v3/klines`);
    url.searchParams.set('symbol', symbol);
    url.searchParams.set('interval', interval);
    url.searchParams.set('limit', String(Math.min(limit, 1000)));

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url.toString(), {
          headers: { 'User-Agent': 'Arcametra/1.0' },
        });

        if (res.status === 451 || res.status === 403) {
          delayed = true;
          break; // geo-blocked, try next host
        }

        if (res.status === 429) {
          delayed = true;
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }

        if (!res.ok) {
          throw new Error(`Binance HTTP ${res.status}`);
        }

        const data = (await res.json()) as unknown[][];
        const parsed = parseBinanceKlines(data);
        return {
          candles: parsed.slice(-limit).map((c) => ({
            symbol,
            timeframe,
            ts: c.ts.toISOString(),
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume,
          })),
          delayed,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Unknown error';
        if (attempt === 0) {
          delayed = true;
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }

    if (delayed) continue; // try next host
  }

  // Coinbase fallback (granularity in seconds: 15m=900, 1h=3600, 1d=86400)
  const productId = toCoinbaseProductId(symbol);
  if (productId) {
    const granularity: Record<SupportedTimeframe, number> = {
      '15m': 900,
      '1h': 3600,
      '4h': 3600, // Coinbase has no 4h; fetch 1h and aggregate client-side would be needed
      '1d': 86400,
    };
    const cbGranularity = granularity[timeframe];
    try {
      const cbUrl = `https://api.exchange.coinbase.com/products/${productId}/candles?granularity=${cbGranularity}`;
      const res = await fetch(cbUrl, {
        headers: { 'User-Agent': 'Arcametra/1.0' },
      });
      if (res.ok) {
        const data = (await res.json()) as unknown[][];
        const parsed = parseCoinbaseCandles(data);
        if (parsed.length > 0) {
          return {
            candles: parsed.slice(-limit).map((c) => ({
              symbol,
              timeframe,
              ts: c.ts.toISOString(),
              open: c.open,
              high: c.high,
              low: c.low,
              close: c.close,
              volume: c.volume,
            })),
            delayed: true,
          };
        }
      } else {
        lastError = `Coinbase HTTP ${res.status}`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : lastError;
    }
  }

  return { candles: [], delayed: true, error: lastError };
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

    // ---- ALL SYMBOLS: crypto path, zero Supabase calls ----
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
      // For higher timeframes, fetch 15m candles and aggregate in-memory.
      if (rawTimeframe === '15m') {
        const fetched = await fetchCryptoCandlesFromProvider(
          rawSymbol,
          rawTimeframe as SupportedTimeframe,
          limit,
        );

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
      }

      // Higher timeframes: fetch 15m source, aggregate, cache the aggregated result.
      const sourceLimit = 5000; // enough 15m candles for ~52 days of 1d bars
      const source = await fetch15mCandles(rawSymbol as any, sourceLimit);
      if (source.candles.length === 0) {
        return res.status(502).json({
          error: 'candles_failed',
          message: source.error ?? 'No candle data from provider',
        });
      }

      const aggregated = aggregateCandles(source.candles, rawTimeframe as SupportedTimeframe);
      const rows: CandleRow[] = aggregated.slice(-limit).map((c) => ({
        symbol: rawSymbol,
        timeframe: rawTimeframe,
        ts: c.ts.toISOString(),
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      }));

      cryptoCandlesCache.set(key, {
        candles: rows,
        expiry: Date.now() + ttlUntilNextCandleClose(rawTimeframe as SupportedTimeframe),
      });

      res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=10');
      return res.json({
        symbol: rawSymbol,
        timeframe: rawTimeframe,
        candles: rows,
        cached: false,
        delayed: source.delayed,
        lastCandleTime: rows.length > 0 ? rows[rows.length - 1].ts : null,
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