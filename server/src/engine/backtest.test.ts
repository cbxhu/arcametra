import assert from 'node:assert/strict';
import test from 'node:test';
import { comparePrimaryIctBacktestSignals, runHistoricalBacktest, runPrimaryIctBacktest, type PrimaryIctBacktestResult } from './backtest.js';
import type { EngineCandle } from './ictSmc.js';

test('walk-forward backtest reports insufficient history without fabricating trades', () => {
  const candles: EngineCandle[] = Array.from({ length: 20 }, (_, index) => ({
    ts: new Date(Date.UTC(2026, 0, 1, 0, index)),
    open: 100, high: 101, low: 99, close: 100, volume: 1,
  }));
  const result = runHistoricalBacktest('XAUUSD', '1m', candles);
  assert.equal(result.candlesTested, 0);
  assert.deepEqual(result.stats, []);
  assert.match(result.warnings[0], /Not enough valid OHLC candles/);
});

test('backtest exposes separate metrics for all ten models on sufficient data', () => {
  const candles: EngineCandle[] = Array.from({ length: 150 }, (_, index) => {
    const close = 100 + Math.sin(index / 3) * 2 + index * 0.01;
    return {
      ts: new Date(Date.UTC(2026, 0, 1, 0, index)),
      open: close - 0.2, high: close + 0.8, low: close - 0.8, close, volume: 100,
    };
  });
  const result = runHistoricalBacktest('XAUUSD', '5m', candles);
  assert.equal(result.candlesTested, 50);
  assert.equal(result.stats.length, 10);
  assert.equal(new Set(result.stats.map((item) => item.model)).size, 10);
  assert.ok(result.warnings.length >= 1);
});


test('primary ICT backtest reports insufficient history without fabricating setups', () => {
  const candles: EngineCandle[] = Array.from({ length: 40 }, (_, index) => ({
    ts: new Date(Date.UTC(2026, 0, 1, 0, index)),
    open: 100, high: 101, low: 99, close: 100, volume: 1,
  }));
  const result = runPrimaryIctBacktest('XAUUSD', '1m', candles);
  assert.equal(result.candlesTested, 0);
  assert.equal(result.signalsRecorded, 0);
  assert.equal(result.stats.trades, 0);
  assert.match(result.warnings[0], /Not enough valid OHLC candles/);
});

test('primary ICT backtest keeps primary trade-card statistics separate', () => {
  const candles: EngineCandle[] = Array.from({ length: 180 }, (_, index) => {
    const close = 100 + Math.sin(index / 3) * 2 + index * 0.01;
    return {
      ts: new Date(Date.UTC(2026, 0, 1, 0, index)),
      open: close - 0.2, high: close + 0.8, low: close - 0.8, close, volume: 100,
    };
  });
  const result = runPrimaryIctBacktest('XAUUSD', '1m', candles, [], {
    warmupCandles: 100, maxSignals: 100,
  });
  assert.equal(result.stats.model, 'primary_ict');
  assert.equal(result.candlesTested, 80);
  assert.ok(result.warnings.some((warning) => warning.includes('analysis.setups')));
});

test('primary ICT replay bounds analysis history and reports the approximation', () => {
  const candles: EngineCandle[] = Array.from({ length: 220 }, (_, index) => {
    const close = 100 + Math.sin(index / 3) * 2 + index * 0.01;
    return {
      ts: new Date(Date.UTC(2026, 0, 1, 0, index)),
      open: close - 0.2, high: close + 0.8, low: close - 0.8, close, volume: 100,
    };
  });
  const result = runPrimaryIctBacktest('XAUUSD', '1m', candles, [], {
    warmupCandles: 100, maxSignals: 100, analysisWindowCandles: 120,
  });
  assert.equal(result.candlesTested, 120);
  assert.ok(result.warnings.some((warning) => warning.includes('Approximate bounded-history replay')));
  assert.equal(result.signals.length, result.signalsRecorded);
  for (const signal of result.signals) {
    assert.ok(Number.isFinite(Date.parse(signal.timestamp)));
    assert.ok(signal.entry > 0 && signal.stop > 0 && signal.target > 0);
  }
});


test('primary ICT parity comparator matches same-candle signals within price tolerance', () => {
  const base = {
    symbol: 'XAUUSD', timeframe: '1m', candlesTested: 100,
    stats: { model: 'primary_ict' as const, trades: 0, wins: 0, losses: 0,
      unfilled: 0, expired: 0, winRate: null, averageR: null, netR: 0, maxDrawdownR: 0 },
    warnings: [],
  };
  const full: PrimaryIctBacktestResult = {
    ...base, signalsRecorded: 2, signals: [
      { timestamp: '2026-01-01T00:01:00.000Z', direction: 'long', entry: 100, stop: 98, target: 106 },
      { timestamp: '2026-01-01T00:02:00.000Z', direction: 'short', entry: 105, stop: 107, target: 99 },
    ],
  };
  const bounded: PrimaryIctBacktestResult = {
    ...base, signalsRecorded: 2, signals: [
      { timestamp: '2026-01-01T00:01:00.000Z', direction: 'long', entry: 100.005, stop: 98, target: 106 },
      { timestamp: '2026-01-01T00:03:00.000Z', direction: 'short', entry: 104, stop: 106, target: 100 },
    ],
  };
  const result = comparePrimaryIctBacktestSignals(full, bounded, 0.01);
  assert.equal(result.matchedSignals, 1);
  assert.equal(result.missingFromBounded, 1);
  assert.equal(result.extraInBounded, 1);
  assert.equal(result.matchRatePercent, 50);
});


test('stateful full-history primary replay matches untruncated reference replay', () => {
  const candles: EngineCandle[] = Array.from({ length: 260 }, (_, index) => {
    const close = 4320 + Math.sin(index / 4) * 11 + Math.sin(index / 17) * 19 + index * 0.035;
    return {
      ts: new Date(Date.UTC(2026, 0, 1) + index * 60_000),
      open: close - Math.sin(index) * 1.8,
      high: close + 1.2 + Math.abs(Math.sin(index / 2)) * 2.4,
      low: close - 1.2 - Math.abs(Math.cos(index / 3)) * 2.4,
      close,
      volume: 100 + index % 29,
    };
  });
  const htfCandles: EngineCandle[] = Array.from({ length: 20 }, (_, index) => {
    const close = 4320 + Math.sin(index / 2) * 15 + index * 0.4;
    return {
      ts: new Date(Date.UTC(2026, 0, 1) + index * 15 * 60_000),
      open: close - 1, high: close + 5, low: close - 5, close, volume: 1000,
    };
  });
  const common = { warmupCandles: 100, maxSignals: 1000, maxHoldingBars: 24 };
  const stateful = runPrimaryIctBacktest('XAUUSD', '1m', candles, htfCandles, {
    ...common, analysisWindowCandles: 0,
  });
  const reference = runPrimaryIctBacktest('XAUUSD', '1m', candles, htfCandles, {
    ...common, analysisWindowCandles: 1000,
  });
  assert.deepEqual(stateful.signals, reference.signals);
  assert.deepEqual(stateful.stats, reference.stats);
  assert.ok(!stateful.warnings.some((warning) => warning.includes('Approximate bounded-history replay')));
});
