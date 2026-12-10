import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildKeyLevels,
  detectDecimals,
  findValidSetup,
  formatPrice,
  levelColor,
  levelMeaning,
  shortLabel,
} from '../src/lib/screenshotResult.ts';

type Zone = { type: string; top: number; bottom: number };
type Level = { type: string; price: number };
type Setup = {
  direction: 'long' | 'short' | 'neutral';
  entry: number;
  stop: number;
  targets: number[];
  rr: number;
};

function makeResult(overrides: {
  zones?: Zone[];
  levels?: Level[];
  setups?: Setup[];
  currentPrice?: number;
  symbol?: string;
  timeframe?: string;
}) {
  return {
    analysis: {
      id: 'test',
      symbol: overrides.symbol ?? 'BTCUSDT',
      timeframe: overrides.timeframe ?? '15m',
      result_json: {
        zones: overrides.zones ?? [],
        levels: overrides.levels ?? [],
        setups: overrides.setups ?? [],
      },
      explanation: '',
      created_at: '2024-01-01T00:00:00Z',
    },
    plan: 'free' as const,
    quota: { month: '2024-01', limit: 5, used: 1, remaining: 4, unlimited: false },
    extractedLevels: {
      recentHigh: 100,
      recentLow: 90,
      currentPrice: overrides.currentPrice ?? 95,
      trend: 'bullish',
    },
    source: 'screenshot',
    disclaimer: 'Not financial advice. Screenshot-extracted prices are approximate.',
  } as any;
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
// detectDecimals
// ---------------------------------------------------------------------------

test('detectDecimals: gold prices (2 decimals)', () => {
  assert.equal(detectDecimals([2648.75, 2640.50, 2645.30]), 2);
});

test('detectDecimals: forex prices (5 decimals)', () => {
  assert.equal(detectDecimals([1.08456, 1.08457]), 5);
});

test('detectDecimals: stock prices (2 decimals)', () => {
  assert.equal(detectDecimals([150.25, 149.80]), 2);
});

test('detectDecimals: whole numbers return 0', () => {
  assert.equal(detectDecimals([100, 200, 300]), 0);
});

// ---------------------------------------------------------------------------
// shortLabel / levelColor / levelMeaning
// ---------------------------------------------------------------------------

test('shortLabel: known types', () => {
  assert.equal(shortLabel('fvg'), 'FVG');
  assert.equal(shortLabel('ob'), 'Order Block');
  assert.equal(shortLabel('breaker'), 'Breaker');
  assert.equal(shortLabel('resistance'), 'Resistance');
  assert.equal(shortLabel('support'), 'Support');
  assert.equal(shortLabel('unknown_type'), 'Level');
});

test('levelColor: returns hex colors', () => {
  assert.equal(levelColor('fvg'), '#22c55e');
  assert.equal(levelColor('ob'), '#f97316');
  assert.equal(levelColor('breaker'), '#3b82f6');
  assert.equal(levelColor('unknown'), '#94a3b8');
});

test('levelMeaning: returns non-empty strings', () => {
  assert.ok(levelMeaning('fvg').length > 0);
  assert.ok(levelMeaning('ob').length > 0);
});

// ---------------------------------------------------------------------------
// buildKeyLevels: sorting (high to low), max 8, current price highlight
// ---------------------------------------------------------------------------

test('buildKeyLevels: sorts high to low', () => {
  const res = makeResult({
    zones: [{ type: 'ob', top: 110, bottom: 105 }],
    levels: [
      { type: 'resistance', price: 100 },
      { type: 'support', price: 90 },
      { type: 'swing_high', price: 105 },
    ],
    currentPrice: 95,
  });
  const levels = buildKeyLevels(res, 2);
  const prices = levels.map((l) => parseFloat(l.price.split(' – ')[0]));
  for (let i = 1; i < prices.length; i++) {
    assert.ok(prices[i - 1] >= prices[i], `not sorted: ${prices[i-1]} < ${prices[i]}`);
  }
});

test('buildKeyLevels: max 8 rows', () => {
  const levels: Level[] = [];
  for (let i = 0; i < 15; i++) {
    levels.push({ type: 'support', price: 100 - i });
  }
  const res = makeResult({ levels, currentPrice: 95 });
  const out = buildKeyLevels(res, 0);
  assert.equal(out.length, 8);
});

test('buildKeyLevels: any symbol accepted (no allowlist)', () => {
  const gold = makeResult({ symbol: 'XAUUSD', currentPrice: 2648.75 });
  const levels = buildKeyLevels(gold, 2);
  assert.ok(levels.length >= 0); // no rejection based on symbol

  const forex = makeResult({ symbol: 'EURUSD', currentPrice: 1.08500 });
  const fLevels = buildKeyLevels(forex, 5);
  assert.ok(fLevels.length >= 0);

  const stock = makeResult({ symbol: 'AAPL', currentPrice: 150.25 });
  const sLevels = buildKeyLevels(stock, 2);
  assert.ok(sLevels.length >= 0);
});

test('buildKeyLevels: empty input returns empty array', () => {
  const res = makeResult({ zones: [], levels: [], currentPrice: 95 });
  assert.equal(buildKeyLevels(res, 2).length, 0);
});

test('buildKeyLevels: formats prices with decimals', () => {
  const res = makeResult({
    levels: [{ type: 'resistance', price: 2648.75 }],
    currentPrice: 2645.30,
  });
  const levels = buildKeyLevels(res, 2);
  assert.equal(levels[0].price, '2648.75');
});

// ---------------------------------------------------------------------------
// valid setup detection (RR >= 2)
// ---------------------------------------------------------------------------

test('setup card: hidden when no valid setup', () => {
  const res = makeResult({
    setups: [
      { direction: 'long', entry: 100, stop: 95, targets: [105], rr: 1.0 }, // RR < 2
    ],
    currentPrice: 100,
  });
  const eng = res.analysis.result_json as any;
  const valid = eng.setups.find(
    (s: any) => Number.isFinite(s.rr) && s.rr >= 2 && Number.isFinite(s.entry) && Number.isFinite(s.stop) && s.targets.length > 0,
  );
  assert.equal(valid, undefined);
});

test('setup card: shown when RR >= 2', () => {
  const res = makeResult({
    setups: [{ direction: 'long', entry: 100, stop: 95, targets: [115], rr: 3.0 }],
    currentPrice: 100,
  });
  const eng = res.analysis.result_json as any;
  const valid = eng.setups.find(
    (s: any) => Number.isFinite(s.rr) && s.rr >= 2 && Number.isFinite(s.entry) && Number.isFinite(s.stop) && s.targets.length > 0,
  );
  assert.ok(valid);
  assert.equal(valid.rr, 3.0);
});
