export interface EngineCandle {
  ts: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type StructureType = 'BOS' | 'CHoCH';
export type Direction = 'long' | 'short';

export interface EngineLevel {
  type: string;
  price: number;
}

export interface EngineZone {
  type: 'fvg' | 'ob';
  top: number;
  bottom: number;
  direction: Direction;
  mitigated: boolean;
  startTs: string;
}

export interface EngineLiquidity {
  price: number;
  swept: boolean;
  side?: 'high' | 'low';
  /** Origin of the pool, retained so higher-timeframe objectives can outrank minor swings. */
  source?: 'equal' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'swing';
  timeframe?: string;
}

export interface EngineStructure {
  type: StructureType;
  price: number;
  ts: string;
  /** Direction of the break; additive for clients that need directional MSS. */
  direction?: Direction;
}

export interface EngineSetup {
  direction: Direction;
  entry: number;
  /** Original POI bounds let live monitoring distinguish a valid retracement from a missed zone. */
  entryZone?: { top: number; bottom: number };
  /** Timestamp of the CHoCH that created this setup, used for timeframe-native expiry. */
  formedAt?: string;
  stop: number;
  targets: number[];
  /** Distance from entry to the primary liquidity target, normalized for cross-asset review. */
  targetMetrics?: {
    absolute: number;
    percent: number;
    atrMultiple: number | null;
  };
  rr: number;
  /** Confidence score 0-100. Reduced for setups near high-impact news. */
  confidence: number;
  /** True if this setup qualified under post-news rules (sweep + CHoCH after release candle). */
  postNews: boolean;
}

export interface EngineNews {
  state: 'none' | 'upcoming' | 'active' | 'settling' | 'cleared' | 'unknown';
  eventTitle: string | null;
  eventTimeUtc: string | null;
  minutesUntil: number | null;
  blocked: boolean;
}

export interface EngineVolumeAnalysis {
  latestVolume: number;
  averageVolume: number;
  relativeVolume: number | null;
  classification: 'high' | 'normal' | 'low' | 'unavailable';
  candleDirection: 'bullish' | 'bearish' | 'neutral';
  confirmsDisplacement: boolean;
}

export interface EngineMarketQuote {
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  spreadAtrRatio: number | null;
  timestamp: string;
  ageMs: number;
  status: 'normal' | 'wide' | 'stale' | 'closed' | 'unavailable';
}

export interface EngineOutput {
  volumeAnalysis?: EngineVolumeAnalysis;
  marketQuote?: EngineMarketQuote;
  symbol: string;
  timeframe: string;
  trend: 'bullish' | 'bearish' | 'range';
  levels: EngineLevel[];
  zones: EngineZone[];
  liquidity: EngineLiquidity[];
  structure: EngineStructure[];
  setups: EngineSetup[];
  /** Independent ICT/SMC model candidates for the selected timeframe. */
  entryModelCandidates?: EntryModelCandidate[];
  /** Fibonacci, candlestick, liquidity, structure and FVG confluence evidence. */
  confluence?: IctConfluenceOutput;
  /** Harmonic, classical, Elliott and time-cycle pattern evidence from this timeframe. */
  chartPatterns?: ChartPatternOutput;
  news: EngineNews;
}

interface Swing {
  /** Actual pivot candle index. */
  index: number;
  /** First candle index at which the pivot is knowable (right-side confirmation complete). */
  confirmedIndex: number;
  price: number;
  kind: 'high' | 'low';
}

interface InternalStructure extends EngineStructure {
  eventIndex: number;
  direction: Direction;
  originSwingPrice: number;
}

interface InternalZone extends EngineZone {
  formedIndex: number;
}

interface InternalLiquidity extends EngineLiquidity {
  side: 'high' | 'low';
  formedIndex: number;
  sweptIndex: number | null;
  source: 'equal' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'swing';
}

import { newsState, type NewsEventLike, type NewsState } from './news.js';
import { scanEntryModels, type EntryModelCandidate } from './entryModelScanner.js';
import { detectIctConfluence, type IctConfluenceOutput } from './ictConfluence.js';
import { detectChartPatterns, type ChartPatternOutput } from './chartPatterns.js';

function roundPrice(value: number): number {
  return Number(value.toFixed(8));
}

/**
 * Summarize relative tick volume on the selected timeframe.
 * Uses only completed candles supplied to the engine; no future data.
 */
export function analyzeVolume(candles: EngineCandle[]): EngineVolumeAnalysis {
  // Only the latest valid volume and its 20 predecessors are used.
  // Scan backwards rather than filtering the entire replay history per bar.
  const recentValid: EngineCandle[] = [];
  for (let i = candles.length - 1; i >= 0 && recentValid.length < 21; i -= 1) {
    const item = candles[i];
    if (Number.isFinite(item.volume) && item.volume >= 0) recentValid.push(item);
  }
  const latest = recentValid[0];
  const previous = recentValid.slice(1);
  const averageVolume = previous.length
    ? previous.reduce((sum, c) => sum + c.volume, 0) / previous.length
    : 0;
  const latestVolume = latest?.volume ?? 0;
  const relativeVolume = previous.length >= 5 && averageVolume > 0
    ? latestVolume / averageVolume
    : null;
  const candleDirection = !latest || latest.close === latest.open
    ? 'neutral'
    : latest.close > latest.open ? 'bullish' : 'bearish';
  const atr = averageTrueRange(candles, 14);
  const range = latest ? latest.high - latest.low : 0;
  const body = latest ? Math.abs(latest.close - latest.open) : 0;
  const confirmsDisplacement = relativeVolume !== null &&
    relativeVolume >= 1.2 && atr > 0 &&
    range >= atr * 1.1 && range > 0 && body / range >= 0.6;
  const classification = relativeVolume === null ? 'unavailable'
    : relativeVolume >= 1.5 ? 'high'
    : relativeVolume <= 0.7 ? 'low' : 'normal';
  return {
    latestVolume,
    averageVolume: Number(averageVolume.toFixed(4)),
    relativeVolume: relativeVolume === null ? null : Number(relativeVolume.toFixed(3)),
    classification,
    candleDirection,
    confirmsDisplacement,
  };
}


/** Require a measurable impulse candle for a structural shift; thresholds are
 * deterministic heuristics, not claims about institutional order flow. */
function isDisplacementCandle(candles: EngineCandle[], index: number, direction: Direction): boolean {
  const candle = candles[index];
  if (!candle) return false;
  const range = candle.high - candle.low;
  const body = Math.abs(candle.close - candle.open);
  if (!(range > 0) || body / range < 0.6) return false;
  const priorRanges = candles.slice(Math.max(0, index - 10), index)
    .map((item) => item.high - item.low)
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => a - b);
  if (priorRanges.length < 3) return false;
  const median = priorRanges[Math.floor(priorRanges.length / 2)];
  if (range < median * 1.1) return false;
  const closeLocation = (candle.close - candle.low) / range;
  return direction === 'long'
    ? candle.close > candle.open && closeLocation >= 0.7
    : candle.close < candle.open && closeLocation <= 0.3;
}

