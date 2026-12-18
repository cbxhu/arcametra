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
        openTime: '2026-12-17T12:15:00.000Z',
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
