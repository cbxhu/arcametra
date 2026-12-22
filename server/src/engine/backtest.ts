import { analyzeIctSmc, IncrementalIctReplayState, type EngineCandle, type EngineOutput } from './ictSmc.js';
import { analyzeIctSmcWithHtfBias } from './ictSmcEnhancements.js';
import type { EntryModelCandidate } from './entryModelScanner.js';

export interface HistoricalBacktestOptions {
  warmupCandles?: number;
  maxHoldingBars?: number;
  maxSignals?: number;
  /** Maximum recent candles passed to each analysis call. Set to 0 for full history. */
  analysisWindowCandles?: number;
}

export interface ModelBacktestStats {
  model: EntryModelCandidate['model'];
  trades: number;
  wins: number;
  losses: number;
  unfilled: number;
  expired: number;
  winRate: number | null;
  averageR: number | null;
  netR: number;
  maxDrawdownR: number;
}

export interface HistoricalBacktestResult {
  symbol: string;
  timeframe: string;
  candlesTested: number;
  stats: ModelBacktestStats[];
  warnings: string[];
}

interface RecordedSignal {
  model: EntryModelCandidate['model'];
  direction: EntryModelCandidate['direction'];
  signalIndex: number;
  entry: number;
  stop: number;
  target: number;
  key: string;
}

function round(value: number, places = 6): number {
  return Number(value.toFixed(places));
}

function upperBoundTimestamp(candles: EngineCandle[], timestamp: number): number {
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (candles[middle].ts.getTime() <= timestamp) low = middle + 1;
    else high = middle;
  }
  return low;
}

interface EvaluatableSignal {
  direction: EntryModelCandidate['direction'];
  signalIndex: number;
  entry: number;
  stop: number;
  target: number;
}

function evaluateSignal(
  candles: EngineCandle[],
  signal: EvaluatableSignal,
  maxHoldingBars: number,
): 'win' | 'loss' | 'unfilled' | 'expired' {
  const end = Math.min(candles.length - 1, signal.signalIndex + maxHoldingBars);
  let filled = false;
  for (let i = signal.signalIndex + 1; i <= end; i += 1) {
    const candle = candles[i];
    if (!filled) {
      if (candle.low <= signal.entry && candle.high >= signal.entry) filled = true;
      else continue;
    }
    const stopHit = signal.direction === 'long'
      ? candle.low <= signal.stop
      : candle.high >= signal.stop;
    const targetHit = signal.direction === 'long'
      ? candle.high >= signal.target
      : candle.low <= signal.target;
    // OHLC cannot reveal which level was hit first within the same candle.
    // Resolve ambiguous bars against the strategy (conservative assumption).
    if (stopHit && targetHit) return 'loss';
    if (stopHit) return 'loss';
    if (targetHit) return 'win';
  }
  if (!filled) return 'unfilled';
  return end < candles.length - 1 ? 'expired' : 'expired';
}

/**
 * Walk-forward historical simulation. Every signal is generated using only
 * candles available at that candle's close; future candles are used solely
 * to score the resulting hypothetical fill/outcome.
 */
