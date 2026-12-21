import type { IctV2Candle, IctV2Direction, IctV2Fvg, IctV2Swing } from './types.js';

export type LiquidityInteraction = 'untouched' | 'sweep_rejection' | 'accepted_break';

export function classifyLiquidityInteraction(
  side: 'high' | 'low',
  level: number,
  candle: IctV2Candle,
  buffer = 0,
): LiquidityInteraction {
  if (side === 'high') {
    if (candle.high > level + buffer && candle.close < level) return 'sweep_rejection';
    if (candle.close > level + buffer) return 'accepted_break';
    return 'untouched';
  }
  if (candle.low < level - buffer && candle.close > level) return 'sweep_rejection';
  if (candle.close < level - buffer) return 'accepted_break';
  return 'untouched';
}

export interface IctV2Cisd {
  direction: IctV2Direction;
  runStartIndex: number;
  runEndIndex: number;
  referenceOpen: number;
  confirmedIndex: number;
  confirmedAt: string;
}

/**
 * CISD is a close through the open of the most recent opposing candle run.
 * It is deliberately separate from swing-based MSS and does not imply MSS.
 */
export function detectCisd(
  candles: IctV2Candle[],
  index: number,
  direction: IctV2Direction,
  afterIndex = 0,
): IctV2Cisd | null {
  if (index <= afterIndex) return null;
  const opposing = direction === 'long'
    ? (candle: IctV2Candle) => candle.close < candle.open
    : (candle: IctV2Candle) => candle.close > candle.open;
  let runEnd = index - 1;
  if (!opposing(candles[runEnd])) return null;
  let runStart = runEnd;
  while (runStart - 1 >= afterIndex && opposing(candles[runStart - 1])) runStart -= 1;
  const referenceOpen = candles[runStart].open;
  const previousClose = candles[index - 1].close;
  const currentClose = candles[index].close;
  const crossed = direction === 'long'
    ? previousClose <= referenceOpen && currentClose > referenceOpen
    : previousClose >= referenceOpen && currentClose < referenceOpen;
  if (!crossed) return null;
  return {
    direction,
    runStartIndex: runStart,
    runEndIndex: runEnd,
    referenceOpen,
    confirmedIndex: index,
    confirmedAt: candles[index].ts.toISOString(),
  };
}

export interface IctV2OrderBlock {
  direction: IctV2Direction;
  index: number;
  top: number;
  bottom: number;
  meanThreshold: number;
  formedAt: string;
}

/** Body-based OB convention: final opposing candle before the qualifying break. */
export function detectOrderBlock(
  candles: IctV2Candle[],
  structureBreakIndex: number,
  direction: IctV2Direction,
  lookback = 12,
): IctV2OrderBlock | null {
  const start = Math.max(0, structureBreakIndex - Math.max(1, lookback));
  for (let i = structureBreakIndex - 1; i >= start; i -= 1) {
    const candle = candles[i];
    const opposing = direction === 'long'
      ? candle.close < candle.open
      : candle.close > candle.open;
    if (!opposing) continue;
    const bottom = Math.min(candle.open, candle.close);
    const top = Math.max(candle.open, candle.close);
    return {
      direction,
      index: i,
      top,
      bottom,
      meanThreshold: (top + bottom) / 2,
      formedAt: candle.ts.toISOString(),
    };
  }
  return null;
}

export interface IctV2DealingRange {
  high: number;
  low: number;
  equilibrium: number;
}

export function computeDealingRange(
  swings: IctV2Swing[],
  knownAtIndex: number,
): IctV2DealingRange | null {
  const high = [...swings].filter((s) => s.kind === 'high' && s.confirmedIndex <= knownAtIndex)
    .sort((a, b) => b.confirmedIndex - a.confirmedIndex)[0];
  const low = [...swings].filter((s) => s.kind === 'low' && s.confirmedIndex <= knownAtIndex)
    .sort((a, b) => b.confirmedIndex - a.confirmedIndex)[0];
  if (!high || !low || high.price <= low.price) return null;
  return { high: high.price, low: low.price, equilibrium: (high.price + low.price) / 2 };
}

