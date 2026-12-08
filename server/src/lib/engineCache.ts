import type { EngineOutput } from '../engine/ictSmc.js';

/**
 * TTL in-memory cache for ICT/SMC engine outputs.
 *
 * Keyed by `symbol:timeframe:lastTs:lastClose:count` so the cache
 * naturally invalidates when new candles arrive (lastTs/lastClose/count
 * all change). One shared entry per symbol/timeframe — never per user.
 *
 * Zero Supabase calls on cache hit. TTL default 5 minutes.
 */
interface CacheEntry {
  output: EngineOutput;
  expiry: number; // ms timestamp
}

const engineCache = new Map<string, CacheEntry>();
const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes

function makeKey(
  symbol: string,
  timeframe: string,
  candles: { ts: Date; close: number }[],
): string {
  const last = candles.at(-1);
  if (!last) return `${symbol}:${timeframe}:0:0:0`;
  return `${symbol}:${timeframe}:${last.ts.getTime()}:${last.close}:${candles.length}`;
}

/** Get a cached engine output if present and not expired. */
export function getCachedEngineOutput(
  symbol: string,
  timeframe: string,
  candles: { ts: Date; close: number }[],
): EngineOutput | null {
  const key = makeKey(symbol, timeframe, candles);
  const entry = engineCache.get(key);
  if (!entry || Date.now() >= entry.expiry) {
    engineCache.delete(key);
    return null;
  }
  return entry.output;
}

/** Store an engine output in the cache. */
export function setCachedEngineOutput(
  symbol: string,
  timeframe: string,
  candles: { ts: Date; close: number }[],
  output: EngineOutput,
  ttlMs = DEFAULT_TTL_MS,
): void {
  const key = makeKey(symbol, timeframe, candles);
  engineCache.set(key, { output, expiry: Date.now() + ttlMs });
}

/** Clear all cached engine outputs (testing / admin invalidation). */
export function clearEngineCache(): void {
  engineCache.clear();
}

/** Invalidate cache for a specific symbol/timeframe. */
export function invalidateEngineCache(symbol: string, timeframe: string): void {
  for (const key of engineCache.keys()) {
    if (key.startsWith(`${symbol}:${timeframe}:`)) {
      engineCache.delete(key);
    }
  }
}

/** Returns the number of cached engine outputs (debug / egress monitoring). */
export function engineCacheSize(): number {
  return engineCache.size;
}
