import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePriceJson } from './screenshotAnalysis.js';

// Mock the LLM response for validation tests
function createMockLlmResponse(overrides: Record<string, unknown> = {}) {
  return {
    text: JSON.stringify({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      lastPrice: 50914.00,
      axisMin: 46500.00,
      axisMax: 50914.00,
      swingHighs: [{ price: 50800, confidence: 'high' }],
      swingLows: [{ price: 46600, confidence: 'high' }],
      trend: 'bullish',
      ...overrides,
    }),
    parsed: {
      symbol: 'BTCUSDT',
      timeframe: '15m',
      lastPrice: 50914.00,
      axisMin: 46500.00,
      axisMax: 50914.00,
      swingHighs: [{ price: 50800, confidence: 'high' }],
      swingLows: [{ price: 46600, confidence: 'high' }],
      trend: 'bullish',
      ...overrides,
    },
    model: 'test-model',
  };
}

test('parsePriceJson extracts valid JSON from text', () => {
  const result = parsePriceJson('{"symbol":"BTCUSDT","lastPrice":50914}');
  assert.deepEqual(result, { symbol: 'BTCUSDT', lastPrice: 50914 });
});

test('parsePriceJson returns null for invalid JSON', () => {
  assert.equal(parsePriceJson('no json here'), null);
  assert.equal(parsePriceJson('{broken'), null);
});

// --- Validation tests ---

test('parsePriceJson handles only levels (no zones)', () => {
  const result = parsePriceJson('Support at 2600.50 Resistance at 2650.75');
  assert.equal(result, null);
});

test('parsePriceJson handles bad numbers gracefully', () => {
  const result = parsePriceJson('{"symbol":"BTCUSDT","lastPrice":0.0001}');
  // The function just parses JSON, validation happens elsewhere
  assert.ok(result !== null);
});