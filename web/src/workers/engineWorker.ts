/**
 * Engine Web Worker
 *
 * Runs the ICT/SMC engine in a background thread so the chart UI never janks.
 * Handles incremental update/preview for confirmed and provisional marks.
 *
 * Message Protocol:
 * - Main -> Worker:
 *   { type: 'init', payload: { symbol, timeframe, candles, config, topDown } }
 *   { type: 'update', payload: { closedCandle } }           // candle closed
 *   { type: 'preview', payload: { formingCandle } }          // forming candle tick
 *   { type: 'topDown', payload: { topDown } }                // HTF context update
 *   { type: 'setConfig', payload: { config } }               // update config
 *   { type: 'getState' }                                     // request current state
 *
 * - Worker -> Main:
 *   { type: 'state', payload: { confirmedMarkers, provisionalMarkers, setupStates, topDown, lastUpdateMs } }
 *   { type: 'error', payload: { message } }
 *   { type: 'ready' }
 */

// ============================================================================
// Minimal Engine Implementation (self-contained for worker)
// This worker is self-contained and does not import from the server engine.
// ============================================================================

// Types (mirroring core.ts)
interface WorkerCandle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

type WorkerDirection = 'long' | 'short' | 'neutral';
type WorkerTrend = 'bullish' | 'bearish' | 'range';
type WorkerMarkerStatus = 'fresh' | 'tested' | 'mitigated' | 'invalidated' | 'provisional';

interface WorkerPriceRange { top: number; bottom: number; mid: number; }
interface WorkerTimeRange { start: number; end: number | null; }

interface WorkerMarker {
  id: string;
  kind: string;
  timeframe: string;
  direction: WorkerDirection;
  priceRange: WorkerPriceRange;
  timeRange: WorkerTimeRange;
  status: WorkerMarkerStatus;
  confirmedAt: number;
  reason: string;
  htfAligned?: boolean;
  htfTrend?: WorkerTrend;
  poolWeight?: number;
  poolStatus?: 'untouched' | 'swept' | 'taken';
  poolTouches?: number;
  poolSource?: string;
  provisionalAt?: number;
}

interface WorkerHTFContext {
  timeframe: string;
  bias: 'bullish' | 'bearish' | 'range' | 'limited';
  trend: WorkerTrend;
  dealingRange: { high: number; low: number; equilibrium: number } | null;
  pools: WorkerLiquidityPool[];
  pois: Array<{ type: 'ob' | 'fvg'; direction: WorkerDirection; priceRange: WorkerPriceRange; startTs: number }>;
  limitedData: boolean;
}

interface WorkerLiquidityPool {
  id: string;
  price: number;
  timeframe: string;
  source: string;
  weight: number;
  status: 'untouched' | 'swept' | 'taken';
  touches: number;
  formedAt: number;
  sweptAt?: number;
  takenAt?: number;
  reason: string;
}

interface WorkerTopDown {
  contexts: Map<string, WorkerHTFContext>;
  pools: WorkerLiquidityPool[];
  setupFlow: any;
}

interface WorkerSetupState {
  model: string;
  stage: string;
  direction: WorkerDirection;
  sweptPool: WorkerLiquidityPool | null;
  mssLevel: { price: number; ts: number } | null;
  entryZone: { type: 'fvg' | 'ob'; priceRange: WorkerPriceRange; startTs: number } | null;
  triggerCandleTs: number | null;
  invalidatedReason: string | null;
  createdAt: number;
  updatedAt: number;
  // Model-specific fields
  [key: string]: any;
}

interface WorkerEngineState {
  symbol: string;
  timeframe: string;
  candles: WorkerCandle[];
  formingCandle: WorkerCandle | null;
  lastUpdateMs: number;
  confirmedMarkers: WorkerMarker[];
  provisionalMarkers: WorkerMarker[];
  topDown: WorkerTopDown | null;
  config: EngineConfig;
  setupStates: WorkerSetupState[];
}

interface EngineConfig {
  lookback: number;
  swingSize: number;
  atrPeriod: number;
  poolWeight1D: number;
  poolWeight4H: number;
  poolWeight1H: number;
  poolWeightInternal: number;
  equalClusterToleranceAtrFraction: number;
  equalClusterMinAtrMultiplier: number;
  minEqualTouches: number;
  touchBonusWeight: number;
  min1dBarsForBias: number;
  sessions: { asia: { start: number; end: number }; london: { start: number; end: number }; ny: { start: number; end: number } };
  provisionalTtlMs: number;
}

