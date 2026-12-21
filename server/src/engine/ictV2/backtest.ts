import { normalizeIctV2Candles, scanIctV2 } from './engine.js';
import type { IctV2Candle } from './types.js';

export interface IctV2BacktestOptions {
  firstEvaluationIndex?: number;
  lastEvaluationIndex?: number;
  maxHoldingBars?: number;
}

export interface IctV2BacktestResult {
  symbol: string;
  timeframe: string;
  candles: number;
  evaluationCandles: number;
  eligibleSetups: number;
  filledTrades: number;
  wins: number;
  losses: number;
  unfilled: number;
  expired: number;
  winRate: number | null;
  averageR: number | null;
  expectancyR: number | null;
  profitFactor: number | null;
  maxDrawdownR: number;
  netR: number;
  warnings: string[];
}

export function runIctV2HistoricalBacktest(
  symbol: string,
  timeframe: string,
  candles: IctV2Candle[],
  options: IctV2BacktestOptions = {},
): IctV2BacktestResult {
  const normalized = normalizeIctV2Candles(candles);
  const orderedCandles = normalized.candles;
  const first = Math.max(0, options.firstEvaluationIndex ?? 0);
  const last = Math.min(orderedCandles.length - 1, options.lastEvaluationIndex ?? orderedCandles.length - 1);
  const maxHolding = Math.max(1, options.maxHoldingBars ?? 48);
  const scan = scanIctV2(symbol, timeframe, orderedCandles);
  const eligible = scan.setups.filter((setup) => setup.entryIndex >= first && setup.entryIndex <= last);
  let wins = 0;
  let losses = 0;
  let unfilled = 0;
  let expired = 0;
  const rValues: number[] = [];
  const usedUntil = new Map<string, number>();

  for (const setup of eligible) {
    const key = [setup.direction, setup.entry, setup.stop, setup.target].join(':');
    if ((usedUntil.get(key) ?? -Infinity) > setup.entryIndex) continue;
    usedUntil.set(key, setup.entryIndex + maxHolding);
    let outcome: 'win' | 'loss' | 'unfilled' | 'expired' = 'expired';
    let filled = false;
    const end = Math.min(last, setup.entryIndex + maxHolding);
    for (let i = setup.entryIndex + 1; i <= end; i += 1) {
      const candle = orderedCandles[i];
      if (!filled) {
        filled = true; // Entry is a completed close-trigger, not a retrospective limit touch.
      }
      const stopHit = setup.direction === 'long' ? candle.low <= setup.stop : candle.high >= setup.stop;
      const targetHit = setup.direction === 'long' ? candle.high >= setup.target : candle.low <= setup.target;
      if (stopHit && targetHit) { outcome = 'loss'; break; }
      if (stopHit) { outcome = 'loss'; break; }
      if (targetHit) { outcome = 'win'; break; }
      if (i === end) outcome = 'expired';
    }
    if (!filled) outcome = 'unfilled';
    if (outcome === 'win') {
      wins += 1;
      const risk = Math.abs(setup.entry - setup.stop);
      rValues.push(risk > 0 ? Math.abs(setup.target - setup.entry) / risk : 0);
    } else if (outcome === 'loss') {
      losses += 1;
      rValues.push(-1);
    } else if (outcome === 'unfilled') unfilled += 1;
    else expired += 1;
  }

  let equity = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  for (const value of rValues) {
    equity += value;
    peak = Math.max(peak, equity);
    maxDrawdownR = Math.max(maxDrawdownR, peak - equity);
  }
  const grossProfit = rValues.filter((value) => value > 0).reduce((sum, value) => sum + value, 0);
  const grossLoss = Math.abs(rValues.filter((value) => value < 0).reduce((sum, value) => sum + value, 0));
  const netR = rValues.reduce((sum, value) => sum + value, 0);
  const filledTrades = wins + losses;
  const warnings = [
    'Historical candles are OHLC; if stop and target are touched in one candle, the trade is conservatively counted as a loss.',
    'This first harness excludes spread, commissions, slippage, funding and partial fills.',
    'Results are diagnostic only; no thresholds were tuned on the final holdout segment.',
    ...normalized.warnings,
  ];
  if (orderedCandles.length < 500) warnings.push('The available sample is too short for strong statistical conclusions.');
  return {
    symbol,
    timeframe,
    candles: orderedCandles.length,
    evaluationCandles: Math.max(0, last - first + 1),
    eligibleSetups: eligible.length,
    filledTrades,
    wins,
    losses,
    unfilled,
    expired,
    winRate: filledTrades ? Number((wins / filledTrades * 100).toFixed(2)) : null,
    averageR: rValues.length ? Number((netR / rValues.length).toFixed(3)) : null,
    expectancyR: filledTrades ? Number((netR / filledTrades).toFixed(3)) : null,
    profitFactor: grossLoss ? Number((grossProfit / grossLoss).toFixed(3)) : grossProfit ? null : 0,
    maxDrawdownR: Number(maxDrawdownR.toFixed(3)),
    netR: Number(netR.toFixed(3)),
    warnings,
  };
}