function averageTrueRangeAt(candles: EngineCandle[], endIndex: number, period = 14): number {
  if (endIndex < 1 || period <= 0) return 0;
  const firstIndex = Math.max(1, endIndex - Math.floor(period) + 1);
  let total = 0;
  let count = 0;
  for (let i = firstIndex; i <= endIndex; i += 1) {
    const candle = candles[i];
    const previousClose = candles[i - 1].close;
    total += Math.max(candle.high - candle.low,
      Math.abs(candle.high - previousClose), Math.abs(candle.low - previousClose));
    count += 1;
  }
  return count ? total / count : 0;
}

export function averageTrueRange(candles: EngineCandle[], period = 14): number {
  if (candles.length < 2 || period <= 0) return 0;
  // ATR is a trailing window; calculating every historical true range before
  // slicing the last N values made every replay candle pay O(history) cost.
  const firstIndex = Math.max(1, candles.length - Math.floor(period));
  let total = 0;
  let count = 0;
  for (let i = firstIndex; i < candles.length; i += 1) {
    const candle = candles[i];
    const previousClose = candles[i - 1].close;
    total += Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
    count += 1;
  }
  return count ? total / count : 0;
}

function getTolerance(candles: EngineCandle[]): number {
  const atr = averageTrueRange(candles);
  const lastClose = Math.abs(candles.at(-1)?.close ?? 1);
  return Math.max(atr * 0.25, lastClose * 0.0005);
}

/**
 * Detects fractal swing highs and lows with `n` bars on each side.
 */