const DEFAULT_CONFIG: EngineConfig = {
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
  sessions: { asia: { start: 0, end: 8 }, london: { start: 8, end: 16 }, ny: { start: 13, end: 21 } },
  provisionalTtlMs: 5 * 60 * 1000,
};

// ============================================================================
// Utility functions
// ============================================================================

function roundPrice(v: number): number { return Number(v.toFixed(8)); }
function generateId(...parts: (string | number)[]): string {
  const str = parts.join(':');
  let h = 0; for (let i = 0; i < str.length; i++) { h = ((h << 5) - h) + str.charCodeAt(i); h |= 0; }
  return `${Math.abs(h).toString(36)}`;
}
function isValidCandle(c: WorkerCandle): boolean {
  const { open, high, low, close } = c;
  return Number.isFinite(open) && open > 0 && Number.isFinite(high) && high > 0 &&
    Number.isFinite(low) && low > 0 && Number.isFinite(close) && close > 0 &&
    high >= low && open >= low && open <= high && close >= low && close <= high &&
    !(open === high && high === low && low === close);
}
function sortAndDedupe(arr: WorkerCandle[]): WorkerCandle[] {
  const m = new Map<number, WorkerCandle>();
  for (const c of arr) { if (isValidCandle(c)) m.set(c.ts, c); }
  return [...m.values()].sort((a, b) => a.ts - b.ts);
}
function averageTrueRange(candles: WorkerCandle[], period = 14): number {
  if (candles.length < 2) return 0;
  const ranges = candles.slice(1).map((c, i) =>
    Math.max(c.high - c.low, Math.abs(c.high - candles[i].close), Math.abs(c.low - candles[i].close)));
  const recent = ranges.slice(-period);
  return recent.reduce((s, v) => s + v, 0) / recent.length;
}
function getTolerance(candles: WorkerCandle[], config: EngineConfig): number {
  const atr = averageTrueRange(candles, config.atrPeriod);
  const lastClose = Math.abs(candles.at(-1)?.close ?? 1);
  return Math.max(atr * config.equalClusterToleranceAtrFraction, lastClose * config.equalClusterMinAtrMultiplier);
}

// Swing detection
interface Swing { index: number; price: number; kind: 'high' | 'low'; }
function detectSwings(candles: WorkerCandle[], n: number): Swing[] {
  if (n < 1 || candles.length < n * 2 + 1) return [];
  const found: Swing[] = [];
  for (let i = n; i < candles.length - n; i++) {
    const cur = candles[i];
    const left = candles.slice(i - n, i);
    const right = candles.slice(i + 1, i + n + 1);
    if (left.every(c => cur.high > c.high) && right.every(c => cur.high >= c.high))
      found.push({ index: i, price: cur.high, kind: 'high' });
    if (left.every(c => cur.low < c.low) && right.every(c => cur.low <= c.low))
      found.push({ index: i, price: cur.low, kind: 'low' });
  }
  return found.sort((a, b) => a.index - b.index);
}
function clusterSwings(swings: Swing[], tol: number): Array<{ price: number; count: number; lastIndex: number; kind: 'high' | 'low' }> {
  const clusters: Array<{ prices: number[]; lastIndex: number; kind: 'high' | 'low' }> = [];
  for (const s of swings) {
    const m = clusters.find(c => c.kind === s.kind && Math.abs(c.prices[0] - s.price) <= tol);
    if (m) { m.prices.push(s.price); m.lastIndex = Math.max(m.lastIndex, s.index); }
    else clusters.push({ prices: [s.price], lastIndex: s.index, kind: s.kind });
  }
  return clusters.map(c => ({
    price: roundPrice(c.kind === 'high' ? Math.max(...c.prices) : Math.min(...c.prices)),
    count: c.prices.length, lastIndex: c.lastIndex, kind: c.kind,
  }));
}

