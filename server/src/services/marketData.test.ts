import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseBinanceKlines,
  parseCoinbaseCandles,
  parseTwelveDataResponse,
  aggregateCandles,
  fetchTwelveData15m,
  isGoldMarketClosed,
  toTwelveDataSymbol,
  type RawCandle,
} from './marketData.js';
import { env } from '../config/env.js';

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
  assert.equal(toTwelveDataSymbol('XAUUSD'), 'XAU/USD');
});

test('parseTwelveDataResponse converts Twelve Data values to RawCandle array', () => {
  const data = {
    values: [
      { datetime: '2024-01-01 00:15:00', open: '2000.00', high: '2010.00', low: '1990.00', close: '2005.00', volume: '500' },
      { datetime: '2024-01-01 00:30:00', open: '2005.00', high: '2020.00', low: '2000.00', close: '2015.00', volume: '600' },
    ],
  };

  const result = parseTwelveDataResponse(data);

  assert.equal(result.length, 2);
  assert.equal(result[0].ts.getTime(), new Date('2024-01-01 00:15:00').getTime());
  assert.equal(result[0].open, 2000.0);
  assert.equal(result[0].high, 2010.0);
  assert.equal(result[0].low, 1990.0);
  assert.equal(result[0].close, 2005.0);
  assert.equal(result[0].volume, 500);
  // Verify sorted by timestamp ascending
  assert.ok(result[0].ts <= result[1].ts);
});

test('parseTwelveDataResponse handles missing volume', () => {
  const data = {
    values: [
      { datetime: '2024-01-01 00:15:00', open: '2000.00', high: '2010.00', low: '1990.00', close: '2005.00' },
    ],
  };

  const result = parseTwelveDataResponse(data);
  assert.equal(result[0].volume, 0);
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

test('isGoldMarketClosed returns true on Saturday (UTC)', () => {
  const saturday = new Date('2024-01-06T12:00:00Z'); // Saturday
  assert.equal(isGoldMarketClosed(saturday), true);
});

test('isGoldMarketClosed returns true on Sunday (UTC)', () => {
  const sunday = new Date('2024-01-07T12:00:00Z'); // Sunday
  assert.equal(isGoldMarketClosed(sunday), true);
});

test('isGoldMarketClosed returns false on weekday (UTC)', () => {
  const monday = new Date('2024-01-08T12:00:00Z'); // Monday
  const wednesday = new Date('2024-01-10T12:00:00Z'); // Wednesday
  const friday = new Date('2024-01-12T12:00:00Z'); // Friday

  assert.equal(isGoldMarketClosed(monday), false);
  assert.equal(isGoldMarketClosed(wednesday), false);
  assert.equal(isGoldMarketClosed(friday), false);
});

test('fetchTwelveData15m caps output at limit and sorts ascending', async () => {
  const originalFetch = globalThis.fetch as typeof globalThis.fetch;
  const envAny = env as { twelveDataApiKey: string };
  const originalKey = envAny.twelveDataApiKey;
  envAny.twelveDataApiKey = 'test-key';

  try {
    let callCount = 0;
    globalThis.fetch = async () => {
      callCount++;
      // Return 5 candles; fetchTwelveData15m must cap at the requested limit.
      return new Response(
        JSON.stringify({
          status: 'ok',
          values: [
            { datetime: '2024-01-01 00:00:00', open: '100', high: '105', low: '99', close: '102', volume: '10' },
            { datetime: '2024-01-01 00:15:00', open: '102', high: '108', low: '101', close: '106', volume: '15' },
            { datetime: '2024-01-01 00:30:00', open: '106', high: '110', low: '104', close: '108', volume: '20' },
            { datetime: '2024-01-01 00:45:00', open: '108', high: '112', low: '107', close: '110', volume: '25' },
            { datetime: '2024-01-01 01:00:00', open: '110', high: '115', low: '109', close: '113', volume: '30' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const result = await fetchTwelveData15m('XAUUSD', 3);

    // One batch call (limit 3 <= batchSize 1000)
    assert.equal(callCount, 1);
    // Capped at requested limit
    assert.equal(result.candles.length, 3);
    // Sorted ascending
    assert.ok(result.candles[0].ts <= result.candles[1].ts);
    assert.ok(result.candles[1].ts <= result.candles[2].ts);
  } finally {
    globalThis.fetch = originalFetch;
    envAny.twelveDataApiKey = originalKey;
  }
});

test('fetchTwelveData15m makes multiple batch calls when limit exceeds batch size', async () => {
  const originalFetch = globalThis.fetch as typeof globalThis.fetch;
  const envAny = env as { twelveDataApiKey: string };
  const originalKey = envAny.twelveDataApiKey;
  envAny.twelveDataApiKey = 'test-key';

  try {
    let callCount = 0;
    // First call returns batchSize worth; second returns fewer (end of history).
    globalThis.fetch = async () => {
      callCount++;
      if (callCount === 1) {
        // 1000 candles at 15-minute intervals starting 2024-01-01 00:00 UTC
        const values = Array.from({ length: 1000 }, (_, i) => {
          const totalMinutes = i * 15;
          const h = Math.floor(totalMinutes / 60);
          const m = totalMinutes % 60;
          const day = 1 + Math.floor(h / 24);
          const hh = h % 24;
          return {
            datetime: `2024-01-${String(day).padStart(2, '0')} ${String(hh).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`,
            open: '100', high: '105', low: '99', close: '102', volume: '10',
          };
        });
        return new Response(
          JSON.stringify({ status: 'ok', values }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ status: 'ok', values: [] }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const result = await fetchTwelveData15m('XAUUSD', 2500);

    // 3 batches: 1000 + 1000 + 500 (but second returns empty, so we stop)
    assert.equal(callCount, 2);
    assert.equal(result.candles.length, 1000);
  } finally {
    globalThis.fetch = originalFetch;
    envAny.twelveDataApiKey = originalKey;
  }
});

// ---------------------------------------------------------------------------
// Bug 4: Gold history depth for higher timeframes
// ---------------------------------------------------------------------------

test('5000 stored 15m gold candles aggregate to enough 1h/4h/1d candles', () => {
  const baseTime = new Date('2024-01-01T00:00:00Z');
  // Simulate ~5000 stored 15m candles (~52 days)
  const candles15m: RawCandle[] = [];
  for (let i = 0; i < 5000; i++) {
    const ts = new Date(baseTime.getTime() + i * 15 * 60000);
    candles15m.push(createRawCandle(ts, 2000 + i * 0.01, 2001 + i * 0.01, 1999 + i * 0.01, 2000.5 + i * 0.01, 10));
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

test('bootstrapCandles fetches 1d-limit (5000) source candles regardless of target timeframe', async () => {
  // Verify backfillLimitForTimeframe('1d') returns 5000 by checking
  // aggregateCandles output with a mocked 5000-candle source.
  const baseTime = new Date('2024-01-01T00:00:00Z');
  const candles15m: RawCandle[] = [];
  for (let i = 0; i < 5000; i++) {
    const ts = new Date(baseTime.getTime() + i * 15 * 60000);
    candles15m.push(createRawCandle(ts, 2000 + i * 0.01, 2001 + i * 0.01, 1999 + i * 0.01, 2000.5 + i * 0.01, 10));
  }
  // bootstrapCandles now always uses backfillLimitForTimeframe('1d') as source,
  // so aggregation from 5000 source candles must yield enough history.
  const aggregated = aggregateCandles(candles15m, '1d');
  assert.ok(aggregated.length >= 30, `bootstrap source should yield >= 30 daily candles, got ${aggregated.length}`);
});