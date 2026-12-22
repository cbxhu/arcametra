/**
 * Multi-Timeframe ICT/SMC Engine
 *
 * Analyzes native 1m candles when supplied, aggregates 15m source candles
 * to 1h, 4h, 1d and provides top-down context: HTF bias, dealing range,
 * unmitigated zones, and structured markers.
 *
 * Free-tier compliant:
 * - Computed once per closed candle per symbol+timeframe in tick path
 * - Cached in memory keyed by symbol|tf|lastCandleTime
 * - Lookback capped at ~500 bars per TF
 * - CPU time logged, must stay under 1s total
 * - No new Supabase reads/writes
 */

import type { EngineCandle, EngineOutput } from './ictSmc.js';
import type { NewsEventLike } from './news.js';
import { analyzeIctSmc } from './ictSmc.js';
import { analyzeIctSmcWithHtfBias } from './ictSmcEnhancements.js';
import { extractMarkers, extractAllMarkers, type EngineMarker } from './markers.js';
import {
  runTopDownAnalysis,
  type TopDownResult,
  type LiquidityPool,
  type HTFContext,
} from './liquidity.js';
import { buildFractalAnalysis, type FractalAnalysis } from './fractalContext.js';

export type { EngineMarker };
export type { TopDownResult, LiquidityPool, HTFContext } from './liquidity.js';
export type { LiquidityConfig } from './liquidityConfig.js';
export type { MarkerKind, MarkerStatus } from './markers.js';

export type SupportedTimeframe = '1m' | '15m' | '1h' | '4h' | '1d';

export interface MultiTfResult {
  symbol: string;
  timeframes: Map<string, EngineOutput>;
  markers: Map<string, EngineMarker[]>;
  meta: {
    lastCandleTime: Map<string, string>;
    cpuTimeMs: number;
    lookbackUsed: number;
  };
  // Top-down liquidity model
  liquidity: TopDownResult;
  /** Cross-timeframe relationships for every detected ICT concept. */
  fractal: FractalAnalysis;
}

/**
 * Aggregate lower-timeframe candles to a higher timeframe.
 * Uses standard OHLCV aggregation: open=first, high=max, low=min, close=last, volume=sum.
 */
/** Aggregate only complete five-minute buckets from closed 1m candles. */
export function aggregateCandles1mTo5m(sourceCandles: EngineCandle[]): EngineCandle[] {
  if (sourceCandles.length === 0) return [];
  const buckets = new Map<number, EngineCandle[]>();
  for (const candle of sourceCandles) {
    const key = Math.floor(candle.ts.getTime() / 300_000) * 300_000;
    const bucket = buckets.get(key) ?? [];
    bucket.push(candle);
    buckets.set(key, bucket);
  }
  return [...buckets.entries()]
    .filter(([, bucket]) => bucket.length === 5)
    .map(([key, bucket]) => {
      bucket.sort((a, b) => a.ts.getTime() - b.ts.getTime());
      return {
        ts: new Date(key),
        open: bucket[0].open,
        high: Math.max(...bucket.map((c) => c.high)),
        low: Math.min(...bucket.map((c) => c.low)),
        close: bucket[bucket.length - 1].close,
        volume: bucket.reduce((sum, c) => sum + c.volume, 0),
      };
    })
    .sort((a, b) => a.ts.getTime() - b.ts.getTime());
}

export function aggregateCandlesToTimeframe(
  sourceCandles: EngineCandle[],
  targetTimeframe: SupportedTimeframe,
): EngineCandle[] {
  if (sourceCandles.length === 0) return [];

  const intervalMs: Record<SupportedTimeframe, number> = {
    '1m': 60 * 1000,
    '15m': 15 * 60 * 1000,
    '1h': 60 * 60 * 1000,
    '4h': 4 * 60 * 60 * 1000,
    '1d': 24 * 60 * 60 * 1000,
  };

  const targetInterval = intervalMs[targetTimeframe];
  const sourceInterval = intervalMs['15m'];

  // Source must be 15m for this function
  if (sourceInterval >= targetInterval) {
    // Can't aggregate from higher to lower
    return sourceCandles;
  }

  const buckets = new Map<number, EngineCandle[]>();

  for (const candle of sourceCandles) {
    const bucketKey = Math.floor(candle.ts.getTime() / targetInterval) * targetInterval;
    const bucket = buckets.get(bucketKey) ?? [];
    bucket.push(candle);
    buckets.set(bucketKey, bucket);
  }

  const aggregated: EngineCandle[] = [];
  for (const [bucketKey, bucketCandles] of buckets) {
    if (bucketCandles.length === 0) continue;

    bucketCandles.sort((a, b) => a.ts.getTime() - b.ts.getTime());
    const first = bucketCandles[0];
    const last = bucketCandles[bucketCandles.length - 1];

    aggregated.push({
      ts: new Date(bucketKey),
      open: first.open,
      high: Math.max(...bucketCandles.map((c) => c.high)),
      low: Math.min(...bucketCandles.map((c) => c.low)),
      close: last.close,
      volume: bucketCandles.reduce((sum, c) => sum + c.volume, 0),
    });
  }

  aggregated.sort((a, b) => a.ts.getTime() - b.ts.getTime());
  return aggregated;
}