// Structure (BOS/CHoCH)
interface StructureEvent { type: 'BOS' | 'CHoCH'; price: number; ts: number; eventIndex: number; direction: WorkerDirection; originSwingPrice: number; }
function findStructure(candles: WorkerCandle[], swings: Swing[]): { events: StructureEvent[]; trend: WorkerTrend } {
  const events: StructureEvent[] = [];
  let lastHigh: Swing | undefined, lastLow: Swing | undefined;
  let trend: WorkerTrend = 'range';
  const byIdx = new Map<number, Swing[]>();
  for (const s of swings) { const l = byIdx.get(s.index) ?? []; l.push(s); byIdx.set(s.index, l); }
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (lastHigh && c.close > lastHigh.price && i > lastHigh.index) {
      const type: 'BOS' | 'CHoCH' = trend === 'bearish' ? 'CHoCH' : 'BOS';
      const rl = [...swings].reverse().find(p => p.kind === 'low' && p.index <= i);
      const ol = rl?.price ?? Math.min(...candles.slice(lastHigh.index, i + 1).map(x => x.low));
      events.push({ type, price: roundPrice(lastHigh.price), ts: c.ts, eventIndex: i, direction: 'long', originSwingPrice: ol });
      trend = 'bullish'; lastHigh = undefined;
    } else if (lastLow && c.close < lastLow.price && i > lastLow.index) {
      const type: 'BOS' | 'CHoCH' = trend === 'bullish' ? 'CHoCH' : 'BOS';
      const rh = [...swings].reverse().find(p => p.kind === 'high' && p.index <= i);
      const oh = rh?.price ?? Math.max(...candles.slice(lastLow.index, i + 1).map(x => x.high));
      events.push({ type, price: roundPrice(lastLow.price), ts: c.ts, eventIndex: i, direction: 'short', originSwingPrice: oh });
      trend = 'bearish'; lastLow = undefined;
    }
    for (const p of byIdx.get(i) ?? []) { if (p.kind === 'high') lastHigh = p; else lastLow = p; }
  }
  return { events, trend };
}

// Zones
interface Zone { type: 'fvg' | 'ob'; top: number; bottom: number; direction: WorkerDirection; mitigated: boolean; startTs: number; formedIndex: number; }
function findZones(candles: WorkerCandle[], structure: StructureEvent[]): Zone[] {
  const zones: Zone[] = [];
  for (let i = 0; i < candles.length - 2; i++) {
    const f = candles[i], t = candles[i + 2];
    if (f.high < t.low) zones.push({ type: 'fvg', top: roundPrice(t.low), bottom: roundPrice(f.high), direction: 'long', mitigated: false, startTs: f.ts, formedIndex: i + 2 });
    else if (f.low > t.high) zones.push({ type: 'fvg', top: roundPrice(f.low), bottom: roundPrice(t.high), direction: 'short', mitigated: false, startTs: f.ts, formedIndex: i + 2 });
  }
  const seen = new Set<string>();
  for (const e of structure) {
    for (let j = e.eventIndex - 1; j >= Math.max(0, e.eventIndex - 12); j--) {
      const cand = candles[j];
      const opp = e.direction === 'long' ? cand.close < cand.open : cand.close > cand.open;
      if (!opp) continue;
      const key = `${e.direction}:${cand.ts}`;
      if (!seen.has(key)) { seen.add(key); zones.push({ type: 'ob', top: roundPrice(Math.max(cand.open, cand.close)), bottom: roundPrice(Math.min(cand.open, cand.close)), direction: e.direction, mitigated: false, startTs: cand.ts, formedIndex: e.eventIndex }); }
      break;
    }
  }
  return zones.sort((a, b) => a.formedIndex - b.formedIndex).slice(-24).map(z => {
    const later = candles.slice(z.formedIndex + 1);
    const mit = z.direction === 'long' ? later.some(c => c.low <= z.bottom) : later.some(c => c.high >= z.top);
    return { ...z, mitigated: mit };
  });
}

// Dealing range
interface DealingRange { high: number; low: number; equilibrium: number; }
function computeDealingRange(candles: WorkerCandle[], swings: Swing[]): DealingRange | null {
  if (!candles.length) return null;
  const rh = [...swings].reverse().find(p => p.kind === 'high');
  const rl = [...swings].reverse().find(p => p.kind === 'low');
  const high = rh ? Math.max(rh.price, ...candles.slice(rh.index).map(c => c.high)) : Math.max(...candles.map(c => c.high));
  const low = rl ? Math.min(rl.price, ...candles.slice(rl.index).map(c => c.low)) : Math.min(...candles.map(c => c.low));
  if (high <= low) return { high: roundPrice(high), low: roundPrice(low), equilibrium: roundPrice((high + low) / 2) };
  return { high: roundPrice(high), low: roundPrice(low), equilibrium: roundPrice((high + low) / 2) };
}

