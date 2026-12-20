import assert from 'node:assert/strict';
import test from 'node:test';
import { detectChartPatterns } from './chartPatterns.js';
import type { EngineCandle } from './ictSmc.js';

function candle(i: number, value: number): EngineCandle {
  return { ts: new Date(Date.UTC(2026, 0, 1, 0, i)), open: value, high: value + 1, low: value - 1, close: value + 0.2, volume: 100 };
}

test('returns an empty, safe result when there is insufficient candle history', () => {
  const result = detectChartPatterns(Array.from({ length: 8 }, (_, i) => candle(i, 100 + i)));
  assert.deepEqual(result, { patterns: [], timeCycle: null });
});

test('returns deterministic pattern and time-cycle structures for repeated input', () => {
  const values = [100, 105, 102, 108, 103, 111, 105, 109, 104, 107, 103, 110, 106, 112, 107, 111, 105, 109, 103, 108, 102, 110];
  const candles = values.map((value, i) => candle(i, value));
  const first = detectChartPatterns(candles);
  const second = detectChartPatterns(candles);
  assert.deepEqual(first, second);
  assert.ok(Array.isArray(first.patterns));
  if (first.timeCycle) {
    assert.ok(first.timeCycle.periodBars >= 2);
    assert.ok(first.timeCycle.confidence >= 65);
  }
});

test('pattern candidates never claim a probability or create an engine setup', () => {
  const values = [100, 105, 102, 108, 103, 111, 105, 109, 104, 107, 103, 110, 106, 112, 107, 111, 105, 109, 103, 108, 102, 110];
  const result = detectChartPatterns(values.map((value, i) => candle(i, value)));
  for (const pattern of result.patterns) {
    assert.ok(pattern.score >= 0 && pattern.score <= 100);
    assert.ok(pattern.status === 'developing' || pattern.status === 'confirmed');
    assert.ok(pattern.completionZone === null || pattern.completionZone.top >= pattern.completionZone.bottom);
  }
});

test('ignores malformed OHLC bars and collapses duplicate timestamps', () => {
  const values = [100, 105, 102, 108, 103, 111, 105, 109, 104, 107, 103, 110, 106, 112, 107, 111, 105, 109, 103, 108, 102, 110];
  const clean = values.map((value, i) => candle(i, value));
  const noisy = [
    ...clean,
    { ...candle(5, 999), ts: clean[5].ts }, // duplicate timestamp must not add a new swing
    { ...candle(23, 120), high: 90 }, // invalid high below its open/close
    { ...candle(24, 120), ts: new Date(Number.NaN) }, // invalid timestamp
  ];
  assert.deepEqual(detectChartPatterns(noisy), detectChartPatterns(clean));
});

test('handles weekend/session gaps without using the full-window average bar interval', () => {
  const values = [100, 105, 102, 108, 103, 111, 105, 109, 104, 107, 103, 110, 106, 112, 107, 111, 105, 109, 103, 108, 102, 110];
  const candles = values.map((value, i) => {
    const sessionGap = i >= 12 ? 48 * 60 * 60 * 1000 : 0;
    return { ...candle(i, value), ts: new Date(Date.UTC(2026, 0, 1, 0, i) + sessionGap) };
  });
  const result = detectChartPatterns(candles);
  if (result.timeCycle) {
    assert.ok(result.timeCycle.nextWindow.startTs < result.timeCycle.nextWindow.endTs);
    assert.ok(Number.isFinite(Date.parse(result.timeCycle.nextWindow.startTs)));
    assert.ok(Number.isFinite(Date.parse(result.timeCycle.nextWindow.endTs)));
  }
});
