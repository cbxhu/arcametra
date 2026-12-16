/**
 * ICT/SMC Marker Extraction
 *
 * Converts raw engine output (swings, zones, structure, liquidity) into
 * structured, typed markers with metadata. Markers are derived from CLOSED
 * candles only — never repainted. Once confirmed, a marker's core properties
 * (price, time, direction, timeframe) are immutable; only `status` can
 * transition: fresh → tested → mitigated|invalidated.
 *
 * Free-tier compliant: computed once per closed candle per symbol+timeframe
 * in the tick path, cached in memory keyed by symbol|tf|lastCandleTime.
 */

import type {
  EngineCandle,
  EngineLevel,
  EngineOutput,
  EngineSetup,
  EngineZone,
  EngineLiquidity,
  EngineStructure,
} from './ictSmc.js';
import type { LiquidityPool } from './liquidity.js';

export type MarkerKind =
  | 'swing_high'
  | 'swing_low'
  | 'bos'
  | 'choch'
  | 'cisd'
  | 'mss'
  | 'fvg'
  | 'ob'
  | 'breaker'
  | 'eqh'
  | 'eql'
  | 'liquidity_pool'
  | 'sweep'
  | 'session_level'
  | 'pd_array'
  | 'premium'
  | 'discount'
  | 'equilibrium'
  | 'liquidity_pool_1d'
  | 'liquidity_pool_4h'
  | 'liquidity_pool_1h'
  | 'internal_trigger';

export type MarkerStatus = 'fresh' | 'tested' | 'mitigated' | 'invalidated';

export type MarkerDirection = 'long' | 'short' | 'neutral';

export interface MarkerTimeRange {
  start: string; // ISO timestamp
  end: string | null; // null if still forming/relevant
}

export interface MarkerPriceRange {
  top: number;
  bottom: number;
  mid: number;
}

export interface EngineMarker {
  id: string;
  kind: MarkerKind;
  timeframe: string;
  direction: MarkerDirection;
  priceRange: MarkerPriceRange;
  timeRange: MarkerTimeRange;
  status: MarkerStatus;
  confirmedAt: string; // ISO timestamp when marker was confirmed (closed candle)
  reason: string; // human-readable, short
  htfAligned?: boolean; // for LTF setups: does it align with HTF bias?
  htfTrend?: 'bullish' | 'bearish' | 'range'; // HTF trend at confirmation
  // Liquidity pool fields (for pool markers)
  poolWeight?: number; // liquidity weight (1D=4, 4H=3, 1H=2, internal=0.5)
  poolStatus?: 'untouched' | 'swept' | 'taken'; // pool status
  poolTouches?: number; // number of touches for equal highs/lows
  poolSource?: string; // source: swing_high, equal_highs, pdh, session_high, etc.
}

/**
 * Generate a stable ID for a marker based on its properties.
 * Uses a simple hash for compactness.
 */
function generateMarkerId(
  symbol: string,
  timeframe: string,
  kind: MarkerKind,
  price: number,
  ts: string,
): string {
  const str = `${symbol}:${timeframe}:${kind}:${price.toFixed(5)}:${ts}`;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return `m_${Math.abs(hash).toString(36)}`;
}

/**
 * Determine if a price level is in premium (above equilibrium) or discount (below).
 */
function getPriceZone(
  price: number,
  equilibrium: number | null,
  dealingRange: { high: number; low: number } | null,
): 'premium' | 'discount' | 'neutral' {
  if (equilibrium === null || dealingRange === null) return 'neutral';
  if (price > equilibrium) return 'premium';
  if (price < equilibrium) return 'discount';
  return 'neutral';
}

/**
 * Extract swing high/low markers from engine output.
 * Swings are the foundation — all other markers reference them.
 */
function extractSwingMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
  equilibrium: number | null,
  dealingRange: { high: number; low: number } | null,
): EngineMarker[] {
  const markers: EngineMarker[] = [];

  const lastCandleTs = candles[candles.length - 1]?.ts.toISOString() ?? new Date().toISOString();

  // Swing highs/lows from levels
  for (const level of output.levels) {
    if (level.type === 'swing_high' || level.type === 'swing_low') {
      const isHigh = level.type === 'swing_high';
      const priceZone = getPriceZone(level.price, equilibrium, dealingRange);
      markers.push({
        id: generateMarkerId(symbol, timeframe, isHigh ? 'swing_high' : 'swing_low', level.price, lastCandleTs),
        kind: isHigh ? 'swing_high' : 'swing_low',
        timeframe,
        direction: 'neutral',
        priceRange: { top: level.price, bottom: level.price, mid: level.price },
        timeRange: { start: lastCandleTs, end: null },
        status: 'fresh',
        confirmedAt: lastCandleTs,
        reason: isHigh ? 'Fractal swing high' : 'Fractal swing low',
        htfTrend: output.htfTrend ?? 'range',
      });
    }
  }

  // Equal highs/lows (eqh/eql) from liquidity clusters
  for (const level of output.levels) {
    if (level.type === 'equal') {
      // Need to check if it's eqh or eql based on price relative to equilibrium
      const isHigh = level.price >= (equilibrium ?? level.price);
      markers.push({
        id: generateMarkerId(symbol, timeframe, isHigh ? 'eqh' : 'eql', level.price, lastCandleTs),
        kind: isHigh ? 'eqh' : 'eql',
        timeframe,
        direction: 'neutral',
        priceRange: { top: level.price, bottom: level.price, mid: level.price },
        timeRange: { start: lastCandleTs, end: null },
        status: 'fresh',
        confirmedAt: lastCandleTs,
        reason: isHigh ? 'Equal highs liquidity cluster' : 'Equal lows liquidity cluster',
        htfTrend: output.htfTrend ?? 'range',
      });
    }
  }

  return markers;
}

/**
 * Extract BOS/CHoCH structure markers.
 */
function extractStructureMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
): EngineMarker[] {
  const markers: EngineMarker[] = [];

  for (const struct of output.structure) {
    const isChoch = struct.type === 'CHoCH';
    const kind: MarkerKind = isChoch ? 'choch' : 'bos';
    const eventCandle = candles.find((candle) => candle.ts.toISOString() === struct.ts);
    const direction: MarkerDirection = eventCandle
      ? (eventCandle.close >= eventCandle.open ? 'long' : 'short')
      : (output.trend === 'bearish' ? 'short' : 'long');

    markers.push({
      id: generateMarkerId(symbol, timeframe, kind, struct.price, struct.ts),
      kind,
      timeframe,
      direction,
      priceRange: { top: struct.price, bottom: struct.price, mid: struct.price },
      timeRange: { start: struct.ts, end: null },
      status: 'fresh',
      confirmedAt: struct.ts,
      reason: isChoch
        ? `CHoCH at ${struct.price.toFixed(2)} — trend reversal`
        : `BOS at ${struct.price.toFixed(2)} — trend continuation`,
      htfTrend: output.htfTrend ?? 'range',
    });
  }

  return markers;
}

/**
 * MSS is the engine's CHoCH-with-displacement confirmation. It is kept
 * distinct from a plain CHoCH so the fractal layer can relate both events.
 */