// Internal liquidity
interface InternalLiq { price: number; swept: boolean; side: 'high' | 'low'; formedIndex: number; sweptIndex: number | null; source: string; }
function findInternalLiquidity(candles: WorkerCandle[], swings: Swing[], tol: number): InternalLiq[] {
  const cands: InternalLiq[] = [];
  const clusters = clusterSwings(swings, tol);
  for (const cl of clusters) if (cl.count >= 2) cands.push({ price: cl.price, swept: false, side: cl.kind, formedIndex: cl.lastIndex, sweptIndex: null, source: 'equal' });
  // PDH/PDL, PWH/PWL, swings... (simplified for worker)
  for (const p of swings) {
    const ex = cands.some(l => l.side === p.kind && Math.abs(l.price - p.price) <= tol);
    if (!ex) cands.push({ price: roundPrice(p.price), swept: false, side: p.kind, formedIndex: p.index, sweptIndex: null, source: 'swing' });
  }
  for (const l of cands) {
    for (let i = l.formedIndex + 1; i < candles.length; i++) {
      const c = candles[i];
      const sweep = l.side === 'high' ? c.high > l.price && c.close < l.price : c.low < l.price && c.close > l.price;
      if (sweep) { l.swept = true; l.sweptIndex = i; }
    }
  }
  return cands.slice(-20);
}

// Core analysis
interface EngineOutput {
  symbol: string; timeframe: string; trend: WorkerTrend;
  levels: Array<{ type: string; price: number }>;
  zones: Zone[]; liquidity: InternalLiq[]; structure: StructureEvent[];
  setups: Array<{ direction: WorkerDirection; entry: number; stop: number; targets: number[]; rr: number; confidence?: number }>;
  htfTrend?: WorkerTrend;
}

function analyzeCore(symbol: string, timeframe: string, candles: WorkerCandle[], config: EngineConfig): EngineOutput {
  const valid = sortAndDedupe(candles).slice(-config.lookback);
  const tol = getTolerance(valid, config);
  const swings = detectSwings(valid, config.swingSize);
  const { events: structure, trend } = findStructure(valid, swings);
  const zones = findZones(valid, structure);
  const liquidity = findInternalLiquidity(valid, swings, tol);
  const dr = computeDealingRange(valid, swings);

  const levels: Array<{ type: string; price: number }> = [];
  for (const cl of clusterSwings(swings, tol)) if (cl.count >= 2) levels.push({ type: cl.kind === 'high' ? 'resistance' : 'support', price: cl.price });
  for (const l of liquidity) if (['pdh','pdl','pwh','pwl'].includes(l.source)) levels.push({ type: l.source, price: l.price });
  for (const p of swings.slice(-8)) levels.push({ type: p.kind === 'high' ? 'swing_high' : 'swing_low', price: roundPrice(p.price) });
  if (dr) levels.push({ type: 'equilibrium', price: dr.equilibrium });
  for (const cl of clusterSwings(swings, tol)) if (cl.count >= 2) levels.push({ type: 'equal', price: cl.price });

  const setups = buildSetup(valid, trend, swings, zones, liquidity, structure, dr?.equilibrium ?? null);

  return { symbol, timeframe, trend, levels, zones, liquidity, structure, setups, htfTrend: trend };
}

function buildSetup(candles: WorkerCandle[], trend: WorkerTrend, swings: Swing[], zones: Zone[], liq: InternalLiq[], struct: StructureEvent[], eq: number | null): EngineOutput['setups'] {
  const last = candles.at(-1); if (!last || eq === null || !zones.length || trend === 'range') return [];
  const dir: WorkerDirection = trend === 'bullish' ? 'long' : 'short';
  const choch = [...struct].reverse().find(e => e.type === 'CHoCH' && e.direction === dir); if (!choch) return [];
  const reqSide: 'high' | 'low' = dir === 'long' ? 'low' : 'high';
  const sweep = liq.find(l => l.side === reqSide && l.swept && l.sweptIndex !== null && l.sweptIndex! <= choch.eventIndex); if (!sweep) return [];
  const cz = [...zones].reverse().filter(z => z.direction === dir && !z.mitigated && z.formedIndex >= sweep.sweptIndex! && (dir === 'long' ? z.bottom <= eq : z.top >= eq) && (dir === 'long' ? last.close >= z.bottom : last.close <= z.top));
  const zone = cz[0]; if (!zone) return [];
  const entry = last.close >= zone.bottom && last.close <= zone.top ? last.close : dir === 'long' ? zone.top : zone.bottom;
  const rss = [...swings].reverse().find(p => p.kind === (dir === 'long' ? 'low' : 'high') && p.index <= choch.eventIndex);
  const sl = Math.min(...candles.slice(sweep.sweptIndex!, choch.eventIndex + 1).map(c => c.low));
  const sh = Math.max(...candles.slice(sweep.sweptIndex!, choch.eventIndex + 1).map(c => c.high));
  const stop = dir === 'long' ? Math.min(choch.originSwingPrice, rss?.price ?? choch.originSwingPrice, sl, zone.bottom) : Math.max(choch.originSwingPrice, rss?.price ?? choch.originSwingPrice, sh, zone.top);
  const risk = dir === 'long' ? entry - stop : stop - entry; if (!Number.isFinite(risk) || risk <= 0) return [];
  const oppSide: 'high' | 'low' = dir === 'long' ? 'high' : 'low';
  const allOpp = liq.filter(l => l.side === oppSide && l.formedIndex <= choch.eventIndex && (dir === 'long' ? l.price > entry : l.price < entry));
  const poolOpp = allOpp.filter(l => l.source !== 'swing');
  const opp = (poolOpp.length ? poolOpp : allOpp).sort((a, b) => dir === 'long' ? a.price - b.price : b.price - a.price);
  const nt = opp[0]; if (!nt) return [];
  const reward = Math.abs(nt.price - entry); const rr = roundPrice(reward / risk); if (!Number.isFinite(rr) || rr < 2) return [];
  return [{ direction: dir, entry: roundPrice(entry), stop: roundPrice(stop), targets: [roundPrice(nt.price)], rr }];
}

