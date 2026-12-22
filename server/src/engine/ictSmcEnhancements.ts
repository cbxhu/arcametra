import type {
  EngineCandle,
  EngineLevel,
  EngineOutput,
  IncrementalIctReplayContext,
  EngineSetup,
  EngineZone,
} from './ictSmc.js';
import type { NewsEventLike } from './news.js';
import { analyzeIctSmc, averageTrueRange } from './ictSmc.js';

/**
 * Timeframe hierarchy for multi-timeframe bias.
 * Higher-timeframe trend is attached as context; setups remain independent by default.
 */
const HTF_MAP: Record<string, string> = {
  '1m': '15m',
  '15m': '1h',
  '1h': '4h',
  '4h': '1d',
  '1d': '1d',
};

const RECENT_WINDOW = 10; // candles considered "recent" for sweep/CHoCH recency

/**
 * Computes a confidence score (0-100) for a single setup based on confluence:
 *
 * - Base: 40 (any valid setup that passes the engine's RR >= 1.5 filter)
 * - Zone unmitigated: +20 (the entry zone hasn't been mitigated yet)
 * - Liquidity swept on entry side: +15 (sweep happened on the required side)
 * - CHoCH present in structure: +10 (market structure changed in setup direction)
 * - Price near equilibrium (within 1x ATR): +10 (good entry location)
 * - RR >= 3: +5 (strong risk/reward)
 *
 * Capped at 100.
 */
export function computeSetupConfidence(
  setup: EngineSetup,
  candles: EngineCandle[],
  output: EngineOutput,
): number {
  let score = 40; // base: passed RR >= 1.5 filter
  const atr = averageTrueRange(candles, 14);
  const lastClose = Math.abs(candles.at(-1)?.close ?? 1);
  const tolerance = Math.max(atr * 0.5, lastClose * 0.001);

  // 1) Zone unmitigated (+20): find an unmitigated zone in setup direction near entry
  const zoneInDirection = output.zones.find(
    (z) =>
      z.direction === setup.direction &&
      !z.mitigated &&
      Math.abs((z.top + z.bottom) / 2 - setup.entry) <= tolerance * 5,
  );
  if (zoneInDirection) score += 20;

  // 2) Liquidity swept on entry side (+15): swept level on required side near price
  const requiredSide: 'high' | 'low' =
    setup.direction === 'long' ? 'low' : 'high';
  const sweptOnSide = output.liquidity.some(
    (l) =>
      l.swept &&
      l.side === requiredSide &&
      Math.abs(l.price - setup.stop) <= tolerance * 5,
  );
  if (sweptOnSide) score += 15;

  // 3) CHoCH present in structure (+10): structure has at least one CHoCH
  const hasChoch = output.structure.some((s) => s.type === 'CHoCH' && s.direction === setup.direction && (!setup.formedAt || s.ts === setup.formedAt));
  if (hasChoch) score += 10;

  // 4) Price near equilibrium (+10): entry within 1x ATR of equilibrium level
  const eqLevel = output.levels.find((l) => l.type === 'equilibrium');
  if (eqLevel && Math.abs(eqLevel.price - setup.entry) <= atr) score += 10;

  // 5) RR >= 3 (+5): strong risk/reward
  if (setup.rr >= 3) score += 5;

  // Volume is a confirmation layer, never a standalone entry trigger.
  const volume = output.volumeAnalysis;
  const directionMatches = volume?.candleDirection ===
    (setup.direction === 'long' ? 'bullish' : 'bearish');
  if (volume?.confirmsDisplacement && directionMatches) score += 8;
  else if (volume?.relativeVolume !== null && volume?.relativeVolume !== undefined &&
    volume.relativeVolume >= 1.5 && directionMatches) score += 4;

  return Math.min(100, Math.max(0, score));
}

/**
 * Multi-timeframe trend bias filter.
 *
 * Runs the engine on the higher timeframe (HTF) and uses its trend to filter
 * lower-timeframe (LTF) setups:
 * - Default: retain every valid LTF setup regardless of HTF direction.
 * - Optional filterByHtfTrend=true: apply directional filtering only when explicitly requested.
 * - HTF trend remains available as context when HTF data exists.
 *
 * Returns the LTF output with setups filtered by HTF trend, plus an
 * `htfTrend` field on the result for client display.
 */
