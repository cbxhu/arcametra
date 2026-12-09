import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseBinanceKlines,
  parseCoinbaseCandles,
  aggregateCandles,
  type RawCandle,
} from './marketData.js';

function createRawCandle(
  ts: Date,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number
): RawCandle {
  return { ts, open, high, low, close, volume };
}

test('parseBinanceKlines converts klines to RawCandle array', () => {
  const klines = [
    ['1704067200000', '42000.00', '42100.00', '41900.00', '42050.00', '100.5'],
    ['1704068100000', '42050.00', '42200.00', '42000.00', '42150.00', '150.2'],
  ];

  const result = parseBinanceKlines(klines);

  assert.equal(result.length, 2);
  assert.equal(result[0].ts.getTime(), 1704067200000);
  assert.equal(result[0].open, 42000.0);
  assert.equal(result[0].high, 42100.0);
  assert.equal(result[0].low, 41900.0);
  assert.equal(result[0].close, 42050.0);
  assert.equal(result[0].volume, 100.5);
  assert.equal(result[1].close, 42150.0);
});

test('parseCoinbaseCandles converts descending [time, low, high, open, close, volume] rows ascending', () => {
  const result = parseCoinbaseCandles([
    [1704068100, 42000, 42200, 42050, 42150, 12.5],
    [1704067200, 41900, 42100, 42000, 42050, 10.25],
  ]);

  assert.equal(result.length, 2);
  assert.equal(result[0].ts.getTime(), 1704067200000);
  assert.equal(result[0].open, 42000);
  assert.equal(result[0].high, 42100);
  assert.equal(result[0].low, 41900);
  assert.equal(result[0].close, 42050);
  assert.equal(result[0].volume, 10.25);
  assert.equal(result[1].ts.getTime(), 1704068100000);
});

test('aggregateCandles 15m to 1h (4 candles per hour)', () => {
  const baseTime = new Date('2024-01-01T00:00:00Z');
  const candles15m: RawCandle[] = [
    createRawCandle(new Date(baseTime.getTime() + 0 * 15 * 60000), 100, 105, 99, 102, 10),
    createRawCandle(new Date(baseTime.getTime() + 1 * 15 * 60000), 102, 108, 101, 106, 15),
    createRawCandle(new Date(baseTime.getTime() + 2 * 15 * 60000), 106, 110, 104, 108, 20),
    createRawCandle(new Date(baseTime.getTime() + 3 * 15 * 60000), 108, 112, 107, 110, 25),
    // Second hour
    createRawCandle(new Date(baseTime.getTime() + 4 * 15 * 60000), 110, 115, 109, 113, 30),
    createRawCandle(new Date(baseTime.getTime() + 5 * 15 * 60000), 113, 118, 112, 116, 35),
    createRawCandle(new Date(baseTime.getTime() + 6 * 15 * 60000), 116, 120, 115, 118, 40),
    createRawCandle(new Date(baseTime.getTime() + 7 * 15 * 60000), 118, 122, 117, 120, 45),
  ];

  const result = aggregateCandles(candles15m, '1h');

  assert.equal(result.length, 2);
  // First hour
  assert.equal(result[0].open, 100);
  assert.equal(result[0].high, 112);
  assert.equal(result[0].low, 99);
  assert.equal(result[0].close, 110);
  assert.equal(result[0].volume, 70); // 10+15+20+25
  assert.equal(result[0].ts.getTime(), baseTime.getTime());
  // Second hour
  assert.equal(result[1].open, 110);
  assert.equal(result[1].high, 122);
  assert.equal(result[1].low, 109);
  assert.equal(result[1].close, 120);
  assert.equal(result[1].volume, 150); // 30+35+40+45
});

test('aggregateCandles 15m to 4h (16 candles per 4h)', () => {
  const baseTime = new Date('2024-01-01T00:00:00Z');
  const candles15m: RawCandle[] = [];

  // Create 32 candles (two 4-hour periods)
  for (let i = 0; i < 32; i++) {
    const ts = new Date(baseTime.getTime() + i * 15 * 60000);
    candles15m.push(createRawCandle(ts, 100 + i * 0.1, 101 + i * 0.1, 99 + i * 0.1, 100.5 + i * 0.1, 10));
  }

  const result = aggregateCandles(candles15m, '4h');

  assert.equal(result.length, 2);
  // First 4h (indices 0-15)
  assert.equal(result[0].open, 100);
  assert.equal(result[0].high, 102.5); // max of high[0..15] = 101 + 15*0.1
  assert.equal(result[0].low, 99);     // min of low[0..15] = 99
  assert.equal(result[0].close, 102);  // close of index 15 = 100.5 + 15*0.1
  // Second 4h (indices 16-31)
  assert.equal(result[1].open, 101.6); // open of index 16 = 100 + 16*0.1
  assert.equal(result[1].high, 104.1); // max of high[16..31] = 101 + 31*0.1
  assert.equal(result[1].low, 100.6);  // min of low[16..31] = 99 + 16*0.1
  assert.equal(result[1].close, 103.6); // close of index 31 = 100.5 + 31*0.1
});

