import type { SupabaseClient } from '@supabase/supabase-js';
import type { EngineCandle } from '../engine/ictSmc.js';
import { TtlCache } from './cache.js';
import { incrementSupabaseCalls } from './supabaseCounter.js';

// Tick runs every 10 minutes. A 9-minute fallback TTL bounds staleness if
// invalidation is missed; normal successful ticks invalidate immediately.
const STORED_CANDLE_TTL_MS = 9 * 60 * 1000;
const EMPTY_CANDLE_TTL_MS = 15 * 1000;
const storedCandleCache = new TtlCache<string, EngineCandle[]>(STORED_CANDLE_TTL_MS, 40);

function keyOf(symbol: string, timeframe: string, limit: number): string {
  return `${symbol.toUpperCase()}:${timeframe.toLowerCase()}:${limit}`;
}

/**
 * Read shared OHLC rows from Supabase once per symbol/timeframe/limit.
 * Concurrent requests share the same in-flight query, and callers receive
 * defensive copies so engine code cannot mutate the cached candle series.
 */
export async function getStoredCandles(
  supabase: SupabaseClient,
  symbol: string,
  timeframe: string,
  limit = 500,
): Promise<EngineCandle[]> {
  const key = keyOf(symbol, timeframe, limit);
  const candles = await storedCandleCache.getOrLoad(
    key,
    async () => {
      incrementSupabaseCalls('candles');
      const { data, error } = await supabase
        .from('candles')
        .select('ts, open, high, low, close, volume')
        .eq('symbol', symbol.toUpperCase())
        .eq('timeframe', timeframe.toLowerCase())
        .order('ts', { ascending: false })
        .limit(limit);

      if (error) throw new Error(`Failed to fetch stored candles: ${error.message}`);
      return (data ?? []).reverse().map((row) => ({
        ts: new Date(row.ts),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume ?? 0),
      }));
    },
    (value) => value.length > 0 ? STORED_CANDLE_TTL_MS : EMPTY_CANDLE_TTL_MS,
  );

  return candles.map((candle) => ({ ...candle, ts: new Date(candle.ts) }));
}

/** Called after a successful candle tick and by tests. */
export function clearStoredCandleCache(symbol?: string, timeframe?: string): void {
  if (!symbol) {
    storedCandleCache.clear();
    return;
  }
  if (timeframe) {
    storedCandleCache.delete(keyOf(symbol, timeframe, 500));
    return;
  }
  for (const tf of ['1m', '15m', '1h', '4h', '1d']) {
    storedCandleCache.delete(keyOf(symbol, tf, 500));
  }
}

export function storedCandleCacheStats() {
  return storedCandleCache.stats();
}