export function extractMssMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
): EngineMarker[] {
  const markers: EngineMarker[] = [];
  for (const event of output.structure) {
    if (event.type !== 'CHoCH') continue;
    const index = candles.findIndex((candle) => candle.ts.toISOString() === event.ts);
    if (index < 20) continue;
    const candle = candles[index];
    const range = candle.high - candle.low;
    if (!(range > 0)) continue;

    const priorStart = Math.max(0, index - 14);
    const prior = candles.slice(priorStart, index);
    const atr = prior.reduce((sum, item, offset) => {
      const previousClose = candles[priorStart + offset - 1]?.close ?? item.close;
      return sum + Math.max(
        item.high - item.low,
        Math.abs(item.high - previousClose),
        Math.abs(item.low - previousClose),
      );
    }, 0) / Math.max(1, prior.length);
    const volumeWindow = candles.slice(Math.max(0, index - 20), index);
    const averageVolume = volumeWindow.reduce((sum, item) => sum + item.volume, 0) / Math.max(1, volumeWindow.length);
    const body = Math.abs(candle.close - candle.open);
    const bullish = candle.close > candle.open;
    const bodyRatio = body / range;
    const closePosition = bullish
      ? (candle.close - candle.low) / range
      : (candle.high - candle.close) / range;
    const volumeRatio = averageVolume > 0 ? candle.volume / averageVolume : 0;

    if (!(body > 1.5 * atr && bodyRatio > 0.5 && closePosition > 0.7 && volumeRatio > 1.2)) continue;

    const direction: MarkerDirection = bullish ? 'long' : 'short';
    markers.push({
      id: generateMarkerId(symbol, timeframe, 'mss', event.price, event.ts),
      kind: 'mss',
      timeframe,
      direction,
      priceRange: { top: event.price, bottom: event.price, mid: event.price },
      timeRange: { start: event.ts, end: null },
      status: 'fresh',
      confirmedAt: event.ts,
      reason: `${direction === 'long' ? 'Bullish' : 'Bearish'} MSS: CHoCH confirmed by displacement`,
      htfTrend: output.htfTrend ?? 'range',
    });
  }
  return markers;
}

/**
 * Extract FVG (Fair Value Gap) and OB (Order Block) markers.
 */
function extractZoneMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
): EngineMarker[] {
  const markers: EngineMarker[] = [];

  for (const zone of output.zones) {
    const isFVG = zone.type === 'fvg';
    const kind: MarkerKind = isFVG ? 'fvg' : 'ob';
    const direction: MarkerDirection = zone.direction;

    // Determine status
    let status: MarkerStatus = zone.mitigated ? 'mitigated' : 'fresh';
    // Check if price has tested but not mitigated (wicked into zone)
    const lastCandle = candles[candles.length - 1];
    if (!zone.mitigated && lastCandle) {
      const tested =
        (direction === 'long' && lastCandle.low <= zone.top && lastCandle.low >= zone.bottom) ||
        (direction === 'short' && lastCandle.high >= zone.bottom && lastCandle.high <= zone.top);
      if (tested) status = 'tested';
    }

    const lastCandleTs = candles[candles.length - 1]?.ts.toISOString() ?? new Date().toISOString();
    markers.push({
      id: generateMarkerId(symbol, timeframe, kind, (zone.top + zone.bottom) / 2, zone.startTs),
      kind,
      timeframe,
      direction,
      priceRange: { top: zone.top, bottom: zone.bottom, mid: (zone.top + zone.bottom) / 2 },
      timeRange: { start: zone.startTs, end: zone.mitigated ? lastCandleTs : null },
      status,
      confirmedAt: zone.startTs,
      reason: isFVG
        ? `${direction === 'long' ? 'Bullish' : 'Bearish'} FVG: ${zone.bottom.toFixed(2)}–${zone.top.toFixed(2)}`
        : `${direction === 'long' ? 'Bullish' : 'Bearish'} Order Block: ${zone.bottom.toFixed(2)}–${zone.top.toFixed(2)}`,
      htfTrend: output.htfTrend ?? 'range',
    });
  }

  return markers;
}

/**
 * Extract liquidity markers (pools, sweeps, PDH/PDL, PWH/PWL).
 */
function extractLiquidityMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
): EngineMarker[] {
  const markers: EngineMarker[] = [];
  const lastCandleTs = candles[candles.length - 1]?.ts.toISOString() ?? new Date().toISOString();

  for (const liq of output.liquidity) {
    let kind: MarkerKind;
    let reason: string;

    // Determine kind from source if available (need to access internal structure)
    // For now, use swept status and price position
    if (liq.swept) {
      kind = 'sweep';
      reason = `Liquidity sweep at ${liq.price.toFixed(2)}`;
    } else {
      kind = 'liquidity_pool';
      reason = `Unswept liquidity at ${liq.price.toFixed(2)}`;
    }

    // Determine direction from side
    const direction: MarkerDirection = 'neutral'; // liquidity is neutral

    markers.push({
      id: generateMarkerId(symbol, timeframe, kind, liq.price, lastCandleTs),
      kind,
      timeframe,
      direction,
      priceRange: { top: liq.price, bottom: liq.price, mid: liq.price },
      timeRange: { start: lastCandleTs, end: liq.swept ? lastCandleTs : null },
      status: liq.swept ? 'tested' : 'fresh',
      confirmedAt: lastCandleTs,
      reason,
      htfTrend: output.htfTrend ?? 'range',
    });
  }

  // Add PDH/PDL, PWH/PWL as session_level / pd_array markers
  for (const level of output.levels) {
    if (['pdh', 'pdl', 'pwh', 'pwl'].includes(level.type)) {
      const kind: MarkerKind = level.type.startsWith('pw') ? 'pd_array' : 'session_level';
      markers.push({
        id: generateMarkerId(symbol, timeframe, kind, level.price, lastCandleTs),
        kind,
        timeframe,
        direction: 'neutral',
        priceRange: { top: level.price, bottom: level.price, mid: level.price },
        timeRange: { start: lastCandleTs, end: null },
        status: 'fresh',
        confirmedAt: lastCandleTs,
        reason: level.type.toUpperCase().replace('_', '/'),
        htfTrend: output.htfTrend ?? 'range',
      });
    }
  }

  return markers;
}

/**
 * Extract liquidity pool markers from top-down analysis pools.
 * These are the high-weight pools from 1D, 4H, 1H timeframes.
 * 15m pools are NOT created here (they're internal triggers only).
 */
export function extractLiquidityPoolMarkers(
  symbol: string,
  pools: LiquidityPool[],
  currentPrice: number,
): EngineMarker[] {
  const markers: EngineMarker[] = [];

  for (const pool of pools) {
    // Skip 15m internal pools (weight = 0.5 or less)
    if (pool.timeframe === '15m') continue;

    // Map timeframe to marker kind
    let kind: MarkerKind;
    if (pool.timeframe === '1d') kind = 'liquidity_pool_1d';
    else if (pool.timeframe === '4h') kind = 'liquidity_pool_4h';
    else if (pool.timeframe === '1h') kind = 'liquidity_pool_1h';
    else kind = 'liquidity_pool';

    // Determine marker status from pool status
    let status: MarkerStatus;
    if (pool.status === 'untouched') status = 'fresh';
    else if (pool.status === 'swept') status = 'tested';
    else status = 'mitigated'; // taken = mitigated

    // Direction: high = short (resistance), low = long (support)
    const direction = pool.source.includes('high') ? 'short' : 'long';

    // Reason string with weight and status
    const reason = `${pool.timeframe} ${pool.source.replace('_', ' ')} pool (${pool.touches} touch${pool.touches > 1 ? 'es' : ''}), ${pool.status}, ${pool.price.toFixed(2)}`;

    markers.push({
      id: `pool_${symbol}_${pool.timeframe}_${pool.source}_${pool.price.toFixed(5)}`.replace('.', ''),
      kind,
      timeframe: pool.timeframe,
      direction,
      priceRange: { top: pool.price, bottom: pool.price, mid: pool.price },
      timeRange: { start: pool.formedAt, end: pool.takenAt ?? pool.sweptAt ?? null },
      status,
      confirmedAt: pool.formedAt,
      reason,
      htfTrend: 'range', // will be overridden by caller
      poolWeight: pool.weight,
      poolStatus: pool.status,
      poolTouches: pool.touches,
      poolSource: pool.source,
    });
  }

  return markers;
}