export function analyzeIctSmcWithHtfBias(
  symbol: string,
  timeframe: string,
  candles: EngineCandle[],
  htfCandles?: EngineCandle[],
  swingSize = 3,
  newsEvents?: NewsEventLike[],
  now?: Date | string,
  filterByHtfTrend = false,
  htfAnalysisCache?: Map<string, EngineOutput>,
  ltfReplayContext?: IncrementalIctReplayContext,
  closedHtfCount?: number,
  htfReplayContext?: IncrementalIctReplayContext,
): EngineOutput {
  const htfTimeframe = HTF_MAP[timeframe] ?? '1d';
  const intervalMs: Record<string, number> = {
    '1m': 60_000, '5m': 5 * 60_000, '15m': 15 * 60_000,
    '1h': 60 * 60_000, '4h': 4 * 60 * 60_000, '1d': 24 * 60 * 60_000,
  };
  const lastLtf = ltfReplayContext
    ? candles[ltfReplayContext.currentIndex]
    : candles.at(-1);
  const latestLtfClose = lastLtf ? lastLtf.ts.getTime() + (intervalMs[timeframe] ?? 0) : 0;
  // The replay supplies a causal closed-prefix count. This avoids filtering
  // the complete HTF history on every LTF candle; only cache misses slice it.
  const closedCount = closedHtfCount ?? (htfCandles ?? []).filter((c) =>
    c.ts.getTime() + (intervalMs[htfTimeframe] ?? 0) <= latestLtfClose,
  ).length;
  const lastClosedHtf = closedCount > 0 ? htfCandles?.[closedCount - 1] : undefined;
  const firstClosedHtf = closedCount > 0 ? htfCandles?.[0] : undefined;
  const htfCacheKey = lastClosedHtf && firstClosedHtf
    ? [symbol, htfTimeframe, swingSize, closedCount,
      firstClosedHtf.ts.getTime(), lastClosedHtf.ts.getTime(),
      lastClosedHtf.open, lastClosedHtf.high, lastClosedHtf.low, lastClosedHtf.close].join(':')
    : '';
  let htfOutput = htfReplayContext
    ? (closedCount > 0 && htfCandles
      ? analyzeIctSmc(symbol, htfTimeframe, htfCandles, swingSize,
        undefined, htfCandles[htfReplayContext.currentIndex]?.ts, [], htfReplayContext)
      : null)
    : (htfCacheKey ? htfAnalysisCache?.get(htfCacheKey) ?? null : null);
  if (!htfReplayContext && !htfOutput && closedCount > 0 && htfCandles) {
    const closedHtfCandles = closedHtfCount === undefined
      ? htfCandles.filter((c) => c.ts.getTime() + (intervalMs[htfTimeframe] ?? 0) <= latestLtfClose)
      : htfCandles.slice(0, closedCount);
    htfOutput = analyzeIctSmc(symbol, htfTimeframe, closedHtfCandles, swingSize);
    if (htfCacheKey && htfAnalysisCache) {
      htfAnalysisCache.set(htfCacheKey, htfOutput);
      if (htfAnalysisCache.size > 128) {
        const oldestKey = htfAnalysisCache.keys().next().value;
        if (oldestKey !== undefined) htfAnalysisCache.delete(oldestKey);
      }
    }
  }
  const ltfOutput = analyzeIctSmc(
    symbol, timeframe, candles, swingSize, newsEvents, now, htfOutput?.liquidity ?? [],
    ltfReplayContext,
  );

  // Replay mode needs only the setup card; confidence enrichments are not used
  // by the evaluator and would rescan candle history / expose future context.
  if (ltfReplayContext?.skipAuxiliary) {
    return { ...ltfOutput, htfTrend: !htfCandles || closedCount < 50 ? 'range' : (htfOutput?.trend ?? 'range') };
  }

  // No sufficient HTF history → no bias filter, but any confirmed pools can still inform targets.
  if (!htfCandles || closedCount < 50) {
    let setupsWithConfidence = ltfOutput.setups.map((setup) => ({
      ...setup,
      confidence: computeSetupConfidence(setup, candles, ltfOutput),
    }));
    setupsWithConfidence = applyNewsConfidence(setupsWithConfidence, newsEvents, now);
    return { ...ltfOutput, setups: setupsWithConfidence, htfTrend: 'range' };
  }

  const htfTrend = htfOutput?.trend ?? 'range';

  let filteredSetups = ltfOutput.setups;
  if (filterByHtfTrend && htfTrend === 'bullish') {
    filteredSetups = ltfOutput.setups.filter((s) => s.direction === 'long');
  } else if (filterByHtfTrend && htfTrend === 'bearish') {
    filteredSetups = ltfOutput.setups.filter((s) => s.direction === 'short');
  }
  // 'range' → no filter

  // Attach confidence scores to each setup
  let setupsWithConfidence = filteredSetups.map((setup) => ({
    ...setup,
    confidence: computeSetupConfidence(setup, candles, ltfOutput),
  }));
  setupsWithConfidence = applyNewsConfidence(setupsWithConfidence, newsEvents, now);

  return {
    ...ltfOutput,
    setups: setupsWithConfidence,
    htfTrend,
  };
}

/**
 * Reduce confidence for setups within 60 minutes of a high-impact USD event.
 */
function applyNewsConfidence(
  setups: EngineSetup[],
  newsEvents?: NewsEventLike[],
  now?: Date | string,
): EngineSetup[] {
  if (!newsEvents || newsEvents.length === 0 || setups.length === 0) return setups;

  const nowRaw = now ?? new Date();
  const nowTime = nowRaw instanceof Date ? nowRaw : new Date(nowRaw);
  const nowMs = nowTime.getTime();

  for (const setup of setups) {
    for (const ev of newsEvents) {
      if (ev.impact !== 'high' || ev.currency !== 'USD') continue;
      const eventTimeMs = new Date(ev.timestamp).getTime();
      const minsSince = Math.abs(nowMs - eventTimeMs) / 60000;
      if (minsSince <= 60) {
        setup.confidence = Math.round(setup.confidence * 0.7);
        break; // only reduce once
      }
    }
  }

  return setups;
}

/**
 * Extended interfaces via declaration merging on the existing engine module.
 */
declare module './ictSmc.js' {
  interface EngineOutput {
    /** Higher-timeframe trend used as a bias filter (range = no bias). */
    htfTrend?: 'bullish' | 'bearish' | 'range';
  }
}