// Marker extraction (simplified for worker)
function extractMarkers(symbol: string, tf: string, out: EngineOutput, candles: WorkerCandle[], pools: WorkerLiquidityPool[], maxM = 8): WorkerMarker[] {
  const cp = candles[candles.length - 1]?.close ?? 0;
  const priority: Record<string, number> = { '15m': 1, '1h': 2, '4h': 3, '1d': 4 };
  const ts = candles[candles.length - 1]?.ts ?? Date.now();
  const eq = out.levels.find(l => l.type === 'equilibrium')?.price ?? null;
  const sh = out.levels.filter(l => l.type === 'swing_high' || l.type === 'resistance');
  const sl = out.levels.filter(l => l.type === 'swing_low' || l.type === 'support');
  const hi = sh.length ? Math.max(...sh.map(l => l.price)) : null;
  const lo = sl.length ? Math.min(...sl.map(l => l.price)) : null;
  const dr = hi !== null && lo !== null ? { high: hi, low: lo } : null;

  const all: WorkerMarker[] = [];

  // Swings
  for (const l of out.levels) if (l.type === 'swing_high' || l.type === 'swing_low') {
    const isH = l.type === 'swing_high';
    all.push({ id: generateId(symbol, tf, isH ? 'swing_high' : 'swing_low', l.price, ts), kind: isH ? 'swing_high' : 'swing_low', timeframe: tf, direction: 'neutral', priceRange: { top: l.price, bottom: l.price, mid: l.price }, timeRange: { start: ts, end: null }, status: 'fresh', confirmedAt: ts, reason: isH ? 'Swing high' : 'Swing low', htfTrend: out.htfTrend ?? 'range' });
  }

  // Structure (not on 15m)
  if (tf !== '15m') for (const s of out.structure) {
    const isC = s.type === 'CHoCH'; const k = isC ? 'choch' : 'bos'; const d: WorkerDirection = isC ? 'long' : 'short';
    all.push({ id: generateId(symbol, tf, k, s.price, s.ts), kind: k, timeframe: tf, direction: d, priceRange: { top: s.price, bottom: s.price, mid: s.price }, timeRange: { start: s.ts, end: null }, status: 'fresh', confirmedAt: s.ts, reason: isC ? `CHoCH at ${s.price.toFixed(2)}` : `BOS at ${s.price.toFixed(2)}`, htfTrend: out.htfTrend ?? 'range' });
  }

  // Zones
  for (const z of out.zones) {
    const isF = z.type === 'fvg'; const k = isF ? 'fvg' : 'ob'; const d: WorkerDirection = z.direction;
    let st: WorkerMarkerStatus = z.mitigated ? 'mitigated' : 'fresh';
    const lc = candles[candles.length - 1]; if (!z.mitigated && lc) { const td = (d === 'long' && lc.low <= z.top && lc.low >= z.bottom) || (d === 'short' && lc.high >= z.bottom && lc.high <= z.top); if (td) st = 'tested'; }
    all.push({ id: generateId(symbol, tf, k, (z.top + z.bottom) / 2, z.startTs), kind: k, timeframe: tf, direction: d, priceRange: { top: z.top, bottom: z.bottom, mid: (z.top + z.bottom) / 2 }, timeRange: { start: z.startTs, end: z.mitigated ? ts : null }, status: st, confirmedAt: z.startTs, reason: `${d === 'long' ? 'Bullish' : 'Bearish'} ${isF ? 'FVG' : 'OB'}: ${z.bottom.toFixed(2)}–${z.top.toFixed(2)}`, htfTrend: out.htfTrend ?? 'range' });
  }

  // Liquidity
  for (const l of out.liquidity) {
    const k = l.swept ? 'sweep' : 'liquidity_pool'; const r = l.swept ? `Sweep at ${l.price.toFixed(2)}` : `Liquidity at ${l.price.toFixed(2)}`;
    all.push({ id: generateId(symbol, tf, k, l.price, ts), kind: k, timeframe: tf, direction: 'neutral', priceRange: { top: l.price, bottom: l.price, mid: l.price }, timeRange: { start: ts, end: l.swept ? ts : null }, status: l.swept ? 'tested' : 'fresh', confirmedAt: ts, reason: r, htfTrend: out.htfTrend ?? 'range' });
  }
  for (const l of out.levels) if (['pdh','pdl','pwh','pwl'].includes(l.type)) {
    const k = l.type.startsWith('pw') ? 'pd_array' : 'session_level';
    all.push({ id: generateId(symbol, tf, k, l.price, ts), kind: k, timeframe: tf, direction: 'neutral', priceRange: { top: l.price, bottom: l.price, mid: l.price }, timeRange: { start: ts, end: null }, status: 'fresh', confirmedAt: ts, reason: l.type.toUpperCase().replace('_','/'), htfTrend: out.htfTrend ?? 'range' });
  }

  // Dealing range
  const eql = out.levels.find(l => l.type === 'equilibrium');
  if (eql) {
    const h = sh.length ? Math.max(...sh.map(l => l.price)) : eql.price * 1.01;
    const l_ = sl.length ? Math.min(...sl.map(l => l.price)) : eql.price * 0.99;
    all.push({ id: generateId(symbol, tf, 'premium', (h + eql.price)/2, ts), kind: 'premium', timeframe: tf, direction: 'short', priceRange: { top: h, bottom: eql.price, mid: (h+eql.price)/2 }, timeRange: { start: ts, end: null }, status: 'fresh', confirmedAt: ts, reason: `Premium > ${eql.price.toFixed(2)}`, htfTrend: out.htfTrend ?? 'range' });
    all.push({ id: generateId(symbol, tf, 'discount', (eql.price + l_)/2, ts), kind: 'discount', timeframe: tf, direction: 'long', priceRange: { top: eql.price, bottom: l_, mid: (eql.price+l_)/2 }, timeRange: { start: ts, end: null }, status: 'fresh', confirmedAt: ts, reason: `Discount < ${eql.price.toFixed(2)}`, htfTrend: out.htfTrend ?? 'range' });
    all.push({ id: generateId(symbol, tf, 'equilibrium', eql.price, ts), kind: 'equilibrium', timeframe: tf, direction: 'neutral', priceRange: { top: eql.price, bottom: eql.price, mid: eql.price }, timeRange: { start: ts, end: null }, status: 'fresh', confirmedAt: ts, reason: `Equilibrium ${eql.price.toFixed(2)}`, htfTrend: out.htfTrend ?? 'range' });
  }

  // Breakers
  for (const s of out.structure) if (s.type === 'BOS') {
    const lc = candles[candles.length - 1]; if (!lc) continue;
    const br = (s.price < lc.close && candles.some(c => c.low <= s.price)) || (s.price > lc.close && candles.some(c => c.high >= s.price));
    if (br) {
      const d: WorkerDirection = s.price < lc.close ? 'long' : 'short';
      all.push({ id: generateId(symbol, tf, 'breaker', s.price, s.ts), kind: 'breaker', timeframe: tf, direction: d, priceRange: { top: s.price, bottom: s.price, mid: s.price }, timeRange: { start: s.ts, end: null }, status: 'tested', confirmedAt: s.ts, reason: `Breaker at ${s.price.toFixed(2)}`, htfTrend: out.htfTrend ?? 'range' });
    }
  }

  // Pools
  if (pools?.length) for (const p of pools) {
    if (p.timeframe === '15m') continue;
    let k: string; if (p.timeframe === '1d') k = 'liquidity_pool_1d'; else if (p.timeframe === '4h') k = 'liquidity_pool_4h'; else if (p.timeframe === '1h') k = 'liquidity_pool_1h'; else k = 'liquidity_pool';
    let st: WorkerMarkerStatus = p.status === 'untouched' ? 'fresh' : p.status === 'swept' ? 'tested' : 'mitigated';
    const d = p.source.includes('high') ? 'short' : 'long';
    all.push({ id: `pool_${symbol}_${p.timeframe}_${p.source}_${p.price.toFixed(5)}`.replace('.',''), kind: k, timeframe: p.timeframe, direction: d, priceRange: { top: p.price, bottom: p.price, mid: p.price }, timeRange: { start: p.formedAt, end: p.takenAt ?? p.sweptAt ?? null }, status: st, confirmedAt: p.formedAt, reason: p.reason, htfTrend: 'range', poolWeight: p.weight, poolStatus: p.status, poolTouches: p.touches, poolSource: p.source });
  }

  // Internal triggers (15m only)
  if (tf === '15m') for (const s of out.structure) {
    const isC = s.type === 'CHoCH'; const d: WorkerDirection = isC ? 'long' : 'short';
    all.push({ id: generateId(symbol, tf, isC ? 'choch' : 'bos', s.price, s.ts), kind: 'internal_trigger', timeframe: tf, direction: d, priceRange: { top: s.price, bottom: s.price, mid: s.price }, timeRange: { start: s.ts, end: null }, status: 'fresh', confirmedAt: s.ts, reason: isC ? `15m CHoCH trigger` : `15m BOS trigger`, htfTrend: out.htfTrend ?? 'range', poolWeight: 0.5, poolStatus: 'untouched', poolTouches: 1, poolSource: isC ? 'choch' : 'bos' });
  }

  // Rank
  return all.filter(m => m.status !== 'mitigated' && m.status !== 'invalidated').sort((a, b) => {
    const aa = a.htfTrend === 'range' || a.direction === 'neutral' || (a.htfTrend === 'bullish' && a.direction === 'long') || (a.htfTrend === 'bearish' && a.direction === 'short');
    const bb = b.htfTrend === 'range' || b.direction === 'neutral' || (b.htfTrend === 'bullish' && b.direction === 'long') || (b.htfTrend === 'bearish' && b.direction === 'short');
    if (aa !== bb) return aa ? -1 : 1;
    const ad = Math.abs(a.priceRange.mid - cp) / cp;
    const bd = Math.abs(b.priceRange.mid - cp) / cp;
    if (Math.abs(ad - bd) > 0.001) return ad - bd;
    const at = priority[a.timeframe] ?? 99, bt = priority[b.timeframe] ?? 99;
    if (at !== bt) return at - bt;
    const so: Record<string, number> = { fresh: 0, tested: 1, provisional: 2, mitigated: 3, invalidated: 4 };
    return (so[a.status] ?? 99) - (so[b.status] ?? 99);
  }).slice(0, maxM);
}

