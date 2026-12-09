import assert from 'node:assert/strict';
import test from 'node:test';
import { LivePriceCache, livePriceCache, type LivePriceEntry } from './livePriceCache.js';

test.beforeEach(() => {
  livePriceCache.clear();
});

test('LivePriceCache.set + get returns the entry', () => {
  const entry: LivePriceEntry = {
    symbol: 'BTCUSDT',
    price: 105000.5,
    ts: '2026-12-08T10:00:00Z',
    timeframe: '15m',
    source: 'binance',
  };
  livePriceCache.set('BTCUSDT', entry);
  const got = livePriceCache.get('BTCUSDT');
  assert.ok(got, 'entry should exist');
  assert.equal(got!.symbol, 'BTCUSDT');
  assert.equal(got!.price, 105000.5);
  assert.equal(got!.source, 'binance');
});

test('LivePriceCache.get returns undefined for missing symbol', () => {
  assert.equal(livePriceCache.get('UNKNOWN'), undefined);
});

test('LivePriceCache entry expires after TTL', () => {
  const shortCache = new LivePriceCache(50); // 50ms TTL
  const entry: LivePriceEntry = {
    symbol: 'ETHUSDT',
    price: 3500,
    ts: '2026-12-08T10:00:00Z',
    timeframe: '15m',
    source: 'binance',
  };
  shortCache.set('ETHUSDT', entry);
  assert.ok(shortCache.get('ETHUSDT'), 'should exist immediately');
  // Wait past TTL
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      assert.equal(shortCache.get('ETHUSDT'), undefined, 'should be expired');
      resolve();
    }, 100);
  });
});

test('LivePriceCache.delete removes entry', () => {
  const entry: LivePriceEntry = {
    symbol: 'BTCUSDT',
    price: 105000,
    ts: '2026-12-08T10:00:00Z',
    timeframe: '15m',
    source: 'binance',
  };
  livePriceCache.set('BTCUSDT', entry);
  assert.ok(livePriceCache.get('BTCUSDT'));
  assert.equal(livePriceCache.delete('BTCUSDT'), true);
  assert.equal(livePriceCache.get('BTCUSDT'), undefined);
  assert.equal(livePriceCache.delete('BTCUSDT'), false, 'already deleted');
});

test('LivePriceCache.clear removes all entries', () => {
  livePriceCache.set('BTCUSDT', {
    symbol: 'BTCUSDT', price: 1, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'binance',
  });
  livePriceCache.set('ETHUSDT', {
    symbol: 'ETHUSDT', price: 1, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'binance',
  });
  assert.equal(livePriceCache.size(), 2);
  livePriceCache.clear();
  assert.equal(livePriceCache.size(), 0);
});

test('LivePriceCache.getAll returns all entries', () => {
  livePriceCache.set('BTCUSDT', {
    symbol: 'BTCUSDT', price: 105000, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'binance',
  });
  livePriceCache.set('ETHUSDT', {
    symbol: 'ETHUSDT', price: 3500, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'binance',
  });
  const all = livePriceCache.getAll();
  assert.equal(all.length, 2);
  const symbols = new Set(all.map((e) => e.symbol));
  assert.ok(symbols.has('BTCUSDT'));
  assert.ok(symbols.has('ETHUSDT'));
});

test('LivePriceCache size purges expired entries', () => {
  const shortCache = new LivePriceCache(50);
  shortCache.set('BTCUSDT', {
    symbol: 'BTCUSDT', price: 105000, ts: '2026-12-08T10:00:00Z', timeframe: '15m', source: 'binance',
  });
  assert.equal(shortCache.size(), 1);
  return new Promise<void>((resolve) => {
    setTimeout(() => {
      assert.equal(shortCache.size(), 0, 'expired entry should be purged from size');
      resolve();
    }, 100);
  });
});
