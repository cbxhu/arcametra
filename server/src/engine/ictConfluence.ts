import type { Direction, EngineCandle, EngineOutput } from './ictSmc.js';
import type { ChartPatternOutput, ChartPatternName } from './chartPatterns.js';

export interface FibonacciLevel {
  ratio: number;
  price: number;
  label: string;
}

export interface FibonacciAnalysis {
  direction: Direction;
  swingStart: { price: number; ts: string };
  swingEnd: { price: number; ts: string };
  levels: FibonacciLevel[];
  oteZone: { top: number; bottom: number };
  touchedRatios: number[];
  inOte: boolean;
}

export type CandlestickPattern =
  | 'hammer'
  | 'inverted_hammer'
  | 'shooting_star'
  | 'bullish_engulfing'
  | 'bearish_engulfing'
  | 'morning_star'
  | 'evening_star';

export interface CandlestickPatternDetection {
  pattern: CandlestickPattern;
  direction: Direction;
  ts: string;
}

export interface IctDirectionalConfirmation {
  direction: Direction;
  status: 'confirmed' | 'developing';
  score: number;
  liquiditySweep: boolean;
  structureShift: boolean;
  displacement: boolean;
  fibonacci: boolean;
  fvg: boolean;
  candlestickPatterns: CandlestickPattern[];
  chartPatternSupport: ChartPatternName[];
  reasons: string[];
}

export interface IctConfluenceOutput {
  fibonacci: FibonacciAnalysis | null;
  candlestickPatterns: CandlestickPatternDetection[];
  confirmations: IctDirectionalConfirmation[];
}

const FIB_RATIOS = [0.382, 0.5, 0.618, 0.705, 0.786, 1];

function body(c: EngineCandle): number {
  return Math.abs(c.close - c.open);
}

function range(c: EngineCandle): number {
  return Math.max(0, c.high - c.low);
}

function detectPivots(candles: EngineCandle[]): Array<{ index: number; price: number; kind: 'high' | 'low' }> {
  const pivots: Array<{ index: number; price: number; kind: 'high' | 'low' }> = [];
  const width = 2;
  for (let i = width; i < candles.length - width; i += 1) {
    const current = candles[i];
    const neighbors = [...candles.slice(i - width, i), ...candles.slice(i + 1, i + width + 1)];
    if (neighbors.every((c) => current.high > c.high)) pivots.push({ index: i, price: current.high, kind: 'high' });
    if (neighbors.every((c) => current.low < c.low)) pivots.push({ index: i, price: current.low, kind: 'low' });
  }
  return pivots.sort((a, b) => a.index - b.index);
}

function detectFibonacci(candles: EngineCandle[]): FibonacciAnalysis | null {
  const pivots = detectPivots(candles);
  let pair: [typeof pivots[number], typeof pivots[number]] | null = null;
  for (let i = pivots.length - 1; i > 0; i -= 1) {
    const end = pivots[i];
    const start = pivots[i - 1];
    if (start.kind !== end.kind && end.index > start.index) {
      pair = [start, end];
      break;
    }
  }
  if (!pair) return null;
  const [start, end] = pair;
  const direction: Direction = start.kind === 'low' && end.kind === 'high' ? 'long' : 'short';
  const low = Math.min(start.price, end.price);
  const high = Math.max(start.price, end.price);
  const size = high - low;
  if (!Number.isFinite(size) || size <= 0) return null;
  const levels = FIB_RATIOS.map((ratio) => ({
    ratio,
    price: Number((direction === 'long' ? high - size * ratio : low + size * ratio).toFixed(8)),
    label: ratio === 0.705 ? 'OTE reference' : `${(ratio * 100).toFixed(1)}%`,
  }));
  const oteA = direction === 'long' ? high - size * 0.62 : low + size * 0.62;
  const oteB = direction === 'long' ? high - size * 0.79 : low + size * 0.79;
  const oteZone = { top: Number(Math.max(oteA, oteB).toFixed(8)), bottom: Number(Math.min(oteA, oteB).toFixed(8)) };
  const last = candles.at(-1)!;
  const touchedRatios = levels
    .filter((level) => last.low <= level.price && last.high >= level.price)
    .map((level) => level.ratio);
  return {
    direction,
    swingStart: { price: start.price, ts: candles[start.index].ts.toISOString() },
    swingEnd: { price: end.price, ts: candles[end.index].ts.toISOString() },
    levels,
    oteZone,
    touchedRatios,
    inOte: last.low <= oteZone.top && last.high >= oteZone.bottom,
  };
}