export function runHistoricalBacktest(
  symbol: string,
  timeframe: string,
  input: EngineCandle[],
  options: HistoricalBacktestOptions = {},
): HistoricalBacktestResult {
  const candles = [...input]
    .filter((c) =>
      Number.isFinite(c.ts.getTime()) &&
      Number.isFinite(c.open) && Number.isFinite(c.high) &&
      Number.isFinite(c.low) && Number.isFinite(c.close) &&
      c.high >= Math.max(c.open, c.close, c.low) &&
      c.low <= Math.min(c.open, c.close, c.high))
    .sort((a, b) => a.ts.getTime() - b.ts.getTime());
  const warmup = Math.max(30, options.warmupCandles ?? 100);
  const maxHoldingBars = Math.max(1, options.maxHoldingBars ?? 48);
  const maxSignals = Math.max(1, options.maxSignals ?? 5000);
  const warnings: string[] = [];
  if (candles.length <= warmup + 1) {
    return { symbol, timeframe, candlesTested: 0, stats: [], warnings: ['Not enough valid OHLC candles for the requested warm-up period.'] };
  }

  const signals: RecordedSignal[] = [];
  const seen = new Map<string, number>();
  for (let i = warmup; i < candles.length - 1 && signals.length < maxSignals; i += 1) {
    const prefix = candles.slice(0, i + 1);
    const analysis = analyzeIctSmc(symbol, timeframe, prefix, 3, [], candles[i].ts);
    for (const candidate of analysis.entryModelCandidates ?? []) {
      if (candidate.status !== 'confirmed' || !candidate.entryZone ||
          candidate.invalidation === null || candidate.target === null) continue;
      const entry = round((candidate.entryZone.top + candidate.entryZone.bottom) / 2);
      const stop = round(candidate.invalidation);
      const target = round(candidate.target);
      const risk = candidate.direction === 'long' ? entry - stop : stop - entry;
      const reward = candidate.direction === 'long' ? target - entry : entry - target;
      if (!(risk > 0) || !(reward > 0)) continue;
      const key = [candidate.model, candidate.direction, round(entry), round(stop), round(target)].join(':');
      const previousSignalIndex = seen.get(key);
      // Suppress repeated detections while an identical hypothetical setup
      // is still within its holding window, but allow a later re-entry.
      if (previousSignalIndex !== undefined && i - previousSignalIndex < maxHoldingBars) continue;
      seen.set(key, i);
      signals.push({ model: candidate.model, direction: candidate.direction, signalIndex: i, entry, stop, target, key });
    }
  }

  const modelIds = [
    'sweep_mss_fvg', 'sweep_rejection_engulf', 'fvg_mitigation', 'deep_fvg_ob',
    'ob_retest', 'breaker_retest', 'unicorn', 'turtle_soup', 'silver_bullet', 'ote_displacement',
  ] as const;
  const stats = modelIds.map((model): ModelBacktestStats => {
    const outcomes = signals.filter((signal) => signal.model === model)
      .map((signal) => ({ signal, outcome: evaluateSignal(candles, signal, maxHoldingBars) }));
    const wins = outcomes.filter((item) => item.outcome === 'win').length;
    const losses = outcomes.filter((item) => item.outcome === 'loss').length;
    const unfilled = outcomes.filter((item) => item.outcome === 'unfilled').length;
    const expired = outcomes.filter((item) => item.outcome === 'expired').length;
    const rValues = outcomes.flatMap((item) => {
      if (item.outcome !== 'win' && item.outcome !== 'loss') return [];
      const risk = item.signal.direction === 'long'
        ? item.signal.entry - item.signal.stop
        : item.signal.stop - item.signal.entry;
      const reward = item.signal.direction === 'long'
        ? item.signal.target - item.signal.entry
        : item.signal.entry - item.signal.target;
      return [item.outcome === 'win' ? reward / risk : -1];
    });
    let equity = 0;
    let peak = 0;
    let maxDrawdownR = 0;
    for (const value of rValues) {
      equity += value;
      peak = Math.max(peak, equity);
      maxDrawdownR = Math.max(maxDrawdownR, peak - equity);
    }
    return {
      model, trades: wins + losses, wins, losses, unfilled, expired,
      winRate: wins + losses ? round(wins / (wins + losses) * 100, 2) : null,
      averageR: rValues.length ? round(rValues.reduce((sum, value) => sum + value, 0) / rValues.length, 3) : null,
      netR: round(rValues.reduce((sum, value) => sum + value, 0), 3),
      maxDrawdownR: round(maxDrawdownR, 3),
    };
  });

  warnings.push('OHLC backtests cannot determine intrabar ordering; bars touching stop and target are counted as losses.');
  warnings.push('Fees, spread, slippage, funding and partial fills are not included in this first-pass harness.');
  warnings.push('Signals are deduplicated by model, direction, entry, stop and target; this may merge repeated identical setups.');
  return { symbol, timeframe, candlesTested: candles.length - warmup, stats, warnings };
}


