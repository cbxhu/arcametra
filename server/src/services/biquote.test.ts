import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchBiquoteOhlc } from './biquote.js';

test('market-closed OHLC response keeps the last completed candles analyzable', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    symbol: 'XAUUSD',
    interval: '15m',
    bars: [
      {
        openTime: '2026-12-17T12:00:00.000Z',
        open: 4300, high: 4305, low: 4298, close: 4303,
        volume: 120, tickVolume: 120, isOpen: false,
      },
      {
        openTime: '2026-12-17T12:15:00.000Z',
        open: 4303, high: 4307, low: 4301, close: 4306,
        volume: 95, tickVolume: 95, isOpen: false,
      },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;

  try {
    const result = await fetchBiquoteOhlc('XAUUSD', '15m', 300);
    assert.equal(result.delayed, false);
    assert.equal(result.error, undefined);
    assert.equal(result.candles.length, 2);
    assert.equal(result.candles[0].close, 4303);
    assert.equal(result.candles[1].close, 4306);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('forming candles are excluded while prior completed candles remain available', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    symbol: 'XAUUSD',
    interval: '15m',
    bars: [
      {
        openTime: '2026-12-17T12:00:00.000Z',
        open: 4300, high: 4305, low: 4298, close: 4303,
        volume: 120, tickVolume: 120, isOpen: false,
      },
      {
        openTime: new Date(Math.floor(Date.now() / 900_000) * 900_000).toISOString(),
        open: 4303, high: 4310, low: 4301, close: 4308,
        volume: 30, tickVolume: 30, isOpen: true,
      },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;

  try {
    const result = await fetchBiquoteOhlc('XAUUSD', '15m', 300);
    assert.equal(result.candles.length, 1);
    assert.equal(result.candles[0].close, 4303);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('1m candles with string isOpen flags retain completed bars', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    symbol: 'XAUUSD',
    interval: '1m',
    bars: [
      {
        openTime: new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000).toISOString(),
        open: 4300, high: 4302, low: 4299, close: 4301,
        volume: 0, tickVolume: 12, isOpen: 'false',
      },
      {
        openTime: new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString(),
        open: 4301, high: 4304, low: 4300, close: 4303,
        volume: 0, tickVolume: 8, isOpen: 'true',
      },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;

  try {
    const result = await fetchBiquoteOhlc('XAUUSD', '1m', 500);
    assert.equal(result.candles.length, 1);
    assert.equal(result.candles[0].close, 4301);
    assert.equal(result.candles[0].volume, 12);
    assert.equal(result.error, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('1m candles without isOpen use UTC interval boundaries', async () => {
  const originalFetch = globalThis.fetch;
  const now = Date.now();
  const currentMinute = Math.floor(now / 60_000) * 60_000;
  const closedOpenTime = new Date(currentMinute - 60_000).toISOString();
  const openOpenTime = new Date(currentMinute).toISOString();
  globalThis.fetch = (async () => new Response(JSON.stringify({
    symbol: 'XAUUSD',
    interval: '1m',
    bars: [
      { openTime: openOpenTime, open: 4301, high: 4304, low: 4300, close: 4303, volume: 0, tickVolume: 8 },
      { openTime: closedOpenTime, open: 4300, high: 4302, low: 4299, close: 4301, volume: 0, tickVolume: 12 },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;

  try {
    const result = await fetchBiquoteOhlc('XAUUSD', '1m', 500);
    assert.equal(result.candles.length, 1);
    assert.equal(result.candles[0].ts.toISOString(), closedOpenTime);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('empty 1m provider response returns a diagnostic instead of a silent empty series', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    symbol: 'XAUUSD', interval: '1m', bars: [],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;

  try {
    const result = await fetchBiquoteOhlc('XAUUSD', '1m', 500);
    assert.equal(result.candles.length, 0);
    assert.match(result.error ?? '', /returned no 1m bars/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('stale isOpen=true flags do not discard candles after their timeframe boundary', async () => {
  const originalFetch = globalThis.fetch;
  const intervals: Record<string, number> = {
    '1m': 60_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000,
  };

  try {
    for (const [timeframe, duration] of Object.entries(intervals)) {
      const openTime = new Date(Date.now() - duration * 3).toISOString();
      globalThis.fetch = (async () => new Response(JSON.stringify({
        symbol: 'XAUUSD',
        interval: timeframe,
        bars: [{
          openTime, open: 4300, high: 4305, low: 4298, close: 4303,
          volume: 10, tickVolume: 10, isOpen: true,
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;

      const result = await fetchBiquoteOhlc('XAUUSD', timeframe, 500);
      assert.equal(result.candles.length, 1, `${timeframe} stale open flag should be closed by its time boundary`);
      assert.equal(result.candles[0].ts.toISOString(), openTime);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
