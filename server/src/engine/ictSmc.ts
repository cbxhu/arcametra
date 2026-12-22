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
  /** Time this liquidity pool became knowable on its source timeframe. */
  formedAt?: string;
  timeframe?: string;
  source?: 'equal' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'swing';
  classification?: 'internal' | 'external';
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
  targetSource?: { timeframe: string; classification: 'internal' | 'external'; source?: string };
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
  /** Liquidity targets from the selected and higher timeframes, with provenance. */
  targetLiquidity?: EngineLiquidity[];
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
  const valid = candles.filter((c) => Number.isFinite(c.volume) && c.volume >= 0);
  const latest = valid.at(-1);
  const previous = valid.slice(-21, -1);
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

export function averageTrueRange(candles: EngineCandle[], period = 14): number {
  if (candles.length < 2) return 0;
  const ranges = candles.slice(1).map((candle, index) =>
    Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - candles[index].close),
      Math.abs(candle.low - candles[index].close),
    ),
  );
  const recent = ranges.slice(-period);
  return recent.reduce((sum, value) => sum + value, 0) / recent.length;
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

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];
    if (lastHigh && candle.close > lastHigh.price && i > lastHigh.index) {
      const type: StructureType = trend === 'bearish' ? 'CHoCH' : 'BOS';
      const recentLow = [...points]
        .reverse()
        .find((p) => p.kind === 'low' && p.confirmedIndex <= i);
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
      const recentHigh = [...points]
        .reverse()
        .find((p) => p.kind === 'high' && p.confirmedIndex <= i);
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

    for (const point of swingsByIndex.get(i) ?? []) {
      if (point.kind === 'high') lastHigh = point;
      else lastLow = point;
    }
  }

  return { events, trend };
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

  return zones
    .sort((a, b) => a.formedIndex - b.formedIndex)
    .slice(-24)
    .map((zone) => {
      const later = candles.slice(zone.formedIndex + 1);
      const mitigated =
        zone.direction === 'long'
          ? later.some((c) => c.low <= zone.bottom)
          : later.some((c) => c.high >= zone.top);
      return { ...zone, mitigated };
    });
}

