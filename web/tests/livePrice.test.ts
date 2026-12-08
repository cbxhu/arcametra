import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  fetchLivePrice,
  fetchLivePrices,
  clearClientLivePriceCache,
  clearClientApiCaches,
  ApiError,
} from '../src/lib/api.ts';

// ---------------------------------------------------------------------------
// Minimal fetch mock (Node test runner has no global fetch by default)
// ---------------------------------------------------------------------------

type FetchCall = { url: string; opts?: RequestInit };

let fetchCalls: FetchCall[] = [];
let mockResponse: { ok: boolean; status: number; json: unknown } = {
  ok: true,
  status: 200,
  json: { symbol: 'XAUUSD', price: 2650.5, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'supabase' },
};

(globalThis as any).fetch = async (url: string, opts?: RequestInit) => {
  fetchCalls.push({ url: String(url), opts });
  return {
    ok: mockResponse.ok,
    status: mockResponse.status,
    json: async () => mockResponse.json,
    headers: new Headers(),
  } as Response;
};

function setMock(ok: boolean, status: number, json: unknown): void {
  mockResponse = { ok, status, json };
}

function resetCalls(): void {
  fetchCalls = [];
}

function clearAllCaches(): void {
  clearClientLivePriceCache();
  clearClientApiCaches();
}

describe('livePrice client API', () => {
  test('fetchLivePrice returns parsed live price entry', async () => {
    resetCalls();
    clearAllCaches();
    setMock(true, 200, { symbol: 'XAUUSD', price: 2650.5, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'supabase' });

    const result = await fetchLivePrice('test-token', 'XAUUSD');

    assert.strictEqual(result.symbol, 'XAUUSD');
    assert.strictEqual(result.price, 2650.5);
    assert.strictEqual(result.source, 'supabase');
    assert.strictEqual(fetchCalls.length, 1);
    assert.ok(fetchCalls[0].url.includes('/api/live-price/XAUUSD'));
    assert.ok(fetchCalls[0].opts?.headers);
  });

  test('fetchLivePrice includes Bearer auth header', async () => {
    resetCalls();
    clearAllCaches();
    setMock(true, 200, { symbol: 'BTCUSDT', price: 105000, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'binance' });

    await fetchLivePrice('abc123', 'BTCUSDT');

    const headers = fetchCalls[0].opts?.headers as Record<string, string>;
    assert.strictEqual(headers['Authorization'], 'Bearer abc123');
  });

  test('fetchLivePrice throws ApiError on 400 invalid symbol', async () => {
    resetCalls();
    clearAllCaches();
    setMock(false, 400, { error: 'invalid_symbol', message: 'Symbol must be one of: XAUUSD, BTCUSDT, ETHUSDT' });

    let threw = false;
    try {
      await fetchLivePrice('test-token', 'INVALID');
    } catch (err) {
      threw = true;
      assert.ok(err instanceof ApiError);
      assert.strictEqual(err.status, 400);
    }
    assert.ok(threw, 'expected fetchLivePrice to throw on 400');
  });

  test('fetchLivePrice throws ApiError on 404 price not found', async () => {
    resetCalls();
    clearAllCaches();
    setMock(false, 404, { error: 'price_not_found', message: 'No live price available for XAUUSD' });

    let threw = false;
    try {
      await fetchLivePrice('test-token', 'XAUUSD');
    } catch (err) {
      threw = true;
      assert.strictEqual(err.status, 404);
      assert.ok(err instanceof ApiError);
    }
    assert.ok(threw, 'expected fetchLivePrice to throw on 404');
  });

  test('fetchLivePrices returns all cached prices', async () => {
    resetCalls();
    clearAllCaches();
    setMock(true, 200, {
      prices: [
        { symbol: 'XAUUSD', price: 2650.5, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'supabase' },
        { symbol: 'BTCUSDT', price: 105000, ts: '2026-12-08T10:00:05Z', timeframe: '15m', source: 'binance' },
      ],
      count: 2,
      timestamp: '2026-12-08T10:00:00Z',
    });

    const result = await fetchLivePrices('test-token');

    assert.strictEqual(result.count, 2);
    assert.strictEqual(result.prices.length, 2);
    assert.strictEqual(result.prices[0].symbol, 'XAUUSD');
    assert.strictEqual(result.prices[1].symbol, 'BTCUSDT');
    assert.strictEqual(fetchCalls.length, 1);
    assert.ok(fetchCalls[0].url.endsWith('/api/live-prices'));
  });

  test('client TTL cache: second call within TTL does not refetch', async () => {
    resetCalls();
    clearAllCaches();
    setMock(true, 200, { symbol: 'ETHUSDT', price: 3500, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'binance' });

    await fetchLivePrice('test-token', 'ETHUSDT');
    await fetchLivePrice('test-token', 'ETHUSDT'); // should be cached, no second fetch

    assert.strictEqual(fetchCalls.length, 1, 'expected only one fetch due to client TTL cache');
  });

  test('clearClientLivePriceCache allows refetch after clear', async () => {
    resetCalls();
    clearAllCaches();
    setMock(true, 200, { symbol: 'XAUUSD', price: 2650.5, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'supabase' });

    await fetchLivePrice('test-token', 'XAUUSD');
    clearClientLivePriceCache();
    await fetchLivePrice('test-token', 'XAUUSD'); // cache cleared, should refetch

    assert.strictEqual(fetchCalls.length, 2, 'expected two fetches after cache clear');
  });

  test('clearClientApiCaches also clears live price cache', async () => {
    resetCalls();
    clearAllCaches();
    setMock(true, 200, { symbol: 'XAUUSD', price: 2650.5, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'supabase' });

    await fetchLivePrice('test-token', 'XAUUSD');
    clearClientApiCaches();
    await fetchLivePrice('test-token', 'XAUUSD'); // cache cleared via clearClientApiCaches

    assert.strictEqual(fetchCalls.length, 2, 'expected two fetches after clearClientApiCaches');
  });
});