function detectCandlestickPatterns(candles: EngineCandle[]): CandlestickPatternDetection[] {
  if (!candles.length) return [];
  const last = candles.at(-1)!;
  const previous = candles.at(-2);
  const twoBack = candles.at(-3);
  const bodySize = body(last);
  const candleRange = range(last);
  if (candleRange <= 0) return [];
  const lowerWick = Math.min(last.open, last.close) - last.low;
  const upperWick = last.high - Math.max(last.open, last.close);
  const found: CandlestickPatternDetection[] = [];
  const addPattern = (pattern: CandlestickPattern, direction: Direction) =>
    found.push({ pattern, direction, ts: last.ts.toISOString() });

  if (lowerWick >= Math.max(bodySize * 2, candleRange * 0.45) && upperWick <= candleRange * 0.25) {
    addPattern('hammer', 'long');
  }
  if (upperWick >= Math.max(bodySize * 2, candleRange * 0.45) && lowerWick <= candleRange * 0.25) {
    const context = candles.at(-4);
    const priorClose = context?.close ?? previous?.close ?? last.open;
    const isFallingContext = priorClose > last.close;
    addPattern(isFallingContext ? 'inverted_hammer' : 'shooting_star', isFallingContext ? 'long' : 'short');
  }
  if (previous) {
    if (previous.close < previous.open && last.close > last.open &&
      last.open <= previous.close && last.close >= previous.open) addPattern('bullish_engulfing', 'long');
    if (previous.close > previous.open && last.close < last.open &&
      last.open >= previous.close && last.close <= previous.open) addPattern('bearish_engulfing', 'short');
  }
  if (previous && twoBack) {
    const firstBodyMid = (twoBack.open + twoBack.close) / 2;
    const middleIsSmall = body(previous) <= range(previous) * 0.3;
    if (twoBack.close < twoBack.open && middleIsSmall && last.close > last.open && last.close > firstBodyMid) {
      addPattern('morning_star', 'long');
    }
    if (twoBack.close > twoBack.open && middleIsSmall && last.close < last.open && last.close < firstBodyMid) {
      addPattern('evening_star', 'short');
    }
  }
  return found;
}

function detectRecentSweepIndex(candles: EngineCandle[], output: EngineOutput, direction: Direction): number | null {
  const start = Math.max(0, candles.length - 3);
  for (let index = candles.length - 1; index >= start; index -= 1) {
    const candle = candles[index];
    const found = output.liquidity.some((pool) => {
      if (pool.side && pool.side !== (direction === 'long' ? 'low' : 'high')) return false;
      return direction === 'long'
        ? candle.low < pool.price && candle.close > pool.price
        : candle.high > pool.price && candle.close < pool.price;
    });
    if (found) return index;
  }
  return null;
}

function findRecentMssIndex(candles: EngineCandle[], output: EngineOutput, direction: Direction): number | null {
  const firstRecent = Math.max(0, candles.length - 13);
  for (let i = output.structure.length - 1; i >= 0; i -= 1) {
    const event = output.structure[i];
    if (event.type !== 'CHoCH' || event.direction !== direction) continue;
    const index = candles.findIndex((candle) => candle.ts.toISOString() === event.ts);
    if (index >= firstRecent) return index;
  }
  return null;
}