export interface PrimaryIctBacktestStats {
  model: 'primary_ict';
  trades: number;
  wins: number;
  losses: number;
  unfilled: number;
  expired: number;
  winRate: number | null;
  averageR: number | null;
  netR: number;
  maxDrawdownR: number;
}

export interface PrimaryIctBacktestSignal {
  timestamp: string;
  direction: 'long' | 'short';
  entry: number;
  stop: number;
  target: number;
}

export interface PrimaryIctBacktestResult {
  symbol: string;
  timeframe: string;
  candlesTested: number;
  stats: PrimaryIctBacktestStats;
  signalsRecorded: number;
  /** Signal-level trace for rolling-vs-full-history parity comparisons. */
  signals: PrimaryIctBacktestSignal[];
  warnings: string[];
}

export interface PrimaryIctParityResult {
  fullHistorySignals: number;
  boundedHistorySignals: number;
  matchedSignals: number;
  missingFromBounded: number;
  extraInBounded: number;
  matchRatePercent: number | null;
  priceTolerance: number;
}

/** Compare signals by candle/direction and price levels, without relying on replay order. */
export function comparePrimaryIctBacktestSignals(
  fullHistory: PrimaryIctBacktestResult,
  boundedHistory: PrimaryIctBacktestResult,
  priceTolerance = 0.01,
): PrimaryIctParityResult {
  const tolerance = Math.max(0, Number.isFinite(priceTolerance) ? priceTolerance : 0.01);
  const remaining = new Map<string, PrimaryIctBacktestSignal[]>();
  for (const signal of boundedHistory.signals) {
    const key = `${signal.timestamp}:${signal.direction}`;
    const bucket = remaining.get(key) ?? [];
    bucket.push(signal);
    remaining.set(key, bucket);
  }
  let matchedSignals = 0;
  for (const signal of fullHistory.signals) {
    const key = `${signal.timestamp}:${signal.direction}`;
    const bucket = remaining.get(key);
    if (!bucket?.length) continue;
    const matchIndex = bucket.findIndex((candidate) =>
      Math.abs(candidate.entry - signal.entry) <= tolerance &&
      Math.abs(candidate.stop - signal.stop) <= tolerance &&
      Math.abs(candidate.target - signal.target) <= tolerance,
    );
    if (matchIndex >= 0) {
      bucket.splice(matchIndex, 1);
      matchedSignals += 1;
    }
  }
  const extraInBounded = [...remaining.values()].reduce((sum, bucket) => sum + bucket.length, 0);
  const missingFromBounded = fullHistory.signals.length - matchedSignals;
  return {
    fullHistorySignals: fullHistory.signals.length,
    boundedHistorySignals: boundedHistory.signals.length,
    matchedSignals,
    missingFromBounded,
    extraInBounded,
    matchRatePercent: fullHistory.signals.length
      ? round(matchedSignals / fullHistory.signals.length * 100, 2)
      : null,
    priceTolerance: tolerance,
  };
}

/**
 * Walk-forward evaluation of the primary trade-card setup (analysis.setups).
 * Unlike runHistoricalBacktest, this does not score the secondary
 * entryModelCandidates. Optional HTF candles are passed to the production
 * HTF wrapper, which excludes any HTF candle not closed by the LTF signal.
 */
