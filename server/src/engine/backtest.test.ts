import assert from 'node:assert/strict';
import test from 'node:test';
import { runHistoricalBacktest, runPrimaryIctBacktest } from './backtest.js';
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
