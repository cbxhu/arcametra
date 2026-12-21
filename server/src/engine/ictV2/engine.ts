import {
  DEFAULT_ICT_V2_CONFIG,
  type IctV2Candle,
  type IctV2Config,
  type IctV2Direction,
  type IctV2Event,
  type IctV2Fvg,
  type IctV2ScanResult,
  type IctV2Setup,
  type IctV2Swing,
} from './types.js';

interface PendingSweep {
  direction: IctV2Direction;
  sweepIndex: number;
  sweepLevel: number;
  sweepExtreme: number;
  sweepBuffer: number;
  structureLevel: number;
  swingIndex: number;
  swingKey: string;
  priorTrend: 'bullish' | 'bearish' | 'range';
}

interface PendingRetest extends PendingSweep {
  mssIndex: number;
  fvg: IctV2Fvg;
}

function validCandle(candle: IctV2Candle): boolean {
  return Number.isFinite(candle.ts.getTime()) &&
    [candle.open, candle.high, candle.low, candle.close, candle.volume].every(Number.isFinite) &&
    candle.volume >= 0 &&
    candle.high >= Math.max(candle.open, candle.close, candle.low) &&
    candle.low <= Math.min(candle.open, candle.close, candle.high);
}

export interface IctV2CandleNormalization {
  candles: IctV2Candle[];
  warnings: string[];
}

/** Normalize once so scanner and replay use identical candle indices. */
export function normalizeIctV2Candles(input: IctV2Candle[]): IctV2CandleNormalization {
  const valid = input.filter(validCandle);
  const warnings: string[] = [];
  if (valid.length !== input.length) {
    warnings.push(`Excluded ${input.length - valid.length} malformed candle(s) before analysis.`);
  }
  let outOfOrder = 0;
  for (let i = 1; i < valid.length; i += 1) {
    if (valid[i].ts.getTime() < valid[i - 1].ts.getTime()) outOfOrder += 1;
  }
  if (outOfOrder) warnings.push(`Normalized ${outOfOrder} out-of-order candle transition(s) by timestamp.`);
  const counts = new Map<number, number>();
  for (const candle of valid) {
    const timestamp = candle.ts.getTime();
    counts.set(timestamp, (counts.get(timestamp) ?? 0) + 1);
  }
  const duplicates = [...counts.values()].reduce((sum, count) => sum + Math.max(0, count - 1), 0);
  if (duplicates) warnings.push(`Excluded ${duplicates} duplicate-timestamp candle(s); ambiguous bars are not replayed.`);
  const candles = valid
    .filter((candle) => counts.get(candle.ts.getTime()) === 1)
    .slice()
    .sort((a, b) => a.ts.getTime() - b.ts.getTime());
  return { candles, warnings };
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function atrBefore(candles: IctV2Candle[], index: number, period: number): number {
  const start = Math.max(1, index - period);
  const ranges: number[] = [];
  for (let i = start; i < index; i += 1) {
    const current = candles[i];
    const previousClose = candles[i - 1].close;
    ranges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previousClose),
      Math.abs(current.low - previousClose),
    ));
  }
  return ranges.length ? ranges.reduce((sum, value) => sum + value, 0) / ranges.length : 0;
}

export function isIctV2Displacement(
  candles: IctV2Candle[],
  index: number,
  direction: IctV2Direction,
  config: IctV2Config = DEFAULT_ICT_V2_CONFIG,
): boolean {
  const candle = candles[index];
  if (!candle || index < 4) return false;
  const range = candle.high - candle.low;
  if (!(range > 0)) return false;
  const bodyRatio = Math.abs(candle.close - candle.open) / range;
  if (bodyRatio < config.displacementBodyRatio) return false;
  const priorRanges = candles.slice(Math.max(0, index - 10), index)
    .map((item) => item.high - item.low)
    .filter((value) => value > 0);
  if (priorRanges.length < 3) return false;
  if (range < median(priorRanges) * config.displacementRangeMedianMultiple) return false;
  const closeLocation = (candle.close - candle.low) / range;
  return direction === 'long'
    ? candle.close > candle.open && closeLocation >= 1 - config.displacementCloseExtreme
    : candle.close < candle.open && closeLocation <= config.displacementCloseExtreme;
}