// ============================================================================
// Engine State Management
// ============================================================================

let engineState: WorkerEngineState | null = null;

function createInitialState(payload: {
  symbol: string;
  timeframe: string;
  candles: WorkerCandle[];
  config?: Partial<EngineConfig>;
  topDown?: WorkerTopDown | null;
}): WorkerEngineState {
  const config = { ...DEFAULT_CONFIG, ...payload.config };
  const validCandles = sortAndDedupe(payload.candles).slice(-config.lookback);
  return {
    symbol: payload.symbol,
    timeframe: payload.timeframe,
    candles: validCandles,
    formingCandle: null,
    lastUpdateMs: Date.now(),
    confirmedMarkers: [],
    provisionalMarkers: [],
    topDown: payload.topDown ?? null,
    config,
    setupStates: [],
  };
}

function runAnalysis(candles: WorkerCandle[], config: EngineConfig): EngineOutput {
  return analyzeCore(engineState!.symbol, engineState!.timeframe, candles, config);
}

function updateState(state: WorkerEngineState, closedCandle: WorkerCandle): WorkerEngineState {
  const newCandles = sortAndDedupe([...state.candles, closedCandle]).slice(-state.config.lookback);
  const output = runAnalysis(newCandles, state.config);
  const confirmedMarkers = extractMarkers(state.symbol, state.timeframe, output, newCandles, state.topDown?.pools ?? [], 8);

  return {
    ...state,
    candles: newCandles,
    formingCandle: null,
    lastUpdateMs: Date.now(),
    confirmedMarkers,
    provisionalMarkers: [],
    topDown: state.topDown,
    setupStates: state.setupStates, // Models would be advanced here
  };
}