function detectSwings(candles: EngineCandle[], n: number): Swing[] {
  if (n < 1 || candles.length < n * 2 + 1) return [];
  const found: Swing[] = [];
  for (let i = n; i < candles.length - n; i += 1) {
    const current = candles[i];
    const left = candles.slice(i - n, i);
    const right = candles.slice(i + 1, i + n + 1);
    if (left.every((c) => current.high > c.high) && right.every((c) => current.high >= c.high)) {
      found.push({ index: i, confirmedIndex: i + n, price: current.high, kind: 'high' });
    }
    if (left.every((c) => current.low < c.low) && right.every((c) => current.low <= c.low)) {
      found.push({ index: i, confirmedIndex: i + n, price: current.low, kind: 'low' });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

/**
 * Tracks BOS (break in trend direction) and CHoCH (break against trend).
 */
function findStructure(
  candles: EngineCandle[],
  points: Swing[],
): { events: InternalStructure[]; trend: EngineOutput['trend'] } {
  const events: InternalStructure[] = [];
  let lastHigh: Swing | undefined;
  let lastLow: Swing | undefined;
  let trend: EngineOutput['trend'] = 'range';

  const swingsByIndex = new Map<number, Swing[]>();
  for (const point of points) {
    const list = swingsByIndex.get(point.confirmedIndex) ?? [];
    list.push(point);
    swingsByIndex.set(point.confirmedIndex, list);
  }

  let recentHigh: Swing | undefined;
  let recentLow: Swing | undefined;

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];
    const confirmedNow = swingsByIndex.get(i) ?? [];
    // The original origin-swing lookup includes swings confirmed on this
    // candle, while break levels are updated only after evaluating the close.
    for (const point of confirmedNow) {
      if (point.kind === 'high') recentHigh = point;
      else recentLow = point;
    }

    if (lastHigh && candle.close > lastHigh.price && i > lastHigh.index) {
      const type: StructureType = trend === 'bearish' ? 'CHoCH' : 'BOS';
      const originLow =
        recentLow?.price ??
        Math.min(...candles.slice(lastHigh.index, i + 1).map((c) => c.low));

      events.push({
        type,
        price: roundPrice(lastHigh.price),
        ts: candle.ts.toISOString(),
        eventIndex: i,
        direction: 'long',
        originSwingPrice: originLow,
      });
      trend = 'bullish';
      lastHigh = undefined;
    } else if (lastLow && candle.close < lastLow.price && i > lastLow.index) {
      const type: StructureType = trend === 'bullish' ? 'CHoCH' : 'BOS';
      const originHigh =
        recentHigh?.price ??
        Math.max(...candles.slice(lastLow.index, i + 1).map((c) => c.high));

      events.push({
        type,
        price: roundPrice(lastLow.price),
        ts: candle.ts.toISOString(),
        eventIndex: i,
        direction: 'short',
        originSwingPrice: originHigh,
      });
      trend = 'bearish';
      lastLow = undefined;
    }

    for (const point of confirmedNow) {
      if (point.kind === 'high') lastHigh = point;
      else lastLow = point;
    }
  }

  return { events, trend };
}

/**
 * Stateful, causal swing/structure tracker for walk-forward replay.
 * Each candle confirms at most one pivot per side and advances structure once;
 * it never rescans the full prefix for swing detection.
 */
export interface IncrementalIctReplayContext {
  swings: Swing[];
  structure: InternalStructure[];
  latestChochLong?: InternalStructure;
  latestChochShort?: InternalStructure;
  highSwings: Swing[];
  lowSwings: Swing[];
  zones: InternalZone[];
  liquidity: InternalLiquidity[];
  dealingRange: { high: number; low: number; equilibrium: number } | null;
  trustedChronologicalInput?: boolean;
  skipAuxiliary?: boolean;
  skipSetups?: boolean;
  includeLiquidityOutput?: boolean;
  currentIndex: number;
  tolerance: number;
  trend: EngineOutput['trend'];
}

interface IncrementalPeriodState {
  key: string;
  startIndex: number;
  high: number;
  low: number;
  previous: { high: number; low: number; startIndex: number } | null;
}

function advancePeriodState(
  state: IncrementalPeriodState | null,
  candle: EngineCandle,
  index: number,
  keyFor: (ts: Date) => string,
): IncrementalPeriodState {
  const key = keyFor(candle.ts);
  if (!state) {
    return { key, startIndex: index, high: candle.high, low: candle.low, previous: null };
  }
  if (state.key !== key) {
    return {
      key, startIndex: index, high: candle.high, low: candle.low,
      previous: { high: state.high, low: state.low, startIndex: state.startIndex },
    };
  }
  state.high = Math.max(state.high, candle.high);
  state.low = Math.min(state.low, candle.low);
  return state;
}

export class IncrementalIctReplayState {
  private readonly candles: EngineCandle[] = [];
  private readonly swings: Swing[] = [];
  private readonly highSwings: Swing[] = [];
  private readonly lowSwings: Swing[] = [];
  private readonly events: InternalStructure[] = [];
  private latestChochLong: InternalStructure | undefined;
  private latestChochShort: InternalStructure | undefined;
  private readonly zones: InternalZone[] = [];
  private readonly seenObKeys = new Set<string>();
  private readonly sweepState = new Map<string, InternalLiquidity>();
  private dayState: IncrementalPeriodState | null = null;
  private weekState: IncrementalPeriodState | null = null;
  private globalHigh = Number.NEGATIVE_INFINITY;
  private globalLow = Number.POSITIVE_INFINITY;
  private highSinceRecentHigh = Number.NEGATIVE_INFINITY;
  private lowSinceRecentLow = Number.POSITIVE_INFINITY;
  private lastHigh: Swing | undefined;
  private lastLow: Swing | undefined;
  private recentHigh: Swing | undefined;
  private recentLow: Swing | undefined;
  private trend: EngineOutput['trend'] = 'range';

  constructor(private readonly swingSize = 3) {
    if (!Number.isInteger(swingSize) || swingSize < 1) {
      throw new Error('swingSize must be a positive integer');
    }
  }

  update(candle: EngineCandle): IncrementalIctReplayContext {
    const i = this.candles.length;
    this.candles.push(candle);
    this.globalHigh = Math.max(this.globalHigh, candle.high);
    this.globalLow = Math.min(this.globalLow, candle.low);
    if (this.recentHigh) this.highSinceRecentHigh = Math.max(this.highSinceRecentHigh, candle.high);
    if (this.recentLow) this.lowSinceRecentLow = Math.min(this.lowSinceRecentLow, candle.low);
    this.dayState = advancePeriodState(this.dayState, candle, i, (ts) => ts.toISOString().slice(0, 10));
    this.weekState = advancePeriodState(this.weekState, candle, i, getIsoWeekKey);
    const confirmed: Swing[] = [];
    const pivotIndex = i - this.swingSize;
    if (pivotIndex >= this.swingSize) {
      const pivot = this.candles[pivotIndex];
      const left = this.candles.slice(pivotIndex - this.swingSize, pivotIndex);
      const right = this.candles.slice(pivotIndex + 1, i + 1);
      if (left.every((item) => pivot.high > item.high) &&
          right.every((item) => pivot.high >= item.high)) {
        confirmed.push({ index: pivotIndex, confirmedIndex: i, price: pivot.high, kind: 'high' });
      }
      if (left.every((item) => pivot.low < item.low) &&
          right.every((item) => pivot.low <= item.low)) {
        confirmed.push({ index: pivotIndex, confirmedIndex: i, price: pivot.low, kind: 'low' });
      }
    }
    this.swings.push(...confirmed);
    for (const point of confirmed) {
      if (point.kind === 'high') this.highSwings.push(point);
      else this.lowSwings.push(point);
    }

    // Match findStructure's ordering: newly confirmed origin swings are
    // visible to the break on this candle; break levels update afterwards.
    for (const point of confirmed) {
      if (point.kind === 'high') {
        this.recentHigh = point;
        this.highSinceRecentHigh = Math.max(...this.candles.slice(point.index, i + 1).map((item) => item.high));
      } else {
        this.recentLow = point;
        this.lowSinceRecentLow = Math.min(...this.candles.slice(point.index, i + 1).map((item) => item.low));
      }
    }

    const highBroken = this.lastHigh &&
      candle.close > this.lastHigh.price && i > this.lastHigh.index;
    const lowBroken = this.lastLow &&
      candle.close < this.lastLow.price && i > this.lastLow.index;
    if (highBroken && this.lastHigh) {
      const originLow = this.recentLow?.price ??
        Math.min(...this.candles.slice(this.lastHigh.index, i + 1).map((item) => item.low));
      const event: InternalStructure = {
        type: this.trend === 'bearish' ? 'CHoCH' : 'BOS',
        price: roundPrice(this.lastHigh.price),
        ts: candle.ts.toISOString(),
        eventIndex: i,
        direction: 'long',
        originSwingPrice: originLow,
      };
      this.events.push(event);
      if (event.type === 'CHoCH') this.latestChochLong = event;
      this.trend = 'bullish';
      this.lastHigh = undefined;
    } else if (lowBroken && this.lastLow) {
      const originHigh = this.recentHigh?.price ??
        Math.max(...this.candles.slice(this.lastLow.index, i + 1).map((item) => item.high));
      const event: InternalStructure = {
        type: this.trend === 'bullish' ? 'CHoCH' : 'BOS',
        price: roundPrice(this.lastLow.price),
        ts: candle.ts.toISOString(),
        eventIndex: i,
        direction: 'short',
        originSwingPrice: originHigh,
      };
      this.events.push(event);
      if (event.type === 'CHoCH') this.latestChochShort = event;
      this.trend = 'bearish';
      this.lastLow = undefined;
    }
    for (const point of confirmed) {
      if (point.kind === 'high') this.lastHigh = point;
      else this.lastLow = point;
    }

    // Existing zones can only become mitigated on a candle after formation.
    for (const zone of this.zones) {
      if (zone.mitigated) continue;
      if ((zone.direction === 'long' && candle.low <= zone.bottom) ||
          (zone.direction === 'short' && candle.high >= zone.top)) {
        zone.mitigated = true;
      }
    }

    // FVGs become knowable on their third candle.
    if (i >= 2) {
      const first = this.candles[i - 2];
      if (first.high < candle.low) {
        this.zones.push({
          type: 'fvg', top: roundPrice(candle.low), bottom: roundPrice(first.high),
          direction: 'long', mitigated: false, startTs: first.ts.toISOString(), formedIndex: i,
        });
      } else if (first.low > candle.high) {
        this.zones.push({
          type: 'fvg', top: roundPrice(first.low), bottom: roundPrice(candle.high),
          direction: 'short', mitigated: false, startTs: first.ts.toISOString(), formedIndex: i,
        });
      }
    }

    // Match findZones' first opposite candle search for each new BOS/CHoCH.
    const latestEvent = this.events.at(-1);
    if (latestEvent?.eventIndex === i) {
      for (let j = i - 1; j >= Math.max(0, i - 12); j -= 1) {
        const candidate = this.candles[j];
        const opposite = latestEvent.direction === 'long'
          ? candidate.close < candidate.open
          : candidate.close > candidate.open;
        if (!opposite) continue;
        const startTs = candidate.ts.toISOString();
        const key = `${latestEvent.direction}:${startTs}`;
        if (!this.seenObKeys.has(key)) {
          this.seenObKeys.add(key);
          this.zones.push({
            type: 'ob',
            top: roundPrice(Math.max(candidate.open, candidate.close)),
            bottom: roundPrice(Math.min(candidate.open, candidate.close)),
            direction: latestEvent.direction,
            mitigated: false,
            startTs,
            formedIndex: i,
          });
        }
        break;
      }
    }
    this.zones.sort((a, b) => a.formedIndex - b.formedIndex);
    if (this.zones.length > 24) this.zones.splice(0, this.zones.length - 24);
    const atr = averageTrueRange(this.candles, 14);
    const tolerance = Math.max(atr * 0.25, Math.abs(candle.close || 1) * 0.0005);
    const previousDay = this.dayState?.previous
      ? { prevHigh: roundPrice(this.dayState.previous.high), prevLow: roundPrice(this.dayState.previous.low), currentStartIndex: this.dayState.startIndex }
      : null;
    const previousWeek = this.weekState?.previous
      ? { prevHigh: roundPrice(this.weekState.previous.high), prevLow: roundPrice(this.weekState.previous.low), currentStartIndex: this.weekState.startIndex }
      : null;
    const liquidity = findLiquidity(this.candles, this.swings, tolerance, {
      previousDay, previousWeek, sweepState: this.sweepState, currentIndex: i, currentCandle: candle,
    });
    const high = this.recentHigh
      ? Math.max(this.recentHigh.price, this.highSinceRecentHigh)
      : this.globalHigh;
    const low = this.recentLow
      ? Math.min(this.recentLow.price, this.lowSinceRecentLow)
      : this.globalLow;
    const dealingRange = high > low
      ? { high: roundPrice(high), low: roundPrice(low), equilibrium: roundPrice((high + low) / 2) }
      : { high: roundPrice(this.globalHigh), low: roundPrice(this.globalLow), equilibrium: roundPrice((this.globalHigh + this.globalLow) / 2) };
    return this.snapshot(liquidity, dealingRange);
  }

  snapshot(
    liquidity: InternalLiquidity[] = [],
    dealingRange: { high: number; low: number; equilibrium: number } | null = null,
  ): IncrementalIctReplayContext {
    return {
      swings: this.swings, structure: this.events,
      latestChochLong: this.latestChochLong, latestChochShort: this.latestChochShort,
      highSwings: this.highSwings, lowSwings: this.lowSwings, zones: this.zones,
      liquidity, dealingRange, trustedChronologicalInput: true, skipAuxiliary: true,
      skipSetups: false,
      currentIndex: this.candles.length - 1,
      tolerance: Math.max(averageTrueRange(this.candles, 14) * 0.25, Math.abs(this.candles.at(-1)?.close ?? 1) * 0.0005),
      trend: this.trend,
    };
  }

  get candleCount(): number {
    return this.candles.length;
  }
}

/**
 * Finds Fair Value Gaps (3-candle imbalances) and Order Blocks before BOS/CHoCH.
 */
function findZones(candles: EngineCandle[], structure: InternalStructure[]): InternalZone[] {
  const zones: InternalZone[] = [];

  for (let i = 0; i < candles.length - 2; i += 1) {
    const first = candles[i];
    const middle = candles[i + 1];
    const third = candles[i + 2];
    // Arcametra's bullish FVG rule: the third candle must close below
    // the middle candle's high. A wick gap alone is not sufficient.
    if (first.high < third.low) {
      zones.push({
        type: 'fvg',
        top: roundPrice(third.low),
        bottom: roundPrice(first.high),
        direction: 'long',
        mitigated: false,
        startTs: first.ts.toISOString(),
        formedIndex: i + 2,
      });
    } else if (first.low > third.high) {
      zones.push({
        type: 'fvg',
        top: roundPrice(first.low),
        bottom: roundPrice(third.high),
        direction: 'short',
        mitigated: false,
        startTs: first.ts.toISOString(),
        formedIndex: i + 2,
      });
    }
  }

  const seenObKeys = new Set<string>();
  for (const event of structure) {
    const startSearch = event.eventIndex - 1;
    const minSearch = Math.max(0, event.eventIndex - 12);
    for (let j = startSearch; j >= minSearch; j -= 1) {
      const candidate = candles[j];
      const isOpposite =
        event.direction === 'long'
          ? candidate.close < candidate.open
          : candidate.close > candidate.open;
      if (!isOpposite) continue;

      const startTs = candidate.ts.toISOString();
      const key = `${event.direction}:${startTs}`;
      if (!seenObKeys.has(key)) {
        seenObKeys.add(key);
        zones.push({
          type: 'ob',
          top: roundPrice(Math.max(candidate.open, candidate.close)),
          bottom: roundPrice(Math.min(candidate.open, candidate.close)),
          direction: event.direction,
          mitigated: false,
          startTs,
          formedIndex: event.eventIndex,
        });
      }
      break;
    }
  }

  // Build suffix extrema once. Zone mitigation asks whether ANY later candle
  // crossed the far boundary, so suffix min-low/max-high answers each query
  // in O(1) instead of rescanning the remaining candle history per zone.
  const suffixMinLow = new Array<number>(candles.length + 1).fill(Number.POSITIVE_INFINITY);
  const suffixMaxHigh = new Array<number>(candles.length + 1).fill(Number.NEGATIVE_INFINITY);
  for (let i = candles.length - 1; i >= 0; i -= 1) {
    suffixMinLow[i] = Math.min(candles[i].low, suffixMinLow[i + 1]);
    suffixMaxHigh[i] = Math.max(candles[i].high, suffixMaxHigh[i + 1]);
  }

  return zones
    .sort((a, b) => a.formedIndex - b.formedIndex)
    .slice(-24)
    .map((zone) => {
      const firstLaterIndex = zone.formedIndex + 1;
      const mitigated = zone.direction === 'long'
        ? suffixMinLow[firstLaterIndex] <= zone.bottom
        : suffixMaxHigh[firstLaterIndex] >= zone.top;
      return { ...zone, mitigated };
    });
}

function clusterSwings(swings: Swing[], tolerance: number): { price: number; count: number; lastIndex: number; kind: 'high' | 'low' }[] {
  const clusters: { prices: number[]; lastIndex: number; kind: 'high' | 'low' }[] = [];
  // Index cluster anchors into price buckets. A match within tolerance can
  // only live in this bucket or an adjacent one. Choose the lowest cluster
  // index to preserve Array.find's original first-match semantics exactly.
  const buckets = new Map<string, number[]>();
  const bucketOf = (kind: Swing['kind'], price: number) =>
    `${kind}:${Math.floor(price / tolerance)}`;

  for (const swing of swings) {
    const bucket = Math.floor(swing.price / tolerance);
    let matchIndex = Number.POSITIVE_INFINITY;
    for (let offset = -1; offset <= 1; offset += 1) {
      const indices = buckets.get(`${swing.kind}:${bucket + offset}`) ?? [];
      for (const index of indices) {
        const anchor = clusters[index].prices[0];
        if (Math.abs(anchor - swing.price) <= tolerance && index < matchIndex) {
          matchIndex = index;
        }
      }
    }

    if (Number.isFinite(matchIndex)) {
      const match = clusters[matchIndex];
      match.prices.push(swing.price);
      match.lastIndex = Math.max(match.lastIndex, swing.confirmedIndex);
    } else {
      const index = clusters.length;
      clusters.push({ prices: [swing.price], lastIndex: swing.confirmedIndex, kind: swing.kind });
      const key = bucketOf(swing.kind, swing.price);
      const indices = buckets.get(key) ?? [];
      indices.push(index);
      buckets.set(key, indices);
    }
  }

  return clusters.map((cluster) => ({
    price: roundPrice(
      cluster.kind === 'high'
        ? Math.max(...cluster.prices)
        : Math.min(...cluster.prices),
    ),
    count: cluster.prices.length,
    lastIndex: cluster.lastIndex,
    kind: cluster.kind,
  }));
}

function getIsoWeekKey(ts: Date): string {
  const utc = new Date(Date.UTC(ts.getUTCFullYear(), ts.getUTCMonth(), ts.getUTCDate()));
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() - day + 1);
  return utc.toISOString().slice(0, 10);
}

