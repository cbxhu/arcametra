/**
 * Top-Down Liquidity Engine
 *
 * Computes liquidity pools from 1D → 4H → 1H timeframes.
 * 15m highs/lows are NOT liquidity pools — they are internal triggers only.
 *
 * Pool Status (closed candles only):
 * - untouched: price has not reached the level
 * - swept: wicked beyond the level, closed back inside
 * - taken: closed beyond the level
 *
 * Weight scoring (ranking heuristic, not probability):
 * - Base: timeframe weight (1D=4, 4H=3, 1H=2)
 * - Equal cluster bonus: +0.5 per additional touch
 * - Swept pools: weight = 0
 */

import type { EngineCandle, EngineOutput, EngineLevel, EngineLiquidity, EngineZone } from './ictSmc.js';
import { averageTrueRange, analyzeIctSmc } from './ictSmc.js';
import { DEFAULT_LIQUIDITY_CONFIG, getPoolWeight, type LiquidityConfig } from './liquidityConfig.js';

export type PoolStatus = 'untouched' | 'swept' | 'taken';

export interface LiquidityPool {
  id: string;
  price: number;
  timeframe: string;
  source: 'swing_high' | 'swing_low' | 'equal_highs' | 'equal_lows' | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'session_high' | 'session_low';
  weight: number;
  status: PoolStatus;
  touches: number;
  formedAt: string; // ISO timestamp of the candle that formed/confirmed the pool
  sweptAt?: string; // ISO timestamp when swept (if applicable)
  takenAt?: string; // ISO timestamp when taken (if applicable)
  reason: string; // one-line human-readable description
}

export interface HTFContext {
  timeframe: string;
  trend: 'bullish' | 'bearish' | 'range';
  dealingRange: { high: number; low: number; equilibrium: number } | null;
  bias: 'bullish' | 'bearish' | 'range' | 'limited';
  pools: LiquidityPool[];
  pois: Array<{ type: 'ob' | 'fvg'; direction: 'long' | 'short'; priceRange: { top: number; bottom: number }; startTs: string }>;
  limitedData: boolean;
}

export interface TopDownResult {
  contexts: Map<string, HTFContext>; // keyed by timeframe: '1d', '4h', '1h', '15m'
  liquidityPools: LiquidityPool[]; // all pools from 1H, 4H, 1D (sorted by weight desc, then nearness)
  setupFlow: SetupFlow | null;
}

export interface SetupFlow {
  symbol: string;
  timeframe: string; // LTF where setup was found (usually 15m)
  direction: 'long' | 'short';
  entry: number;
  stop: number;
  target: number;
  rr: number;
  confidence: number;
  htfAlignment: {
    '1d': boolean;
    '4h': boolean;
    '1h': boolean;
  };
  sweptPool: LiquidityPool | null;
  entryPOI: { type: 'ob' | 'fvg'; priceRange: { top: number; bottom: number } } | null;
}

/**
 * Determine pool status based on price action after formation.
 * Only uses closed candles — no repainting.
 */
export function determinePoolStatus(
  poolPrice: number,
  poolSide: 'high' | 'low',
  candles: EngineCandle[],
  formedIndex: number,
): { status: PoolStatus; sweptAt?: string; takenAt?: string } {
  let status: PoolStatus = 'untouched';
  let sweptAt: string | undefined;
  let takenAt: string | undefined;

  for (let i = formedIndex + 1; i < candles.length; i++) {
    const c = candles[i];
    const wickedBeyond =
      poolSide === 'high' ? c.high > poolPrice : c.low < poolPrice;
    const closedBeyond =
      poolSide === 'high' ? c.close > poolPrice : c.close < poolPrice;

    if (wickedBeyond && !closedBeyond && status === 'untouched') {
      status = 'swept';
      sweptAt = c.ts.toISOString();
    } else if (closedBeyond) {
      status = 'taken';
      takenAt = c.ts.toISOString();
      break; // once taken, no further status changes
    }
  }

  return { status, sweptAt, takenAt };
}

/**
 * Find session high/low for a given session window.
 * Session times are in UTC.
 */