/**
 * Run multi-timeframe analysis on 15m source candles.
 * Returns results for all four timeframes with markers.
 */
export function runMultiTfAnalysis(
  symbol: string,
  sourceCandles15m: EngineCandle[],
  options?: {
    lookback?: number; // max bars per timeframe (default 500)
    swingSize?: number;
    newsEvents?: NewsEventLike[]; // calendar events for news layer (in-memory snapshot only)
    now?: Date | string; // reference time for news state (defaults to last candle time)
    sourceCandles1m?: EngineCandle[];
    sourceCandles1h?: EngineCandle[];
    sourceCandles4h?: EngineCandle[];
    sourceCandles1d?: EngineCandle[];
    primaryTimeframe?: string;
  },
): MultiTfResult {
  const startTime = Date.now();
  const lookback = options?.lookback ?? 500;
  const swingSize = options?.swingSize ?? 3;
  const newsEvents = options?.newsEvents;
  const now = options?.now;

  // Cap lookback at 500 per TF
  const cappedLookback = Math.min(lookback, 500);

  // Ensure we have enough 15m candles
  if (sourceCandles15m.length < cappedLookback) {
    // Still proceed with what we have
  }

  // Take the last N candles for analysis
  const recent15m = sourceCandles15m.slice(-cappedLookback);

  // Aggregate to higher timeframes
  // Prefer native provider candles for the selected timeframe. Aggregation is
  // only a fallback for non-selected context timeframes.
  const candles1h = (options?.sourceCandles1h ?? aggregateCandlesToTimeframe(sourceCandles15m, '1h')).slice(-cappedLookback);
  const candles4h = (options?.sourceCandles4h ?? aggregateCandlesToTimeframe(sourceCandles15m, '4h')).slice(-cappedLookback);
  const candles1d = (options?.sourceCandles1d ?? aggregateCandlesToTimeframe(sourceCandles15m, '1d')).slice(-cappedLookback);

  // Reference time: last 15m candle time, or provided `now`
  const nowTime = now ?? (recent15m.length > 0 ? recent15m[recent15m.length - 1].ts : new Date());

  // Run engine on each timeframe with HTF bias
  // 15m has no HTF (it's the base), 1h uses 4h, 4h uses 1d, 1d uses 1d
  const outputs = new Map<string, EngineOutput>();
  const recent1m = options?.sourceCandles1m?.slice(-cappedLookback) ?? [];
  const recent5m = aggregateCandles1mTo5m(recent1m).slice(-cappedLookback);
  if (recent5m.length > 0) {
    outputs.set('5m', analyzeIctSmcWithHtfBias(symbol, '5m', recent5m, recent15m, swingSize, newsEvents, nowTime, false, [{ timeframe: '1h', candles: candles1h }]));
  }
  if (recent1m.length > 0) {
    outputs.set('1m', analyzeIctSmcWithHtfBias(symbol, '1m', recent1m, recent15m, swingSize, newsEvents, nowTime, false, [{ timeframe: '1h', candles: candles1h }]));
  }

  // 1d - highest, no HTF bias
  const out1d = analyzeIctSmc(symbol, '1d', candles1d, swingSize, newsEvents, nowTime);
  outputs.set('1d', out1d);

  // 4h - HTF is 1d
  const out4h = analyzeIctSmcWithHtfBias(symbol, '4h', candles4h, candles1d, swingSize, newsEvents, nowTime, false);
  outputs.set('4h', out4h);

  // 1h - HTF is 4h
  const out1h = analyzeIctSmcWithHtfBias(symbol, '1h', candles1h, candles4h, swingSize, newsEvents, nowTime, false);
  outputs.set('1h', out1h);

  // 15m - HTF is 1h
  if (recent15m.length > 0) {
    const out15m = analyzeIctSmcWithHtfBias(symbol, '15m', recent15m, candles1h, swingSize, newsEvents, nowTime, false, [{ timeframe: '4h', candles: candles4h }]);
    outputs.set('15m', out15m);
  }

  // Build candles map for marker extraction
  const candlesMap = new Map<string, EngineCandle[]>([
    ...(recent1m.length > 0 ? [['1m', recent1m] as [string, EngineCandle[]]] : []),
    ...(recent5m.length > 0 ? [['5m', recent5m] as [string, EngineCandle[]]] : []),
    ...(recent15m.length > 0 ? [['15m', recent15m] as [string, EngineCandle[]]] : []),
    ['1h', candles1h],
    ['4h', candles4h],
    ['1d', candles1d],
  ]);

  // Run top-down liquidity analysis (1D → 4H → 1H → 15m)
  const liquidity = runTopDownAnalysis(symbol, recent15m, candles1h, candles4h, candles1d);

  // Extract markers for each timeframe with top-down context
  const markers = extractAllMarkers(symbol, outputs, candlesMap, liquidity);
  const allConceptMarkers = extractAllMarkers(symbol, outputs, candlesMap, liquidity, 500);
  const fractal = buildFractalAnalysis(outputs, options?.primaryTimeframe ?? '15m', allConceptMarkers);

  // Build meta
  const lastCandleTime = new Map<string, string>();
  for (const [tf, candles] of candlesMap) {
    if (candles.length > 0) {
      lastCandleTime.set(tf, candles[candles.length - 1].ts.toISOString());
    }
  }

  return {
    symbol,
    timeframes: outputs,
    markers,
    meta: {
      lastCandleTime,
      cpuTimeMs: Date.now() - startTime,
      lookbackUsed: cappedLookback,
    },
    liquidity,
    fractal,
  };
}