function computePeriodHighLow(
  candles: EngineCandle[],
  getKey: (ts: Date) => string,
): { prevHigh: number; prevLow: number; currentStartIndex: number } | null {
  if (candles.length === 0) return null;

  const groups: { key: string; startIndex: number; high: number; low: number }[] = [];
  for (let i = 0; i < candles.length; i += 1) {
    const c = candles[i];
    const key = getKey(c.ts);
    const last = groups.at(-1);
    if (!last || last.key !== key) {
      groups.push({ key, startIndex: i, high: c.high, low: c.low });
    } else {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
    }
  }

  if (groups.length < 2) return null;
  const prev = groups[groups.length - 2];
  const curr = groups[groups.length - 1];
  return {
    prevHigh: roundPrice(prev.high),
    prevLow: roundPrice(prev.low),
    currentStartIndex: curr.startIndex,
  };
}

/**
 * Detects equal highs/lows, previous day/week high & low, and liquidity sweeps.
 */
interface IncrementalLiquidityOptions {
  previousDay: { prevHigh: number; prevLow: number; currentStartIndex: number } | null;
  previousWeek: { prevHigh: number; prevLow: number; currentStartIndex: number } | null;
  sweepState: Map<string, InternalLiquidity>;
  currentIndex: number;
  currentCandle: EngineCandle;
}

