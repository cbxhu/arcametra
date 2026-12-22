import type {
  EngineCandle,
  EngineLevel,
  EngineOutput,
  EngineSetup,
  EngineLiquidity,
  EngineZone,
} from './ictSmc.js';
import type { NewsEventLike } from './news.js';
import { analyzeIctSmc, averageTrueRange } from './ictSmc.js';
import { scanEntryModels } from './entryModelScanner.js';

/**
 * Timeframe hierarchy for multi-timeframe bias.
 * Higher-timeframe trend is attached as context; setups remain independent by default.
 */
const HTF_MAP: Record<string, string> = {
  '1m': '15m',
  '5m': '15m',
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
  additionalHtfContexts: Array<{ timeframe: string; candles: EngineCandle[] }> = [],
): EngineOutput {
  const htfTimeframe = HTF_MAP[timeframe] ?? '1d';
  const intervalMs: Record<string, number> = {
    '1m': 60_000, '5m': 300_000, '15m': 900_000,
    '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000,
  };
  const lastCandle = candles.at(-1);
  const ltfCloseTime = lastCandle
    ? lastCandle.ts.getTime() + (intervalMs[timeframe] ?? 0)
    : 0;
  const closedHtfCandles = (htfCandles ?? []).filter((candle) =>
    candle.ts.getTime() + (intervalMs[htfTimeframe] ?? 0) <= ltfCloseTime,
  );
  const htfOutput = closedHtfCandles.length >= 50
    ? analyzeIctSmc(symbol, htfTimeframe, closedHtfCandles, swingSize)
    : null;

  // Add every pool from each supplied higher timeframe, including both
  // internal-range liquidity (swings/equal highs-lows) and external-range
  // liquidity (prior day/week references). Ignore unfinished HTF candles.
  // M1 receives 15m + 1h; M15 receives 1h + 4h. HTF data changes objectives
  // only, never selected-timeframe structure, entry or invalidation.
  const annotateLiquidity = (levels: EngineLiquidity[], sourceTimeframe: string): EngineLiquidity[] =>
    levels.map((level) => ({ ...level, timeframe: sourceTimeframe }));
  const additionalLiquidity = additionalHtfContexts.flatMap((context) => {
    const interval = intervalMs[context.timeframe] ?? 0;
    const completed = context.candles.filter((candle) =>
      interval > 0 && candle.ts.getTime() + interval <= ltfCloseTime,
    );
    return completed.length >= 50
      ? annotateLiquidity(analyzeIctSmc(symbol, context.timeframe, completed, swingSize).liquidity, context.timeframe)
      : [];
  });
  const targetLiquidity = [
    ...annotateLiquidity(htfOutput?.liquidity ?? [], htfTimeframe),
    ...additionalLiquidity,
  ].filter((level, index, all) => all.findIndex((candidate) =>
    candidate.side === level.side && Math.abs(candidate.price - level.price) <= 1e-8,
  ) === index);

  const ltfOutput = analyzeIctSmc(
    symbol, timeframe, candles, swingSize, newsEvents, now,
    targetLiquidity,
  );

  if (!htfOutput) {
    let setupsWithConfidence = ltfOutput.setups.map((setup) => ({
      ...setup,
      confidence: computeSetupConfidence(setup, candles, ltfOutput),
    }));
    setupsWithConfidence = applyNewsConfidence(setupsWithConfidence, newsEvents, now);
    const enrichedOutput: EngineOutput = {
      ...ltfOutput,
      setups: setupsWithConfidence,
      htfTrend: 'range',
      targetLiquidity: [
        ...annotateLiquidity(ltfOutput.liquidity, timeframe),
        ...targetLiquidity,
      ],
    };
    enrichedOutput.entryModelCandidates = scanEntryModels(candles, enrichedOutput);
    return enrichedOutput;
  }

  const htfTrend = htfOutput.trend;
  let filteredSetups = ltfOutput.setups;
  if (filterByHtfTrend && htfTrend === 'bullish') {
    filteredSetups = filteredSetups.filter((setup) => setup.direction === 'long');
  } else if (filterByHtfTrend && htfTrend === 'bearish') {
    filteredSetups = filteredSetups.filter((setup) => setup.direction === 'short');
  }

  let setupsWithConfidence = filteredSetups.map((setup) => ({
    ...setup,
    confidence: computeSetupConfidence(setup, candles, ltfOutput),
  }));
  setupsWithConfidence = applyNewsConfidence(setupsWithConfidence, newsEvents, now);

  const enrichedOutput: EngineOutput = {
    ...ltfOutput,
    setups: setupsWithConfidence,
    htfTrend,
    targetLiquidity: [
      ...annotateLiquidity(ltfOutput.liquidity, timeframe),
      ...targetLiquidity,
    ],
  };
  // Re-run the deterministic model scan with the complete selected + HTF
  // liquidity map so projected targets use the same real pools as setup logic.
  const candidates = scanEntryModels(candles, enrichedOutput);
  // When strict fractal alignment is enabled, candidate cards obey the same
  // parent-timeframe direction filter as validated engine setups.
  enrichedOutput.entryModelCandidates = filterByHtfTrend && htfTrend !== 'range'
    ? candidates.filter((candidate) => candidate.direction === (htfTrend === 'bullish' ? 'long' : 'short'))
    : candidates;
  return enrichedOutput;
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