function previewState(state: WorkerEngineState, formingCandle: WorkerCandle): WorkerEngineState {
  const temp = [...state.candles];
  if (temp.length && temp[temp.length - 1].ts === formingCandle.ts) temp[temp.length - 1] = formingCandle;
  else temp.push(formingCandle);
  const output = runAnalysis(temp, state.config);
  const provisional = extractMarkers(state.symbol, state.timeframe, output, temp, state.topDown?.pools ?? [], 8)
    .map(m => ({ ...m, status: 'provisional' as WorkerMarkerStatus, provisionalAt: Date.now() }));
  return { ...state, formingCandle, lastUpdateMs: Date.now(), provisionalMarkers: provisional };
}

function cleanProvisional(state: WorkerEngineState): WorkerEngineState {
  const now = Date.now(), ttl = state.config.provisionalTtlMs;
  return { ...state, provisionalMarkers: state.provisionalMarkers.filter(m => now - (m.provisionalAt ?? 0) < ttl) };
}

// ============================================================================
// Worker Message Handler
// ============================================================================

type WorkerMessage =
  | { type: 'init'; payload: { symbol: string; timeframe: string; candles: WorkerCandle[]; config?: Partial<EngineConfig>; topDown?: WorkerTopDown | null } }
  | { type: 'update'; payload: { closedCandle: WorkerCandle } }
  | { type: 'preview'; payload: { formingCandle: WorkerCandle } }
  | { type: 'topDown'; payload: { topDown: WorkerTopDown | null } }
  | { type: 'setConfig'; payload: { config: Partial<EngineConfig> } }
  | { type: 'getState' }
  | { type: 'cleanProvisional' };