function findLiquidity(
  candles: EngineCandle[], points: Swing[], tolerance: number,
  incremental?: IncrementalLiquidityOptions,
): InternalLiquidity[] {
  const candidates: InternalLiquidity[] = [];

  const clusters = clusterSwings(points, tolerance);
  for (const cluster of clusters) {
    if (cluster.count >= 2) {
      candidates.push({
        price: cluster.price,
        swept: false,
        side: cluster.kind,
        formedIndex: cluster.lastIndex,
        sweptIndex: null,
        source: 'equal',
      });
    }
  }

  const prevDay = incremental
    ? incremental.previousDay
    : computePeriodHighLow(candles, (ts) => ts.toISOString().slice(0, 10));
  if (prevDay) {
    candidates.push(
      {
        price: prevDay.prevHigh,
        swept: false,
        side: 'high',
        formedIndex: prevDay.currentStartIndex - 1,
        sweptIndex: null,
        source: 'pdh',
      },
      {
        price: prevDay.prevLow,
        swept: false,
        side: 'low',
        formedIndex: prevDay.currentStartIndex - 1,
        sweptIndex: null,
        source: 'pdl',
      },
    );
  }

  const prevWeek = incremental
    ? incremental.previousWeek
    : computePeriodHighLow(candles, getIsoWeekKey);
  if (prevWeek) {
    candidates.push(
      {
        price: prevWeek.prevHigh,
        swept: false,
        side: 'high',
        formedIndex: prevWeek.currentStartIndex - 1,
        sweptIndex: null,
        source: 'pwh',
      },
      {
        price: prevWeek.prevLow,
        swept: false,
        side: 'low',
        formedIndex: prevWeek.currentStartIndex - 1,
        sweptIndex: null,
        source: 'pwl',
      },
    );
  }

  // Index existing candidate prices so checking whether a swing is already
  // represented does not rescan the growing candidate list for every point.
  const candidateBuckets = new Map<string, number[]>();
  const candidateBucketKey = (side: 'high' | 'low', price: number) =>
    `${side}:${Math.floor(price / tolerance)}`;
  const indexCandidate = (index: number) => {
    const level = candidates[index];
    const key = candidateBucketKey(level.side, level.price);
    const bucket = candidateBuckets.get(key) ?? [];
    bucket.push(index);
    candidateBuckets.set(key, bucket);
  };
  for (let i = 0; i < candidates.length; i += 1) indexCandidate(i);

  // Include distinct swing highs/lows so short series or single swings remain represented.
  for (const point of points) {
    const bucket = Math.floor(point.price / tolerance);
    let exists = false;
    for (let offset = -1; offset <= 1 && !exists; offset += 1) {
      const indices = candidateBuckets.get(`${point.kind}:${bucket + offset}`) ?? [];
      exists = indices.some((index) =>
        Math.abs(candidates[index].price - point.price) <= tolerance,
      );
    }
    if (!exists) {
      candidates.push({
        price: roundPrice(point.price),
        swept: false,
        side: point.kind,
        formedIndex: point.confirmedIndex,
        sweptIndex: null,
        source: 'swing',
      });
      indexCandidate(candidates.length - 1);
    }
  }

  // Only the final 20 candidates are returned to callers. Sweeping older
  // candidates cannot affect any downstream setup, so avoid replaying their
  // candle histories. This preserves the exact returned liquidity and the
  // existing "last sweep wins" semantics for every retained candidate.
  const visibleCandidates = candidates.slice(-20);
  if (incremental) {
    const visibleKeys = new Set<string>();
    for (const level of visibleCandidates) {
      const key = `${level.source}:${level.side}:${level.price}`;
      visibleKeys.add(key);
      const previous = incremental.sweepState.get(key);
      const needsHistoricalRebuild = !previous || previous.formedIndex !== level.formedIndex;
      if (needsHistoricalRebuild) {
        level.swept = false;
        level.sweptIndex = null;
        for (let i = Math.max(0, level.formedIndex + 1); i <= incremental.currentIndex; i += 1) {
          const c = candles[i];
          const isSweep = level.side === 'high'
            ? c.high > level.price && c.close < level.price
            : c.low < level.price && c.close > level.price;
          if (isSweep) {
            level.swept = true;
            level.sweptIndex = i;
          }
        }
      } else {
        if (previous.swept && previous.sweptIndex !== null) {
          level.swept = true;
          level.sweptIndex = previous.sweptIndex;
        }
        if (incremental.currentIndex > level.formedIndex) {
          const c = incremental.currentCandle;
          const isSweep = level.side === 'high'
            ? c.high > level.price && c.close < level.price
            : c.low < level.price && c.close > level.price;
          if (isSweep) {
            level.swept = true;
            level.sweptIndex = incremental.currentIndex;
          }
        }
      }
      incremental.sweepState.set(key, { ...level });
    }
    // Candidates that leave the returned 20-level window are dropped. If one
    // re-enters later, its sweep history is rebuilt from its formation index.
    for (const key of incremental.sweepState.keys()) {
      if (!visibleKeys.has(key)) incremental.sweepState.delete(key);
    }
  } else {
    for (const level of visibleCandidates) {
      for (let i = Math.max(0, level.formedIndex + 1); i < candles.length; i += 1) {
        const c = candles[i];
        const isSweep =
          level.side === 'high'
            ? c.high > level.price && c.close < level.price
            : c.low < level.price && c.close > level.price;
        if (isSweep) {
          level.swept = true;
          level.sweptIndex = i;
        }
      }
    }
  }

  return visibleCandidates;
}

