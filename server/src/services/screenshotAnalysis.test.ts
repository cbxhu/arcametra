import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractPricesFromText,
  generateSyntheticCandles,
  parsePriceJson,
} from './screenshotAnalysis.js';

test('parsePriceJson extracts valid JSON from text', () => {
  const result = parsePriceJson('{"symbol":"XAUUSD","recentHigh":2650.5}');
  assert.deepEqual(result, { symbol: 'XAUUSD', recentHigh: 2650.5 });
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