self.onmessage = (event: MessageEvent<WorkerMessage>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case 'init': {
        engineState = createInitialState(msg.payload);
        // Initial analysis
        const output = runAnalysis(engineState.candles, engineState.config);
        engineState.confirmedMarkers = extractMarkers(engineState.symbol, engineState.timeframe, output, engineState.candles, engineState.topDown?.pools ?? [], 8);
        self.postMessage({ type: 'ready' });
        self.postMessage({ type: 'state', payload: getStatePayload() });
        break;
      }
      case 'update': {
        if (!engineState) break;
        engineState = updateState(engineState, msg.payload.closedCandle);
        self.postMessage({ type: 'state', payload: getStatePayload() });
        break;
      }
      case 'preview': {
        if (!engineState) break;
        engineState = previewState(engineState, msg.payload.formingCandle);
        self.postMessage({ type: 'state', payload: getStatePayload() });
        break;
      }
      case 'topDown': {
        if (!engineState) break;
        engineState.topDown = msg.payload.topDown;
        // Re-extract markers with new top-down context
        const output = runAnalysis(engineState.candles, engineState.config);
        engineState.confirmedMarkers = extractMarkers(engineState.symbol, engineState.timeframe, output, engineState.candles, engineState.topDown?.pools ?? [], 8);
        self.postMessage({ type: 'state', payload: getStatePayload() });
        break;
      }
      case 'setConfig': {
        if (!engineState) break;
        engineState.config = { ...engineState.config, ...msg.payload.config };
        self.postMessage({ type: 'state', payload: getStatePayload() });
        break;
      }
      case 'getState': {
        if (!engineState) break;
        self.postMessage({ type: 'state', payload: getStatePayload() });
        break;
      }
      case 'cleanProvisional': {
        if (!engineState) break;
        engineState = cleanProvisional(engineState);
        self.postMessage({ type: 'state', payload: getStatePayload() });
        break;
      }
    }
  } catch (e) {
    self.postMessage({ type: 'error', payload: { message: e instanceof Error ? e.message : String(e) } });
  }
};

function getStatePayload() {
  if (!engineState) return null;
  return {
    confirmedMarkers: engineState.confirmedMarkers,
    provisionalMarkers: engineState.provisionalMarkers,
    setupStates: engineState.setupStates,
    topDown: engineState.topDown,
    lastUpdateMs: engineState.lastUpdateMs,
    candlesCount: engineState.candles.length,
    lastCandleTs: engineState.candles.at(-1)?.ts,
  };
}

// Periodic cleanup of provisional markers
setInterval(() => {
  if (engineState) {
    engineState = cleanProvisional(engineState);
    self.postMessage({ type: 'state', payload: getStatePayload() });
  }
}, 30000); // every 30 seconds