/**
 * Extract 15m internal trigger markers (CHoCH/BOS confirmations).
 * These are NOT liquidity pools — weight = 0.5, marked as internal.
 */
export function extractInternalTriggerMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
  currentPrice: number,
): EngineMarker[] {
  if (timeframe !== '15m') return [];

  const markers: EngineMarker[] = [];
  const lastCandleTs = candles[candles.length - 1]?.ts.toISOString() ?? new Date().toISOString();

  // CHoCH and BOS on 15m as internal triggers
  for (const struct of output.structure) {
    const isChoch = struct.type === 'CHoCH';
    const kind: MarkerKind = isChoch ? 'choch' : 'bos';
    const direction: MarkerDirection = isChoch ? 'long' : 'short';

    markers.push({
      id: generateMarkerId(symbol, timeframe, kind, struct.price, struct.ts),
      kind: 'internal_trigger',
      timeframe,
      direction,
      priceRange: { top: struct.price, bottom: struct.price, mid: struct.price },
      timeRange: { start: struct.ts, end: null },
      status: 'fresh',
      confirmedAt: struct.ts,
      reason: isChoch
        ? `15m CHoCH at ${struct.price.toFixed(2)} — entry trigger`
        : `15m BOS at ${struct.price.toFixed(2)} — continuation`,
      htfTrend: output.htfTrend ?? 'range',
      poolWeight: 0.5,
      poolStatus: 'untouched',
      poolTouches: 1,
      poolSource: isChoch ? 'choch' : 'bos',
    });
  }

  return markers;
}

/**
 * Detect CISD after a confirmed swing-liquidity sweep.
 *
 * Convention: use the open of the first candle in the final consecutive
 * same-direction delivery run into the sweep; confirm only on a later candle
 * close through that open. A fresh extreme beyond the sweep extreme cancels
 * the candidate. This is a candle-close event, distinct from MSS/CHoCH.
 */
export function extractCisdMarkers(
  symbol: string,
  timeframe: string,
  candles: EngineCandle[],
  htfTrend: 'bullish' | 'bearish' | 'range' = 'range',
): EngineMarker[] {
  const markers: EngineMarker[] = [];
  const swingSize = 3;
  if (candles.length < swingSize * 2 + 2) return markers;
  const seen = new Set<string>();

  for (let pivot = swingSize; pivot < candles.length - swingSize; pivot += 1) {
    const point = candles[pivot];
    const isSwingLow =
      candles.slice(pivot - swingSize, pivot).every((c) => point.low < c.low) &&
      candles.slice(pivot + 1, pivot + swingSize + 1).every((c) => point.low <= c.low);
    const isSwingHigh =
      candles.slice(pivot - swingSize, pivot).every((c) => point.high > c.high) &&
      candles.slice(pivot + 1, pivot + swingSize + 1).every((c) => point.high >= c.high);
    if (!isSwingLow && !isSwingHigh) continue;

    for (let sweepIndex = pivot + swingSize + 1; sweepIndex < candles.length - 1; sweepIndex += 1) {
      const sweep = candles[sweepIndex];
      const bullishSweep = isSwingLow && sweep.low < point.low && sweep.close > point.low;
      const bearishSweep = isSwingHigh && sweep.high > point.high && sweep.close < point.high;
      if (!bullishSweep && !bearishSweep) continue;

      const bearishRun = bullishSweep;
      let runEnd = sweepIndex;
      const sweepBodyMatches = bearishRun ? sweep.close < sweep.open : sweep.close > sweep.open;
      if (!sweepBodyMatches) runEnd -= 1;
      if (runEnd <= pivot) continue;

      const bodyMatches = (c: EngineCandle) => bearishRun ? c.close < c.open : c.close > c.open;
      if (!bodyMatches(candles[runEnd])) continue;
      let runStart = runEnd;
      while (runStart > pivot + 1 && bodyMatches(candles[runStart - 1])) runStart -= 1;

      const referenceOpen = candles[runStart].open;
      const sweepExtreme = bearishRun ? sweep.low : sweep.high;
      let confirmationIndex = -1;
      for (let i = sweepIndex + 1; i < candles.length; i += 1) {
        const candle = candles[i];
        if (bearishRun ? candle.low < sweepExtreme : candle.high > sweepExtreme) break;
        if (bearishRun ? candle.close > referenceOpen : candle.close < referenceOpen) {
          confirmationIndex = i;
          break;
        }
      }
      if (confirmationIndex < 0) continue;

      const direction = bullishSweep ? 'long' : 'short';
      const id = generateMarkerId(symbol, timeframe, 'cisd', referenceOpen, candles[confirmationIndex].ts.toISOString());
      if (seen.has(id)) break;
      seen.add(id);
      markers.push({
        id,
        kind: 'cisd',
        timeframe,
        direction,
        priceRange: { top: referenceOpen, bottom: referenceOpen, mid: referenceOpen },
        timeRange: { start: candles[runStart].ts.toISOString(), end: null },
        status: 'fresh',
        confirmedAt: candles[confirmationIndex].ts.toISOString(),
        reason: `${direction === 'long' ? 'Bullish' : 'Bearish'} CISD: candle closed through the delivery-run open after a liquidity sweep`,
        htfTrend,
      });
      break;
    }
  }

  return markers;
}

