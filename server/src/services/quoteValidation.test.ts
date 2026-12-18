import assert from 'node:assert/strict';
import test from 'node:test';
import { assessMarketQuote, type MarketQuoteInput } from './quoteValidation.js';
import { fetchBiquoteLatest } from './biquote.js';

const now = Date.parse('2026-12-17T10:00:00.000Z');
const freshQuote: MarketQuoteInput = {
  bid: 4320.10,
  ask: 4320.20,
  mid: 4320.15,
  timestamp: new Date(now - 5_000).toISOString(),
};

test('mocked Biquote latest API maps XAUUSD response into the internal symbol', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  globalThis.fetch = (async (input: string | URL | Request) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({
      XAUUSD: {
        symbol: 'XAUUSD',
        bid: 4320.10,
        ask: 4320.20,
        last: 0,
        volume: 0,
        timestamp: '2026-12-17T10:00:00.000Z',
        source: 'ScoreCM.com',
        exchange: 'OTC',
        spread: 0.10,
        mid: 4320.15,
        stale: false,
        quoteAgeSeconds: 1,
        marketState: 'open',
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    const result = await fetchBiquoteLatest(['XAUUSD']);
    assert.match(requestedUrl, /\/latest\?symbols=XAUUSD/);
    assert.deepEqual(result.XAUUSD, {
      bid: 4320.10, ask: 4320.20, mid: 4320.15,
      timestamp: '2026-12-17T10:00:00.000Z',
      last: null, volume: null, stale: false, quoteAgeSeconds: 1, marketState: 'open',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('mocked Biquote latest API remains compatible with array payloads', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify([{
    symbol: 'XAUUSD',
    bid: 4320.10,
    ask: 4320.20,
    mid: 4320.15,
    timestamp: '2026-12-17T10:00:00.000Z',
  }]), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
  try {
    const result = await fetchBiquoteLatest(['XAUUSD']);
    assert.equal(result.XAUUSD?.mid, 4320.15);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('mocked Biquote latest API fails closed on provider HTTP errors', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('unavailable', { status: 503 })) as typeof fetch;
  try {
    assert.deepEqual(await fetchBiquoteLatest(['XAUUSD']), {});
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('live quote validation accepts a fresh, narrow XAUUSD spread', () => {
  const result = assessMarketQuote(freshQuote, '1m', 2, now);
  assert.equal(result?.status, 'normal');
  assert.equal(result?.ageMs, 5_000);
  assert.equal(result?.spread, 0.1);
  assert.equal(result?.spreadAtrRatio, 0.05);
  assert.equal(result?.last, null);
  assert.equal(result?.volume, null);
});

test('live quote validation marks a quote stale using the selected timeframe threshold', () => {
  const oneMinute = assessMarketQuote({
    ...freshQuote,
    timestamp: new Date(now - 90_001).toISOString(),
  }, '1m', 2, now);
  const fifteenMinute = assessMarketQuote({
    ...freshQuote,
    timestamp: new Date(now - 300_001).toISOString(),
  }, '15m', 2, now);
  assert.equal(oneMinute?.status, 'stale');
  assert.equal(fifteenMinute?.status, 'stale');
});

test('live quote validation flags a wide spread but preserves quote data', () => {
  const result = assessMarketQuote({
    ...freshQuote,
    ask: freshQuote.bid + 0.5,
    mid: freshQuote.bid + 0.25,
  }, '15m', 2, now);
  assert.equal(result?.status, 'wide');
  assert.equal(result?.spreadAtrRatio, 0.25);
});

test('invalid, crossed, zero and malformed quotes are rejected', () => {
  assert.equal(assessMarketQuote({ ...freshQuote, bid: 0 }, '1m', 2, now), null);
  assert.equal(assessMarketQuote({ ...freshQuote, ask: freshQuote.bid - 0.1 }, '1m', 2, now), null);
  assert.equal(assessMarketQuote({ ...freshQuote, mid: Number.NaN }, '1m', 2, now), null);
  assert.equal(assessMarketQuote({ ...freshQuote, timestamp: 'not-a-date' }, '1m', 2, now), null);
});

test('missing ATR does not reject a valid quote or invent a spread ratio', () => {
  const result = assessMarketQuote(freshQuote, '1m', 0, now);
  assert.equal(result?.status, 'normal');
  assert.equal(result?.spreadAtrRatio, null);
});


test('closed market remains closed even when the last quote is old', () => {
  const result = assessMarketQuote({
    ...freshQuote,
    timestamp: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
    stale: true,
    marketState: 'closed',
  }, '15m', 2, now);
  assert.equal(result?.status, 'closed');
  assert.equal(result?.marketState, 'closed');
});

test('provider stale flag overrides a recent timestamp', () => {
  assert.equal(assessMarketQuote({ ...freshQuote, stale: true }, '1m', 2, now)?.status, 'stale');
});
test('provider quoteAgeSeconds is enforced even when timestamp appears fresh', () => {
  assert.equal(assessMarketQuote({ ...freshQuote, quoteAgeSeconds: 91 }, '1m', 2, now)?.status, 'stale');
});
test('provider marketState is preserved and closed quotes are not executable', () => {
  const result = assessMarketQuote({ ...freshQuote, marketState: 'closed', last: 0, volume: 0 }, '15m', 2, now);
  assert.equal(result?.status, 'closed');
  assert.equal(result?.marketState, 'closed');
  assert.equal(result?.last, null);
  assert.equal(result?.volume, null);
});
test('positive provider last and volume values are retained', () => {
  const result = assessMarketQuote({ ...freshQuote, last: 4320.15, volume: 123, marketState: 'open' }, '15m', 2, now);
  assert.equal(result?.last, 4320.15);
  assert.equal(result?.volume, 123);
  assert.equal(result?.marketState, 'open');
});