test('aggregateCandles 15m to 1d (96 candles per day)', () => {
  const baseTime = new Date('2024-01-01T00:00:00Z');
  const candles15m: RawCandle[] = [];

  // Create 96 candles (one day)
  for (let i = 0; i < 96; i++) {
    const ts = new Date(baseTime.getTime() + i * 15 * 60000);
    candles15m.push(createRawCandle(ts, 100 + i * 0.01, 101 + i * 0.01, 99 + i * 0.01, 100.5 + i * 0.01, 10));
  }

  const result = aggregateCandles(candles15m, '1d');

  assert.equal(result.length, 1);
  assert.equal(result[0].open, 100);
  assert.equal(result[0].high, 101.95); // 101 + 95*0.01
  assert.equal(result[0].low, 99);
  assert.equal(result[0].close, 101.45); // 100.5 + 95*0.01
  assert.equal(result[0].volume, 960); // 96 * 10
});

test('aggregateCandles returns empty array for empty input', () => {
  const result = aggregateCandles([], '1h');
  assert.equal(result.length, 0);
});

test('aggregateCandles skips zero-range/invalid candles instead of emitting flat lines', () => {
  const baseTime = new Date('2024-01-01T00:00:00Z');
  const valid = createRawCandle(new Date(baseTime.getTime() + 0 * 15 * 60000), 100, 105, 99, 102, 10);
  // Zero-range / stale print: open === high === low === close. Must be skipped.
  const flat = createRawCandle(new Date(baseTime.getTime() + 1 * 15 * 60000), 0, 0, 0, 0, 0);
  const valid2 = createRawCandle(new Date(baseTime.getTime() + 2 * 15 * 60000), 102, 108, 101, 106, 15);

  const result = aggregateCandles([valid, flat, valid2], '1h');

  // Invalid candle must not create its own bucket or corrupt the real bucket.
  assert.equal(result.length, 1);
  assert.equal(result[0].open, 100);
  assert.equal(result[0].low, 99);
  assert.equal(result[0].close, 106);
});

test('aggregateCandles skips gaps and does not forward-fill missing buckets', () => {
  const baseTime = new Date('2024-01-01T00:00:00Z');
  // One candle at 00:00 and one at 01:00 with a 45-minute gap between them.
  const candles15m: RawCandle[] = [
    createRawCandle(new Date(baseTime.getTime() + 0 * 15 * 60000), 100, 105, 99, 102, 10),
    createRawCandle(new Date(baseTime.getTime() + 4 * 15 * 60000), 102, 108, 101, 106, 15),
  ];

  const result = aggregateCandles(candles15m, '1h');

  assert.equal(result.length, 2);
  // Each bucket keeps its own open; no carried-over / filled values.
  assert.equal(result[0].open, 100);
  assert.equal(result[0].close, 102);
  assert.equal(result[1].open, 102);
  assert.equal(result[1].close, 106);
});

test('aggregateCandles returns same array for 15m timeframe', () => {
  const baseTime = new Date('2024-01-01T00:00:00Z');
  const candles15m: RawCandle[] = [
    createRawCandle(baseTime, 100, 105, 99, 102, 10),
  ];

  const result = aggregateCandles(candles15m, '15m');
  assert.equal(result.length, 1);
  assert.equal(result[0].open, 100);
});

test('aggregateCandles handles partial final bucket (live candle)', () => {
  const baseTime = new Date('2024-01-01T00:00:00Z');
  const candles15m: RawCandle[] = [
    createRawCandle(new Date(baseTime.getTime() + 0 * 15 * 60000), 100, 105, 99, 102, 10),
    createRawCandle(new Date(baseTime.getTime() + 1 * 15 * 60000), 102, 108, 101, 106, 15),
    // Only 2 candles for this hour (partial)
  ];

  const result = aggregateCandles(candles15m, '1h');

  assert.equal(result.length, 1);
  assert.equal(result[0].open, 100);
  assert.equal(result[0].high, 108);
  assert.equal(result[0].low, 99);
  assert.equal(result[0].close, 106);
  assert.equal(result[0].volume, 25);
});

test('aggregateCandles with 5000 source candles yields enough history for 1d', () => {
  const baseTime = new Date('2024-01-01T00:00:00Z');
  // Simulate 5000 stored 15m candles (~52 days)
  const candles15m: RawCandle[] = [];
  for (let i = 0; i < 5000; i++) {
    const ts = new Date(baseTime.getTime() + i * 15 * 60000);
    candles15m.push(createRawCandle(ts, 100 + i * 0.01, 101 + i * 0.01, 99 + i * 0.01, 100.5 + i * 0.01, 10));
  }

  const result1h = aggregateCandles(candles15m, '1h');
  const result4h = aggregateCandles(candles15m, '4h');
  const result1d = aggregateCandles(candles15m, '1d');

  // 5000 / 4 = 1250 1h candles
  assert.ok(result1h.length >= 300, `expected >= 300 1h candles, got ${result1h.length}`);
  // 5000 / 16 = 312 4h candles
  assert.ok(result4h.length >= 300, `expected >= 300 4h candles, got ${result4h.length}`);
  // 5000 / 96 = 52 1d candles
  assert.ok(result1d.length >= 30, `expected >= 30 1d candles, got ${result1d.length}`);
});