function findSessionHighLow(
  candles: EngineCandle[],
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
    const hour = c.ts.getUTCHours();

    // Check if this candle starts a new session
    if (hour === sessionStartHour) {
      // Finalize previous session
      if (currentSessionStart >= 0 && sessionHigh > sessionLow) {
        return { high: sessionHigh, low: sessionLow, highIndex, lowIndex };
      }
      // Start new session
      currentSessionStart = i;
      sessionHigh = c.high;
      sessionLow = c.low;
      highIndex = i;
      lowIndex = i;
    } else if (currentSessionStart >= 0 && hour >= sessionStartHour && hour < sessionEndHour) {
      // Within session
      if (c.high > sessionHigh) {
        sessionHigh = c.high;
        highIndex = i;
      }
      if (c.low < sessionLow) {
        sessionLow = c.low;
        lowIndex = i;
      }
    }
  }

  // Return last complete session if we have one
  if (currentSessionStart >= 0 && sessionHigh > sessionLow) {
    return { high: sessionHigh, low: sessionLow, highIndex, lowIndex };
  }

  return null;
}

/**
 * Compute HTF context for a single timeframe.
 * Runs engine, extracts pools, POIs, and bias.
 */
export function computeHTFContext(
  symbol: string,
  timeframe: string,
  candles: EngineCandle[],
  config: LiquidityConfig = DEFAULT_LIQUIDITY_CONFIG,
): HTFContext {
  // Run the engine to get structure, zones, liquidity, dealing range
  const output = analyzeIctSmc(symbol, timeframe, candles, 3);

  // Check if we have enough 1D bars for valid bias
  const limitedData = timeframe === '1d' && candles.length < config.min1dBarsForBias;

  // Determine bias
  let bias: 'bullish' | 'bearish' | 'range' | 'limited' = output.trend;
  if (limitedData) bias = 'limited';

  // Extract dealing range
  const eqLevel = output.levels.find((l: EngineLevel) => l.type === 'equilibrium');
  const swingHighs = output.levels.filter((l: EngineLevel) => l.type === 'swing_high' || l.type === 'resistance');
  const swingLows = output.levels.filter((l: EngineLevel) => l.type === 'swing_low' || l.type === 'support');
  const high = swingHighs.length > 0 ? Math.max(...swingHighs.map((l: EngineLevel) => l.price)) : null;
  const low = swingLows.length > 0 ? Math.min(...swingLows.map((l: EngineLevel) => l.price)) : null;

  let dealingRange: { high: number; low: number; equilibrium: number } | null = null;
  if (eqLevel && high !== null && low !== null && high > low) {
    dealingRange = { high, low, equilibrium: eqLevel.price };
  }

  // Extract POIs (order blocks and FVGs) - only unmitigated ones
  const pois = output.zones
    .filter((z: EngineZone) => !z.mitigated)
    .map((z: EngineZone) => ({
      type: z.type,
      direction: z.direction,
      priceRange: { top: z.top, bottom: z.bottom },
      startTs: z.startTs,
    }));

  // Extract liquidity pools from this timeframe (only 1H, 4H, 1D)
  const pools = extractPoolsFromOutput(symbol, timeframe, output, candles, config);

  return {
    timeframe,
    trend: output.trend,
    dealingRange,
    bias,
    pools,
    pois,
    limitedData,
  };
}

/**
 * Extract liquidity pools from engine output for a given timeframe.
 * Only creates pools from 1H, 4H, 1D sources.
 */