/**
 * Extract dealing range markers (premium/discount/equilibrium).
 */
function extractDealingRangeMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
): EngineMarker[] {
  const markers: EngineMarker[] = [];
  const lastCandleTs = candles[candles.length - 1]?.ts.toISOString() ?? new Date().toISOString();

  // Find dealing range from levels (equilibrium is explicitly added)
  const eqLevel = output.levels.find((l) => l.type === 'equilibrium');
  if (!eqLevel) return markers;

  // Compute high/low from recent swings
  const swingHighs = output.levels.filter((l) => l.type === 'swing_high' || l.type === 'resistance');
  const swingLows = output.levels.filter((l) => l.type === 'swing_low' || l.type === 'support');

  const high = swingHighs.length > 0 ? Math.max(...swingHighs.map((l) => l.price)) : eqLevel.price * 1.01;
  const low = swingLows.length > 0 ? Math.min(...swingLows.map((l) => l.price)) : eqLevel.price * 0.99;

  // Premium zone
  markers.push({
    id: generateMarkerId(symbol, timeframe, 'premium', (high + eqLevel.price) / 2, lastCandleTs),
    kind: 'premium',
    timeframe,
    direction: 'short',
    priceRange: { top: high, bottom: eqLevel.price, mid: (high + eqLevel.price) / 2 },
    timeRange: { start: lastCandleTs, end: null },
    status: 'fresh',
    confirmedAt: lastCandleTs,
    reason: `Premium zone (above equilibrium ${eqLevel.price.toFixed(2)})`,
    htfTrend: output.htfTrend ?? 'range',
  });

  // Discount zone
  markers.push({
    id: generateMarkerId(symbol, timeframe, 'discount', (eqLevel.price + low) / 2, lastCandleTs),
    kind: 'discount',
    timeframe,
    direction: 'long',
    priceRange: { top: eqLevel.price, bottom: low, mid: (eqLevel.price + low) / 2 },
    timeRange: { start: lastCandleTs, end: null },
    status: 'fresh',
    confirmedAt: lastCandleTs,
    reason: `Discount zone (below equilibrium ${eqLevel.price.toFixed(2)})`,
    htfTrend: output.htfTrend ?? 'range',
  });

  // Equilibrium
  markers.push({
    id: generateMarkerId(symbol, timeframe, 'equilibrium', eqLevel.price, lastCandleTs),
    kind: 'equilibrium',
    timeframe,
    direction: 'neutral',
    priceRange: { top: eqLevel.price, bottom: eqLevel.price, mid: eqLevel.price },
    timeRange: { start: lastCandleTs, end: null },
    status: 'fresh',
    confirmedAt: lastCandleTs,
    reason: `Equilibrium (50% of dealing range)`,
    htfTrend: output.htfTrend ?? 'range',
  });

  return markers;
}

