/**
 * ICT/SMC historical backtester.
 *
 * Runs the pure rule-based ICT/SMC engine (`analyzeIctSmc`) on sliding windows
 * of historical candle data. Each time the engine produces a setup at a
 * historical candle, a trade is simulated: entry at the setup's entry price,
 * stop at the setup's stop price, take-profit at the first target. Subsequent
 * candles are scanned for a TP hit (win) or SL hit (loss).
 *
 * One trade at a time: while a trade is open, new setups are ignored until the
 * current trade closes (TP or SL).
 *
 * All logic is pure (no Supabase, no network). The route layer handles data
 * fetching.
 */

import type { EngineCandle } from '../engine/ictSmc.js';
import type { NewsEventLike } from '../engine/news.js';
import { analyzeIctSmc } from '../engine/ictSmc.js';
import { analyzeIctSmcWithHtfBias } from '../engine/ictSmcEnhancements.js';

export interface BacktestTrade {
  entryIndex: number;
  entryTime: string;
  entryPrice: number;
  stopPrice: number;
  takeProfit: number;
  direction: 'long' | 'short';
  rr: number;
  targetSource?: { timeframe: string; classification: 'internal' | 'external'; source?: string };
  outcome: 'win' | 'loss' | 'open';
  exitIndex?: number;
  exitTime?: string;
  exitPrice?: number;
  rMultiple?: number; // profit/loss in R units (positive = win, negative = loss)
  barsHeld?: number;
}

const TIMEFRAME_MINUTES: Record<string, number> = {
  '1m': 1, '5m': 5, '15m': 15, '1h': 60, '4h': 240, '1d': 1440,
};

export function aggregateBacktestCandles(
  candles: EngineCandle[],
  sourceTimeframe: string,
  targetTimeframe: string,
): EngineCandle[] {
  const sourceMinutes = TIMEFRAME_MINUTES[sourceTimeframe];
  const targetMinutes = TIMEFRAME_MINUTES[targetTimeframe];
  if (!sourceMinutes || !targetMinutes || targetMinutes <= sourceMinutes || targetMinutes % sourceMinutes !== 0) return [];
  const sourceMs = sourceMinutes * 60_000;
  const targetMs = targetMinutes * 60_000;
  const expected = targetMinutes / sourceMinutes;
  const buckets = new Map<number, EngineCandle[]>();
  for (const candle of candles) {
    const key = Math.floor(candle.ts.getTime() / targetMs) * targetMs;
    const bucket = buckets.get(key) ?? [];
    bucket.push(candle);
    buckets.set(key, bucket);
  }
  return [...buckets.entries()].flatMap(([key, bucket]) => {
    bucket.sort((a, b) => a.ts.getTime() - b.ts.getTime());
    const dailySessionBucket = targetTimeframe === '1d';
    const complete = dailySessionBucket
      ? bucket.length >= 4 && bucket.every((item, index) =>
          index === 0 || item.ts.getTime() - bucket[index - 1].ts.getTime() <= sourceMs * 2)
      : bucket.length === expected && bucket.every((item, index) =>
          index === 0 || item.ts.getTime() - bucket[index - 1].ts.getTime() === sourceMs);
    if (!complete) return [];
    return [{
      ts: new Date(key),
      open: bucket[0].open,
      high: Math.max(...bucket.map((item) => item.high)),
      low: Math.min(...bucket.map((item) => item.low)),
      close: bucket[bucket.length - 1].close,
      volume: bucket.reduce((sum, item) => sum + item.volume, 0),
    }];
  }).sort((a, b) => a.ts.getTime() - b.ts.getTime());
}

export function latestClosedWindow(
  candles: EngineCandle[],
  timeframe: string,
  ltfCloseTime: number,
  limit = 500,
): EngineCandle[] {
  const intervalMs = (TIMEFRAME_MINUTES[timeframe] ?? 0) * 60_000;
  let low = 0;
  let high = candles.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (candles[middle].ts.getTime() + intervalMs <= ltfCloseTime) low = middle + 1;
    else high = middle;
  }
  return candles.slice(Math.max(0, low - limit), low);
}

export function buildBacktestHtfContext(candles: EngineCandle[], timeframe: string): {
  parentTimeframe?: string;
  parentCandles: EngineCandle[];
  additional: Array<{ timeframe: string; candles: EngineCandle[] }>;
} {
  const plans: Record<string, { parent?: string; additional?: string }> = {
    '1m': { parent: '15m', additional: '1h' },
    '5m': { parent: '15m', additional: '1h' },
    '15m': { parent: '1h', additional: '4h' },
    '1h': { parent: '4h' },
    '4h': { parent: '1d' },
  };
  const plan = plans[timeframe] ?? {};
  const parentCandles = plan.parent
    ? aggregateBacktestCandles(candles, timeframe, plan.parent)
    : [];
  const additional = plan.additional
    ? [{ timeframe: plan.additional, candles: aggregateBacktestCandles(candles, timeframe, plan.additional) }]
    : [];
  return { parentTimeframe: plan.parent, parentCandles, additional };
}

