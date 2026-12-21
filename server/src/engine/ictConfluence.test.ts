import assert from 'node:assert/strict';
import test from 'node:test';
import { detectIctConfluence } from './ictConfluence.js';
import type { EngineCandle, EngineOutput } from './ictSmc.js';

function candle(index: number, open: number, high: number, low: number, close: number): EngineCandle {
  return { ts: new Date(Date.UTC(2026, 0, 1, 0, index)), open, high, low, close, volume: 100 };
}

function output(overrides: Partial<EngineOutput> = {}): EngineOutput {
  return {
    symbol: 'BTCUSD',
    timeframe: '1m',
    trend: 'bullish',
    levels: [],
    zones: [],
    liquidity: [],
    structure: [],
    setups: [],
    news: { state: 'none', eventTitle: null, eventTimeUtc: null, minutesUntil: null, blocked: false },
    ...overrides,
  };
}

const impulseCandles = [
  candle(0, 100, 103, 98, 101),
  candle(1, 101, 104, 99, 102),
  candle(2, 95, 100, 90, 96),
  candle(3, 96, 106, 94, 104),
  candle(4, 105, 110, 103, 108),
  candle(5, 108, 109, 104, 105),
  candle(6, 107, 109, 100, 108),
];

test('detects Fibonacci retracement from the latest confirmed swing leg', () => {
  const result = detectIctConfluence(impulseCandles, output());
  assert.ok(result.fibonacci);
  assert.equal(result.fibonacci.direction, 'long');
  assert.deepEqual(result.fibonacci.levels.map((level) => level.ratio), [0.382, 0.5, 0.618, 0.705, 0.786, 1]);
  assert.ok(result.fibonacci.oteZone.top > result.fibonacci.oteZone.bottom);
});

test('detects a hammer on the latest closed candle', () => {
  const result = detectIctConfluence(impulseCandles, output());
  assert.ok(result.candlestickPatterns.some((pattern) => pattern.pattern === 'hammer' && pattern.direction === 'long'));
});

test('confirms bullish FVG retracement only when the candle closes back above its midpoint', () => {
  const candles = [
    candle(0, 101, 104, 100, 103),
    candle(1, 103, 110, 102, 109),
    candle(2, 108, 112, 106, 111),
    candle(3, 107, 109, 104, 108),
  ];
  const result = detectIctConfluence(candles, output({
    zones: [{ type: 'fvg', top: 106, bottom: 104, direction: 'long', mitigated: false, startTs: candles[0].ts.toISOString() }],
  }));
  assert.equal(result.confirmations.find((item) => item.direction === 'long')?.fvg, true);
});

test('requires a sweep, a later displacement MSS, and a POI reaction for confirmed status', () => {
  const candles = [
    candle(0, 101, 104, 100, 103),
    candle(1, 103, 110, 102, 109),
    candle(2, 108, 112, 106, 111),
    candle(3, 103, 105, 98, 102), // sell-side sweep and reclaim
    candle(4, 102, 114, 101, 113), // later bullish displacement/MSS
    candle(5, 107, 114, 106, 110), // bullish close after retracing into the FVG
  ];
  const result = detectIctConfluence(candles, output({
    zones: [{ type: 'fvg', top: 110, bottom: 106, direction: 'long', mitigated: false, startTs: candles[4].ts.toISOString() }],
    liquidity: [{ price: 100, swept: true, side: 'low' }],
    structure: [{ type: 'CHoCH', direction: 'long', price: 110, ts: candles[4].ts.toISOString() }],
  }));
  const bullish = result.confirmations.find((item) => item.direction === 'long');
  assert.equal(bullish?.liquiditySweep, true);
  assert.equal(bullish?.structureShift, true);
  assert.equal(bullish?.displacement, true);
  assert.equal(bullish?.fvg, true);
  assert.equal(bullish?.status, 'confirmed');
});

test('does not confirm a setup from a candlestick pattern alone', () => {
  const result = detectIctConfluence(impulseCandles, output());
  const bullish = result.confirmations.find((item) => item.direction === 'long');
  assert.equal(bullish?.status, 'developing');
  assert.equal(bullish?.liquiditySweep, false);
});
