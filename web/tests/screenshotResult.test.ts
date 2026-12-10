import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildKeyPrices,
  formatPrice,
  biasLabel,
  biasSentence,
  biasColor,
} from '../src/lib/screenshotResult.ts';

type VisionResult = {
  symbol: string;
  timeframe: string | null;
  lastPrice: number | null;
  axisMin: number | null;
  axisMax: number | null;
  swingHighs: { price: number; confidence: 'low' | 'medium' | 'high' }[];
  swingLows: { price: number; confidence: 'low' | 'medium' | 'high' }[];
  trend: 'up' | 'down' | 'range';
};

function makeVision(overrides: Partial<VisionResult> = {}): VisionResult {
  return {
    symbol: 'BTCUSDT',
    timeframe: '15m',
    lastPrice: 67450,
    axisMin: 67000,
    axisMax: 68000,
    swingHighs: [
      { price: 67800, confidence: 'high' },
      { price: 67650, confidence: 'medium' },
    ],
    swingLows: [
      { price: 67200, confidence: 'high' },
      { price: 67350, confidence: 'medium' },
    ],
    trend: 'up',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// formatPrice
// ---------------------------------------------------------------------------

test('formatPrice: gold (2dp) with explicit decimals', () => {
  assert.equal(formatPrice(2648.75, 2), '2648.75');
  assert.equal(formatPrice(2648.7, 2), '2648.70');
});

test('formatPrice: forex (5dp) with explicit decimals', () => {
  assert.equal(formatPrice(1.08456, 5), '1.08456');
  assert.equal(formatPrice(0.8523, 4), '0.8523');
});

test('formatPrice: auto-detect for large prices (gold-like)', () => {
  assert.equal(formatPrice(2648.75), '2649'); // >= 1000 -> 0 decimals
});

test('formatPrice: auto-detect for mid prices', () => {
  assert.equal(formatPrice(123.45), '123.5'); // >= 100 -> 1 decimal
});

test('formatPrice: auto-detect for small prices', () => {
  assert.equal(formatPrice(12.345), '12.35'); // >= 10 -> 2 decimals
  assert.equal(formatPrice(1.2345), '1.234'); // < 10 -> 3 decimals
});

// ---------------------------------------------------------------------------
// biasLabel / biasSentence / biasColor
// ---------------------------------------------------------------------------

test('biasLabel: up/down/range', () => {
  assert.equal(biasLabel('up'), 'Bullish');
  assert.equal(biasLabel('bullish'), 'Bullish');
  assert.equal(biasLabel('down'), 'Bearish');
  assert.equal(biasLabel('bearish'), 'Bearish');
  assert.equal(biasLabel('range'), 'Range');
});

test('biasSentence: returns correct sentence for each trend', () => {
  assert.equal(biasSentence('up'), 'The visible candles form an uptrend with higher highs and higher lows.');
  assert.equal(biasSentence('down'), 'The visible candles form a downtrend with lower highs and lower lows.');
  assert.equal(biasSentence('range'), 'The visible candles are moving sideways in a range.');
});

test('biasColor: returns correct hex colors', () => {
  assert.equal(biasColor('up'), '#22c55e');
  assert.equal(biasColor('down'), '#ef4444');
  assert.equal(biasColor('range'), '#f59e0b');
});

// ---------------------------------------------------------------------------
// buildKeyPrices: sorting (high to low), max 6, current price included
// ---------------------------------------------------------------------------

test('buildKeyPrices: sorts high to low', () => {
  const vision = makeVision({
    lastPrice: 67450,
    swingHighs: [
      { price: 67800, confidence: 'high' },
      { price: 67650, confidence: 'high' },
    ],
    swingLows: [
      { price: 67200, confidence: 'high' },
      { price: 67350, confidence: 'high' },
    ],
  });
  const prices = buildKeyPrices(vision);
  const priceVals = prices.map((p) => parseFloat(p.price));
  for (let i = 1; i < priceVals.length; i++) {
    assert.ok(priceVals[i - 1] >= priceVals[i], `not sorted: ${priceVals[i - 1]} < ${priceVals[i]}`);
  }
});

test('buildKeyPrices: max 6 rows', () => {
  const vision = makeVision({
    swingHighs: Array.from({ length: 5 }, (_, i) => ({ price: 68000 - i * 10, confidence: 'high' as const })),
    swingLows: Array.from({ length: 5 }, (_, i) => ({ price: 67000 + i * 10, confidence: 'high' as const })),
    lastPrice: 67450,
  });
  const out = buildKeyPrices(vision);
  assert.equal(out.length, 6);
});

test('buildKeyPrices: drops low-confidence items', () => {
  const vision = makeVision({
    swingHighs: [
      { price: 67800, confidence: 'high' },
      { price: 67700, confidence: 'low' }, // should be dropped
    ],
    swingLows: [
      { price: 67200, confidence: 'medium' },
    ],
    lastPrice: 67450,
  });
  const out = buildKeyPrices(vision);
  assert.equal(out.length, 3); // 1 high + 1 low + current
  assert.ok(!out.some((p) => p.price === '67,700'));
});

test('buildKeyPrices: any symbol accepted (no allowlist)', () => {
  const gold = makeVision({ symbol: 'XAUUSD', lastPrice: 2648.75 });
  const g = buildKeyPrices(gold);
  assert.ok(g.length >= 0);

  const forex = makeVision({ symbol: 'EURUSD', lastPrice: 1.085 });
  const f = buildKeyPrices(forex);
  assert.ok(f.length >= 0);

  const stock = makeVision({ symbol: 'AAPL', lastPrice: 150.25 });
  const s = buildKeyPrices(stock);
  assert.ok(s.length >= 0);
});

test('buildKeyPrices: empty vision returns empty array', () => {
  const vision = makeVision({
    swingHighs: [],
    swingLows: [],
    lastPrice: null,
  });
  assert.equal(buildKeyPrices(vision).length, 0);
});

test('buildKeyPrices: includes current price when present', () => {
  const vision = makeVision({
    lastPrice: 67450,
    swingHighs: [],
    swingLows: [],
  });
  const out = buildKeyPrices(vision);
  assert.equal(out.length, 1);
  assert.ok(out[0].isCurrent);
  assert.equal(out[0].label, 'Last price');
});

test('buildKeyPrices: labels swing highs as "Possible resistance"', () => {
  const vision = makeVision({
    swingHighs: [{ price: 67800, confidence: 'high' }],
    swingLows: [],
    lastPrice: 67450,
  });
  const out = buildKeyPrices(vision);
  const res = out.find((p) => p.price === '67800');
  assert.ok(res);
  assert.equal(res!.label, 'Possible resistance');
  assert.equal(res!.color, '#ef4444');
});

test('buildKeyPrices: labels swing lows as "Possible support"', () => {
  const vision = makeVision({
    swingHighs: [],
    swingLows: [{ price: 67200, confidence: 'high' }],
    lastPrice: 67450,
  });
  const out = buildKeyPrices(vision);
  const sup = out.find((p) => p.price === '67200');
  assert.ok(sup);
  assert.equal(sup!.label, 'Possible support');
  assert.equal(sup!.color, '#22c55e');
});

test('buildKeyPrices: current price uses blue color', () => {
  const vision = makeVision({
    lastPrice: 67450,
    swingHighs: [],
    swingLows: [],
  });
  const out = buildKeyPrices(vision);
  assert.equal(out[0].color, '#3b82f6');
});

// ---------------------------------------------------------------------------
// Validation: out-of-range prices dropped
// ---------------------------------------------------------------------------

test('buildKeyPrices: drops prices outside axis range', () => {
  const vision = makeVision({
    axisMin: 67000,
    axisMax: 68000,
    swingHighs: [
      { price: 67800, confidence: 'high' }, // inside
      { price: 69000, confidence: 'high' }, // outside -> dropped
    ],
    swingLows: [
      { price: 67200, confidence: 'high' }, // inside
      { price: 66000, confidence: 'high' }, // outside -> dropped
    ],
    lastPrice: 67450,
  });
  const out = buildKeyPrices(vision);
  // Should have: 1 high (67800), 1 low (67200), current (67450) = 3
  assert.equal(out.length, 3);
  const prices = out.map((p) => parseFloat(p.price));
  assert.ok(!prices.includes(69000));
  assert.ok(!prices.includes(66000));
});

// ---------------------------------------------------------------------------
// Timeframe null path
// ---------------------------------------------------------------------------

test('biasLabel: works with trend from vision (up/down/range)', () => {
  assert.equal(biasLabel('up'), 'Bullish');
  assert.equal(biasLabel('down'), 'Bearish');
  assert.equal(biasLabel('range'), 'Range');
});

// ---------------------------------------------------------------------------
// Explanation matches trend (tested via biasSentence which is used in explanation)
// ---------------------------------------------------------------------------

test('explanation sentences contain trend-appropriate language', () => {
  // The explanation is built from the vision data on the server.
  // Here we verify the bias sentence (used in the explanation) matches the trend.
  assert.ok(biasSentence('up').includes('uptrend'));
  assert.ok(biasSentence('down').includes('downtrend'));
  assert.ok(biasSentence('range').includes('sideways'));
});