export interface BacktestMetrics {
  symbol: string;
  timeframe: string;
  totalCandles: number;
  totalTrades: number;
  closedTrades: number;
  openTrades: number;
  wins: number;
  losses: number;
  winRate: number; // 0-100
  avgRR: number;
  totalR: number; // sum of R multiples
  profitFactor: number; // gross profit / gross loss (Infinity if no losses)
  maxDrawdown: number; // in R (largest peak-to-trough drawdown of equity curve)
  maxDrawdownPct: number; // % of initial capital
  initialCapital: number;
  finalCapital: number;
  totalReturnPct: number;
  avgBarsHeld: number;
  trades: BacktestTrade[];
}

/**
 * Simulate a single trade from `entryIndex` onward using `candles`.
 * Returns the trade with outcome determined by TP/SL hits.
 */
function simulateTrade(
  candles: EngineCandle[],
  entryIndex: number,
  setup: {
    entry: number;
    stop: number;
    takeProfit: number;
    direction: 'long' | 'short';
    targetSource?: BacktestTrade['targetSource'];
  },
): BacktestTrade {
  const entryCandle = candles[entryIndex];
  const entryPrice = setup.entry;
  const stopPrice = setup.stop;
  const takeProfit = setup.takeProfit;
  const direction = setup.direction;

  const trade: BacktestTrade = {
    entryIndex,
    entryTime: entryCandle.ts.toISOString(),
    entryPrice,
    stopPrice,
    takeProfit,
    direction,
    targetSource: setup.targetSource,
    rr: Math.abs((takeProfit - entryPrice) / (entryPrice - stopPrice)),
    outcome: 'open',
  };

  // Scan subsequent candles for TP or SL hit.
  for (let i = entryIndex + 1; i < candles.length; i += 1) {
    const c = candles[i];
    let hit: 'tp' | 'sl' | null = null;

    if (direction === 'long') {
      if (c.low <= stopPrice) {
        hit = 'sl';
      } else if (c.high >= takeProfit) {
        hit = 'tp';
      }
    } else {
      // short: stop is above entry, TP is below entry
      if (c.high >= stopPrice) {
        hit = 'sl';
      } else if (c.low <= takeProfit) {
        hit = 'tp';
      }
    }

    if (hit === 'tp') {
      trade.outcome = 'win';
      trade.exitIndex = i;
      trade.exitTime = c.ts.toISOString();
      trade.exitPrice = takeProfit;
      const risk = Math.abs(entryPrice - stopPrice);
      trade.rMultiple = risk > 0 ? Math.abs((takeProfit - entryPrice) / risk) : 0;
      trade.barsHeld = i - entryIndex;
      return trade;
    }
    if (hit === 'sl') {
      trade.outcome = 'loss';
      trade.exitIndex = i;
      trade.exitTime = c.ts.toISOString();
      trade.exitPrice = stopPrice;
      trade.rMultiple = -1; // lost 1R
      trade.barsHeld = i - entryIndex;
      return trade;
    }
  }

  // Trade still open at end of data.
  trade.outcome = 'open';
  trade.rMultiple = undefined;
  trade.barsHeld = candles.length - 1 - entryIndex;
  return trade;
}

/**
 * Run a historical backtest of the ICT/SMC engine on `candles`.
 *
 * @param candles - Chronologically sorted engine candles (oldest first).
 * @param symbol - Symbol being backtested (for report labeling).
 * @param timeframe - Timeframe being backtested.
 * @param minLookback - Minimum number of candles before the first setup is
 *   considered (engine needs enough history for swings/zones/structure).
 * @param initialCapital - Starting capital for drawdown % calculation.
 * @param riskPerTradePct - Fraction of current equity risked per trade (0-1).
 *   Used only for equity curve / drawdown %; R-based metrics are unaffected.
 */