/**
 * Extract breaker markers (broken structure that becomes support/resistance).
 */
function extractBreakerMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
): EngineMarker[] {
  const markers: EngineMarker[] = [];

  // A breaker is a previously broken swing level that price retests
  // Find BOS/CHoCH levels that have been broken and could act as breaker
  for (const struct of output.structure) {
    if (struct.type === 'BOS') {
      const lastCandle = candles[candles.length - 1];
      if (!lastCandle) continue;

      const broken =
        (struct.price < lastCandle.close && candles.some((c) => c.low <= struct.price)) ||
        (struct.price > lastCandle.close && candles.some((c) => c.high >= struct.price));

      if (broken) {
        const direction: MarkerDirection = struct.price < lastCandle.close ? 'long' : 'short';
        markers.push({
          id: generateMarkerId(symbol, timeframe, 'breaker', struct.price, struct.ts),
          kind: 'breaker',
          timeframe,
          direction,
          priceRange: { top: struct.price, bottom: struct.price, mid: struct.price },
          timeRange: { start: struct.ts, end: null },
          status: 'tested',
          confirmedAt: struct.ts,
          reason: `Breaker: broken ${direction === 'long' ? 'resistance' : 'support'} at ${struct.price.toFixed(2)}`,
          htfTrend: output.htfTrend ?? 'range',
        });
      }
    }
  }

  return markers;
}

/**
 * Compute HTF alignment for a marker.
 * A marker is HTF-aligned if its direction matches the HTF trend.
 */
function computeHtfAlignment(
  marker: EngineMarker,
  htfTrend: 'bullish' | 'bearish' | 'range',
): boolean {
  if (htfTrend === 'range') return true; // range = no bias
  if (marker.direction === 'neutral') return true; // neutral markers always aligned
  return (htfTrend === 'bullish' && marker.direction === 'long') ||
    (htfTrend === 'bearish' && marker.direction === 'short');
}

/**
 * Rank markers by relevance: nearness to current price, timeframe priority,
 * freshness, and HTF alignment.
 */
function rankMarkers(
  markers: EngineMarker[],
  currentPrice: number,
  timeframePriority: Record<string, number>,
): EngineMarker[] {
  return markers
    .filter((m) => m.status !== 'mitigated' && m.status !== 'invalidated')
    .sort((a, b) => {
      // CISD is an explicit delivery-shift event and should remain visible.
      const aDeliveryShift = a.kind === 'cisd' || a.kind === 'mss';
      const bDeliveryShift = b.kind === 'cisd' || b.kind === 'mss';
      if (aDeliveryShift && !bDeliveryShift) return -1;
      if (bDeliveryShift && !aDeliveryShift) return 1;

      // 1. HTF aligned first
      const aAligned = computeHtfAlignment(a, a.htfTrend ?? 'range');
      const bAligned = computeHtfAlignment(b, b.htfTrend ?? 'range');
      if (aAligned !== bAligned) return aAligned ? -1 : 1;

      // 2. Nearness to current price (distance as % of price)
      const aDist = Math.abs(a.priceRange.mid - currentPrice) / currentPrice;
      const bDist = Math.abs(b.priceRange.mid - currentPrice) / currentPrice;
      if (Math.abs(aDist - bDist) > 0.001) return aDist - bDist;

      // 3. Timeframe priority (lower TF = higher priority for precision)
      const aTf = timeframePriority[a.timeframe] ?? 99;
      const bTf = timeframePriority[b.timeframe] ?? 99;
      if (aTf !== bTf) return aTf - bTf;

      // 4. Freshness (fresh > tested)
      const statusOrder: Record<MarkerStatus, number> = { fresh: 0, tested: 1, mitigated: 2, invalidated: 3 };
      return (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99);
    });
}