function confirmsDisplacement(candles: EngineCandle[], index: number, direction: Direction): boolean {
  const current = candles[index];
  if (!current) return false;
  const range = current.high - current.low;
  const body = Math.abs(current.close - current.open);
  if (!(range > 0) || body / range < 0.6) return false;
  const priorRanges = candles.slice(Math.max(0, index - 10), index)
    .map((candle) => candle.high - candle.low)
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (priorRanges.length < 3 || range < priorRanges[Math.floor(priorRanges.length / 2)] * 1.1) return false;
  const closeLocation = (current.close - current.low) / range;
  return direction === 'long'
    ? current.close > current.open && closeLocation >= 0.7
    : current.close < current.open && closeLocation <= 0.3;
}

function detectFvgConfirmation(candles: EngineCandle[], output: EngineOutput, direction: Direction): boolean {
  const last = candles.at(-1);
  if (!last) return false;
  return output.zones.some((zone) => {
    if (zone.type !== 'fvg' || zone.direction !== direction || zone.mitigated) return false;
    const touched = last.low <= zone.top && last.high >= zone.bottom;
    const midpoint = (zone.top + zone.bottom) / 2;
    return touched && (direction === 'long' ? last.close > midpoint && last.close > last.open : last.close < midpoint && last.close < last.open);
  });
}

export function detectIctConfluence(candlesInput: EngineCandle[], output: EngineOutput, chartPatterns?: ChartPatternOutput): IctConfluenceOutput {
  const candles = [...candlesInput].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  const fibonacci = detectFibonacci(candles);
  const candlestickPatterns = detectCandlestickPatterns(candles);
  const confirmations: IctDirectionalConfirmation[] = (['long', 'short'] as const).map((direction) => {
    const fibAligned = fibonacci?.direction === direction && fibonacci.inOte;
    const sweepIndex = detectRecentSweepIndex(candles, output, direction);
    const mssIndex = findRecentMssIndex(candles, output, direction);
    const liquiditySweep = sweepIndex !== null;
    // Require the MSS to occur on a later closed candle than the sweep. OHLC
    // cannot establish the event order when both occur inside one candle.
    const structureShift = sweepIndex !== null && mssIndex !== null && mssIndex > sweepIndex;
    const displacement = structureShift && confirmsDisplacement(candles, mssIndex!, direction);
    const fvg = detectFvgConfirmation(candles, output, direction);
    const patterns = candlestickPatterns.filter((item) => item.direction === direction).map((item) => item.pattern);
    const chartPatternSupport = (chartPatterns?.patterns ?? []).filter((item) => item.direction === direction && item.score >= 60).map((item) => item.pattern);
    const reasons: string[] = [];
    if (liquiditySweep) reasons.push('Recent same-direction liquidity sweep and reclaim detected.');
    if (structureShift) reasons.push('A later same-direction CHoCH/MSS followed the liquidity sweep.');
    if (displacement) reasons.push('The MSS candle meets the measurable displacement threshold.');
    if (fibAligned) reasons.push('Price is interacting with the selected impulse OTE retracement zone (62%-79%).');
    if (fvg) reasons.push('Price revisited a same-direction FVG and closed back through its midpoint.');
    if (patterns.length) reasons.push(`Closed-candle pattern detected: ${patterns.join(', ')}.`);
    if (chartPatternSupport.length) reasons.push(`Supporting chart formations: ${chartPatternSupport.join(', ')}. These add context only and cannot independently confirm an entry.`);
    const score = Math.min(100,
      (liquiditySweep ? 25 : 0) + (structureShift ? 15 : 0) + (displacement ? 15 : 0) +
      (fibAligned ? 20 : 0) + (fvg ? 20 : 0) + (patterns.length ? 10 : 0) + (chartPatternSupport.length ? 5 : 0));
    const status = liquiditySweep && structureShift && displacement && (fibAligned || fvg)
      ? 'confirmed' : 'developing';
    return { direction, status, score, liquiditySweep, structureShift, displacement, fibonacci: !!fibAligned, fvg, candlestickPatterns: patterns, chartPatternSupport, reasons };
  });
  return { fibonacci, candlestickPatterns, confirmations };
}