export function classifyPremiumDiscount(price: number, range: IctV2DealingRange): 'premium' | 'discount' | 'equilibrium' {
  return price > range.equilibrium ? 'premium' : price < range.equilibrium ? 'discount' : 'equilibrium';
}

export interface IctV2OteZone {
  top: number;
  bottom: number;
  midpoint: number;
}

/** 62%-79% retracement of a confirmed impulse, not a standalone entry. */
export function calculateOteZone(direction: IctV2Direction, impulseLow: number, impulseHigh: number): IctV2OteZone | null {
  if (!(impulseHigh > impulseLow)) return null;
  const range = impulseHigh - impulseLow;
  const first = direction === 'long' ? impulseHigh - range * 0.62 : impulseLow + range * 0.62;
  const second = direction === 'long' ? impulseHigh - range * 0.79 : impulseLow + range * 0.79;
  const top = Math.max(first, second);
  const bottom = Math.min(first, second);
  return { top, bottom, midpoint: (top + bottom) / 2 };
}

export function computeBpr(first: IctV2Fvg, second: IctV2Fvg): { top: number; bottom: number } | null {
  if (first.direction === second.direction) return null;
  const top = Math.min(first.top, second.top);
  const bottom = Math.max(first.bottom, second.bottom);
  return top > bottom ? { top, bottom } : null;
}

export interface IctV2IfvgRetest {
  direction: IctV2Direction;
  top: number;
  bottom: number;
  invalidationIndex: number;
  retestIndex: number;
}

/** Requires a completed close through the far FVG boundary, then a later retest/rejection. */
export function detectIfvgRetest(
  fvg: IctV2Fvg,
  candles: IctV2Candle[],
  invalidationIndex: number,
  retestIndex: number,
): IctV2IfvgRetest | null {
  if (invalidationIndex <= fvg.formedIndex || retestIndex <= invalidationIndex) return null;
  const invalidation = candles[invalidationIndex];
  const retest = candles[retestIndex];
  if (!invalidation || !retest) return null;
  const flippedDirection: IctV2Direction = fvg.direction === 'long' ? 'short' : 'long';
  const closedThrough = flippedDirection === 'short'
    ? invalidation.close < fvg.bottom
    : invalidation.close > fvg.top;
  if (!closedThrough) return null;
  const touched = retest.low <= fvg.top && retest.high >= fvg.bottom;
  const rejected = flippedDirection === 'short' ? retest.close < fvg.bottom : retest.close > fvg.top;
  if (!touched || !rejected) return null;
  return {
    direction: flippedDirection,
    top: fvg.top,
    bottom: fvg.bottom,
    invalidationIndex,
    retestIndex,
  };
}

export interface IctV2TurtleSoup {
  direction: IctV2Direction;
  level: number;
  raidIndex: number;
  returnIndex: number;
  extreme: number;
}

/** Failed breakout of a previously confirmed swing; separate from MSS/CISD. */
export function detectTurtleSoup(
  candles: IctV2Candle[],
  swing: IctV2Swing,
  returnIndex: number,
  maxReturnBars = 3,
): IctV2TurtleSoup | null {
  if (returnIndex <= swing.confirmedIndex) return null;
  const start = Math.max(swing.confirmedIndex + 1, returnIndex - maxReturnBars);
  for (let i = start; i < returnIndex; i += 1) {
    const raid = candles[i];
    const returned = candles[returnIndex];
    if (swing.kind === 'high' && raid.high > swing.price && returned.close < swing.price) {
      return { direction: 'short', level: swing.price, raidIndex: i, returnIndex, extreme: Math.max(...candles.slice(i, returnIndex + 1).map((c) => c.high)) };
    }
    if (swing.kind === 'low' && raid.low < swing.price && returned.close > swing.price) {
      return { direction: 'long', level: swing.price, raidIndex: i, returnIndex, extreme: Math.min(...candles.slice(i, returnIndex + 1).map((c) => c.low)) };
    }
  }
  return null;
}

export function isWithinSilverBulletWindow(timestamp: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(timestamp);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const minutes = Number(values.hour) * 60 + Number(values.minute);
  return [[3 * 60, 4 * 60], [10 * 60, 11 * 60], [14 * 60, 15 * 60]]
    .some(([start, end]) => minutes >= start && minutes < end);
}