/**
 * Main entry: extract all markers from engine output for a symbol/timeframe.
 * Returns at most 8 markers per view, ranked by relevance.
 * Optionally accepts top-down liquidity pools and HTF context for enhanced markers.
 */
export function extractMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
  maxMarkers = 8,
  options?: {
    liquidityPools?: LiquidityPool[];
    htfContexts?: Map<string, { bias: string; dealingRange: { high: number; low: number; equilibrium: number } | null }>;
  },
): EngineMarker[] {
  const currentPrice = candles[candles.length - 1]?.close ?? 0;

  // Timeframe priority: 15m > 1h > 4h > 1d (lower number = higher priority)
  const timeframePriority: Record<string, number> = { '1m': 0, '15m': 1, '1h': 2, '4h': 3, '1d': 4 };

  // Extract all marker types
  const dealingRange = output.levels.find((l) => l.type === 'equilibrium')?.price ?? null;
  const swingHighs = output.levels.filter((l) => l.type === 'swing_high' || l.type === 'resistance');
  const swingLows = output.levels.filter((l) => l.type === 'swing_low' || l.type === 'support');
  const high = swingHighs.length > 0 ? Math.max(...swingHighs.map((l) => l.price)) : null;
  const low = swingLows.length > 0 ? Math.min(...swingLows.map((l) => l.price)) : null;
  const dr = high !== null && low !== null ? { high, low } : null;

  const allMarkers: EngineMarker[] = [
    ...extractSwingMarkers(symbol, timeframe, output, candles, dealingRange, dr),
    // Skip structure markers (CHoCH/BOS) on 15m - they're extracted as internal triggers
    ...(timeframe !== '15m' ? extractStructureMarkers(symbol, timeframe, output, candles) : []),
    ...extractZoneMarkers(symbol, timeframe, output, candles),
    ...extractLiquidityMarkers(symbol, timeframe, output, candles),
    ...extractCisdMarkers(symbol, timeframe, candles, output.htfTrend ?? 'range'),
    ...extractMssMarkers(symbol, timeframe, output, candles),
    ...extractDealingRangeMarkers(symbol, timeframe, output, candles),
    ...extractBreakerMarkers(symbol, timeframe, output, candles),
  ];

  // Add liquidity pool markers from top-down analysis (if provided)
  if (options?.liquidityPools && options.liquidityPools.length > 0) {
    allMarkers.push(...extractLiquidityPoolMarkers(symbol, options.liquidityPools, currentPrice));
  }

  // Add 15m internal trigger markers (CHoCH/BOS as entry triggers)
  if (timeframe === '15m') {
    allMarkers.push(...extractInternalTriggerMarkers(symbol, timeframe, output, candles, currentPrice));
  }

  // Rank and limit
  const ranked = rankMarkers(allMarkers, currentPrice, timeframePriority);
  return ranked.slice(0, maxMarkers);
}

/**
 * Extract markers for all timeframes from a multi-TF analysis.
 * Returns a map of timeframe -> markers.
 * Enhanced version that accepts top-down liquidity result for pool markers.
 */
export function extractAllMarkers(
  symbol: string,
  outputs: Map<string, EngineOutput>,
  candlesMap: Map<string, EngineCandle[]>,
  topDownResult?: { liquidityPools: LiquidityPool[]; contexts: Map<string, any> },
  maxMarkers = 8,
): Map<string, EngineMarker[]> {
  const result = new Map<string, EngineMarker[]>();
  for (const [tf, output] of outputs) {
    const tfCandles = candlesMap.get(tf);
    if (tfCandles && tfCandles.length > 0) {
      result.set(tf, extractMarkers(symbol, tf, output, tfCandles, maxMarkers, {
        liquidityPools: topDownResult?.liquidityPools,
        htfContexts: topDownResult?.contexts,
      }));
    }
  }
  return result;
}