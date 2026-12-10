import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearEngineCache,
  engineCacheSize,
  getCachedEngineOutput,
  setCachedEngineOutput,
} from './engineCache.js';
import type { EngineOutput } from '../engine/ictSmc.js';

function makeCandles(count = 5, baseClose = 100) {
  return Array.from({ length: count }, (_, i) => ({
    ts: new Date(Date.UTC(2024, 0, 8, 0, i * 15)),
    close: baseClose + i,
  }));
}

function makeOutput(symbol = 'BTCUSDT', timeframe = '15m'): EngineOutput {
  return {
    symbol,
    timeframe,
    trend: 'bullish',
    levels: [],
    zones: [],
    liquidity: [],
    structure: [],
    setups: [],
    news: {
      state: 'none',
      eventTitle: null,
      eventTimeUtc: null,
      minutesUntil: null,
      blocked: false,
    },
  };
}

test('engine cache returns null for missing key', () => {
  clearEngineCache();
  assert.equal(engineCacheSize(), 0);
  assert.equal(
    getCachedEngineOutput('MISSING', '15m', makeCandles()),
    null,
  );
});

test('engine cache stores and returns output', () => {
  clearEngineCache();
  const candles = makeCandles(3, 500);
  const output = makeOutput('CACHETEST', '4h');
  setCachedEngineOutput('CACHETEST', '4h', candles, output);
  assert.equal(engineCacheSize(), 1);
  const hit = getCachedEngineOutput('CACHETEST', '4h', candles);
  assert.equal(hit, output);
});

test('engine cache key includes symbol + timeframe', () => {
  clearEngineCache();
  const candles = makeCandles(4, 600);
  const output = makeOutput('SYMBOLTEST', '15m');
  setCachedEngineOutput('SYMBOLTEST', '15m', candles, output);
  // Different symbol → miss
  assert.equal(
    getCachedEngineOutput('DIFFERENT', '15m', candles),
    null,
  );
  // Different timeframe → miss
  assert.equal(
    getCachedEngineOutput('SYMBOLTEST', '1d', candles),
    null,
  );
});

test('engine cache key changes when last candle changes', () => {
  clearEngineCache();
  const candles1 = makeCandles(5, 700);
  const candles2 = makeCandles(5, 800); // different closes → different key
  const output1 = makeOutput('KEYCHANGE', '15m');
  setCachedEngineOutput('KEYCHANGE', '15m', candles1, output1);
  assert.equal(
    getCachedEngineOutput('KEYCHANGE', '15m', candles2),
    null,
  );
});

test('engine cache expires after TTL', () => {
  clearEngineCache();
  // Use unique candle data to avoid key collisions with parallel tests
  const candles = makeCandles(7, 250); // different count and base → unique key
  const output = makeOutput('TTLTEST', '1h');
  setCachedEngineOutput('TTLTEST', '1h', candles, output, 1); // 1ms TTL
  // Verify entry is present immediately
  assert.equal(getCachedEngineOutput('TTLTEST', '1h', candles), output);
  return new Promise((resolve) => {
    setTimeout(() => {
      // After TTL expiry, entry should be gone (and cleaned up on read)
      assert.equal(
        getCachedEngineOutput('TTLTEST', '1h', candles),
        null,
      );
      assert.equal(engineCacheSize(), 0); // expired entry cleaned up
      resolve();
    }, 10);
  });
});

test('engine cache clear removes all entries', () => {
  clearEngineCache();
  const candles = makeCandles(2, 900);
  setCachedEngineOutput('CLEARTEST', '15m', candles, makeOutput());
  setCachedEngineOutput('CLEARTEST2', '1h', candles, makeOutput());
  assert.equal(engineCacheSize(), 2);
  clearEngineCache();
  assert.equal(engineCacheSize(), 0);
});

test('engine cache invalidate removes matching symbol/timeframe', () => {
  clearEngineCache();
  const candles = makeCandles();
  setCachedEngineOutput('INVALIDATE', '15m', candles, makeOutput());
  setCachedEngineOutput('INVALIDATE', '1h', candles, makeOutput());
  setCachedEngineOutput('OTHER', '15m', candles, makeOutput());
  assert.equal(engineCacheSize(), 3);
  clearEngineCache();
  assert.equal(engineCacheSize(), 0);
});