function computeDealingRange(
  candles: EngineCandle[],
  points: Swing[],
): { high: number; low: number; equilibrium: number } | null {
  if (candles.length === 0) return null;

  const recentHigh = [...points].reverse().find((p) => p.kind === 'high');
  const recentLow = [...points].reverse().find((p) => p.kind === 'low');

  const high = recentHigh
    ? Math.max(recentHigh.price, ...candles.slice(recentHigh.index).map((c) => c.high))
    : Math.max(...candles.map((c) => c.high));
  const low = recentLow
    ? Math.min(recentLow.price, ...candles.slice(recentLow.index).map((c) => c.low))
    : Math.min(...candles.map((c) => c.low));

  if (high <= low) {
    const fullHigh = Math.max(...candles.map((c) => c.high));
    const fullLow = Math.min(...candles.map((c) => c.low));
    return {
      high: roundPrice(fullHigh),
      low: roundPrice(fullLow),
      equilibrium: roundPrice((fullHigh + fullLow) / 2),
    };
  }

  return {
    high: roundPrice(high),
    low: roundPrice(low),
    equilibrium: roundPrice((high + low) / 2),
  };
}

/**
 * Entry model:
 * 1) Liquidity sweep
 * 2) CHoCH in the reversing direction
 * 3) Retracement into unmitigated FVG or OB in discount (long) or premium (short)
 * 4) Stop beyond the swing that started the move
 * 5) Take profit at the next opposing liquidity; reject if RR < 2
 */
/** Minimum opposing-liquidity distance for short-term Gold and crypto setups. */
export function getMinimumTargetDistance(symbol: string, timeframe: string): number | null {
  const normalized = symbol.toUpperCase().split(':').at(-1)!.replace(/[^A-Z0-9]/g, '');
  const isCryptoPair = /^(BTC|ETH|BNB|XRP|SOL|DOGE|ADA|TRX|AVAX|LINK|TON|SHIB|DOT|LTC|BCH|NEAR|UNI|ATOM|APT|ARB)(USD|USDT|USDC|BUSD)$/.test(normalized);
  if (normalized !== 'XAUUSD' && !isCryptoPair) return null;
  // Gold's 1m engine needs room for a meaningful intraday expansion;
  // keep crypto's existing floor unchanged until its own replay is calibrated.
  if (timeframe === '1m') return normalized === 'XAUUSD' ? 6.5 : 4.5;
  if (timeframe === '15m') return 9.5;
  return null;
}

/**
 * Volatility-adjust the minimum opposing-liquidity excursion using the ATR
 * of the selected chart timeframe. Gold uses a wider M1 multiple and a
 * timeframe-native M15 multiple; crypto retains its existing capped rule
 * until its own historical replay is calibrated.
 */
export function getVolatilityAdjustedMinimumTargetDistance(
  symbol: string,
  timeframe: string,
  atr: number,
): number | null {
  const base = getMinimumTargetDistance(symbol, timeframe);
  if (base === null) return null;
  if (!Number.isFinite(atr) || atr <= 0) return base;

  const normalized = symbol.toUpperCase().split(':').at(-1)!.replace(/[^A-Z0-9]/g, '');
  if (normalized === 'XAUUSD') {
    const multiple = timeframe === '1m' ? 4 : timeframe === '15m' ? 2 : 0;
    return multiple > 0 ? Math.max(base, atr * multiple) : base;
  }

  return Math.max(base, Math.min(base * 2, atr * 6));
}

function latestSwingAtOrBefore(
  swings: Swing[],
  confirmedIndex: number,
): Swing | undefined {
  let low = 0;
  let high = swings.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (swings[middle].confirmedIndex <= confirmedIndex) low = middle + 1;
    else high = middle;
  }
  return low > 0 ? swings[low - 1] : undefined;
}

