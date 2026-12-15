/**
 * ICT/SMC Live Engine Core
 *
 * Pure deterministic TypeScript with NO Node.js dependencies.
 * Importable by both server (Node) and web (browser + Web Worker).
 *
 * Architecture:
 * - update(state, closedCandle)  -> confirmed marks (never repaint)
 * - preview(state, formingCandle) -> provisional marks (status="provisional", never persisted)
 * - State machines for entry models (sweep->MSS->FVG/OB, Silver Bullet, Unicorn, Turtle Soup)
 * - Top-down liquidity context passed from server (1D->4H->1H pools)
 */

// ============================================================================
// Types (serializable, no circular refs)
// ============================================================================

export interface CoreCandle {
  ts: number;           // epoch ms (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type CoreDirection = 'long' | 'short' | 'neutral';
export type CoreTrend = 'bullish' | 'bearish' | 'range';
export type MarkerStatus = 'fresh' | 'tested' | 'mitigated' | 'invalidated' | 'provisional';

export interface PriceRange {
  top: number;
  bottom: number;
  mid: number;
}

export interface TimeRange {
  start: number;        // epoch ms
  end: number | null;   // null if still forming/relevant
}

export interface CoreMarker {
  id: string;
  kind: MarkerKind;
  timeframe: string;
  direction: CoreDirection;
  priceRange: PriceRange;
  timeRange: TimeRange;
  status: MarkerStatus;
  confirmedAt: number;  // epoch ms when confirmed (immutable for confirmed)
  reason: string;
  htfAligned?: boolean;
  htfTrend?: CoreTrend;
  // Liquidity pool fields
  poolWeight?: number;
  poolStatus?: 'untouched' | 'swept' | 'taken';
  poolTouches?: number;
  poolSource?: string;
  // Provisional fields
  provisionalAt?: number; // epoch ms when provisional (for TTL cleanup)
}

export type MarkerKind =
  | 'swing_high'
  | 'swing_low'
  | 'bos'
  | 'choch'
  | 'fvg'
  | 'ob'
  | 'breaker'
  | 'eqh'
  | 'eql'
  | 'liquidity_pool_1d'
  | 'liquidity_pool_4h'
  | 'liquidity_pool_1h'
  | 'liquidity_pool'
  | 'sweep'
  | 'premium'
  | 'discount'
  | 'equilibrium'
  | 'internal_trigger'
  | 'session_level'
  | 'pd_array';

export interface HTFContext {
  timeframe: string;
  bias: 'bullish' | 'bearish' | 'range' | 'limited';
  trend: CoreTrend;
  dealingRange: { high: number; low: number; equilibrium: number } | null;
  pools: LiquidityPool[];
  pois: Array<{ type: 'ob' | 'fvg'; direction: CoreDirection; priceRange: PriceRange; startTs: number }>;
  limitedData: boolean;
}

export interface LiquidityPool {
  id: string;
  price: number;
  timeframe: string;
  source: 'swing_high' | 'swing_low' | 'equal_highs' | 'equal_lows' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'session_high' | 'session_low';
  weight: number;
  status: 'untouched' | 'swept' | 'taken';
  touches: number;
  formedAt: number;
  sweptAt?: number;
  takenAt?: number;
  reason: string;
}

export interface TopDownLiquidity {
  contexts: Map<string, HTFContext>;
  pools: LiquidityPool[]; // ranked by weight desc, then nearness
  setupFlow: SetupFlow | null;
}

export interface SetupFlow {
  symbol: string;
  timeframe: string;
  direction: CoreDirection;
  entry: number;
  stop: number;
  target: number;
  rr: number;
  confidence: number;
  htfAlignment: { '1d': boolean; '4h': boolean; '1h': boolean };
  sweptPool: LiquidityPool | null;
  entryPOI: { type: 'ob' | 'fvg'; priceRange: PriceRange; startTs: number } | null;
}

// ============================================================================
// Config (weights, thresholds)
// ============================================================================

export interface EngineConfig {
  lookback: number;              // max bars per TF (default 500)
  swingSize: number;             // fractal swing lookback (default 3)
  atrPeriod: number;             // ATR period (default 14)
  // Pool weights
  poolWeight1D: number;          // default 4
  poolWeight4H: number;          // default 3
  poolWeight1H: number;          // default 2
  poolWeightInternal: number;    // default 0.5 (15m triggers)
  equalClusterToleranceAtrFraction: number; // 0.25
  equalClusterMinAtrMultiplier: number;     // 0.0005 (0.05% of price)
  minEqualTouches: number;       // 2
  touchBonusWeight: number;      // 0.5 per extra touch
  min1dBarsForBias: number;      // 60
  // Session hours (UTC)
  sessions: {
    asia: { start: number; end: number };
    london: { start: number; end: number };
    ny: { start: number; end: number };
  };
  // Provisional marker TTL (ms) - auto-cleanup if not confirmed
  provisionalTtlMs: number;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  lookback: 500,
  swingSize: 3,
  atrPeriod: 14,
  poolWeight1D: 4,
  poolWeight4H: 3,
  poolWeight1H: 2,
  poolWeightInternal: 0.5,
  equalClusterToleranceAtrFraction: 0.25,
  equalClusterMinAtrMultiplier: 0.0005,
  minEqualTouches: 2,
  touchBonusWeight: 0.5,
  min1dBarsForBias: 60,
  sessions: {
    asia: { start: 0, end: 8 },
    london: { start: 8, end: 16 },
    ny: { start: 13, end: 21 },
  },
  provisionalTtlMs: 5 * 60 * 1000, // 5 minutes
};

// ============================================================================
// Utility functions
// ============================================================================

export function roundPrice(value: number): number {
  return Number(value.toFixed(8));
}

export function generateId(...parts: (string | number)[]): string {
  const str = parts.join(':');
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return `${Math.abs(hash).toString(36)}`;
}

export function isValidCandle(c: CoreCandle): boolean {
  const { open, high, low, close } = c;
  return (
    Number.isFinite(open) && open > 0 &&
    Number.isFinite(high) && high > 0 &&
    Number.isFinite(low) && low > 0 &&
    Number.isFinite(close) && close > 0 &&
    high >= low &&
    open >= low && open <= high &&
    close >= low && close <= high &&
    !(open === high && high === low && low === close)
  );
}

export function sortAndDedupe(candles: CoreCandle[]): CoreCandle[] {
  const byTs = new Map<number, CoreCandle>();
  for (const c of candles) {
    if (!isValidCandle(c)) continue;
    byTs.set(c.ts, c);
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

// ============================================================================
// ATR calculation
// ============================================================================

export function averageTrueRange(candles: CoreCandle[], period = 14): number {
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

export function getTolerance(candles: CoreCandle[], config: EngineConfig): number {
  const atr = averageTrueRange(candles, config.atrPeriod);
  const lastClose = Math.abs(candles.at(-1)?.close ?? 1);
  return Math.max(atr * config.equalClusterToleranceAtrFraction, lastClose * config.equalClusterMinAtrMultiplier);
}

// ============================================================================
// Swing detection
// ============================================================================

export interface Swing {
  index: number;
  price: number;
  kind: 'high' | 'low';
}

export function detectSwings(candles: CoreCandle[], n: number): Swing[] {
  if (n < 1 || candles.length < n * 2 + 1) return [];
  const found: Swing[] = [];
  for (let i = n; i < candles.length - n; i++) {
    const current = candles[i];
    const left = candles.slice(i - n, i);
    const right = candles.slice(i + 1, i + n + 1);
    if (left.every((c) => current.high > c.high) && right.every((c) => current.high >= c.high)) {
      found.push({ index: i, price: current.high, kind: 'high' });
    }
    if (left.every((c) => current.low < c.low) && right.every((c) => current.low <= c.low)) {
      found.push({ index: i, price: current.low, kind: 'low' });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

export function clusterSwings(swings: Swing[], tolerance: number): Array<{ price: number; count: number; lastIndex: number; kind: 'high' | 'low' }> {
  const clusters: Array<{ prices: number[]; lastIndex: number; kind: 'high' | 'low' }> = [];
  for (const swing of swings) {
    const match = clusters.find(
      (c) => c.kind === swing.kind && Math.abs(c.prices[0] - swing.price) <= tolerance,
    );
    if (match) {
      match.prices.push(swing.price);
      match.lastIndex = Math.max(match.lastIndex, swing.index);
    } else {
      clusters.push({ prices: [swing.price], lastIndex: swing.index, kind: swing.kind });
    }
  }
  return clusters.map((c) => ({
    price: roundPrice(c.kind === 'high' ? Math.max(...c.prices) : Math.min(...c.prices)),
    count: c.prices.length,
    lastIndex: c.lastIndex,
    kind: c.kind,
  }));
}

// ============================================================================
// Structure (BOS/CHoCH) detection
// ============================================================================

export interface StructureEvent {
  type: 'BOS' | 'CHoCH';
  price: number;
  ts: number;
  eventIndex: number;
  direction: CoreDirection;
  originSwingPrice: number;
}

export function findStructure(
  candles: CoreCandle[],
  swings: Swing[],
): { events: StructureEvent[]; trend: CoreTrend } {
  const events: StructureEvent[] = [];
  let lastHigh: Swing | undefined;
  let lastLow: Swing | undefined;
  let trend: CoreTrend = 'range';

  const swingsByIndex = new Map<number, Swing[]>();
  for (const s of swings) {
    const list = swingsByIndex.get(s.index) ?? [];
    list.push(s);
    swingsByIndex.set(s.index, list);
  }

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];

    if (lastHigh && candle.close > lastHigh.price && i > lastHigh.index) {
      const type: 'BOS' | 'CHoCH' = trend === 'bearish' ? 'CHoCH' : 'BOS';
      const recentLow = [...swings].reverse().find((p) => p.kind === 'low' && p.index <= i);
      const originLow = recentLow?.price ?? Math.min(...candles.slice(lastHigh.index, i + 1).map((c) => c.low));
      events.push({
        type,
        price: roundPrice(lastHigh.price),
        ts: candle.ts,
        eventIndex: i,
        direction: 'long',
        originSwingPrice: originLow,
      });
      trend = 'bullish';
      lastHigh = undefined;
    } else if (lastLow && candle.close < lastLow.price && i > lastLow.index) {
      const type: 'BOS' | 'CHoCH' = trend === 'bullish' ? 'CHoCH' : 'BOS';
      const recentHigh = [...swings].reverse().find((p) => p.kind === 'high' && p.index <= i);
      const originHigh = recentHigh?.price ?? Math.max(...candles.slice(lastLow.index, i + 1).map((c) => c.high));
      events.push({
        type,
        price: roundPrice(lastLow.price),
        ts: candle.ts,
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

// ============================================================================
// Zones (FVG/OB)
// ============================================================================

export interface Zone {
  type: 'fvg' | 'ob';
  top: number;
  bottom: number;
  direction: CoreDirection;
  mitigated: boolean;
  startTs: number;
  formedIndex: number;
}

export function findZones(candles: CoreCandle[], structure: StructureEvent[]): Zone[] {
  const zones: Zone[] = [];

  // FVGs (3-candle imbalance)
  for (let i = 0; i < candles.length - 2; i++) {
    const first = candles[i];
    const third = candles[i + 2];
    if (first.high < third.low) {
      zones.push({
        type: 'fvg',
        top: roundPrice(third.low),
        bottom: roundPrice(first.high),
        direction: 'long',
        mitigated: false,
        startTs: first.ts,
        formedIndex: i + 2,
      });
    } else if (first.low > third.high) {
      zones.push({
        type: 'fvg',
        top: roundPrice(first.low),
        bottom: roundPrice(third.high),
        direction: 'short',
        mitigated: false,
        startTs: first.ts,
        formedIndex: i + 2,
      });
    }
  }

  // OBs (last opposite-colour candle before BOS/CHoCH)
  const seenObKeys = new Set<string>();
  for (const event of structure) {
    const startSearch = event.eventIndex - 1;
    const minSearch = Math.max(0, event.eventIndex - 12);
    for (let j = startSearch; j >= minSearch; j--) {
      const candidate = candles[j];
      const isOpposite =
        event.direction === 'long'
          ? candidate.close < candidate.open
          : candidate.close > candidate.open;
      if (!isOpposite) continue;

      const startTs = candidate.ts;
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

  // Sort by formation, keep last 24, then compute mitigation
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

// ============================================================================
// Dealing range / equilibrium
// ============================================================================

export interface DealingRange {
  high: number;
  low: number;
  equilibrium: number;
}

export function computeDealingRange(candles: CoreCandle[], swings: Swing[]): DealingRange | null {
  if (candles.length === 0) return null;
  const recentHigh = [...swings].reverse().find((p) => p.kind === 'high');
  const recentLow = [...swings].reverse().find((p) => p.kind === 'low');

  const high = recentHigh
    ? Math.max(recentHigh.price, ...candles.slice(recentHigh.index).map((c) => c.high))
    : Math.max(...candles.map((c) => c.high));
  const low = recentLow
    ? Math.min(recentLow.price, ...candles.slice(recentLow.index).map((c) => c.low))
    : Math.min(...candles.map((c) => c.low));

  if (high <= low) {
    const fullHigh = Math.max(...candles.map((c) => c.high));
    const fullLow = Math.min(...candles.map((c) => c.low));
    return { high: roundPrice(fullHigh), low: roundPrice(fullLow), equilibrium: roundPrice((fullHigh + fullLow) / 2) };
  }
  return { high: roundPrice(high), low: roundPrice(low), equilibrium: roundPrice((high + low) / 2) };
}

// ============================================================================
// Liquidity pools (internal engine level)
// ============================================================================

export interface InternalLiquidity {
  price: number;
  swept: boolean;
  side: 'high' | 'low';
  formedIndex: number;
  sweptIndex: number | null;
  source: 'equal' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'swing';
}

function getIsoWeekKey(ts: number): string {
  const utc = new Date(ts);
  utc.setUTCHours(0, 0, 0, 0);
  const day = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() - day + 1);
  return utc.toISOString().slice(0, 10);
}

function computePeriodHighLow(
  candles: CoreCandle[],
  getKey: (ts: number) => string,
): { prevHigh: number; prevLow: number; currentStartIndex: number } | null {
  if (candles.length === 0) return null;
  const groups: Array<{ key: string; startIndex: number; high: number; low: number }> = [];
  for (let i = 0; i < candles.length; i++) {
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
  return { prevHigh: roundPrice(prev.high), prevLow: roundPrice(prev.low), currentStartIndex: prev.startIndex };
}

export function findInternalLiquidity(
  candles: CoreCandle[],
  swings: Swing[],
  tolerance: number,
): InternalLiquidity[] {
  const candidates: InternalLiquidity[] = [];
  const clusters = clusterSwings(swings, tolerance);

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

  const prevDay = computePeriodHighLow(candles, (ts) => new Date(ts).toISOString().slice(0, 10));
  if (prevDay) {
    candidates.push(
      { price: prevDay.prevHigh, swept: false, side: 'high', formedIndex: prevDay.currentStartIndex - 1, sweptIndex: null, source: 'pdh' },
      { price: prevDay.prevLow, swept: false, side: 'low', formedIndex: prevDay.currentStartIndex - 1, sweptIndex: null, source: 'pdl' },
    );
  }

  const prevWeek = computePeriodHighLow(candles, getIsoWeekKey);
  if (prevWeek) {
    candidates.push(
      { price: prevWeek.prevHigh, swept: false, side: 'high', formedIndex: prevWeek.currentStartIndex - 1, sweptIndex: null, source: 'pwh' },
      { price: prevWeek.prevLow, swept: false, side: 'low', formedIndex: prevWeek.currentStartIndex - 1, sweptIndex: null, source: 'pwl' },
    );
  }

  for (const point of swings) {
    const exists = candidates.some((l) => l.side === point.kind && Math.abs(l.price - point.price) <= tolerance);
    if (!exists) {
      candidates.push({
        price: roundPrice(point.price),
        swept: false,
        side: point.kind,
        formedIndex: point.index,
        sweptIndex: null,
        source: 'swing',
      });
    }
  }

  for (const level of candidates) {
    for (let i = Math.max(0, level.formedIndex + 1); i < candles.length; i++) {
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

  return candidates.slice(-20);
}

// ============================================================================
// Session high/low
// ============================================================================

function findSessionHighLow(
  candles: CoreCandle[],
  sessionStartHour: number,
  sessionEndHour: number,
): { high: number; low: number; highIndex: number; lowIndex: number } | null {
  if (candles.length === 0) return null;
  let sessionHigh = -Infinity;
  let sessionLow = Infinity;
  let highIndex = -1;
  let lowIndex = -1;
  let currentSessionStart = -1;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const hour = new Date(c.ts).getUTCHours();

    if (hour === sessionStartHour) {
      if (currentSessionStart >= 0 && sessionHigh > sessionLow) {
        return { high: sessionHigh, low: sessionLow, highIndex, lowIndex };
      }
      currentSessionStart = i;
      sessionHigh = c.high;
      sessionLow = c.low;
      highIndex = i;
      lowIndex = i;
    } else if (currentSessionStart >= 0 && hour >= sessionStartHour && hour < sessionEndHour) {
      if (c.high > sessionHigh) { sessionHigh = c.high; highIndex = i; }
      if (c.low < sessionLow) { sessionLow = c.low; lowIndex = i; }
    }
  }

  if (currentSessionStart >= 0 && sessionHigh > sessionLow) {
    return { high: sessionHigh, low: sessionLow, highIndex, lowIndex };
  }
  return null;
}

// ============================================================================
// Determine pool status (untouched/swept/taken) - CLOSED CANDLES ONLY
// ============================================================================

export function determinePoolStatus(
  poolPrice: number,
  poolSide: 'high' | 'low',
  candles: CoreCandle[],
  formedIndex: number,
): { status: 'untouched' | 'swept' | 'taken'; sweptAt?: number; takenAt?: number } {
  let status: 'untouched' | 'swept' | 'taken' = 'untouched';
  let sweptAt: number | undefined;
  let takenAt: number | undefined;

  for (let i = formedIndex + 1; i < candles.length; i++) {
    const c = candles[i];
    const wickedBeyond = poolSide === 'high' ? c.high > poolPrice : c.low < poolPrice;
    const closedBeyond = poolSide === 'high' ? c.close > poolPrice : c.close < poolPrice;

    if (wickedBeyond && !closedBeyond && status === 'untouched') {
      status = 'swept';
      sweptAt = c.ts;
    } else if (closedBeyond) {
      status = 'taken';
      takenAt = c.ts;
      break;
    }
  }

  return { status, sweptAt, takenAt };
}

// ============================================================================
// Top-Down Liquidity Analysis (1D -> 4H -> 1H -> 15m)
// ============================================================================

function getPoolWeight(timeframe: string, config: EngineConfig): number {
  switch (timeframe) {
    case '1d': return config.poolWeight1D;
    case '4h': return config.poolWeight4H;
    case '1h': return config.poolWeight1H;
    case '15m': return config.poolWeightInternal;
    default: return 0;
  }
}

function extractPoolsFromOutput(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: CoreCandle[],
  config: EngineConfig,
): LiquidityPool[] {
  const pools: LiquidityPool[] = [];
  const weight = getPoolWeight(timeframe, config);
  if (weight === 0) return pools; // 15m = no pools

  const atr = averageTrueRange(candles, config.atrPeriod);
  const lastClose = Math.abs(candles.at(-1)?.close ?? 1);
  const tolerance = Math.max(atr * config.equalClusterToleranceAtrFraction, lastClose * config.equalClusterMinAtrMultiplier);

  // Equal highs/lows
  const eqLevel = output.levels.find((l) => l.type === 'equilibrium');
  const eqPrice = eqLevel?.price ?? lastClose;

  const equalHighs = output.levels.filter((l) => l.type === 'equal' && l.price >= eqPrice);
  const equalLows = output.levels.filter((l) => l.type === 'equal' && l.price < eqPrice);

  const highClusters = clusterLevels(equalHighs, tolerance);
  for (const cluster of highClusters) {
    if (cluster.count >= config.minEqualTouches) {
      const swingIndex = findSwingIndex(candles, cluster.price, 'high');
      if (swingIndex >= 0) {
        const { status, sweptAt, takenAt } = determinePoolStatus(cluster.price, 'high', candles, swingIndex);
        const finalWeight = (status === 'swept' || status === 'taken') ? 0 : weight + (cluster.count - 1) * config.touchBonusWeight;
        pools.push({
          id: `pool_${symbol}_${timeframe}_eqh_${cluster.price.toFixed(5)}`.replace('.', ''),
          price: cluster.price,
          timeframe,
          source: 'equal_highs',
          weight: finalWeight,
          status,
          touches: cluster.count,
          formedAt: candles[swingIndex]?.ts ?? Date.now(),
          sweptAt,
          takenAt,
          reason: `${timeframe} equal highs (${cluster.count} touches), ${status}, ${status === 'untouched' ? 'above' : status === 'swept' ? 'swept' : 'taken'} price`,
        });
      }
    }
  }

  const lowClusters = clusterLevels(equalLows, tolerance);
  for (const cluster of lowClusters) {
    if (cluster.count >= config.minEqualTouches) {
      const swingIndex = findSwingIndex(candles, cluster.price, 'low');
      if (swingIndex >= 0) {
        const { status, sweptAt, takenAt } = determinePoolStatus(cluster.price, 'low', candles, swingIndex);
        const finalWeight = (status === 'swept' || status === 'taken') ? 0 : weight + (cluster.count - 1) * config.touchBonusWeight;
        pools.push({
          id: `pool_${symbol}_${timeframe}_eql_${cluster.price.toFixed(5)}`.replace('.', ''),
          price: cluster.price,
          timeframe,
          source: 'equal_lows',
          weight: finalWeight,
          status,
          touches: cluster.count,
          formedAt: candles[swingIndex]?.ts ?? Date.now(),
          sweptAt,
          takenAt,
          reason: `${timeframe} equal lows (${cluster.count} touches), ${status}, ${status === 'untouched' ? 'below' : status === 'swept' ? 'swept' : 'taken'} price`,
        });
      }
    }
  }

  // Swing highs/lows
  const swingHighs = output.levels.filter((l) => l.type === 'swing_high' || l.type === 'resistance');
  const swingLows = output.levels.filter((l) => l.type === 'swing_low' || l.type === 'support');

  for (const level of swingHighs) {
    const inCluster = highClusters.some((c) => Math.abs(c.price - level.price) <= tolerance);
    if (!inCluster) {
      const swingIndex = findSwingIndex(candles, level.price, 'high');
      if (swingIndex >= 0) {
        const { status, sweptAt, takenAt } = determinePoolStatus(level.price, 'high', candles, swingIndex);
        const finalWeight = (status === 'swept' || status === 'taken') ? 0 : weight;
        pools.push({
          id: `pool_${symbol}_${timeframe}_swing_high_${level.price.toFixed(5)}`.replace('.', ''),
          price: level.price,
          timeframe,
          source: 'swing_high',
          weight: finalWeight,
          status,
          touches: 1,
          formedAt: candles[swingIndex]?.ts ?? Date.now(),
          sweptAt,
          takenAt,
          reason: `${timeframe} swing high, ${status}, ${status === 'untouched' ? 'above' : status === 'swept' ? 'swept' : 'taken'} price`,
        });
      }
    }
  }

  for (const level of swingLows) {
    const inCluster = lowClusters.some((c) => Math.abs(c.price - level.price) <= tolerance);
    if (!inCluster) {
      const swingIndex = findSwingIndex(candles, level.price, 'low');
      if (swingIndex >= 0) {
        const { status, sweptAt, takenAt } = determinePoolStatus(level.price, 'low', candles, swingIndex);
        const finalWeight = (status === 'swept' || status === 'taken') ? 0 : weight;
        pools.push({
          id: `pool_${symbol}_${timeframe}_swing_low_${level.price.toFixed(5)}`.replace('.', ''),
          price: level.price,
          timeframe,
          source: 'swing_low',
          weight: finalWeight,
          status,
          touches: 1,
          formedAt: candles[swingIndex]?.ts ?? Date.now(),
          sweptAt,
          takenAt,
          reason: `${timeframe} swing low, ${status}, ${status === 'untouched' ? 'below' : status === 'swept' ? 'swept' : 'taken'} price`,
        });
      }
    }
  }

  // PDH/PDL, PWH/PWL
  for (const level of output.levels) {
    if (['pdh', 'pdl', 'pwh', 'pwl'].includes(level.type)) {
      const side = level.type.endsWith('h') ? 'high' : 'low';
      const swingIndex = findSwingIndex(candles, level.price, side);
      if (swingIndex >= 0) {
        const { status, sweptAt, takenAt } = determinePoolStatus(level.price, side, candles, swingIndex);
        const finalWeight = (status === 'swept' || status === 'taken') ? 0 : weight;
        const sourceMap: Record<string, LiquidityPool['source']> = { pdh: 'pdh', pdl: 'pdl', pwh: 'pwh', pwl: 'pwl' };
        pools.push({
          id: `pool_${symbol}_${timeframe}_${level.type}_${level.price.toFixed(5)}`.replace('.', ''),
          price: level.price,
          timeframe,
          source: sourceMap[level.type],
          weight: finalWeight,
          status,
          touches: 1,
          formedAt: candles[swingIndex]?.ts ?? Date.now(),
          sweptAt,
          takenAt,
          reason: `${timeframe} ${level.type.toUpperCase()}, ${status}, ${side === 'high' ? 'above' : 'below'} price`,
        });
      }
    }
  }

  // Session highs/lows
  for (const [sessionName, session] of Object.entries(config.sessions)) {
    const sessionHL = findSessionHighLow(candles, session.start, session.end);
    if (sessionHL) {
      const { status: highStatus, sweptAt: highSwept, takenAt: highTaken } = determinePoolStatus(sessionHL.high, 'high', candles, sessionHL.highIndex);
      const highWeight = (highStatus === 'swept' || highStatus === 'taken') ? 0 : weight;
      pools.push({
        id: `pool_${symbol}_${timeframe}_session_high_${sessionName}_${sessionHL.high.toFixed(5)}`.replace('.', ''),
        price: sessionHL.high,
        timeframe,
        source: 'session_high',
        weight: highWeight,
        status: highStatus,
        touches: 1,
        formedAt: candles[sessionHL.highIndex]?.ts ?? Date.now(),
        sweptAt: highSwept,
        takenAt: highTaken,
        reason: `${timeframe} ${sessionName} session high, ${highStatus}, ${highStatus === 'untouched' ? 'above' : highStatus === 'swept' ? 'swept' : 'taken'} price`,
      });

      const { status: lowStatus, sweptAt: lowSwept, takenAt: lowTaken } = determinePoolStatus(sessionHL.low, 'low', candles, sessionHL.lowIndex);
      const lowWeight = (lowStatus === 'swept' || lowStatus === 'taken') ? 0 : weight;
      pools.push({
        id: `pool_${symbol}_${timeframe}_session_low_${sessionName}_${sessionHL.low.toFixed(5)}`.replace('.', ''),
        price: sessionHL.low,
        timeframe,
        source: 'session_low',
        weight: lowWeight,
        status: lowStatus,
        touches: 1,
        formedAt: candles[sessionHL.lowIndex]?.ts ?? Date.now(),
        sweptAt: lowSwept,
        takenAt: lowTaken,
        reason: `${timeframe} ${sessionName} session low, ${lowStatus}, ${lowStatus === 'untouched' ? 'below' : lowStatus === 'swept' ? 'swept' : 'taken'} price`,
      });
    }
  }

  return pools;
}

function clusterLevels(
  levels: Array<{ type: string; price: number }>,
  tolerance: number,
): Array<{ price: number; count: number; lastIndex: number }> {
  const clusters: Array<{ prices: number[]; lastIndex: number }> = [];
  for (const level of levels) {
    const match = clusters.find((c) => Math.abs(c.prices[0] - level.price) <= tolerance);
    if (match) {
      match.prices.push(level.price);
    } else {
      clusters.push({ prices: [level.price], lastIndex: 0 });
    }
  }
  return clusters.map((c) => ({
    price: c.prices.reduce((a, b) => a + b, 0) / c.prices.length,
    count: c.prices.length,
    lastIndex: c.lastIndex,
  }));
}

function findSwingIndex(candles: CoreCandle[], price: number, side: 'high' | 'low'): number {
  const tolerance = price * 0.0001;
  for (let i = candles.length - 1; i >= 0; i--) {
    const c = candles[i];
    const levelPrice = side === 'high' ? c.high : c.low;
    if (Math.abs(levelPrice - price) <= tolerance) return i;
  }
  return -1;
}

// ============================================================================
// HTF Context computation
// ============================================================================

export interface EngineOutput {
  symbol: string;
  timeframe: string;
  trend: CoreTrend;
  levels: Array<{ type: string; price: number }>;
  zones: Zone[];
  liquidity: InternalLiquidity[];
  structure: StructureEvent[];
  setups: Array<{ direction: CoreDirection; entry: number; stop: number; targets: number[]; rr: number; confidence?: number }>;
  htfTrend?: CoreTrend;
}

export function analyzeCore(
  symbol: string,
  timeframe: string,
  candles: CoreCandle[],
  config: EngineConfig = DEFAULT_ENGINE_CONFIG,
): EngineOutput {
  const validCandles = sortAndDedupe(candles).slice(-config.lookback);
  const tolerance = getTolerance(validCandles, config);
  const swings = detectSwings(validCandles, config.swingSize);
  const { events: structure, trend } = findStructure(validCandles, swings);
  const zones = findZones(validCandles, structure);
  const liquidity = findInternalLiquidity(validCandles, swings, tolerance);
  const dealingRange = computeDealingRange(validCandles, swings);

  // Levels
  const levels: Array<{ type: string; price: number }> = [];
  const swingClusters = clusterSwings(swings, tolerance);
  for (const cluster of swingClusters) {
    if (cluster.count >= 2) {
      levels.push({ type: cluster.kind === 'high' ? 'resistance' : 'support', price: cluster.price });
    }
  }
  for (const item of liquidity) {
    if (['pdh', 'pdl', 'pwh', 'pwl'].includes(item.source)) {
      levels.push({ type: item.source, price: item.price });
    }
  }
  for (const point of swings.slice(-8)) {
    levels.push({ type: point.kind === 'high' ? 'swing_high' : 'swing_low', price: roundPrice(point.price) });
  }
  if (dealingRange) {
    levels.push({ type: 'equilibrium', price: dealingRange.equilibrium });
  }

  // Equal highs/lows
  for (const cluster of swingClusters) {
    if (cluster.count >= 2) {
      levels.push({ type: 'equal', price: cluster.price });
    }
  }

  // Setups (simplified from ictSmc.ts buildSetup)
  const setups = buildSetup(validCandles, trend, swings, zones, liquidity, structure, dealingRange?.equilibrium ?? null);

  return { symbol, timeframe, trend, levels, zones, liquidity, structure, setups, htfTrend: trend };
}

function buildSetup(
  candles: CoreCandle[],
  trend: CoreTrend,
  swings: Swing[],
  zones: Zone[],
  liquidity: InternalLiquidity[],
  structure: StructureEvent[],
  equilibrium: number | null,
): EngineOutput['setups'] {
  const last = candles.at(-1);
  if (!last || equilibrium === null || zones.length === 0 || trend === 'range') return [];

  const direction: CoreDirection = trend === 'bullish' ? 'long' : 'short';
  const choch = [...structure].reverse().find((e) => e.type === 'CHoCH' && e.direction === direction);
  if (!choch) return [];

  const requiredSweepSide: 'high' | 'low' = direction === 'long' ? 'low' : 'high';
  const sweep = liquidity.find((l) => l.side === requiredSweepSide && l.swept && l.sweptIndex !== null && l.sweptIndex! <= choch.eventIndex);
  if (!sweep || sweep.sweptIndex === null) return [];

  const candidateZones = [...zones].reverse().filter((z) => {
    if (z.direction !== direction || z.mitigated) return false;
    if (z.formedIndex < sweep.sweptIndex!) return false;
    const inHalf = direction === 'long' ? z.bottom <= equilibrium : z.top >= equilibrium;
    if (!inHalf) return false;
    return direction === 'long' ? last.close >= z.bottom : last.close <= z.top;
  });

  const zone = candidateZones[0];
  if (!zone) return [];

  const entry = last.close >= zone.bottom && last.close <= zone.top
    ? last.close
    : direction === 'long'
      ? zone.top
      : zone.bottom;

  const recentStopSwing = [...swings].reverse().find(
    (p) => p.kind === (direction === 'long' ? 'low' : 'high') && p.index <= choch.eventIndex,
  );

  const sweepLow = Math.min(...candles.slice(sweep.sweptIndex, choch.eventIndex + 1).map((c) => c.low));
  const sweepHigh = Math.max(...candles.slice(sweep.sweptIndex, choch.eventIndex + 1).map((c) => c.high));

  const stop = direction === 'long'
    ? Math.min(choch.originSwingPrice, recentStopSwing?.price ?? choch.originSwingPrice, sweepLow, zone.bottom)
    : Math.max(choch.originSwingPrice, recentStopSwing?.price ?? choch.originSwingPrice, sweepHigh, zone.top);

  const risk = direction === 'long' ? entry - stop : stop - entry;
  if (!Number.isFinite(risk) || risk <= 0) return [];

  const opposingSide: 'high' | 'low' = direction === 'long' ? 'high' : 'low';
  const allOpposing = liquidity.filter((l) => l.side === opposingSide && l.formedIndex <= choch.eventIndex && (direction === 'long' ? l.price > entry : l.price < entry));
  const poolOpposing = allOpposing.filter((l) => l.source !== 'swing');
  const opposingCandidates = poolOpposing.length > 0 ? poolOpposing : allOpposing;
  const opposingTargets = opposingCandidates.sort((a, b) => {
    if (a.swept !== b.swept) return a.swept ? 1 : -1;
    return direction === 'long' ? a.price - b.price : b.price - a.price;
  });

  const nextTarget = opposingTargets[0];
  if (!nextTarget) return [];

  const reward = Math.abs(nextTarget.price - entry);
  const rr = roundPrice(reward / risk);
  if (!Number.isFinite(rr) || rr < 1.5) return [];

  return [{ direction, entry: roundPrice(entry), stop: roundPrice(stop), targets: [roundPrice(nextTarget.price)], rr }];
}

export function computeHTFContext(
  symbol: string,
  timeframe: string,
  candles: CoreCandle[],
  config: EngineConfig = DEFAULT_ENGINE_CONFIG,
): HTFContext {
  const output = analyzeCore(symbol, timeframe, candles, config);
  const limitedData = timeframe === '1d' && candles.length < config.min1dBarsForBias;
  let bias: HTFContext['bias'] = output.trend;
  if (limitedData) bias = 'limited';

  const eqLevel = output.levels.find((l) => l.type === 'equilibrium');
  const swingHighs = output.levels.filter((l) => l.type === 'swing_high' || l.type === 'resistance');
  const swingLows = output.levels.filter((l) => l.type === 'swing_low' || l.type === 'support');
  const high = swingHighs.length > 0 ? Math.max(...swingHighs.map((l) => l.price)) : null;
  const low = swingLows.length > 0 ? Math.min(...swingLows.map((l) => l.price)) : null;
  let dealingRange: HTFContext['dealingRange'] = null;
  if (eqLevel && high !== null && low !== null && high > low) {
    dealingRange = { high, low, equilibrium: eqLevel.price };
  }

  const pois = output.zones.filter((z) => !z.mitigated).map((z) => ({
    type: z.type,
    direction: z.direction,
    priceRange: { top: z.top, bottom: z.bottom, mid: (z.top + z.bottom) / 2 },
    startTs: z.startTs,
  }));

  const pools = extractPoolsFromOutput(symbol, timeframe, output, candles, config);

  return { timeframe, trend: output.trend, dealingRange, bias, pools, pois, limitedData };
}

export function runTopDownAnalysis(
  symbol: string,
  candles15m: CoreCandle[],
  candles1h: CoreCandle[],
  candles4h: CoreCandle[],
  candles1d: CoreCandle[],
  config: EngineConfig = DEFAULT_ENGINE_CONFIG,
): TopDownLiquidity {
  const contexts = new Map<string, HTFContext>();

  const ctx1d = computeHTFContext(symbol, '1d', candles1d, config);
  contexts.set('1d', ctx1d);

  const ctx4h = computeHTFContext(symbol, '4h', candles4h, config);
  if (ctx1d.bias !== 'limited' && ctx1d.bias !== 'range') ctx4h.bias = ctx1d.bias;
  contexts.set('4h', ctx4h);

  const ctx1h = computeHTFContext(symbol, '1h', candles1h, config);
  const higherBias = ctx4h.bias !== 'limited' ? ctx4h.bias : ctx1d.bias;
  if (higherBias !== 'limited' && higherBias !== 'range') ctx1h.bias = higherBias;
  contexts.set('1h', ctx1h);

  const ctx15m = computeHTFContext(symbol, '15m', candles15m, config);
  const ltfBias = ctx1h.bias !== 'limited' ? ctx1h.bias : higherBias;
  if (ltfBias !== 'limited' && ltfBias !== 'range') ctx15m.bias = ltfBias;
  contexts.set('15m', ctx15m);

  const allPools: LiquidityPool[] = [];
  for (const tf of ['1d', '4h', '1h']) {
    const ctx = contexts.get(tf);
    if (ctx) allPools.push(...ctx.pools);
  }

  const currentPrice = candles15m[candles15m.length - 1]?.close ?? 0;
  allPools.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    const aDist = Math.abs(a.price - currentPrice) / currentPrice;
    const bDist = Math.abs(b.price - currentPrice) / currentPrice;
    return aDist - bDist;
  });

  const setupFlow = determineSetupFlow(symbol, contexts, candles15m, allPools);

  return { contexts, pools: allPools, setupFlow };
}

function determineSetupFlow(
  symbol: string,
  contexts: Map<string, HTFContext>,
  candles15m: CoreCandle[],
  allPools: LiquidityPool[],
): SetupFlow | null {
  const ctx15m = contexts.get('15m');
  const ctx1h = contexts.get('1h');
  const ctx4h = contexts.get('4h');
  const ctx1d = contexts.get('1d');
  if (!ctx15m || !ctx1h || candles15m.length === 0) return null;

  const out15m = analyzeCore(symbol, '15m', candles15m);
  if (out15m.setups.length === 0) return null;

  const setup = out15m.setups[0];
  const direction = setup.direction;

  const requiredSide = direction === 'long' ? 'low' : 'high';
  const sweptPool = allPools.find(
    (p) =>
      p.timeframe === '1h' &&
      p.source !== 'session_high' && p.source !== 'session_low' &&
      ((requiredSide === 'low' && p.source.includes('low')) || (requiredSide === 'high' && p.source.includes('high'))) &&
      p.status === 'swept',
  ) ?? null;

  const eq = ctx15m.dealingRange?.equilibrium ?? 0;
  const entryPOI = ctx15m.pois.find((poi) => {
    if (poi.direction !== direction) return false;
    const mid = poi.priceRange.mid;
    return direction === 'long' ? mid <= eq : mid >= eq;
  }) ?? null;

  const opposingSide = direction === 'long' ? 'high' : 'low';
  const opposingPools = allPools
    .filter((p) => p.source.includes(opposingSide === 'high' ? 'high' : 'low'))
    .filter((p) => direction === 'long' ? p.price > setup.entry : p.price < setup.entry)
    .sort((a, b) => direction === 'long' ? a.price - b.price : b.price - a.price);
  const targetPool = opposingPools[0] ?? null;
  const target = targetPool?.price ?? setup.targets[0] ?? 0;

  let stop = setup.stop;
  if (sweptPool) {
    const sweepIdx = findSweepIndex(candles15m, sweptPool.price, requiredSide === 'low' ? 'low' : 'high');
    if (sweepIdx >= 0) {
      const sweepExtreme = requiredSide === 'low'
        ? Math.min(...candles15m.slice(sweepIdx).map((c) => c.low))
        : Math.max(...candles15m.slice(sweepIdx).map((c) => c.high));
      stop = direction === 'long' ? Math.min(setup.stop, sweepExtreme) : Math.max(setup.stop, sweepExtreme);
    }
  }

  const risk = direction === 'long' ? setup.entry - stop : stop - setup.entry;
  const reward = direction === 'long' ? target - setup.entry : setup.entry - target;
  const rr = risk > 0 ? reward / risk : 0;
  if (rr < 1.5) return null;

  const biasAligns = (bias: string | undefined, dir: CoreDirection) => {
    if (!bias || bias === 'range' || bias === 'limited') return true;
    return (bias === 'bullish' && dir === 'long') || (bias === 'bearish' && dir === 'short');
  };

  return {
    symbol,
    timeframe: '15m',
    direction,
    entry: setup.entry,
    stop,
    target,
    rr,
    confidence: setup.confidence ?? 50,
    htfAlignment: { '1d': biasAligns(ctx1d?.bias, direction), '4h': biasAligns(ctx4h?.bias, direction), '1h': biasAligns(ctx1h?.bias, direction) },
    sweptPool,
    entryPOI,
  };
}

function findSweepIndex(candles: CoreCandle[], poolPrice: number, side: 'high' | 'low'): number {
  for (let i = candles.length - 1; i >= 0; i--) {
    const c = candles[i];
    const wicked = side === 'high' ? c.high > poolPrice : c.low < poolPrice;
    const closed = side === 'high' ? c.close > poolPrice : c.close < poolPrice;
    if (wicked && !closed) return i;
    if (closed) return i;
  }
  return -1;
}

export function getRankedPoolsForView(pools: LiquidityPool[], currentPrice: number, maxPools = 8): LiquidityPool[] {
  return pools.filter((p) => p.weight > 0).sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    const aDist = Math.abs(a.price - currentPrice) / currentPrice;
    const bDist = Math.abs(b.price - currentPrice) / currentPrice;
    return aDist - bDist;
  }).slice(0, maxPools);
}

// ============================================================================
// Marker extraction
// ============================================================================

export function extractMarkers(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: CoreCandle[],
  maxMarkers = 8,
  options?: { liquidityPools?: LiquidityPool[]; htfContexts?: Map<string, HTFContext> },
): CoreMarker[] {
  const currentPrice = candles[candles.length - 1]?.close ?? 0;
  const timeframePriority: Record<string, number> = { '15m': 1, '1h': 2, '4h': 3, '1d': 4 };
  const lastCandleTs = candles[candles.length - 1]?.ts ?? Date.now();

  const dealingRange = output.levels.find((l) => l.type === 'equilibrium')?.price ?? null;
  const swingHighs = output.levels.filter((l) => l.type === 'swing_high' || l.type === 'resistance');
  const swingLows = output.levels.filter((l) => l.type === 'swing_low' || l.type === 'support');
  const high = swingHighs.length > 0 ? Math.max(...swingHighs.map((l) => l.price)) : null;
  const low = swingLows.length > 0 ? Math.min(...swingLows.map((l) => l.price)) : null;
  const dr = high !== null && low !== null ? { high, low } : null;

  const allMarkers: CoreMarker[] = [
    ...extractSwingMarkers(symbol, timeframe, output, candles, dealingRange, dr, lastCandleTs),
    ...(timeframe !== '15m' ? extractStructureMarkers(symbol, timeframe, output, candles, lastCandleTs) : []),
    ...extractZoneMarkers(symbol, timeframe, output, candles, lastCandleTs),
    ...extractLiquidityMarkers(symbol, timeframe, output, candles, lastCandleTs),
    ...extractDealingRangeMarkers(symbol, timeframe, output, candles, lastCandleTs),
    ...extractBreakerMarkers(symbol, timeframe, output, candles, lastCandleTs),
  ];

  if (options?.liquidityPools && options.liquidityPools.length > 0) {
    allMarkers.push(...extractLiquidityPoolMarkers(symbol, options.liquidityPools, currentPrice));
  }

  if (timeframe === '15m') {
    allMarkers.push(...extractInternalTriggerMarkers(symbol, timeframe, output, candles, currentPrice, lastCandleTs));
  }

  const ranked = rankMarkers(allMarkers, currentPrice, timeframePriority);
  return ranked.slice(0, maxMarkers);
}

// Helper functions for marker extraction
function extractSwingMarkers(
  symbol: string, timeframe: string, output: EngineOutput, candles: CoreCandle[],
  eq: number | null, dr: { high: number; low: number } | null, ts: number,
): CoreMarker[] {
  const markers: CoreMarker[] = [];
  for (const level of output.levels) {
    if (level.type === 'swing_high' || level.type === 'swing_low') {
      const isHigh = level.type === 'swing_high';
      markers.push({
        id: generateId(symbol, timeframe, isHigh ? 'swing_high' : 'swing_low', level.price, ts),
        kind: isHigh ? 'swing_high' : 'swing_low',
        timeframe,
        direction: 'neutral',
        priceRange: { top: level.price, bottom: level.price, mid: level.price },
        timeRange: { start: ts, end: null },
        status: 'fresh',
        confirmedAt: ts,
        reason: isHigh ? 'Fractal swing high' : 'Fractal swing low',
        htfTrend: output.htfTrend ?? 'range',
      });
    }
  }
  for (const level of output.levels) {
    if (level.type === 'equal') {
      const isHigh = level.price >= (eq ?? level.price);
      markers.push({
        id: generateId(symbol, timeframe, isHigh ? 'eqh' : 'eql', level.price, ts),
        kind: isHigh ? 'eqh' : 'eql',
        timeframe,
        direction: 'neutral',
        priceRange: { top: level.price, bottom: level.price, mid: level.price },
        timeRange: { start: ts, end: null },
        status: 'fresh',
        confirmedAt: ts,
        reason: isHigh ? 'Equal highs liquidity cluster' : 'Equal lows liquidity cluster',
        htfTrend: output.htfTrend ?? 'range',
      });
    }
  }
  return markers;
}

function extractStructureMarkers(
  symbol: string, timeframe: string, output: EngineOutput, candles: CoreCandle[], ts: number,
): CoreMarker[] {
  const markers: CoreMarker[] = [];
  for (const struct of output.structure) {
    const isChoch = struct.type === 'CHoCH';
    const kind: MarkerKind = isChoch ? 'choch' : 'bos';
    const direction: CoreDirection = isChoch ? 'long' : 'short';
    markers.push({
      id: generateId(symbol, timeframe, kind, struct.price, struct.ts),
      kind,
      timeframe,
      direction,
      priceRange: { top: struct.price, bottom: struct.price, mid: struct.price },
      timeRange: { start: struct.ts, end: null },
      status: 'fresh',
      confirmedAt: struct.ts,
      reason: isChoch ? `CHoCH at ${struct.price.toFixed(2)} — trend reversal` : `BOS at ${struct.price.toFixed(2)} — trend continuation`,
      htfTrend: output.htfTrend ?? 'range',
    });
  }
  return markers;
}

function extractZoneMarkers(
  symbol: string, timeframe: string, output: EngineOutput, candles: CoreCandle[], ts: number,
): CoreMarker[] {
  const markers: CoreMarker[] = [];
  for (const zone of output.zones) {
    const isFVG = zone.type === 'fvg';
    const kind: MarkerKind = isFVG ? 'fvg' : 'ob';
    const direction: CoreDirection = zone.direction;

    let status: MarkerStatus = zone.mitigated ? 'mitigated' : 'fresh';
    const lastCandle = candles[candles.length - 1];
    if (!zone.mitigated && lastCandle) {
      const tested = (direction === 'long' && lastCandle.low <= zone.top && lastCandle.low >= zone.bottom) ||
        (direction === 'short' && lastCandle.high >= zone.bottom && lastCandle.high <= zone.top);
      if (tested) status = 'tested';
    }

    markers.push({
      id: generateId(symbol, timeframe, kind, (zone.top + zone.bottom) / 2, zone.startTs),
      kind,
      timeframe,
      direction,
      priceRange: { top: zone.top, bottom: zone.bottom, mid: (zone.top + zone.bottom) / 2 },
      timeRange: { start: zone.startTs, end: zone.mitigated ? ts : null },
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

function extractLiquidityMarkers(
  symbol: string, timeframe: string, output: EngineOutput, candles: CoreCandle[], ts: number,
): CoreMarker[] {
  const markers: CoreMarker[] = [];
  for (const liq of output.liquidity) {
    const kind: MarkerKind = liq.swept ? 'sweep' : 'liquidity_pool';
    const reason = liq.swept ? `Liquidity sweep at ${liq.price.toFixed(2)}` : `Unswept liquidity at ${liq.price.toFixed(2)}`;
    markers.push({
      id: generateId(symbol, timeframe, kind, liq.price, ts),
      kind,
      timeframe,
      direction: 'neutral',
      priceRange: { top: liq.price, bottom: liq.price, mid: liq.price },
      timeRange: { start: ts, end: liq.swept ? ts : null },
      status: liq.swept ? 'tested' : 'fresh',
      confirmedAt: ts,
      reason,
      htfTrend: output.htfTrend ?? 'range',
    });
  }
  for (const level of output.levels) {
    if (['pdh', 'pdl', 'pwh', 'pwl'].includes(level.type)) {
      const kind: MarkerKind = level.type.startsWith('pw') ? 'pd_array' : 'session_level';
      markers.push({
        id: generateId(symbol, timeframe, kind, level.price, ts),
        kind,
        timeframe,
        direction: 'neutral',
        priceRange: { top: level.price, bottom: level.price, mid: level.price },
        timeRange: { start: ts, end: null },
        status: 'fresh',
        confirmedAt: ts,
        reason: level.type.toUpperCase().replace('_', '/'),
        htfTrend: output.htfTrend ?? 'range',
      });
    }
  }
  return markers;
}

function extractDealingRangeMarkers(
  symbol: string, timeframe: string, output: EngineOutput, candles: CoreCandle[], ts: number,
): CoreMarker[] {
  const markers: CoreMarker[] = [];
  const eqLevel = output.levels.find((l) => l.type === 'equilibrium');
  if (!eqLevel) return markers;
  const swingHighs = output.levels.filter((l) => l.type === 'swing_high' || l.type === 'resistance');
  const swingLows = output.levels.filter((l) => l.type === 'swing_low' || l.type === 'support');
  const high = swingHighs.length > 0 ? Math.max(...swingHighs.map((l) => l.price)) : eqLevel.price * 1.01;
  const low = swingLows.length > 0 ? Math.min(...swingLows.map((l) => l.price)) : eqLevel.price * 0.99;

  markers.push({
    id: generateId(symbol, timeframe, 'premium', (high + eqLevel.price) / 2, ts),
    kind: 'premium', timeframe, direction: 'short',
    priceRange: { top: high, bottom: eqLevel.price, mid: (high + eqLevel.price) / 2 },
    timeRange: { start: ts, end: null }, status: 'fresh', confirmedAt: ts,
    reason: `Premium zone (above equilibrium ${eqLevel.price.toFixed(2)})`, htfTrend: output.htfTrend ?? 'range',
  });
  markers.push({
    id: generateId(symbol, timeframe, 'discount', (eqLevel.price + low) / 2, ts),
    kind: 'discount', timeframe, direction: 'long',
    priceRange: { top: eqLevel.price, bottom: low, mid: (eqLevel.price + low) / 2 },
    timeRange: { start: ts, end: null }, status: 'fresh', confirmedAt: ts,
    reason: `Discount zone (below equilibrium ${eqLevel.price.toFixed(2)})`, htfTrend: output.htfTrend ?? 'range',
  });
  markers.push({
    id: generateId(symbol, timeframe, 'equilibrium', eqLevel.price, ts),
    kind: 'equilibrium', timeframe, direction: 'neutral',
    priceRange: { top: eqLevel.price, bottom: eqLevel.price, mid: eqLevel.price },
    timeRange: { start: ts, end: null }, status: 'fresh', confirmedAt: ts,
    reason: `Equilibrium (50% of dealing range)`, htfTrend: output.htfTrend ?? 'range',
  });
  return markers;
}

function extractBreakerMarkers(
  symbol: string, timeframe: string, output: EngineOutput, candles: CoreCandle[], ts: number,
): CoreMarker[] {
  const markers: CoreMarker[] = [];
  for (const struct of output.structure) {
    if (struct.type === 'BOS') {
      const lastCandle = candles[candles.length - 1];
      if (!lastCandle) continue;
      const broken = (struct.price < lastCandle.close && candles.some((c) => c.low <= struct.price)) ||
        (struct.price > lastCandle.close && candles.some((c) => c.high >= struct.price));
      if (broken) {
        const direction: CoreDirection = struct.price < lastCandle.close ? 'long' : 'short';
        markers.push({
          id: generateId(symbol, timeframe, 'breaker', struct.price, struct.ts),
          kind: 'breaker', timeframe, direction,
          priceRange: { top: struct.price, bottom: struct.price, mid: struct.price },
          timeRange: { start: struct.ts, end: null }, status: 'tested', confirmedAt: struct.ts,
          reason: `Breaker: broken ${direction === 'long' ? 'resistance' : 'support'} at ${struct.price.toFixed(2)}`,
          htfTrend: output.htfTrend ?? 'range',
        });
      }
    }
  }
  return markers;
}

function extractLiquidityPoolMarkers(
  symbol: string, pools: LiquidityPool[], currentPrice: number,
): CoreMarker[] {
  const markers: CoreMarker[] = [];
  for (const pool of pools) {
    if (pool.timeframe === '15m') continue;
    let kind: MarkerKind;
    if (pool.timeframe === '1d') kind = 'liquidity_pool_1d';
    else if (pool.timeframe === '4h') kind = 'liquidity_pool_4h';
    else if (pool.timeframe === '1h') kind = 'liquidity_pool_1h';
    else kind = 'liquidity_pool';

    let status: MarkerStatus = pool.status === 'untouched' ? 'fresh' : pool.status === 'swept' ? 'tested' : 'mitigated';
    const direction = pool.source.includes('high') ? 'short' : 'long';
    markers.push({
      id: `pool_${symbol}_${pool.timeframe}_${pool.source}_${pool.price.toFixed(5)}`.replace('.', ''),
      kind, timeframe: pool.timeframe, direction,
      priceRange: { top: pool.price, bottom: pool.price, mid: pool.price },
      timeRange: { start: pool.formedAt, end: pool.takenAt ?? pool.sweptAt ?? null },
      status, confirmedAt: pool.formedAt, reason: pool.reason,
      htfTrend: 'range', poolWeight: pool.weight, poolStatus: pool.status, poolTouches: pool.touches, poolSource: pool.source,
    });
  }
  return markers;
}

function extractInternalTriggerMarkers(
  symbol: string, timeframe: string, output: EngineOutput, candles: CoreCandle[], currentPrice: number, ts: number,
): CoreMarker[] {
  if (timeframe !== '15m') return [];
  const markers: CoreMarker[] = [];
  for (const struct of output.structure) {
    const isChoch = struct.type === 'CHoCH';
    const kind: MarkerKind = isChoch ? 'choch' : 'bos';
    const direction: CoreDirection = isChoch ? 'long' : 'short';
    markers.push({
      id: generateId(symbol, timeframe, kind, struct.price, struct.ts),
      kind: 'internal_trigger', timeframe, direction,
      priceRange: { top: struct.price, bottom: struct.price, mid: struct.price },
      timeRange: { start: struct.ts, end: null }, status: 'fresh', confirmedAt: struct.ts,
      reason: isChoch ? `15m CHoCH at ${struct.price.toFixed(2)} — entry trigger` : `15m BOS at ${struct.price.toFixed(2)} — continuation`,
      htfTrend: output.htfTrend ?? 'range', poolWeight: 0.5, poolStatus: 'untouched', poolTouches: 1, poolSource: isChoch ? 'choch' : 'bos',
    });
  }
  return markers;
}

function computeHtfAlignment(marker: CoreMarker, htfTrend: CoreTrend): boolean {
  if (htfTrend === 'range') return true;
  if (marker.direction === 'neutral') return true;
  return (htfTrend === 'bullish' && marker.direction === 'long') || (htfTrend === 'bearish' && marker.direction === 'short');
}

function rankMarkers(markers: CoreMarker[], currentPrice: number, priority: Record<string, number>): CoreMarker[] {
  return markers
    .filter((m) => m.status !== 'mitigated' && m.status !== 'invalidated')
    .sort((a, b) => {
      const aAligned = computeHtfAlignment(a, a.htfTrend ?? 'range');
      const bAligned = computeHtfAlignment(b, b.htfTrend ?? 'range');
      if (aAligned !== bAligned) return aAligned ? -1 : 1;
      const aDist = Math.abs(a.priceRange.mid - currentPrice) / currentPrice;
      const bDist = Math.abs(b.priceRange.mid - currentPrice) / currentPrice;
      if (Math.abs(aDist - bDist) > 0.001) return aDist - bDist;
      const aTf = priority[a.timeframe] ?? 99;
      const bTf = priority[b.timeframe] ?? 99;
      if (aTf !== bTf) return aTf - bTf;
      const statusOrder: Record<MarkerStatus, number> = { fresh: 0, tested: 1, provisional: 2, mitigated: 3, invalidated: 4 };
      return (statusOrder[a.status] ?? 99) - (statusOrder[b.status] ?? 99);
    });
}

// ============================================================================
// Engine State (for incremental update/preview)
// ============================================================================

export interface EngineState {
  symbol: string;
  timeframe: string;
  candles: CoreCandle[];           // closed candles only
  formingCandle: CoreCandle | null; // current forming candle
  lastUpdateMs: number;
  confirmedMarkers: CoreMarker[];   // from update()
  provisionalMarkers: CoreMarker[]; // from preview()
  topDown: TopDownLiquidity | null;
  config: EngineConfig;
}

/** Create initial engine state. */
export function createEngineState(
  symbol: string,
  timeframe: string,
  initialCandles: CoreCandle[],
  config: EngineConfig = DEFAULT_ENGINE_CONFIG,
): EngineState {
  const validCandles = sortAndDedupe(initialCandles).slice(-config.lookback);
  return {
    symbol,
    timeframe,
    candles: validCandles,
    formingCandle: null,
    lastUpdateMs: Date.now(),
    confirmedMarkers: [],
    provisionalMarkers: [],
    topDown: null,
    config,
  };
}

/**
 * Called when a candle CLOSES (confirmed).
 * Recomputes confirmed markers from all closed candles.
 * Never repaints - confirmed markers are immutable except status transitions.
 */
export function updateEngine(state: EngineState, closedCandle: CoreCandle): EngineState {
  const newCandles = sortAndDedupe([...state.candles, closedCandle]).slice(-state.config.lookback);

  // Run core analysis on closed candles
  const output = analyzeCore(state.symbol, state.timeframe, newCandles, state.config);

  // Extract confirmed markers
  const confirmedMarkers = extractMarkers(state.symbol, state.timeframe, output, newCandles, 8, {
    liquidityPools: state.topDown?.pools,
    htfContexts: state.topDown?.contexts,
  });

  // If we have 15m candles, recompute top-down liquidity
  let topDown = state.topDown;
  if (state.timeframe === '15m') {
    // Need higher TF candles - in practice these come from server
    // For now, keep existing topDown if available
    topDown = state.topDown;
  }

  return {
    ...state,
    candles: newCandles,
    formingCandle: null,
    lastUpdateMs: Date.now(),
    confirmedMarkers,
    provisionalMarkers: [], // clear provisional on new confirmed candle
    topDown,
  };
}

/**
 * Called on every tick of the FORMING candle (provisional).
 * Computes provisional markers that may change/repaint.
 * These carry status="provisional" and are NEVER persisted.
 */
export function previewEngine(state: EngineState, formingCandle: CoreCandle): EngineState {
  // Create temporary candle set with forming candle appended
  const tempCandles = [...state.candles];
  if (tempCandles.length > 0 && tempCandles[tempCandles.length - 1].ts === formingCandle.ts) {
    tempCandles[tempCandles.length - 1] = formingCandle; // replace last if same ts
  } else {
    tempCandles.push(formingCandle);
  }

  const output = analyzeCore(state.symbol, state.timeframe, tempCandles, state.config);
  const provisionalMarkers = extractMarkers(state.symbol, state.timeframe, output, tempCandles, 8, {
    liquidityPools: state.topDown?.pools,
    htfContexts: state.topDown?.contexts,
  });

  // Mark all as provisional
  const now = Date.now();
  const markedProvisional = provisionalMarkers.map((m) => ({
    ...m,
    status: 'provisional' as MarkerStatus,
    provisionalAt: now,
    // For provisional, confirmedAt is when it first appeared provisionally
    confirmedAt: m.confirmedAt,
  }));

  return {
    ...state,
    formingCandle,
    lastUpdateMs: now,
    provisionalMarkers: markedProvisional,
  };
}

/** Clean up stale provisional markers (older than TTL). */
export function cleanProvisionalMarkers(state: EngineState): EngineState {
  const now = Date.now();
  const ttl = state.config.provisionalTtlMs;
  return {
    ...state,
    provisionalMarkers: state.provisionalMarkers.filter((m) => now - (m.provisionalAt ?? 0) < ttl),
  };
}

/** Get all markers for display (confirmed + provisional). */
export function getAllMarkers(state: EngineState): CoreMarker[] {
  return [...state.confirmedMarkers, ...state.provisionalMarkers];
}

/** Update top-down liquidity context (called when server provides new HTF data). */
export function updateTopDown(state: EngineState, topDown: TopDownLiquidity): EngineState {
  return { ...state, topDown };
}

// ============================================================================
// Candle aggregation (15m -> 1h/4h/1d)
// ============================================================================

export type SupportedTimeframe = '15m' | '1h' | '4h' | '1d';

export function aggregateCandles(
  sourceCandles: CoreCandle[],
  targetTimeframe: SupportedTimeframe,
): CoreCandle[] {
  if (sourceCandles.length === 0) return [];

  const intervalMs: Record<SupportedTimeframe, number> = {
    '15m': 15 * 60 * 1000,
    '1h': 60 * 60 * 1000,
    '4h': 4 * 60 * 60 * 1000,
    '1d': 24 * 60 * 60 * 1000,
  };

  const targetInterval = intervalMs[targetTimeframe];
  const sourceInterval = intervalMs['15m'];
  if (sourceInterval >= targetInterval) return sourceCandles;

  const buckets = new Map<number, CoreCandle[]>();
  for (const c of sourceCandles) {
    const bucketKey = Math.floor(c.ts / targetInterval) * targetInterval;
    const bucket = buckets.get(bucketKey) ?? [];
    bucket.push(c);
    buckets.set(bucketKey, bucket);
  }

  const aggregated: CoreCandle[] = [];
  for (const [bucketKey, bucketCandles] of buckets) {
    if (bucketCandles.length === 0) continue;
    bucketCandles.sort((a, b) => a.ts - b.ts);
    const first = bucketCandles[0];
    const last = bucketCandles[bucketCandles.length - 1];
    aggregated.push({
      ts: bucketKey,
      open: first.open,
      high: Math.max(...bucketCandles.map((c) => c.high)),
      low: Math.min(...bucketCandles.map((c) => c.low)),
      close: last.close,
      volume: bucketCandles.reduce((sum, c) => sum + c.volume, 0),
    });
  }
  aggregated.sort((a, b) => a.ts - b.ts);
  return aggregated;
}

// ============================================================================
// Delta / CVD (Order Flow) - Browser only
// ============================================================================

export interface Trade {
  price: number;
  quantity: number;
  side: 'buy' | 'sell'; // taker side
  timestamp: number;
}

export interface DeltaCVD {
  timestamp: number;
  delta: number;        // buy volume - sell volume in this candle
  cvd: number;          // cumulative volume delta
}

export interface CandleDeltaCVD {
  candleTs: number;
  delta: number;
  cvd: number;
  trades: number;
  buyVolume: number;
  sellVolume: number;
}

/** Aggregate trades into per-candle delta and CVD. */
export function computeDeltaCVD(
  trades: Trade[],
  candleIntervalMs: number,
  startCvd = 0,
): CandleDeltaCVD[] {
  const buckets = new Map<number, { buy: number; sell: number; trades: number }>();

  for (const t of trades) {
    const bucketKey = Math.floor(t.timestamp / candleIntervalMs) * candleIntervalMs;
    const b = buckets.get(bucketKey) ?? { buy: 0, sell: 0, trades: 0 };
    if (t.side === 'buy') b.buy += t.quantity;
    else b.sell += t.quantity;
    b.trades++;
    buckets.set(bucketKey, b);
  }

  let cvd = startCvd;
  const result: CandleDeltaCVD[] = [];
  for (const [candleTs, data] of [...buckets.entries()].sort(([a], [b]) => a - b)) {
    const delta = data.buy - data.sell;
    cvd += delta;
    result.push({
      candleTs,
      delta,
      cvd,
      trades: data.trades,
      buyVolume: data.buy,
      sellVolume: data.sell,
    });
  }
  return result;
}

/** Throttle function for UI updates (max N per second). */
export function throttle<T extends (...args: unknown[]) => void>(fn: T, ms: number): T {
  let lastCall = 0;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  return ((...args: unknown[]) => {
    const now = Date.now();
    const remaining = ms - (now - lastCall);
    if (remaining <= 0) {
      if (timeoutId) { clearTimeout(timeoutId); timeoutId = null; }
      lastCall = now;
      fn(...args);
    } else if (!timeoutId) {
      timeoutId = setTimeout(() => {
        timeoutId = null;
        lastCall = Date.now();
        fn(...args);
      }, remaining);
    }
  }) as T;
}

// ============================================================================
// Entry Model State Machines (shared types)
// ============================================================================

export type SetupStage =
  | 'idle'
  | 'swept'
  | 'mss'            // Market Structure Shift (CHoCH with displacement)
  | 'awaiting_retrace'
  | 'zone_touched'
  | 'triggered'
  | 'invalidated';

export interface SetupStateMachine {
  model: 'ict2022' | 'silver_bullet' | 'unicorn' | 'turtle_soup';
  stage: SetupStage;
  direction: CoreDirection;
  sweptPool: LiquidityPool | null;
  mssLevel: { price: number; ts: number } | null;
  entryZone: { type: 'fvg' | 'ob'; priceRange: PriceRange; startTs: number } | null;
  triggerCandleTs: number | null;
  invalidatedReason: string | null;
  createdAt: number;
  updatedAt: number;
}

/** Create initial setup state. */
export function createSetupState(model: SetupStateMachine['model']): SetupStateMachine {
  return {
    model,
    stage: 'idle',
    direction: 'neutral',
    sweptPool: null,
    mssLevel: null,
    entryZone: null,
    triggerCandleTs: null,
    invalidatedReason: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/** Advance state machine based on new confirmed candle. */
export function advanceSetupState(
  state: SetupStateMachine,
  candle: CoreCandle,
  markers: CoreMarker[],
  topDown: TopDownLiquidity | null,
): SetupStateMachine {
  // Base implementation - specific models in models/ files
  return { ...state, updatedAt: Date.now() };
}

/** Check if setup meets minimum 1:2 R:R. */
export function checkMinRR(entry: number, stop: number, target: number, direction: CoreDirection): boolean {
  const risk = direction === 'long' ? entry - stop : stop - entry;
  const reward = direction === 'long' ? target - entry : entry - target;
  return risk > 0 && reward / risk >= 2;
}