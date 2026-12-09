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
import {
  aggregateCandles,
  bootstrapCandles,
  parseBinanceKlines,
  parseCoinbaseCandles,
  toCoinbaseProductId,
  type CandleRow,
  type RawCandle,
} from '../services/marketData.js';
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
  /** ISO timestamp of the newest candle in the full series. */
  lastCandleTime: string | null;
  /** ISO timestamp when the data was fetched from the provider. */
  fetchedAt: string | null;
}

export interface CandlesRouteDeps {
  getCandles?: (symbol: string, timeframe: string, limit: number) => Promise<CandleRow[]>;
}

// In-memory cache for candles. One shared entry per symbol/timeframe (never per user).
// No TTL — entries live until invalidated by the cron tick after it stores fresh candles.
// This avoids per-user and per-30s Supabase reads for market data (gold only).
const candlesCache = new Map<string, CandleResponse>();

// Separate shared in-memory cache for crypto symbols (BTCUSDT, ETHUSDT).
// Zero Supabase calls — candles are fetched from Binance/Coinbase directly.
// TTL expires at the next candle close (min 30s for the forming candle).
interface CryptoCandleEntry {
  candles: CandleRow[];
  expiry: number; // ms timestamp when this entry expires
}

const cryptoCandlesCache = new Map<string, CryptoCandleEntry>();

function cacheKey(symbol: string, timeframe: string): string {
  return `${symbol}:${timeframe}`;
}

function isCryptoSymbol(symbol: string): boolean {
  return symbol === 'BTCUSDT' || symbol === 'ETHUSDT';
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

    // ---- CRYPTO PATH: zero Supabase calls, shared memory cache ----
    if (isCryptoSymbol(rawSymbol)) {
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
      } catch (err) {
        return res.status(500).json({
          error: 'candles_failed',
          message: err instanceof Error ? err.message : 'Unable to fetch crypto candles',
        });
      }
    }

    // ---- GOLD PATH: Supabase-backed (unchanged) ----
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
        return;      }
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
        lastCandleTime: candles.length > 0 ? candles[candles.length - 1].ts : null,
        fetchedAt: new Date().toISOString(),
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

/**
 * Clears the crypto candle cache (useful for testing).
 */
export function clearCryptoCandlesCache(): void {
  cryptoCandlesCache.clear();
}