function buildSetup(
  symbol: string,
  timeframe: string,
  candles: EngineCandle[],
  trend: EngineOutput['trend'],
  points: Swing[],
  zones: InternalZone[],
  liquidity: InternalLiquidity[],
  structure: InternalStructure[],
  equilibrium: number | null,
  externalLiquidity: EngineLiquidity[] = [],
  currentIndex = candles.length - 1,
  incrementalContext?: IncrementalIctReplayContext,
): EngineSetup[] {
  const last = candles[currentIndex];
  if (!last || equilibrium === null || zones.length === 0 || trend === 'range') return [];

  const direction: Direction = trend === 'bullish' ? 'long' : 'short';
  let choch: InternalStructure | undefined = incrementalContext
    ? (direction === 'long' ? incrementalContext.latestChochLong : incrementalContext.latestChochShort)
    : undefined;
  if (!incrementalContext) {
    for (let i = structure.length - 1; i >= 0; i -= 1) {
      const event = structure[i];
      if (event.type === 'CHoCH' && event.direction === direction) {
        choch = event;
        break;
      }
    }
  }
  if (!choch || currentIndex - choch.eventIndex > 12) return [];
  // MSS must be a genuine impulse, not a marginal close through a swing.
  if (!isDisplacementCandle(candles, choch.eventIndex, direction)) return [];

  const requiredSweepSide: 'high' | 'low' = direction === 'long' ? 'low' : 'high';
  // Use the most recent matching sweep and require it to precede this MSS
  // within a bounded sequence. A stale historical sweep cannot activate a
  // new setup several sessions later.
  const sweep = liquidity
    .filter((level) => level.side === requiredSweepSide && level.swept && level.sweptIndex !== null &&
      level.sweptIndex <= choch.eventIndex && choch.eventIndex - level.sweptIndex <= 12)
    .sort((a, b) => (b.sweptIndex ?? -1) - (a.sweptIndex ?? -1))[0];
  if (!sweep || sweep.sweptIndex === null) return [];

  let zone: InternalZone | undefined;
  for (let i = zones.length - 1; i >= 0; i -= 1) {
    const candidate = zones[i];
    if (candidate.direction !== direction || candidate.mitigated ||
        candidate.formedIndex < sweep.sweptIndex!) continue;
    const inHalf = direction === 'long'
      ? candidate.bottom <= equilibrium
      : candidate.top >= equilibrium;
    if (!inHalf) continue;
    // Ensure price has not already invalidated the zone beyond its far boundary.
    if (direction === 'long' ? last.close >= candidate.bottom : last.close <= candidate.top) {
      zone = candidate;
      break;
    }
  }
  if (!zone) return [];

  const entry =
    last.close >= zone.bottom && last.close <= zone.top
      ? last.close
      : direction === 'long'
        ? zone.top
        : zone.bottom;

  let recentStopSwing: Swing | undefined;
  if (incrementalContext) {
    recentStopSwing = latestSwingAtOrBefore(
      direction === 'long' ? incrementalContext.lowSwings : incrementalContext.highSwings,
      choch.eventIndex,
    );
  } else {
    for (let i = points.length - 1; i >= 0; i -= 1) {
      const point = points[i];
      if (point.kind === (direction === 'long' ? 'low' : 'high') &&
          point.confirmedIndex <= choch.eventIndex) {
        recentStopSwing = point;
        break;
      }
    }
  }

  const sweepLow = Math.min(...candles.slice(sweep.sweptIndex, choch.eventIndex + 1).map((c) => c.low));
  const sweepHigh = Math.max(...candles.slice(sweep.sweptIndex, choch.eventIndex + 1).map((c) => c.high));

  const stop =
    direction === 'long'
      ? Math.min(choch.originSwingPrice, recentStopSwing?.price ?? choch.originSwingPrice, sweepLow, zone.bottom)
      : Math.max(choch.originSwingPrice, recentStopSwing?.price ?? choch.originSwingPrice, sweepHigh, zone.top);

  const risk = direction === 'long' ? entry - stop : stop - entry;
  if (!Number.isFinite(risk) || risk <= 0) return [];

  const opposingSide: 'high' | 'low' = direction === 'long' ? 'high' : 'low';
  const localOpposing = liquidity.filter((level) => {
    if (level.side !== opposingSide || level.formedIndex > choch.eventIndex) return false;
    return direction === 'long' ? level.price > entry : level.price < entry;
  });
  const higherTimeframeOpposing = externalLiquidity
    .filter((level) => level.side === opposingSide && Number.isFinite(level.price) &&
      (direction === 'long' ? level.price > entry : level.price < entry))
    .map((level): InternalLiquidity => ({
      price: roundPrice(level.price), swept: level.swept, side: opposingSide,
      formedIndex: -1, sweptIndex: null, source: level.source ?? 'swing',
    }));
  const localCandidates = localOpposing.filter((level) => !level.swept);
  const htfCandidates = higherTimeframeOpposing.filter((level) => !level.swept);

  // Use the selected timeframe's own ATR so volatile Gold regimes do not
  // get flattened by a fixed 2x-baseline cap.
  const atr = averageTrueRangeAt(candles, currentIndex, 14);
  const minimumTargetDistance = getVolatilityAdjustedMinimumTargetDistance(symbol, timeframe, atr) ?? 0;
  const isValidTarget = (level: InternalLiquidity) => {
    const distance = Math.abs(level.price - entry);
    return distance >= minimumTargetDistance && distance / risk >= 2;
  };
  const validLocal = localCandidates.filter(isValidTarget);
  const validHtf = htfCandidates.filter(isValidTarget);

  // Keep target selection native to the requested chart timeframe:
  // 1m prioritizes its own intraday pools and uses 15m context only as fallback.
  // 15m prioritizes confirmed 1h pools and uses local 15m pools only as fallback.
  // This prevents both charts from blindly inheriting the same HTF objective.
  const timeframeCandidates = timeframe === '1m'
    ? (validLocal.length > 0 ? validLocal : validHtf)
    : timeframe === '15m'
      ? (validHtf.length > 0 ? validHtf : validLocal)
      : [...validLocal, ...validHtf];
  if (timeframeCandidates.length === 0) return [];

  const distance = (level: InternalLiquidity) => Math.abs(level.price - entry);
  const priority = (source: InternalLiquidity['source']) =>
    source === 'pwh' || source === 'pwl' ? 4 :
    source === 'pdh' || source === 'pdl' ? 3 :
    source === 'equal' ? 2 : 1;
  const nearest = [...timeframeCandidates].sort((a, b) => distance(a) - distance(b))[0];
  const preferredTargets = timeframeCandidates.filter((level) =>
    distance(level) <= distance(nearest) * 1.75,
  );
  const nextTarget = preferredTargets.sort((a, b) =>
    priority(b.source) - priority(a.source) || distance(a) - distance(b),
  )[0];
  if (!nextTarget) return [];

  const reward = Math.abs(nextTarget.price - entry);
  const rr = roundPrice(reward / risk);
  if (!Number.isFinite(rr) || rr < 2) return [];

  return [
    {
      direction,
      entry: roundPrice(entry),
      entryZone: { top: roundPrice(zone.top), bottom: roundPrice(zone.bottom) },
      formedAt: choch.ts,
      stop: roundPrice(stop),
      targets: [roundPrice(nextTarget.price)],
      targetMetrics: {
        absolute: roundPrice(reward),
        percent: roundPrice((reward / Math.abs(entry)) * 100),
        atrMultiple: averageTrueRangeAt(candles, currentIndex) > 0
          ? roundPrice(reward / averageTrueRangeAt(candles, currentIndex))
          : null,
      },
      rr,
      confidence: 80,
      postNews: false,
    },
  ];
}

/**
 * Apply post-news rules to a set of candidate setups.
 *
 * Requires: liquidity sweep + CHoCH after the release candle.
 * Recalculates stop beyond the news wick, recomputes RR, drops if RR < 2.
 * Tags qualifying setups with postNews: true.
 */
function applyPostNewsRules(
  setups: EngineSetup[],
  candles: EngineCandle[],
  event: NewsEventLike,
  internalStructure: InternalStructure[],
  internalLiquidity: InternalLiquidity[],
): EngineSetup[] {
  const eventTimeMs = new Date(event.timestamp).getTime();

  // Find the release candle (the 15m candle containing the event time).
  const releaseCandleIdx = candles.findIndex((c) => {
    const cStart = c.ts.getTime();
    const cEnd = cStart + 15 * 60 * 1000; // 15-minute candle
    return eventTimeMs >= cStart && eventTimeMs < cEnd;
  });

  if (releaseCandleIdx === -1) return setups;

  const releaseCandle = candles[releaseCandleIdx];
  const newsHigh = releaseCandle.high;
  const newsLow = releaseCandle.low;

  const filtered: EngineSetup[] = [];
  for (const setup of setups) {
    const direction = setup.direction;

    // CHoCH must exist for this direction and be after the release candle.
    const choch = [...internalStructure]
      .reverse()
      .find((e) => e.type === 'CHoCH' && e.direction === direction);
    if (!choch || choch.eventIndex <= releaseCandleIdx) continue;

    // Must have a liquidity sweep on the required side after the release candle.
    const requiredSweepSide: 'high' | 'low' = direction === 'long' ? 'low' : 'high';
    const sweep = internalLiquidity.find(
      (l) =>
        l.side === requiredSweepSide &&
        l.swept &&
        l.sweptIndex !== null &&
        l.sweptIndex > releaseCandleIdx,
    );
    if (!sweep) continue;

    // Recalculate stop beyond the news wick.
    let newStop: number;
    if (direction === 'long') {
      newStop = Math.min(setup.stop, newsLow * 0.999);
    } else {
      newStop = Math.max(setup.stop, newsHigh * 1.001);
    }

    const risk = direction === 'long' ? setup.entry - newStop : newStop - setup.entry;
    if (!Number.isFinite(risk) || risk <= 0) continue;

    const reward = Math.abs(setup.targets[0] - setup.entry);
    const newRr = roundPrice(reward / risk);
    if (!Number.isFinite(newRr) || newRr < 2) continue;

    filtered.push({
      ...setup,
      stop: roundPrice(newStop),
      rr: newRr,
      postNews: true,
    });
  }

  return filtered;
}