function clusterSwings(swings: Swing[], tolerance: number): { price: number; count: number; lastIndex: number; kind: 'high' | 'low' }[] {
  const clusters: { prices: number[]; lastIndex: number; kind: 'high' | 'low' }[] = [];

  for (const swing of swings) {
    const match = clusters.find(
      (cluster) =>
        cluster.kind === swing.kind &&
        Math.abs(cluster.prices[0] - swing.price) <= tolerance,
    );
    if (match) {
      match.prices.push(swing.price);
      match.lastIndex = Math.max(match.lastIndex, swing.confirmedIndex);
    } else {
      clusters.push({
        prices: [swing.price],
        lastIndex: swing.confirmedIndex,
        kind: swing.kind,
      });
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
/**
 * Detects liquidity across the full supplied candle history.
 *
 * Historical swing highs/lows remain valid external liquidity references until
 * price sweeps them. Recent-candle limits must not erase older, unmitigated pools.
 */
function findLiquidity(candles: EngineCandle[], points: Swing[], tolerance: number): InternalLiquidity[] {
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

  const prevDay = computePeriodHighLow(candles, (ts) => ts.toISOString().slice(0, 10));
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

  const prevWeek = computePeriodHighLow(candles, getIsoWeekKey);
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

  // Preserve distinct historical swing pools, not just recent/equal swings.
  for (const point of points) {
    const exists = candidates.some(
      (level) => level.side === point.kind && Math.abs(level.price - point.price) <= tolerance,
    );
    if (!exists) {
      candidates.push({
        price: roundPrice(point.price),
        swept: false,
        side: point.kind,
        formedIndex: point.confirmedIndex,
        sweptIndex: null,
        source: 'swing',
      });
    }
  }

  // Suffix extrema let us determine whether any later candle traded through
  // each historical pool in O(1), avoiding a candidate-by-candle nested scan.
  const suffixHigh = new Array<number>(candles.length + 1).fill(Number.NEGATIVE_INFINITY);
  const suffixLow = new Array<number>(candles.length + 1).fill(Number.POSITIVE_INFINITY);
  for (let i = candles.length - 1; i >= 0; i -= 1) {
    suffixHigh[i] = Math.max(candles[i].high, suffixHigh[i + 1]);
    suffixLow[i] = Math.min(candles[i].low, suffixLow[i + 1]);
  }

  const recentStart = Math.max(0, candles.length - 12);
  for (const level of candidates) {
    const afterFormation = Math.min(candles.length, Math.max(0, level.formedIndex + 1));
    level.swept = level.side === 'high'
      ? suffixHigh[afterFormation] > level.price
      : suffixLow[afterFormation] < level.price;

    // Setup activation only needs the latest sweep to be within the 12-bar
    // MSS sequence. Record its exact index when it occurred recently.
    if (level.swept) {
      for (let i = candles.length - 1; i >= Math.max(afterFormation, recentStart); i -= 1) {
        const candle = candles[i];
        const crossed = level.side === 'high'
          ? candle.high > level.price
          : candle.low < level.price;
        if (crossed) {
          level.sweptIndex = i;
          break;
        }
      }
    }
  }

  // Keep every unswept historical pool, plus only recent swept pools needed
  // to activate a current setup. Old consumed levels add payload without value.
  return candidates.filter((level) => !level.swept || level.sweptIndex !== null);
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
/** Minimum structural stop distance for XAUUSD, in quote dollars. */
export function getMinimumStopDistance(symbol: string, timeframe: string): number | null {
  const normalized = symbol.toUpperCase().split(':').at(-1)!.replace(/[^A-Z0-9]/g, '');
  if (normalized !== 'XAUUSD') return null;
  if (timeframe === '1m') return 3.5;
  if (timeframe === '15m' || timeframe === '1h') return 12.5;
  return null;
}

/** Minimum opposing-liquidity distance for short-term Gold and crypto setups. */
export function getMinimumTargetDistance(symbol: string, timeframe: string): number | null {
  const normalized = symbol.toUpperCase().split(':').at(-1)!.replace(/[^A-Z0-9]/g, '');
  const isCryptoPair = /^(BTC|ETH|BNB|XRP|SOL|DOGE|ADA|TRX|AVAX|LINK|TON|SHIB|DOT|LTC|BCH|NEAR|UNI|ATOM|APT|ARB)(USD|USDT|USDC|BUSD)$/.test(normalized);
  if (normalized !== 'XAUUSD' && !isCryptoPair) return null;
  if (timeframe === '1m') return normalized === 'XAUUSD' ? 6.5 : 4.5;
  if (timeframe === '15m') return 9.5;
  return null;
}

/** Use the selected chart timeframe's ATR so M1 and M15 do not share a fixed target floor. */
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
  higherTimeframeLiquidity: EngineLiquidity[] = [],
): EngineSetup[] {
  const last = candles.at(-1);
  if (!last || equilibrium === null || zones.length === 0 || trend === 'range') return [];

  const direction: Direction = trend === 'bullish' ? 'long' : 'short';
  const choch = [...structure]
    .reverse()
    .find((event) => event.type === 'CHoCH' && event.direction === direction);
  if (!choch || candles.length - 1 - choch.eventIndex > 12) return [];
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

  const candidateZones = [...zones]
    .reverse()
    .filter((zone) => {
      if (zone.direction !== direction || zone.mitigated) return false;
      if (zone.formedIndex < sweep.sweptIndex!) return false;
      const inHalf =
        direction === 'long' ? zone.bottom <= equilibrium : zone.top >= equilibrium;
      if (!inHalf) return false;
      // Ensure price has not already invalidated the zone beyond its far boundary
      return direction === 'long' ? last.close >= zone.bottom : last.close <= zone.top;
    });

  const zone = candidateZones[0];
  if (!zone) return [];

  const entry =
    last.close >= zone.bottom && last.close <= zone.top
      ? last.close
      : direction === 'long'
        ? zone.top
        : zone.bottom;

  const recentStopSwing = [...points]
    .reverse()
    .find(
      (point) =>
        point.kind === (direction === 'long' ? 'low' : 'high') &&
        point.confirmedIndex <= choch.eventIndex,
    );

  const sweepLow = Math.min(...candles.slice(sweep.sweptIndex, choch.eventIndex + 1).map((c) => c.low));
  const sweepHigh = Math.max(...candles.slice(sweep.sweptIndex, choch.eventIndex + 1).map((c) => c.high));

  const structuralStop =
    direction === 'long'
      ? Math.min(choch.originSwingPrice, recentStopSwing?.price ?? choch.originSwingPrice, sweepLow, zone.bottom)
      : Math.max(choch.originSwingPrice, recentStopSwing?.price ?? choch.originSwingPrice, sweepHigh, zone.top);
  const atr = averageTrueRange(candles, 14);
  // Gold stop floors are timeframe-specific: M1 gets $3.50; M15/H1 get $12.50.
  // ATR may widen these floors further, but never shrink them.
  const minimumRisk = Math.max(
    atr * 0.15,
    getMinimumStopDistance(symbol, timeframe) ?? 0,
    Math.abs(entry) * 0.00005,
  );
  const stopBuffer = Math.max(atr * 0.03, Math.abs(entry) * 1e-7);
  const stop = direction === 'long'
    ? Math.min(structuralStop, entry - minimumRisk) - stopBuffer
    : Math.max(structuralStop, entry + minimumRisk) + stopBuffer;

  const risk = direction === 'long' ? entry - stop : stop - entry;
  if (!Number.isFinite(risk) || risk <= 0) return [];

  const opposingSide: 'high' | 'low' = direction === 'long' ? 'high' : 'low';
  const isBeyondEntry = (price: number) =>
    direction === 'long' ? price > entry : price < entry;

  const localCandidates = liquidity.filter((level) =>
    level.side === opposingSide &&
    level.formedIndex <= choch.eventIndex &&
    !level.swept &&
    isBeyondEntry(level.price),
  ).map((level) => ({
    ...level,
    timeframe,
    classification: level.source === 'pdh' || level.source === 'pdl' || level.source === 'pwh' || level.source === 'pwl'
      ? 'external' as const : 'internal' as const,
  }));
  const chochTime = new Date(choch.ts).getTime();
  // The higher-timeframe input contains every detected pool on that
  // timeframe: internal-range swings/equal highs-lows and external-range
  // reference levels (for example prior day/week highs and lows).
  const htfCandidates = higherTimeframeLiquidity.filter((level) =>
    level.side === opposingSide &&
    !level.swept &&
    Number.isFinite(level.price) &&
    isBeyondEntry(level.price) &&
    // A higher-timeframe pool formed after this CHoCH was not available
    // when the setup formed, so it cannot be used as its target.
    (!level.formedAt || new Date(level.formedAt).getTime() <= chochTime),
  );

  const minimumTargetDistance =
    getVolatilityAdjustedMinimumTargetDistance(symbol, timeframe, atr) ?? 0;
  const qualifies = (level: { price: number }) => {
    const rewardDistance = Math.abs(level.price - entry);
    return rewardDistance >= minimumTargetDistance && rewardDistance / risk >= 2;
  };
  const validLocal = localCandidates.filter(qualifies);
  const validHtf = htfCandidates.filter(qualifies);

  // Treat every valid pool as a candidate: selected-TF internal liquidity
  // plus internal and external liquidity from every supplied HTF. A timeframe
  // is never a mandatory target source. Select the nearest genuine opposing
  // pool only after minimum-distance and structural-RR checks pass.
  const nextTarget = [...validLocal, ...validHtf]
    .filter((level, index, all) => all.findIndex((candidate) =>
      candidate.side === level.side && Math.abs(candidate.price - level.price) <= 1e-8,
    ) === index)
    .sort((a, b) => Math.abs(a.price - entry) - Math.abs(b.price - entry))[0];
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
        atrMultiple: atr > 0 ? roundPrice(reward / atr) : null,
      },
      targetSource: {
        timeframe: nextTarget.timeframe ?? timeframe,
        classification: nextTarget.classification ?? 'internal',
        ...(nextTarget.source ? { source: nextTarget.source } : {}),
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
  higherTimeframeLiquidity: EngineLiquidity[] = [],
): EngineOutput {
  const candles = [...input]
    .filter(
      (c) =>
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close),
    )
    .sort((a, b) => a.ts.getTime() - b.ts.getTime());

  const lastCandle = candles.at(-1);
  const nowRaw = now ?? lastCandle?.ts ?? new Date();
  const nowTime = nowRaw instanceof Date ? nowRaw : new Date(nowRaw);

  const tolerance = getTolerance(candles);
  const points = detectSwings(candles, swingSize);
  const { events: internalStructure, trend } = findStructure(candles, points);
  const internalZones = findZones(candles, internalStructure);
  const internalLiquidity = findLiquidity(candles, points, tolerance);
  const dealingRange = computeDealingRange(candles, points);

  const levels: EngineLevel[] = [];

  for (const cluster of clusterSwings(points, tolerance)) {
    if (cluster.count >= 2) {
      levels.push({
        type: cluster.kind === 'high' ? 'resistance' : 'support',
        price: cluster.price,
      });
    }
  }

  for (const item of internalLiquidity) {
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

  let setups = buildSetup(
    symbol,
    timeframe,
    candles,
    trend,
    points,
    internalZones,
    internalLiquidity,
    internalStructure,
    dealingRange?.equilibrium ?? null,
    higherTimeframeLiquidity,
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
    zones: internalZones.map(({ formedIndex: _formedIndex, ...zone }) => zone),
    liquidity: internalLiquidity.map(({ price, swept, side, formedIndex, source }) => ({
      price, swept, side, source, timeframe,
      classification: source === 'pdh' || source === 'pdl' || source === 'pwh' || source === 'pwl' ? 'external' : 'internal',
      formedAt: candles[formedIndex]?.ts.toISOString(),
    })),
    structure: internalStructure.map(({ type, price, ts, direction }) => ({ type, price, ts, direction })),
    setups,
    volumeAnalysis: analyzeVolume(candles),
    news: newsOutput,
  };
  result.chartPatterns = detectChartPatterns(candles);
  result.confluence = detectIctConfluence(candles, result, result.chartPatterns);
  result.entryModelCandidates = scanEntryModels(candles, result);
  return result;
}