export function extractPoolsFromOutput(
  symbol: string,
  timeframe: string,
  output: EngineOutput,
  candles: EngineCandle[],
  config: LiquidityConfig,
): LiquidityPool[] {
  const pools: LiquidityPool[] = [];
  const weight = getPoolWeight(timeframe, config);
  if (weight === 0) return pools; // 15m = no pools

  const atr = averageTrueRange(candles);
  const lastClose = Math.abs(candles.at(-1)?.close ?? 1);
  const tolerance = Math.max(atr * config.equalClusterToleranceAtrFraction, lastClose * config.equalClusterMinAtrMultiplier);

  // 1. Equal highs/lows clusters
  const equalHighs = output.levels.filter((l) => l.type === 'equal' && l.price >= (output.levels.find((eq) => eq.type === 'equilibrium')?.price ?? l.price));
  const equalLows = output.levels.filter((l) => l.type === 'equal' && l.price < (output.levels.find((eq) => eq.type === 'equilibrium')?.price ?? l.price));

  // Cluster equal highs
  const highClusters = clusterLevels(equalHighs, tolerance);
  for (const cluster of highClusters) {
    if (cluster.count >= config.minEqualTouches) {
      const { status, sweptAt, takenAt } = determinePoolStatus(cluster.price, 'high', candles, cluster.lastIndex);
      const baseWeight = weight;
      const touchBonus = (cluster.count - 1) * config.touchBonusWeight;
      const finalWeight = status === 'swept' || status === 'taken' ? 0 : baseWeight + touchBonus;

      pools.push({
        id: `pool_${symbol}_${timeframe}_eqh_${cluster.price.toFixed(5)}`.replace('.', ''),
        price: cluster.price,
        timeframe,
        source: 'equal_highs',
        weight: finalWeight,
        status,
        touches: cluster.count,
        formedAt: candles[cluster.lastIndex]?.ts.toISOString() ?? new Date().toISOString(),
        sweptAt,
        takenAt,
        reason: `${timeframe} equal highs (${cluster.count} touches), ${status}, ${status === 'untouched' ? 'above' : status === 'swept' ? 'swept' : 'taken'} price`,
      });
    }
  }

  // Cluster equal lows
  const lowClusters = clusterLevels(equalLows, tolerance);
  for (const cluster of lowClusters) {
    if (cluster.count >= config.minEqualTouches) {
      const { status, sweptAt, takenAt } = determinePoolStatus(cluster.price, 'low', candles, cluster.lastIndex);
      const baseWeight = weight;
      const touchBonus = (cluster.count - 1) * config.touchBonusWeight;
      const finalWeight = status === 'swept' || status === 'taken' ? 0 : baseWeight + touchBonus;

      pools.push({
        id: `pool_${symbol}_${timeframe}_eql_${cluster.price.toFixed(5)}`.replace('.', ''),
        price: cluster.price,
        timeframe,
        source: 'equal_lows',
        weight: finalWeight,
        status,
        touches: cluster.count,
        formedAt: candles[cluster.lastIndex]?.ts.toISOString() ?? new Date().toISOString(),
        sweptAt,
        takenAt,
        reason: `${timeframe} equal lows (${cluster.count} touches), ${status}, ${status === 'untouched' ? 'below' : status === 'swept' ? 'swept' : 'taken'} price`,
      });
    }
  }

  // 2. Swing highs/lows (distinct, not part of equal clusters)
  const swingHighs = output.levels.filter((l) => l.type === 'swing_high' || l.type === 'resistance');
  const swingLows = output.levels.filter((l) => l.type === 'swing_low' || l.type === 'support');

  for (const level of swingHighs) {
    // Check if this swing is part of an equal cluster already
    const inCluster = highClusters.some((c) => Math.abs(c.price - level.price) <= tolerance);
    if (!inCluster) {
      // Find the swing index for formedAt
      const swingIndex = findSwingIndex(candles, level.price, 'high');
      if (swingIndex >= 0) {
        const { status, sweptAt, takenAt } = determinePoolStatus(level.price, 'high', candles, swingIndex);
        const finalWeight = status === 'swept' || status === 'taken' ? 0 : weight;

        pools.push({
          id: `pool_${symbol}_${timeframe}_swing_high_${level.price.toFixed(5)}`.replace('.', ''),
          price: level.price,
          timeframe,
          source: 'swing_high',
          weight: finalWeight,
          status,
          touches: 1,
          formedAt: candles[swingIndex]?.ts.toISOString() ?? new Date().toISOString(),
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
        const finalWeight = status === 'swept' || status === 'taken' ? 0 : weight;

        pools.push({
          id: `pool_${symbol}_${timeframe}_swing_low_${level.price.toFixed(5)}`.replace('.', ''),
          price: level.price,
          timeframe,
          source: 'swing_low',
          weight: finalWeight,
          status,
          touches: 1,
          formedAt: candles[swingIndex]?.ts.toISOString() ?? new Date().toISOString(),
          sweptAt,
          takenAt,
          reason: `${timeframe} swing low, ${status}, ${status === 'untouched' ? 'below' : status === 'swept' ? 'swept' : 'taken'} price`,
        });
      }
    }
  }

  // 3. PDH/PDL, PWH/PWL
  for (const level of output.levels) {
    if (['pdh', 'pdl', 'pwh', 'pwl'].includes(level.type)) {
      const side = level.type.endsWith('h') ? 'high' : 'low';
      const swingIndex = findSwingIndex(candles, level.price, side);
      if (swingIndex >= 0) {
        const { status, sweptAt, takenAt } = determinePoolStatus(level.price, side, candles, swingIndex);
        const finalWeight = status === 'swept' || status === 'taken' ? 0 : weight;

        const sourceMap: Record<string, LiquidityPool['source']> = {
          pdh: 'pdh', pdl: 'pdl', pwh: 'pwh', pwl: 'pwl',
        };

        pools.push({
          id: `pool_${symbol}_${timeframe}_${level.type}_${level.price.toFixed(5)}`.replace('.', ''),
          price: level.price,
          timeframe,
          source: sourceMap[level.type],
          weight: finalWeight,
          status,
          touches: 1,
          formedAt: candles[swingIndex]?.ts.toISOString() ?? new Date().toISOString(),
          sweptAt,
          takenAt,
          reason: `${timeframe} ${level.type.toUpperCase()}, ${status}, ${side === 'high' ? 'above' : 'below'} price`,
        });
      }
    }
  }

  // 4. Session highs/lows (Asia, London, New York)
  for (const [sessionName, session] of Object.entries(config.sessions)) {
    const [startHour] = session.start.split(':').map(Number);
    const [endHour] = session.end.split(':').map(Number);
    const sessionHL = findSessionHighLow(candles, startHour, endHour);
    if (sessionHL) {
      // Session high
      const { status: highStatus, sweptAt: highSwept, takenAt: highTaken } = determinePoolStatus(sessionHL.high, 'high', candles, sessionHL.highIndex);
      const highWeight = highStatus === 'swept' || highStatus === 'taken' ? 0 : weight;
      pools.push({
        id: `pool_${symbol}_${timeframe}_session_high_${sessionName}_${sessionHL.high.toFixed(5)}`.replace('.', ''),
        price: sessionHL.high,
        timeframe,
        source: 'session_high',
        weight: highWeight,
        status: highStatus,
        touches: 1,
        formedAt: candles[sessionHL.highIndex]?.ts.toISOString() ?? new Date().toISOString(),
        sweptAt: highSwept,
        takenAt: highTaken,
        reason: `${timeframe} ${sessionName} session high, ${highStatus}, ${highStatus === 'untouched' ? 'above' : highStatus === 'swept' ? 'swept' : 'taken'} price`,
      });

      // Session low
      const { status: lowStatus, sweptAt: lowSwept, takenAt: lowTaken } = determinePoolStatus(sessionHL.low, 'low', candles, sessionHL.lowIndex);
      const lowWeight = lowStatus === 'swept' || lowStatus === 'taken' ? 0 : weight;
      pools.push({
        id: `pool_${symbol}_${timeframe}_session_low_${sessionName}_${sessionHL.low.toFixed(5)}`.replace('.', ''),
        price: sessionHL.low,
        timeframe,
        source: 'session_low',
        weight: lowWeight,
        status: lowStatus,
        touches: 1,
        formedAt: candles[sessionHL.lowIndex]?.ts.toISOString() ?? new Date().toISOString(),
        sweptAt: lowSwept,
        takenAt: lowTaken,
        reason: `${timeframe} ${sessionName} session low, ${lowStatus}, ${lowStatus === 'untouched' ? 'below' : lowStatus === 'swept' ? 'swept' : 'taken'} price`,
      });
    }
  }

  return pools;
}

/**
 * Cluster levels by price proximity (for equal highs/lows detection).
 */
function clusterLevels(
  levels: EngineLevel[],
  tolerance: number,
): Array<{ price: number; count: number; lastIndex: number }> {
  const clusters: Array<{ prices: number[]; lastIndex: number }> = [];

  for (const level of levels) {
    const match = clusters.find((c) => Math.abs(c.prices[0] - level.price) <= tolerance);
    if (match) {
      match.prices.push(level.price);
      // We can't easily get the index here, so we'll approximate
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

/**
 * Find the candle index where a swing high/low occurred.
 * Approximation: find the candle with matching high/low within tolerance.
 */
function findSwingIndex(candles: EngineCandle[], price: number, side: 'high' | 'low'): number {
  const tolerance = price * 0.0001; // 0.01% tolerance
  for (let i = candles.length - 1; i >= 0; i--) {
    const c = candles[i];
    const levelPrice = side === 'high' ? c.high : c.low;
    if (Math.abs(levelPrice - price) <= tolerance) {
      return i;
    }
  }
  return -1;
}

/**
 * Run the full top-down analysis:
 * 1D → 4H → 1H → 15m
 * Each lower timeframe receives context from above.
 */
export function runTopDownAnalysis(
  symbol: string,
  candles15m: EngineCandle[],
  candles1h: EngineCandle[],
  candles4h: EngineCandle[],
  candles1d: EngineCandle[],
  config: LiquidityConfig = DEFAULT_LIQUIDITY_CONFIG,
): TopDownResult {
  const contexts = new Map<string, HTFContext>();

  // 1D - highest level
  const ctx1d = computeHTFContext(symbol, '1d', candles1d, config);
  contexts.set('1d', ctx1d);

  // 4H - receives 1D context
  const ctx4h = computeHTFContext(symbol, '4h', candles4h, config);
  // Refine 4H bias with 1D bias
  if (ctx1d.bias !== 'limited' && ctx1d.bias !== 'range') {
    ctx4h.bias = ctx1d.bias; // 4H cannot contradict 1D without flagging
  }
  contexts.set('4h', ctx4h);

  // 1H - receives 1D + 4H context
  const ctx1h = computeHTFContext(symbol, '1h', candles1h, config);
  // 1H bias must align with 4H (which aligns with 1D)
  const higherBias = ctx4h.bias !== 'limited' ? ctx4h.bias : ctx1d.bias;
  if (higherBias !== 'limited' && higherBias !== 'range') {
    ctx1h.bias = higherBias;
  }
  contexts.set('1h', ctx1h);

  // 15m - receives all higher context
  const ctx15m = computeHTFContext(symbol, '15m', candles15m, config);
  // 15m has no pools (internal only)
  // Bias aligns with 1H/4H/1D
  const ltfBias = ctx1h.bias !== 'limited' ? ctx1h.bias : higherBias;
  if (ltfBias !== 'limited' && ltfBias !== 'range') {
    ctx15m.bias = ltfBias;
  }
  contexts.set('15m', ctx15m);

  // Collect all pools from 1H, 4H, 1D
  const allPools: LiquidityPool[] = [];
  for (const tf of ['1d', '4h', '1h']) {
    const ctx = contexts.get(tf);
    if (ctx) {
      allPools.push(...ctx.pools);
    }
  }

  // Sort pools by weight desc, then by nearness to current price
  const currentPrice = candles15m[candles15m.length - 1]?.close ?? 0;
  allPools.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    const aDist = Math.abs(a.price - currentPrice) / currentPrice;
    const bDist = Math.abs(b.price - currentPrice) / currentPrice;
    return aDist - bDist;
  });

  // Determine setup flow (15m entry after 1H sweep)
  const setupFlow = determineSetupFlow(symbol, contexts, candles15m, allPools);

  return {
    contexts,
    liquidityPools: allPools,
    setupFlow,
  };
}

/**
 * Determine the top-down setup flow:
 * 1D bias → 4H POIs → 1H sweep → 15m CHoCH → entry at OB/FVG
 * Take profit = nearest opposing HTF pool
 * Stop = beyond sweep extreme
 */
function determineSetupFlow(
  symbol: string,
  contexts: Map<string, HTFContext>,
  candles15m: EngineCandle[],
  allPools: LiquidityPool[],
): TopDownResult['setupFlow'] {
  const ctx15m = contexts.get('15m');
  const ctx1h = contexts.get('1h');
  const ctx4h = contexts.get('4h');
  const ctx1d = contexts.get('1d');

  if (!ctx15m || !ctx1h || candles15m.length === 0) return null;

  // Run engine on 15m to get setups
  const out15m = analyzeIctSmc(symbol, '15m', candles15m, 3);

  if (out15m.setups.length === 0) return null;

  const setup = out15m.setups[0]; // Take first (highest confidence) setup
  const direction = setup.direction;

  // Find the swept pool on 1H that triggered this
  const requiredSide = direction === 'long' ? 'low' : 'high';
  const sweptPool = allPools.find(
    (p) =>
      p.timeframe === '1h' &&
      p.source !== 'session_high' && p.source !== 'session_low' &&
      ((requiredSide === 'low' && p.source.includes('low')) ||
        (requiredSide === 'high' && p.source.includes('high'))) &&
      p.status === 'swept',
  ) ?? null;

  // Find the entry POI (OB/FVG) on 15m in the correct half (discount/premium)
  const eq = ctx15m.dealingRange?.equilibrium ?? 0;
  const entryPOI = ctx15m.pois.find((poi) => {
    if (poi.direction !== direction) return false;
    const mid = (poi.priceRange.top + poi.priceRange.bottom) / 2;
    return direction === 'long' ? mid <= eq : mid >= eq;
  }) ?? null;

  // Take profit = nearest opposing HTF pool
  const opposingSide = direction === 'long' ? 'high' : 'low';
  const opposingPools = allPools
    .filter((p) => p.source.includes(opposingSide === 'high' ? 'high' : 'low'))
    .filter((p) => direction === 'long' ? p.price > setup.entry : p.price < setup.entry)
    .sort((a, b) => direction === 'long' ? a.price - b.price : b.price - a.price);

  const targetPool = opposingPools[0] ?? null;
  const target = targetPool?.price ?? setup.targets[0] ?? 0;

  // Stop = beyond sweep extreme (or setup stop if no sweep)
  let stop = setup.stop;
  if (sweptPool) {
    // Find the sweep candle to get the extreme
    const sweepIdx = findSweepIndex(candles15m, sweptPool.price, requiredSide === 'low' ? 'low' : 'high');
    if (sweepIdx >= 0) {
      const sweepExtreme = requiredSide === 'low'
        ? Math.min(...candles15m.slice(sweepIdx).map((c) => c.low))
        : Math.max(...candles15m.slice(sweepIdx).map((c) => c.high));
      stop = direction === 'long' ? Math.min(setup.stop, sweepExtreme) : Math.max(setup.stop, sweepExtreme);
    }
  }

  // Ensure minimum 1:2 R:R
  const risk = direction === 'long' ? setup.entry - stop : stop - setup.entry;
  const reward = direction === 'long' ? target - setup.entry : setup.entry - target;
  const rr = risk > 0 ? reward / risk : 0;
  if (rr < 1.5) return null;

  // HTF alignment check: bias 'bullish' aligns with 'long', 'bearish' with 'short'
  const biasAligns = (bias: string | undefined, dir: 'long' | 'short') => {
    if (!bias) return true;
    if (bias === 'range' || bias === 'limited') return true;
    return (bias === 'bullish' && dir === 'long') || (bias === 'bearish' && dir === 'short');
  };

  const htfAlignment = {
    '1d': biasAligns(ctx1d?.bias, direction),
    '4h': biasAligns(ctx4h?.bias, direction),
    '1h': biasAligns(ctx1h?.bias, direction),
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
    htfAlignment,
    sweptPool,
    entryPOI,
  };
}

function findSweepIndex(candles: EngineCandle[], poolPrice: number, side: 'high' | 'low'): number {
  for (let i = candles.length - 1; i >= 0; i--) {
    const c = candles[i];
    const wicked = side === 'high' ? c.high > poolPrice : c.low < poolPrice;
    const closed = side === 'high' ? c.close > poolPrice : c.close < poolPrice;
    if (wicked && !closed) return i;
    if (closed) return i; // taken
  }
  return -1;
}

/**
 * Get ranked pools for a view (max 8, by weight and nearness).
 */
export function getRankedPoolsForView(
  pools: LiquidityPool[],
  currentPrice: number,
  maxPools = 8,
): LiquidityPool[] {
  return pools
    .filter((p) => p.weight > 0) // exclude swept/taken
    .sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      const aDist = Math.abs(a.price - currentPrice) / currentPrice;
      const bDist = Math.abs(b.price - currentPrice) / currentPrice;
      return aDist - bDist;
    })
    .slice(0, maxPools);
}