/**
 * Pure ICT/SMC analysis engine: candles in, structured analysis JSON out.
 *
 * @param newsEvents - Optional calendar events (from the in-memory snapshot only).
 *   Only high-impact USD events count by default.
 * @param now - Optional reference time (defaults to last candle time). Used for news state.
 */
export function analyzeIctSmc(
  symbol: string,
  timeframe: string,
  input: EngineCandle[],
  swingSize = 3,
  newsEvents?: NewsEventLike[],
  now?: Date | string,
  externalLiquidity: EngineLiquidity[] = [],
  incrementalContext?: IncrementalIctReplayContext,
): EngineOutput {
  // Replay inputs are normally chronological. Preserve the production
  // normalization for malformed/out-of-order callers, but avoid sorting an
  // already ordered history on every walk-forward step.
  const candles = incrementalContext?.trustedChronologicalInput
    ? input
    : input.filter(
      (c) =>
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close),
    );
  if (!incrementalContext?.trustedChronologicalInput) {
    let isChronological = true;
    for (let i = 1; i < candles.length; i += 1) {
      if (candles[i].ts.getTime() < candles[i - 1].ts.getTime()) {
        isChronological = false;
        break;
      }
    }
    if (!isChronological) candles.sort((a, b) => a.ts.getTime() - b.ts.getTime());
  }

  const currentIndex = incrementalContext?.currentIndex ?? candles.length - 1;
  const lastCandle = candles[currentIndex];
  const nowRaw = now ?? lastCandle?.ts ?? new Date();
  const nowTime = nowRaw instanceof Date ? nowRaw : new Date(nowRaw);

  const tolerance = incrementalContext?.tolerance ?? getTolerance(candles);
  const points = incrementalContext?.swings ?? detectSwings(candles, swingSize);
  const structureResult = incrementalContext
    ? { events: incrementalContext.structure, trend: incrementalContext.trend }
    : findStructure(candles, points);
  const { events: internalStructure, trend } = structureResult;
  const internalZones = incrementalContext?.zones ?? findZones(candles, internalStructure);
  const internalLiquidity = incrementalContext?.liquidity ?? findLiquidity(candles, points, tolerance);
  const dealingRange = incrementalContext ? incrementalContext.dealingRange : computeDealingRange(candles, points);

  const levels: EngineLevel[] = [];

  for (const cluster of (incrementalContext?.skipAuxiliary ? [] : clusterSwings(points, tolerance))) {
    if (cluster.count >= 2) {
      levels.push({
        type: cluster.kind === 'high' ? 'resistance' : 'support',
        price: cluster.price,
      });
    }
  }

  for (const item of (incrementalContext?.skipAuxiliary ? [] : internalLiquidity)) {
    if (item.source === 'pdh' || item.source === 'pdl' || item.source === 'pwh' || item.source === 'pwl') {
      levels.push({ type: item.source, price: item.price });
    }
  }

  for (const point of points.slice(-8)) {
    levels.push({
      type: point.kind === 'high' ? 'swing_high' : 'swing_low',
      price: roundPrice(point.price),
    });
  }

  if (dealingRange) {
    levels.push({ type: 'equilibrium', price: dealingRange.equilibrium });
  }

  let setups = incrementalContext?.skipSetups ? [] : buildSetup(
    symbol,
    timeframe,
    candles,
    trend,
    points,
    internalZones,
    internalLiquidity,
    internalStructure,
    dealingRange?.equilibrium ?? null,
    externalLiquidity,
    currentIndex,
    incrementalContext,
  );

  // ---- News layer ----
  const newsResult = newsState(nowTime, newsEvents ?? []);

  // Block new entries for upcoming, active, and settling states.
  if (newsResult.state === 'upcoming' || newsResult.state === 'active' || newsResult.state === 'settling') {
    setups = [];
  } else if (newsResult.state === 'cleared' && newsResult.event) {
    // Post-news: require sweep + CHoCH after the release candle, recalc stop/RR.
    setups = applyPostNewsRules(setups, candles, newsResult.event, internalStructure, internalLiquidity);
  }

  // Reduce confidence for setups within 60 minutes of a high-impact USD event.
  const newsEvent = newsResult.event;
  if (newsEvent && newsEvent.impact === 'high' && newsEvent.currency === 'USD' && setups.length > 0) {
    const eventTimeMs = new Date(newsEvent.timestamp).getTime();
    const nowMs = nowTime.getTime();
    const minsSince = Math.abs(nowMs - eventTimeMs) / 60000;
    if (minsSince <= 60) {
      for (const s of setups) {
        s.confidence = Math.round(s.confidence * 0.7); // reduce to ~70%
      }
    }
  }

  const newsOutput: EngineNews = {
    state: newsResult.state,
    eventTitle: newsResult.event?.title ?? null,
    eventTimeUtc: newsResult.event?.timestamp ?? null,
    minutesUntil: newsResult.minutesUntil,
    blocked: newsResult.blocked,
  };

  const result: EngineOutput = {
    symbol,
    timeframe,
    trend,
    levels,
    zones: incrementalContext?.skipAuxiliary ? [] : internalZones.map(({ formedIndex: _formedIndex, ...zone }) => zone),
    liquidity: incrementalContext?.skipAuxiliary && !incrementalContext.includeLiquidityOutput ? [] : internalLiquidity.map(({ price, swept, side, source }) => ({ price, swept, side, source, timeframe })),
    structure: incrementalContext?.skipAuxiliary ? [] : internalStructure.map(({ type, price, ts, direction }) => ({ type, price, ts, direction })),
    setups,
    volumeAnalysis: incrementalContext?.skipAuxiliary ? undefined : analyzeVolume(candles),
    news: newsOutput,
  };
  if (!incrementalContext?.skipAuxiliary) {
    result.chartPatterns = detectChartPatterns(candles);
    result.confluence = detectIctConfluence(candles, result, result.chartPatterns);
    result.entryModelCandidates = scanEntryModels(candles, result);
  }
  return result;
}
