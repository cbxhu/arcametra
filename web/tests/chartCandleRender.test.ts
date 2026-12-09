import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCandles } from '../src/lib/chartUtils.ts';

describe('normalizeCandles — chart candle rendering regression', () => {
  test('sorts candles by time ascending', () => {
    const candles = [
      { ts: '2026-01-03T00:00:00Z', open: 3, high: 3, low: 3, close: 3, volume: 1 },
      { ts: '2026-01-01T00:00:00Z', open: 1, high: 1, low: 1, close: 1, volume: 1 },
      { ts: '2026-01-02T00:00:00Z', open: 2, high: 2, low: 2, close: 2, volume: 1 },
    ];
    const out = normalizeCandles(candles);
    assert.equal(out.length, 3);
    assert.equal(out[0].ts, '2026-01-01T00:00:00Z');
    assert.equal(out[1].ts, '2026-01-02T00:00:00Z');
    assert.equal(out[2].ts, '2026-01-03T00:00:00Z');
  });

  test('de-duplicates candles by timestamp', () => {
    const candles = [
      { ts: '2026-01-01T00:00:00Z', open: 1, high: 1, low: 1, close: 1, volume: 1 },
      { ts: '2026-01-01T00:00:00Z', open: 2, high: 2, low: 2, close: 2, volume: 1 },
    ];
    const out = normalizeCandles(candles);
    assert.equal(out.length, 1);
  });

  test('validates OHLC — high >= max(open, close), low <= min(open, close)', () => {
    const candles = [
      { ts: '2026-01-01T00:00:00Z', open: 100, high: 90, low: 110, close: 95, volume: 1 },
    ];
    const out = normalizeCandles(candles);
    assert.equal(out.length, 1);
    assert.ok(out[0].high >= Math.max(out[0].open, out[0].close));
    assert.ok(out[0].low <= Math.min(out[0].open, out[0].close));
    assert.ok(out[0].high >= out[0].low);
  });

  test('drops candles with non-finite OHLC', () => {
    const candles = [
      { ts: '2026-01-01T00:00:00Z', open: NaN, high: 1, low: 1, close: 1, volume: 1 },
      { ts: '2026-01-02T00:00:00Z', open: 1, high: 1, low: 1, close: 1, volume: 1 },
    ];
    const out = normalizeCandles(candles);
    assert.equal(out.length, 1);
    assert.equal(out[0].ts, '2026-01-02T00:00:00Z');
  });

  test('returns empty array for empty input', () => {
    const out = normalizeCandles([]);
    assert.equal(out.length, 0);
  });
});