export function detectIctV2Fvg(
  candles: IctV2Candle[],
  index: number,
  direction: IctV2Direction,
): IctV2Fvg | null {
  if (index < 2) return null;
  const first = candles[index - 2];
  const third = candles[index];
  if (direction === 'long' && first.high < third.low) {
    return {
      direction,
      bottom: first.high,
      top: third.low,
      formedIndex: index,
      formedAt: third.ts.toISOString(),
    };
  }
  if (direction === 'short' && first.low > third.high) {
    return {
      direction,
      bottom: third.high,
      top: first.low,
      formedIndex: index,
      formedAt: third.ts.toISOString(),
    };
  }
  return null;
}

function confirmSwing(candles: IctV2Candle[], pivotIndex: number, confirmedIndex: number, config: IctV2Config): IctV2Swing[] {
  const left = candles.slice(pivotIndex - config.swingLeftBars, pivotIndex);
  const right = candles.slice(pivotIndex + 1, confirmedIndex + 1);
  const pivot = candles[pivotIndex];
  if (left.length !== config.swingLeftBars || right.length !== config.swingRightBars) return [];
  const found: IctV2Swing[] = [];
  if (left.every((item) => pivot.high > item.high) && right.every((item) => pivot.high >= item.high)) {
    found.push({ kind: 'high', index: pivotIndex, confirmedIndex, price: pivot.high });
  }
  if (left.every((item) => pivot.low < item.low) && right.every((item) => pivot.low <= item.low)) {
    found.push({ kind: 'low', index: pivotIndex, confirmedIndex, price: pivot.low });
  }
  return found;
}

function chooseTarget(
  swings: IctV2Swing[],
  sweptSwingKeys: Set<string>,
  takenSwingKeys: Set<string>,
  direction: IctV2Direction,
  entry: number,
  index: number,
): number | null {
  const candidates = swings
    .filter((swing) => swing.confirmedIndex <= index &&
      !sweptSwingKeys.has(`${swing.kind}:${swing.index}`) &&
      !takenSwingKeys.has(`${swing.kind}:${swing.index}`) &&
      (direction === 'long' ? swing.kind === 'high' && swing.price > entry : swing.kind === 'low' && swing.price < entry))
    .map((swing) => swing.price);
  if (!candidates.length) return null;
  return direction === 'long' ? Math.min(...candidates) : Math.max(...candidates);
}

function intersects(zone: IctV2Fvg, candle: IctV2Candle): boolean {
  return candle.low <= zone.top && candle.high >= zone.bottom;
}

function withinZone(zone: IctV2Fvg, price: number): boolean {
  return price >= zone.bottom && price <= zone.top;
}

function targetDistanceMinimum(symbol: string, timeframe: string, config: IctV2Config): number {
  if (config.targetDistanceMinimum > 0) return config.targetDistanceMinimum;
  const normalized = symbol.toUpperCase();
  const isGoldOrCrypto = normalized === 'XAUUSD' ||
    /^(BTC|ETH|SOL|BNB|XRP|DOGE|ADA|AVAX|LINK|LTC)(USD|USDT|USDC)$/.test(normalized);
  if (!isGoldOrCrypto) return 0;
  if (timeframe === '1m') return 4.5;
  if (timeframe === '15m') return 9.5;
  return 0;
}

/**
 * Independent, closed-candle ICT baseline. All events are timestamped when
 * knowable. Higher-timeframe context is intentionally not injected here:
 * this first implementation proves the selected-timeframe event sequence
 * before any MTF layer is considered.
 */
