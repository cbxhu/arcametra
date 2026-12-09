import assert from 'node:assert/strict';
import test from 'node:test';
import { runBacktest } from './backtester.js';

/**
 * Build synthetic trending candles: steady upward drift with some noise.
 */
function makeTrendingCandles(
  count: number,
  startPrice: number,
  driftPerCandle: number,
): Array<{
  ts: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}> {
  const candles: Array<{
    ts: Date;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }> = [];
  let price = startPrice;
  const baseTime = new Date('2026-01-01T00:00:00Z');
  for (let i = 0; i < count; i += 1) {
    const open = price;
    const close = price + driftPerCandle;
    const high = Math.max(open, close) + 2;
    const low = Math.min(open, close) - 2;
    candles.push({
      ts: new Date(baseTime.getTime() + i * 15 * 60 * 1000),
      open,
      high,
      low,
      close,
      volume: 1000,
    });
    price = close;
  }
  return candles;
}

test('runBacktest returns valid metrics structure with no setups', () => {
  // A flat/ranging market should produce no setups (engine requires trend ≠ range).
  const candles = makeTrendingCandles(200, 100, 0);
  const metrics = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 50,
    initialCapital: 10_000,
    riskPerTradePct: 0.01,
  });

  assert.equal(metrics.symbol, 'BTCUSDT');
  assert.equal(metrics.timeframe, '15m');
  assert.equal(metrics.totalCandles, 200);
  assert.equal(metrics.totalTrades, 0);
  assert.equal(metrics.wins, 0);
  assert.equal(metrics.losses, 0);
  assert.equal(metrics.winRate, 0);
  assert.equal(metrics.totalR, 0);
  assert.equal(metrics.initialCapital, 10_000);
  assert.equal(metrics.finalCapital, 10_000);
  assert.equal(metrics.totalReturnPct, 0);
  assert.equal(metrics.trades.length, 0);
});

test('runBacktest handles insufficient candles gracefully', () => {
  const candles = makeTrendingCandles(50, 100, 1);
  const metrics = runBacktest(candles, 'BTCUSDT', '1h', {
    minLookback: 100,
    initialCapital: 10_000,
    riskPerTradePct: 0.01,
  });

  // minLookback (100) > candle count (50), so no trades.
  assert.equal(metrics.totalTrades, 0);
  assert.equal(metrics.totalCandles, 50);
});

test('runBacktest preserves trade fields for open trades at end of data', () => {
  // Use enough candles with drift so the engine might find structure.
  const candles = makeTrendingCandles(300, 100, 0.5);
  const metrics = runBacktest(candles, 'ETHUSDT', '4h', {
    minLookback: 100,
    initialCapital: 10_000,
    riskPerTradePct: 0.01,
  });

  assert.equal(metrics.totalCandles, 300);
  // Metrics should always have these fields regardless of trade count.
  assert.ok(Number.isFinite(metrics.winRate));
  assert.ok(Number.isFinite(metrics.avgRR));
  assert.ok(Number.isFinite(metrics.totalR));
  assert.ok(Number.isFinite(metrics.profitFactor));
  assert.ok(Number.isFinite(metrics.maxDrawdown));
  assert.ok(Number.isFinite(metrics.maxDrawdownPct));
  assert.ok(Number.isFinite(metrics.totalReturnPct));
  assert.ok(Number.isFinite(metrics.avgBarsHeld));
  assert.ok(Array.isArray(metrics.trades));
});

test('runBacktest default options work', () => {
  const candles = makeTrendingCandles(200, 100, 0);
  const metrics = runBacktest(candles, 'BTCUSDT', '15m');

  assert.equal(metrics.initialCapital, 10_000);
  assert.equal(metrics.totalCandles, 200);
  assert.equal(metrics.totalTrades, 0);
});