export function runPrimaryIctBacktest(
  symbol: string,
  timeframe: string,
  input: EngineCandle[],
  htfInput: EngineCandle[] = [],
  options: HistoricalBacktestOptions = {},
): PrimaryIctBacktestResult {
  const candles = [...input]
    .filter((c) =>
      Number.isFinite(c.ts.getTime()) &&
      Number.isFinite(c.open) && Number.isFinite(c.high) &&
      Number.isFinite(c.low) && Number.isFinite(c.close) &&
      c.high >= Math.max(c.open, c.close, c.low) &&
      c.low <= Math.min(c.open, c.close, c.high))
    .sort((a, b) => a.ts.getTime() - b.ts.getTime());
  const htfCandles = [...htfInput]
    .filter((c) => Number.isFinite(c.ts.getTime()) &&
      Number.isFinite(c.open) && Number.isFinite(c.high) &&
      Number.isFinite(c.low) && Number.isFinite(c.close))
    .sort((a, b) => a.ts.getTime() - b.ts.getTime());
  const warmup = Math.max(50, options.warmupCandles ?? 150);
  const maxHoldingBars = Math.max(1, options.maxHoldingBars ?? 48);
  const maxSignals = Math.max(1, options.maxSignals ?? 5000);
  // Bound repeated engine work. Full-history replay is quadratic because the
  // production analyzer rebuilds all structures from its input on every bar.
  // The window is deliberately configurable; 0 retains legacy full-history behavior.
  // Keep the safe bounded default for routine runs. Set 0 explicitly to use
  // the stateful exact full-history replay path.
  const defaultWindow = timeframe === '1m' ? 1500 : timeframe === '15m' ? 500 : 1500;
  const analysisWindow = options.analysisWindowCandles === 0
    ? 0
    : Math.max(warmup + 1, options.analysisWindowCandles ?? defaultWindow);
  const warnings: string[] = [];
  if (candles.length <= warmup + 1) {
    return {
      symbol, timeframe, candlesTested: 0, signalsRecorded: 0, signals: [],
      stats: { model: 'primary_ict', trades: 0, wins: 0, losses: 0,
        unfilled: 0, expired: 0, winRate: null, averageR: null,
        netR: 0, maxDrawdownR: 0 },
      warnings: ['Not enough valid OHLC candles for the requested warm-up period.'],
    };
  }

  const signals: EvaluatableSignal[] = [];
  const seen = new Map<string, number>();
  // HTF analysis is identical across LTF bars until the next HTF candle closes.
  const htfAnalysisCache = new Map<string, EngineOutput>();
  // Exact full-history mode can reuse causally confirmed swings and structure.
  const incrementalLtfState = analysisWindow === 0 ? new IncrementalIctReplayState(3) : null;
  const incrementalHtfState = analysisWindow === 0 ? new IncrementalIctReplayState(3) : null;
  let processedHtfCandles = 0;
  let incrementalHtfContext = undefined as ReturnType<IncrementalIctReplayState['update']> | undefined;
  if (incrementalLtfState) {
    for (let i = 0; i < warmup; i += 1) incrementalLtfState.update(candles[i]);
  }
  for (let i = warmup; i < candles.length - 1 && signals.length < maxSignals; i += 1) {
    const windowStart = analysisWindow > 0 ? Math.max(0, i + 1 - analysisWindow) : 0;
    const prefix = incrementalLtfState ? candles : candles.slice(windowStart, i + 1);
    const incrementalContext = incrementalLtfState
      ? incrementalLtfState.update(candles[i])
      : undefined;
    // Keep the complete causal HTF prefix. Truncating this window on every
    // LTF bar defeated cache reuse and could discard older liquidity context.
    const htfWindowStart = 0;
    // Do not pass future HTF candles to the analyzer. Besides avoiding needless
    // filtering on every replay step, this makes the replay input strictly causal.
    const ltfCloseTime = candles[i].ts.getTime() + (
      timeframe === '1m' ? 60_000 : timeframe === '5m' ? 300_000 :
      timeframe === '15m' ? 900_000 : timeframe === '1h' ? 3_600_000 :
      timeframe === '4h' ? 14_400_000 : 86_400_000
    );
    const htfIntervalMs = timeframe === '1m' || timeframe === '5m' ? 15 * 60_000
      : timeframe === '15m' ? 60 * 60_000
      : timeframe === '1h' ? 4 * 60 * 60_000
      : timeframe === '4h' ? 24 * 60 * 60_000
      : 24 * 60 * 60_000;
    // HTF candle starts must be at or before (LTF close - HTF duration).
    const htfEnd = upperBoundTimestamp(htfCandles, ltfCloseTime - htfIntervalMs);
    const htfWindow = analysisWindow > 0
      ? htfCandles.slice(htfWindowStart, htfEnd)
      : htfCandles;
    if (incrementalHtfState) {
      while (processedHtfCandles < htfEnd) {
        incrementalHtfContext = incrementalHtfState.update(htfCandles[processedHtfCandles]);
        processedHtfCandles += 1;
      }
      if (incrementalHtfContext) {
        incrementalHtfContext.skipSetups = true;
        incrementalHtfContext.includeLiquidityOutput = true;
      }
    }
    const analysis = analyzeIctSmcWithHtfBias(
      symbol, timeframe, prefix, htfWindow, 3, [], candles[i].ts, false,
      htfAnalysisCache, incrementalContext, htfEnd, incrementalHtfContext,
    );
    for (const setup of analysis.setups ?? []) {
      const entry = round(setup.entry);
      const stop = round(setup.stop);
      const target = round(setup.targets[0] ?? NaN);
      if (!Number.isFinite(target)) continue;
      const risk = setup.direction === 'long' ? entry - stop : stop - entry;
      const reward = setup.direction === 'long' ? target - entry : entry - target;
      if (!(risk > 0) || !(reward > 0) || reward / risk < 2) continue;
      const key = [setup.direction, entry, stop, target].join(':');
      const previousSignalIndex = seen.get(key);
      if (previousSignalIndex !== undefined && i - previousSignalIndex < maxHoldingBars) continue;
      seen.set(key, i);
      signals.push({
        direction: setup.direction,
        signalIndex: i,
        entry, stop, target,
      });
    }
  }

  const outcomes = signals.map((signal) => ({
    signal, outcome: evaluateSignal(candles, signal, maxHoldingBars),
  }));
  const wins = outcomes.filter((item) => item.outcome === 'win').length;
  const losses = outcomes.filter((item) => item.outcome === 'loss').length;
  const unfilled = outcomes.filter((item) => item.outcome === 'unfilled').length;
  const expired = outcomes.filter((item) => item.outcome === 'expired').length;
  const rValues = outcomes.flatMap((item) => {
    if (item.outcome !== 'win' && item.outcome !== 'loss') return [];
    const risk = item.signal.direction === 'long'
      ? item.signal.entry - item.signal.stop
      : item.signal.stop - item.signal.entry;
    const reward = item.signal.direction === 'long'
      ? item.signal.target - item.signal.entry
      : item.signal.entry - item.signal.target;
    return [item.outcome === 'win' ? reward / risk : -1];
  });
  let equity = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  for (const value of rValues) {
    equity += value;
    peak = Math.max(peak, equity);
    maxDrawdownR = Math.max(maxDrawdownR, peak - equity);
  }

  warnings.push('This result scores analysis.setups (the primary trade card), not secondary entry-model candidates.');
  if (analysisWindow > 0 && candles.length > analysisWindow) warnings.push(`Approximate bounded-history replay: each signal uses the latest ${analysisWindow} LTF candles and recent HTF context; older swing/liquidity context may be omitted. Set analysisWindowCandles: 0 for legacy full-history behavior.`);
  warnings.push('Signals use only candles available at their close; future bars are used only for fill/outcome scoring.');
  warnings.push('Same-bar stop/target ambiguity is resolved as a loss; spread, fees and slippage are excluded.');
  if (timeframe === '15m' && htfCandles.length === 0)
    warnings.push('No 1h candles supplied: 15m target selection was evaluated without external 1h liquidity.');
  return {
    symbol, timeframe, candlesTested: candles.length - warmup,
    signalsRecorded: signals.length,
    signals: signals.map((signal) => ({
      timestamp: candles[signal.signalIndex].ts.toISOString(),
      direction: signal.direction,
      entry: signal.entry,
      stop: signal.stop,
      target: signal.target,
    })),
    stats: {
      model: 'primary_ict', trades: wins + losses, wins, losses, unfilled, expired,
      winRate: wins + losses ? round(wins / (wins + losses) * 100, 2) : null,
      averageR: rValues.length ? round(rValues.reduce((sum, value) => sum + value, 0) / rValues.length, 3) : null,
      netR: round(rValues.reduce((sum, value) => sum + value, 0), 3),
      maxDrawdownR: round(maxDrawdownR, 3),
    },
    warnings,
  };
}