export function scanIctV2(
  symbol: string,
  timeframe: string,
  input: IctV2Candle[],
  overrides: Partial<IctV2Config> = {},
): IctV2ScanResult {
  const config = { ...DEFAULT_ICT_V2_CONFIG, ...overrides };
  const normalized = normalizeIctV2Candles(input);
  const candles = normalized.candles;
  const events: IctV2Event[] = [];
  const setups: IctV2Setup[] = [];
  const swings: IctV2Swing[] = [];
  const pendingSweeps: PendingSweep[] = [];
  const pendingRetests: PendingRetest[] = [];
  const sweptSwingKeys = new Set<string>();
  const takenSwingKeys = new Set<string>();
  let trend: 'bullish' | 'bearish' | 'range' = 'range';
  const warnings: string[] = [...normalized.warnings];

  for (let i = 0; i < candles.length; i += 1) {
    const candle = candles[i];
    const pivotIndex = i - config.swingRightBars;
    if (pivotIndex >= config.swingLeftBars) {
      for (const swing of confirmSwing(candles, pivotIndex, i, config)) {
        swings.push(swing);
        events.push({
          kind: 'swing_confirmed',
          index: i,
          timestamp: candle.ts.toISOString(),
          level: swing.price,
          detail: `${swing.kind} pivot at ${candles[swing.index].ts.toISOString()} became knowable after right-side confirmation.`,
        });
      }
    }

    const atr = atrBefore(candles, i, config.atrPeriod);
    const sweepBuffer = atr * config.sweepBufferAtrFraction;
    for (const swing of swings) {
      const key = `${swing.kind}:${swing.index}`;
      if (swing.confirmedIndex >= i || sweptSwingKeys.has(key) || takenSwingKeys.has(key)) continue;
      const acceptedBeyond = swing.kind === 'high'
        ? candle.close > swing.price + sweepBuffer
        : candle.close < swing.price - sweepBuffer;
      if (acceptedBeyond) {
        takenSwingKeys.add(key);
        continue;
      }
      const bullishSweep = swing.kind === 'low' && candle.low < swing.price - sweepBuffer && candle.close > swing.price;
      const bearishSweep = swing.kind === 'high' && candle.high > swing.price + sweepBuffer && candle.close < swing.price;
      if (!bullishSweep && !bearishSweep) continue;
      const direction: IctV2Direction = bullishSweep ? 'long' : 'short';
      const requiredPriorTrend = direction === 'long' ? 'bearish' : 'bullish';
      if (trend !== requiredPriorTrend) {
        sweptSwingKeys.add(key);
        events.push({ kind: 'setup_rejected', index: i, timestamp: candle.ts.toISOString(), direction, level: swing.price, detail: 'Sweep did not occur against an established opposite selected-timeframe structure state; no reversal MSS is assumed.' });
        continue;
      }
      const opposing = swings
        .filter((item) => item.kind === (direction === 'long' ? 'high' : 'low') && item.confirmedIndex < i)
        .sort((a, b) => b.confirmedIndex - a.confirmedIndex)[0];
      sweptSwingKeys.add(key);
      if (!opposing) {
        events.push({ kind: 'setup_rejected', index: i, timestamp: candle.ts.toISOString(), direction, level: swing.price, detail: 'Sweep had no previously confirmed opposing swing to define a structure shift.' });
        continue;
      }
      const pending: PendingSweep = {
        direction,
        sweepIndex: i,
        sweepLevel: swing.price,
        sweepExtreme: direction === 'long' ? candle.low : candle.high,
        sweepBuffer,
        structureLevel: opposing.price,
        swingIndex: swing.index,
        swingKey: key,
        priorTrend: trend,
      };
      pendingSweeps.push(pending);
      events.push({ kind: 'liquidity_sweep', index: i, timestamp: candle.ts.toISOString(), direction, level: swing.price, detail: 'Wick traded through a previously confirmed swing pool and the candle closed back inside.' });
    }

    for (let p = pendingSweeps.length - 1; p >= 0; p -= 1) {
      const sweep = pendingSweeps[p];
      if (i <= sweep.sweepIndex) continue;
      const invalidated = sweep.direction === 'long'
        ? candle.low < sweep.sweepExtreme - sweep.sweepBuffer
        : candle.high > sweep.sweepExtreme + sweep.sweepBuffer;
      if (invalidated || i - sweep.sweepIndex > config.maxBarsAfterSweep) {
        pendingSweeps.splice(p, 1);
        if (invalidated) events.push({ kind: 'setup_rejected', index: i, timestamp: candle.ts.toISOString(), direction: sweep.direction, detail: 'Sweep extreme was invalidated before a qualifying structure shift.' });
        continue;
      }
      const requiredPriorTrend = sweep.direction === 'long' ? 'bearish' : 'bullish';
      const brokeStructure = sweep.direction === 'long'
        ? candle.close > sweep.structureLevel
        : candle.close < sweep.structureLevel;
      if (sweep.priorTrend !== requiredPriorTrend || !brokeStructure || !isIctV2Displacement(candles, i, sweep.direction, config)) continue;
      const fvg = detectIctV2Fvg(candles, i, sweep.direction);
      if (!fvg) continue;
      pendingRetests.push({ ...sweep, mssIndex: i, fvg });
      pendingSweeps.splice(p, 1);
      events.push({ kind: 'mss_confirmed', index: i, timestamp: candle.ts.toISOString(), direction: sweep.direction, level: sweep.structureLevel, detail: 'Post-sweep close broke the opposing confirmed swing with measurable displacement and a same-leg three-candle FVG.' });
    }

    for (let p = pendingRetests.length - 1; p >= 0; p -= 1) {
      const setup = pendingRetests[p];
      if (i <= setup.mssIndex) continue;
      const invalidated = setup.direction === 'long'
        ? candle.low < setup.sweepExtreme - setup.sweepBuffer
        : candle.high > setup.sweepExtreme + setup.sweepBuffer;
      if (invalidated || i - setup.mssIndex > config.maxBarsAfterMss) {
        pendingRetests.splice(p, 1);
        events.push({ kind: invalidated ? 'setup_rejected' : 'setup_expired', index: i, timestamp: candle.ts.toISOString(), direction: setup.direction, detail: invalidated ? 'Sweep extreme failed before the FVG retracement trigger.' : 'FVG retracement did not trigger within the allowed window.' });
        continue;
      }
      if (!intersects(setup.fvg, candle) || !withinZone(setup.fvg, candle.close)) continue;
      const entry = candle.close;
      const stop = setup.direction === 'long'
        ? setup.sweepExtreme - setup.sweepBuffer
        : setup.sweepExtreme + setup.sweepBuffer;
      const target = chooseTarget(swings, sweptSwingKeys, takenSwingKeys, setup.direction, entry, i);
      if (target === null) {
        pendingRetests.splice(p, 1);
        events.push({ kind: 'setup_rejected', index: i, timestamp: candle.ts.toISOString(), direction: setup.direction, detail: 'No confirmed opposing liquidity pool remained beyond the entry.' });
        continue;
      }
      const risk = setup.direction === 'long' ? entry - stop : stop - entry;
      const reward = setup.direction === 'long' ? target - entry : entry - target;
      const distance = Math.abs(target - entry);
      const minDistance = targetDistanceMinimum(symbol, timeframe, config);
      if (!(risk > 0) || !(reward > 0) || reward / risk < config.minimumRewardRisk || distance < minDistance) {
        pendingRetests.splice(p, 1);
        events.push({ kind: 'setup_rejected', index: i, timestamp: candle.ts.toISOString(), direction: setup.direction, level: target, detail: 'Structural risk, opposing target distance, or minimum reward/risk policy did not pass.' });
        continue;
      }
      const result: IctV2Setup = {
        model: 'sweep_mss_fvg_retrace',
        direction: setup.direction,
        sweepIndex: setup.sweepIndex,
        mssIndex: setup.mssIndex,
        entryIndex: i,
        sweepLevel: setup.sweepLevel,
        sweepExtreme: setup.sweepExtreme,
        structureLevel: setup.structureLevel,
        fvg: setup.fvg,
        entry,
        stop,
        target,
        rewardRisk: reward / risk,
        targetDistance: distance,
        formedAt: candles[setup.mssIndex].ts.toISOString(),
        entryAt: candle.ts.toISOString(),
      };
      setups.push(result);
      pendingRetests.splice(p, 1);
      events.push({ kind: 'entry_triggered', index: i, timestamp: candle.ts.toISOString(), direction: setup.direction, level: entry, detail: 'Closed candle retraced into the displacement FVG and closed inside the zone; stop and opposing liquidity target were known.' });
    }

    const latestHigh = [...swings].reverse().find((swing) => swing.kind === 'high' && swing.confirmedIndex < i);
    const latestLow = [...swings].reverse().find((swing) => swing.kind === 'low' && swing.confirmedIndex < i);
    if (latestHigh && candle.close > latestHigh.price) trend = 'bullish';
    else if (latestLow && candle.close < latestLow.price) trend = 'bearish';
  }

  if (candles.length < 100) warnings.push('Historical sample is short; treat results as diagnostic, not evidence of a durable edge.');
  if (candles.some((candle, index) => index > 0 && candle.ts.getTime() <= candles[index - 1].ts.getTime())) warnings.push('Input timestamps were not strictly increasing before normalization.');
  return { symbol, timeframe, candlesProcessed: candles.length, events, setups, warnings };
}

export function selectBestIctV2Setup(result: IctV2ScanResult): IctV2Setup | null {
  return [...result.setups].sort((a, b) =>
    b.rewardRisk - a.rewardRisk || b.entryIndex - a.entryIndex,
  )[0] ?? null;
}