/**
 * Cache key for multi-TF analysis results.
 * Keyed by symbol|timeframe|lastCandleTime to auto-invalidate on new candles.
 */
export function makeMultiTfCacheKey(
  symbol: string,
  lastCandleTime15m: string,
  lastCandleTime1m?: string,
  primaryTimeframe = '15m',
): string {
  return `mtf:${symbol}:${primaryTimeframe}:${lastCandleTime15m}:${lastCandleTime1m ?? 'no-1m'}`;
}

/**
 * In-memory cache for multi-TF analysis results.
 * One entry per symbol, keyed by the last 15m candle time.
 * Auto-invalidates when new 15m candle arrives.
 */
interface MultiTfCacheEntry {
  result: MultiTfResult;
  expiry: number;
}

const multiTfCache = new Map<string, MultiTfCacheEntry>();
const DEFAULT_TTL_MS = 15 * 60 * 1000; // 15 minutes (one 15m candle cycle)

export function getCachedMultiTfAnalysis(
  symbol: string,
  lastCandleTime15m: string,
  lastCandleTime1m?: string,
  primaryTimeframe = '15m',
): MultiTfResult | null {
  const key = makeMultiTfCacheKey(symbol, lastCandleTime15m, lastCandleTime1m, primaryTimeframe);
  const entry = multiTfCache.get(key);
  if (!entry || Date.now() >= entry.expiry) {
    multiTfCache.delete(key);
    return null;
  }
  return entry.result;
}

export function setCachedMultiTfAnalysis(
  symbol: string,
  lastCandleTime15m: string,
  result: MultiTfResult,
  ttlMs = DEFAULT_TTL_MS,
  lastCandleTime1m?: string,
  primaryTimeframe = result.fractal.primaryTimeframe,
): void {
  const key = makeMultiTfCacheKey(symbol, lastCandleTime15m, lastCandleTime1m, primaryTimeframe);
  multiTfCache.set(key, { result, expiry: Date.now() + ttlMs });
}

export function clearMultiTfCache(): void {
  multiTfCache.clear();
}

export function invalidateMultiTfCache(symbol: string): void {
  for (const key of multiTfCache.keys()) {
    if (key.startsWith(`mtf:${symbol}:`)) {
      multiTfCache.delete(key);
    }
  }
}

export function multiTfCacheSize(): number {
  return multiTfCache.size;
}