export function runBacktest(
  candles: EngineCandle[],
  symbol: string,
  timeframe: string,
  options?: {
    minLookback?: number;
    initialCapital?: number;
    riskPerTradePct?: number;
    useNewsLayer?: boolean; // when true, apply the NEWS layer to each engine run
    calendarEvents?: NewsEventLike[]; // calendar events (from in-memory snapshot or test data)
  },
): BacktestMetrics {
  const minLookback = options?.minLookback ?? 50;
  const initialCapital = options?.initialCapital ?? 10_000;
  const riskPerTradePct = options?.riskPerTradePct ?? 0.01;
  const useNewsLayer = options?.useNewsLayer ?? false;
  const calendarEvents = options?.calendarEvents ?? [];

  // Normalize archive input before deriving HTF bars; duplicate timestamps
  // must not inflate OHLC aggregation or create duplicate replay signals.
  const sortedCandles = [...candles].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  candles = sortedCandles.filter((candle, index) =>
    Number.isFinite(candle.ts.getTime()) &&
    Number.isFinite(candle.open) && Number.isFinite(candle.high) &&
    Number.isFinite(candle.low) && Number.isFinite(candle.close) &&
    candle.high >= Math.max(candle.open, candle.close, candle.low) &&
    candle.low <= Math.min(candle.open, candle.close, candle.high) &&
    (index === 0 || candle.ts.getTime() !== sortedCandles[index - 1].ts.getTime()),
  );

  const trades: BacktestTrade[] = [];
  const htfContext = buildBacktestHtfContext(candles, timeframe);
  let inTrade = false;
  let currentTrade: BacktestTrade | null = null;

  // Equity curve tracking (in R units, starting at 0).
  let equityR = 0;
  let peakEquityR = 0;
  let maxDrawdownR = 0;

  for (let i = minLookback; i < candles.length; i += 1) {
    // If a trade is open, check if it closes on this candle.
    if (inTrade && currentTrade) {
      // The trade's entryIndex is < i, so currentTrade was created at an
      // earlier index. We check whether candle i closes it.
      const c = candles[i];
      let hit: 'tp' | 'sl' | null = null;

      if (currentTrade.direction === 'long') {
        if (c.low <= currentTrade.stopPrice) hit = 'sl';
        else if (c.high >= currentTrade.takeProfit) hit = 'tp';
      } else {
        if (c.high >= currentTrade.stopPrice) hit = 'sl';
        else if (c.low <= currentTrade.takeProfit) hit = 'tp';
      }

      if (hit === 'tp') {
        currentTrade.outcome = 'win';
        currentTrade.exitIndex = i;
        currentTrade.exitTime = c.ts.toISOString();
        currentTrade.exitPrice = currentTrade.takeProfit;
        currentTrade.rMultiple = currentTrade.rr;
        currentTrade.barsHeld = i - currentTrade.entryIndex;
        equityR += currentTrade.rMultiple;
        inTrade = false;
        trades.push(currentTrade);
        currentTrade = null;
        peakEquityR = Math.max(peakEquityR, equityR);
        maxDrawdownR = Math.max(maxDrawdownR, peakEquityR - equityR);
        continue;
      }
      if (hit === 'sl') {
        currentTrade.outcome = 'loss';
        currentTrade.exitIndex = i;
        currentTrade.exitTime = c.ts.toISOString();
        currentTrade.exitPrice = currentTrade.stopPrice;
        currentTrade.rMultiple = -1;
        currentTrade.barsHeld = i - currentTrade.entryIndex;
        equityR += currentTrade.rMultiple;
        inTrade = false;
        trades.push(currentTrade);
        currentTrade = null;
        peakEquityR = Math.max(peakEquityR, equityR);
        maxDrawdownR = Math.max(maxDrawdownR, peakEquityR - equityR);
        continue;
      }
      // Trade still open; skip new setup detection this candle.
      continue;
    }

    // No open trade: run engine on candles[0..i] to check for a setup.
    // Keep a bounded rolling window: it preserves the engine's structural
    // lookback while avoiding quadratic replay cost on multi-year datasets.
    const window = candles.slice(Math.max(0, i - 499), i + 1);
    const now = candles[i].ts;
    const ltfCloseTime = now.getTime() + (TIMEFRAME_MINUTES[timeframe] ?? 1) * 60_000;
    const parentWindow = htfContext.parentTimeframe
      ? latestClosedWindow(htfContext.parentCandles, htfContext.parentTimeframe, ltfCloseTime)
      : [];
    const additionalWindows = htfContext.additional.map((context) => ({
      timeframe: context.timeframe,
      candles: latestClosedWindow(context.candles, context.timeframe, ltfCloseTime),
    }));
    const output = htfContext.parentTimeframe
      ? analyzeIctSmcWithHtfBias(
          symbol, timeframe, window, parentWindow, 3,
          useNewsLayer ? calendarEvents : [], now, false, additionalWindows,
        )
      : useNewsLayer && calendarEvents.length > 0
        ? analyzeIctSmc(symbol, timeframe, window, 3, calendarEvents, now)
        : analyzeIctSmc(symbol, timeframe, window);
    const setup = output.setups[0];
    if (!setup) continue;

    // Enter trade at this candle's close (next candle open in real trading,
    // but we use current close for simplicity — the setup's entry price is
    // already based on the last candle of the window).
    currentTrade = simulateTrade(candles, i, {
      entry: setup.entry,
      stop: setup.stop,
      takeProfit: setup.targets[0],
      direction: setup.direction,
      targetSource: setup.targetSource,
    });
    inTrade = true;

    // If simulateTrade returned an immediately closed trade (shouldn't happen
    // since we start scanning at i+1), handle it.
    if (currentTrade.outcome !== 'open') {
      equityR += currentTrade.rMultiple ?? 0;
      peakEquityR = Math.max(peakEquityR, equityR);
      maxDrawdownR = Math.max(maxDrawdownR, peakEquityR - equityR);
      trades.push(currentTrade);
      currentTrade = null;
      inTrade = false;
    }
  }

  // Close any still-open trade at the last candle price (unrealized).
  if (inTrade && currentTrade) {
    const last = candles[candles.length - 1];
    currentTrade.exitIndex = candles.length - 1;
    currentTrade.exitTime = last.ts.toISOString();
    currentTrade.exitPrice = last.close;
    // Unrealized R: distance from entry to last close, in units of risk.
    const risk = Math.abs(currentTrade.entryPrice - currentTrade.stopPrice);
    if (risk > 0) {
      const priceDiff =
        currentTrade.direction === 'long'
          ? last.close - currentTrade.entryPrice
          : currentTrade.entryPrice - last.close;
      currentTrade.rMultiple = priceDiff / risk;
    } else {
      currentTrade.rMultiple = 0;
    }
    currentTrade.barsHeld = currentTrade.exitIndex - currentTrade.entryIndex;
    trades.push(currentTrade);
  }

  // ---- Aggregate metrics ----
  const totalTrades = trades.length;
  const wins = trades.filter((t) => t.outcome === 'win').length;
  const losses = trades.filter((t) => t.outcome === 'loss').length;
  const openTrades = trades.filter((t) => t.outcome === 'open').length;
  const closedTrades = wins + losses;
  // Open positions are excluded from win-rate calculations until TP or SL is hit.
  const winRate = closedTrades > 0 ? (wins / closedTrades) * 100 : 0;

  const grossProfit = trades
    .filter((t) => t.outcome === 'win')
    .reduce((sum, t) => sum + (t.rMultiple ?? 0), 0);
  const grossLoss = trades
    .filter((t) => t.outcome === 'loss')
    .reduce((sum, t) => sum + Math.abs(t.rMultiple ?? 0), 0);
  const totalR = grossProfit - grossLoss;
  const avgRR =
    wins > 0
      ? trades
          .filter((t) => t.outcome === 'win')
          .reduce((sum, t) => sum + t.rr, 0) / wins
      : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

  const closedTradeList = trades.filter((t) => t.outcome !== 'open');
  const avgBarsHeld =
    closedTradeList.length > 0
      ? closedTradeList.reduce((sum, t) => sum + (t.barsHeld ?? 0), 0) / closedTradeList.length
      : 0;

  // Equity curve in capital terms (riskPerTradePct of current capital per trade).
  let capital = initialCapital;
  let peakCapital = initialCapital;
  let maxDrawdownCapital = 0;
  for (const t of trades.filter((trade) => trade.outcome !== 'open')) {
    const riskAmount = capital * riskPerTradePct;
    const pnl = (t.rMultiple ?? 0) * riskAmount;
    capital += pnl;
    peakCapital = Math.max(peakCapital, capital);
    const dd = peakCapital - capital;
    if (dd > maxDrawdownCapital) maxDrawdownCapital = dd;
  }

  const maxDrawdownPct = initialCapital > 0 ? (maxDrawdownCapital / initialCapital) * 100 : 0;
  const finalCapital = capital;
  const totalReturnPct = initialCapital > 0 ? ((finalCapital - initialCapital) / initialCapital) * 100 : 0;

  return {
    symbol,
    timeframe,
    totalCandles: candles.length,
    totalTrades,
    closedTrades,
    openTrades,
    wins,
    losses,
    winRate: Number(winRate.toFixed(2)),
    avgRR: Number(avgRR.toFixed(2)),
    totalR: Number(totalR.toFixed(2)),
    profitFactor: Number.isFinite(profitFactor) ? profitFactor : 0,
    maxDrawdown: Number(maxDrawdownR.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    initialCapital,
    finalCapital: Number(finalCapital.toFixed(2)),
    totalReturnPct: Number(totalReturnPct.toFixed(2)),
    avgBarsHeld: Number(avgBarsHeld.toFixed(1)),
    trades,
  };
}
