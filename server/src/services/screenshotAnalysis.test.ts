import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractPricesFromText,
  generateSyntheticCandles,
  parsePriceJson,
} from './screenshotAnalysis.js';

// Mock the LLM response for validation tests
function createMockLlmResponse(overrides: Record<string, unknown> = {}) {
  return {
    text: JSON.stringify({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      recentHigh: 50914.00,
      recentLow: 46500.00,
      currentPrice: 50914.00,
      trend: 'bullish',
      ...overrides,
    }),
    parsed: {
      symbol: 'BTCUSDT',
      timeframe: '15m',
      recentHigh: 50914.00,
      recentLow: 46500.00,
      currentPrice: 50914.00,
      trend: 'bullish',
      ...overrides,
    },
    model: 'test-model',
  };
}

test('parsePriceJson extracts valid JSON from text', () => {
  const result = parsePriceJson('{"symbol":"BTCUSDT","recentHigh":50914}');
  assert.deepEqual(result, { symbol: 'BTCUSDT', recentHigh: 50914 });
});

test('parsePriceJson returns null for invalid JSON', () => {
  assert.equal(parsePriceJson('no json here'), null);
  assert.equal(parsePriceJson('{broken'), null);
});

test('extractPricesFromText finds high and low prices', () => {
  const result = extractPricesFromText('The high is 2650.50 and the low is 2600.25');
  assert.equal(result.high, 2650.5);
  assert.equal(result.low, 2600.25);
});

test('extractPricesFromText returns nulls when no prices found', () => {
  const result = extractPricesFromText('no prices here at all');
  assert.equal(result.high, null);
  assert.equal(result.low, null);
  assert.equal(result.current, null);
});

test('generateSyntheticCandles returns correct count', () => {
  const candles = generateSyntheticCandles(
    { high: 2650, low: 2600, current: 2640 },
    50,
  );
  assert.equal(candles.length, 50);
});

test('generateSyntheticCandles with no price data returns neutral candles', () => {
  const candles = generateSyntheticCandles({ high: null, low: null, current: null }, 20);
  assert.equal(candles.length, 20);
  for (const c of candles) {
    assert.ok(Number.isFinite(c.open));
    assert.ok(Number.isFinite(c.high));
    assert.ok(Number.isFinite(c.low));
    assert.ok(Number.isFinite(c.close));
    assert.ok(c.high >= c.low);
  }
});

test('generateSyntheticCandles candles are valid OHLC', () => {
  const candles = generateSyntheticCandles(
    { high: 2650, low: 2600, current: 2640 },
    30,
  );
  for (const c of candles) {
    assert.ok(c.high >= c.open && c.high >= c.close, `high ${c.high} should be >= open/close`);
    assert.ok(c.low <= c.open && c.low <= c.close, `low ${c.low} should be <= open/close`);
    assert.ok(c.volume > 0);
  }
});

test('generateSyntheticCandles timestamps are sequential', () => {
  const candles = generateSyntheticCandles(
    { high: 2650, low: 2600, current: 2640 },
    10,
  );
  for (let i = 1; i < candles.length; i += 1) {
    assert.ok(candles[i].ts.getTime() > candles[i - 1].ts.getTime());
  }
});

// --- Validation tests ---

test('extractPricesFromText handles only levels (no zones)', () => {
  const result = extractPricesFromText('Support at 2600.50 Resistance at 2650.75');
  assert.equal(result.high, 2650.75);
  assert.equal(result.low, 2600.5);
  // current is the last price found
  assert.equal(result.current, 2650.75);
});

test('extractPricesFromText handles bad numbers gracefully', () => {
  // Numbers outside sane range should be filtered out
  const result = extractPricesFromText('Price is 0.0001 and 9999999 and 2650.50');
  // 0.0001 < 1, 9999999 > 1_000_000, so only 2650.50 should remain
  assert.equal(result.high, 2650.5);
  assert.equal(result.low, 2650.5);
  assert.equal(result.current, 2650.5);
});

test('extractPricesFromText returns nulls for empty extraction', () => {
  const result = extractPricesFromText('No prices here whatsoever');
  assert.equal(result.high, null);
  assert.equal(result.low, null);
  assert.equal(result.current, null);
});

test('generateSyntheticCandles handles single-level case (high === low)', () => {
  // When high and low are the same, candles should still be valid
  const candles = generateSyntheticCandles(
    { high: 2650, low: 2650, current: 2650 },
    20,
  );
  assert.equal(candles.length, 20);
  for (const c of candles) {
    assert.ok(Number.isFinite(c.open));
    assert.ok(Number.isFinite(c.high));
    assert.ok(Number.isFinite(c.low));
    assert.ok(Number.isFinite(c.close));
    assert.ok(c.high >= c.low);
  }
});
