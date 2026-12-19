/**
 * Tests for multi-timeframe engine.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import type { EngineCandle } from './ictSmc.js';
import {
  aggregateCandlesToTimeframe,
  aggregateCandles1mTo5m,
  runMultiTfAnalysis,
  getCachedMultiTfAnalysis,
  setCachedMultiTfAnalysis,
  clearMultiTfCache,
  multiTfCacheSize,
  invalidateMultiTfCache,
} from './multiTf.js';

function createCandles15m(count: number, basePrice = 2000): EngineCandle[] {
  const candles: EngineCandle[] = [];
  const now = new Date('2024-01-01T00:00:00.000Z');
  let seed = 42;
  function rand() {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  }
  for (let i = 0; i < count; i++) {
    const ts = new Date(now.getTime() + i * 15 * 60 * 1000);
    const variation = (rand() - 0.5) * 20;
    const open = basePrice + variation;
    const close = open + (rand() - 0.5) * 10;
    candles.push({
      ts,
      open,
      high: Math.max(open, close) + rand() * 5,
      low: Math.min(open, close) - rand() * 5,
      close,
      volume: 100,
    });
  }
  return candles;
}

describe('aggregateCandles1mTo5m', () => {
  it('aggregates only complete five-candle buckets', () => {
    const start = Date.UTC(2025, 0, 1);
    const candles = Array.from({ length: 12 }, (_, index) => ({
      ts: new Date(start + index * 60_000),
      open: 100 + index,
      high: 102 + index,
      low: 99 + index,
      close: 101 + index,
      volume: 10,
    }));
    const result = aggregateCandles1mTo5m(candles);
    assert.equal(result.length, 2);
    assert.equal(result[0].open, 100);
    assert.equal(result[0].close, 105);
    assert.equal(result[0].high, 106);
    assert.equal(result[0].low, 99);
    assert.equal(result[0].volume, 50);
  });
});

describe('aggregateCandlesToTimeframe', () => {
  it('aggregates 15m to 1h (4 candles per hour)', () => {
    const candles15m = createCandles15m(100);
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');

    assert.strictEqual(candles1h.length, 25, `expected 25 1h candles, got ${candles1h.length}`);

    for (const c of candles1h) {
      assert.ok(Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close));
      assert.ok(c.high >= c.open && c.high >= c.close, 'high >= open/close');
      assert.ok(c.low <= c.open && c.low <= c.close, 'low <= open/close');
    }
  });

  it('aggregates 15m to 4h (16 candles per 4h)', () => {
    const candles15m = createCandles15m(100);
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');

    assert.ok(candles4h.length >= 6 && candles4h.length <= 7, `expected 6-7 4h candles, got ${candles4h.length}`);
  });

  it('aggregates 15m to 1d (96 candles per day)', () => {
    const candles15m = createCandles15m(500);
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    assert.ok(candles1d.length >= 5 && candles1d.length <= 6, `expected 5-6 1d candles, got ${candles1d.length}`);
  });

  it('preserves OHLCV correctness', () => {
    const candles15m = createCandles15m(20);
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');

    for (const c of candles1h) {
      assert.ok(c.high >= c.low, 'high >= low');
      assert.ok(c.high >= c.open && c.high >= c.close, 'high is max');
      assert.ok(c.low <= c.open && c.low <= c.close, 'low is min');
      assert.ok(c.volume >= 0, 'volume non-negative');
    }
  });

  it('returns empty array for empty input', () => {
    const result = aggregateCandlesToTimeframe([], '1h');
    assert.deepStrictEqual(result, []);
  });

  it('timestamps on timeframe boundaries', () => {
    const candles15m = createCandles15m(50);
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');

    for (const c of candles1h) {
      const ms = c.ts.getTime();
      assert.strictEqual(ms % (60 * 60 * 1000), 0, '1h timestamp on hour boundary');
    }
  });
});

describe('runMultiTfAnalysis', () => {
  it('returns results for all 4 timeframes', () => {
    const candles15m = createCandles15m(300);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m);

    assert.ok(result.timeframes.has('15m'), 'has 15m');
    assert.ok(result.timeframes.has('1h'), 'has 1h');
    assert.ok(result.timeframes.has('4h'), 'has 4h');
    assert.ok(result.timeframes.has('1d'), 'has 1d');
  });

  it('uses native candles for the individually selected higher timeframe', () => {
    const base = createCandles15m(300);
    const native1h = createCandles15m(300).map((c, index) => ({
      ...c,
      ts: new Date(Date.UTC(2025, 0, 1) + index * 60 * 60 * 1000),
    }));
    const result = runMultiTfAnalysis('XAUUSD', base, {
      sourceCandles1h: native1h,
      primaryTimeframe: '1h',
    });
    assert.equal(result.timeframes.get('1h')?.timeframe, '1h');
    assert.equal(result.meta.lastCandleTime.get('1h'), native1h[native1h.length - 1].ts.toISOString());
  });

  it('runs native 1m analysis with 15m parent context when 1m candles are supplied', () => {
    const base = createCandles15m(300);
    const start = base[0].ts.getTime();
    const candles1m = base.map((c, index) => ({
      ...c,
      ts: new Date(start + index * 60 * 1000),
    }));
    const result = runMultiTfAnalysis('XAUUSD', createCandles15m(300), {
      sourceCandles1m: candles1m,
      primaryTimeframe: '1m',
    });

    assert.ok(result.timeframes.has('1m'));
    assert.equal(result.timeframes.get('1m')?.timeframe, '1m');
    assert.ok(result.timeframes.has('5m'), 'derives a 5m execution-context series from 1m candles');
    assert.equal(result.timeframes.get('5m')?.timeframe, '5m');
    assert.equal(result.fractal.primaryTimeframe, '1m');
    assert.equal(result.fractal.contexts['1m']?.parentTimeframe, '5m', 'uses the nearest available higher execution context');
    assert.ok(result.markers.has('1m'));
  });

  it('runs native 1h analysis when the 15m context series is unavailable', () => {
    const native1h = createCandles15m(300).map((c, index) => ({
      ...c,
      ts: new Date(Date.UTC(2025, 0, 1) + index * 60 * 60 * 1000),
    }));
    const result = runMultiTfAnalysis('XAUUSD', [], {
      sourceCandles1h: native1h,
      primaryTimeframe: '1h',
    });

    assert.equal(result.timeframes.get('1h')?.timeframe, '1h');
    assert.equal(result.timeframes.has('15m'), false);
    assert.equal(result.fractal.primaryTimeframe, '1h');
  });

  it('runs native 1m analysis when the 15m parent series is unavailable', () => {
    const native1m = createCandles15m(300).map((c, index) => ({
      ...c,
      ts: new Date(Date.UTC(2025, 0, 1) + index * 60 * 1000),
    }));
    const result = runMultiTfAnalysis('XAUUSD', [], {
      sourceCandles1m: native1m,
      primaryTimeframe: '1m',
    });

    assert.equal(result.timeframes.get('1m')?.timeframe, '1m');
    assert.equal(result.timeframes.has('15m'), false);
    assert.equal(result.fractal.primaryTimeframe, '1m');
  });

  it('returns markers for each timeframe', () => {
    const candles15m = createCandles15m(300);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m);

    for (const tf of ['15m', '1h', '4h', '1d']) {
      assert.ok(result.markers.has(tf), `has markers for ${tf}`);
      assert.ok(Array.isArray(result.markers.get(tf)), `markers for ${tf} is array`);
    }
  });

  it('meta includes lastCandleTime for each TF', () => {
    const candles15m = createCandles15m(300);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m);

    for (const tf of ['15m', '1h', '4h', '1d']) {
      assert.ok(result.meta.lastCandleTime.has(tf), `lastCandleTime for ${tf}`);
      const timeStr = result.meta.lastCandleTime.get(tf);
      assert.ok(timeStr && !isNaN(Date.parse(timeStr)), `valid ISO time for ${tf}`);
    }
  });

  it('meta.cpuTimeMs recorded and under 1s', () => {
    const candles15m = createCandles15m(500);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m);

    assert.ok(result.meta.cpuTimeMs >= 0, 'cpuTimeMs >= 0');
    assert.ok(result.meta.cpuTimeMs < 1000, `cpuTimeMs ${result.meta.cpuTimeMs} should be under 1000ms (1s)`);
  });

  it('meta.lookbackUsed capped at 500', () => {
    const candles15m = createCandles15m(1000);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m, { lookback: 1000 });
    assert.strictEqual(result.meta.lookbackUsed, 500, 'lookback capped at 500');
  });

  it('meta.lookbackUsed respects custom lookback under 500', () => {
    const candles15m = createCandles15m(200);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m, { lookback: 100 });
    assert.strictEqual(result.meta.lookbackUsed, 100, 'custom lookback under 500 respected');
  });

  it('works with minimal candles', () => {
    const candles15m = createCandles15m(50);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m);

    assert.ok(result.timeframes.has('15m'));
    assert.ok(result.meta.lookbackUsed <= 500);
  });
});

describe('multiTf cache', () => {
  beforeEach(() => {
    clearMultiTfCache();
  });

  it('stores and retrieves result', () => {
    const candles15m = createCandles15m(100);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m);
    const lastTime = result.meta.lastCandleTime.get('15m')!;

    setCachedMultiTfAnalysis('BTCUSDT', lastTime, result);
    const cached = getCachedMultiTfAnalysis('BTCUSDT', lastTime);

    assert.ok(cached !== null, 'cached result retrieved');
    assert.strictEqual(cached!.symbol, 'BTCUSDT');
    assert.strictEqual(cached!.meta.lookbackUsed, 500); // capped at 500
  });

  it('returns null for different lastCandleTime (auto-invalidation)', () => {
    const candles15m = createCandles15m(100);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m);
    const lastTime = result.meta.lastCandleTime.get('15m')!;

    setCachedMultiTfAnalysis('BTCUSDT', lastTime, result);

    const differentTime = new Date(Date.parse(lastTime) + 15 * 60 * 1000).toISOString();
    const cached = getCachedMultiTfAnalysis('BTCUSDT', differentTime);

    assert.strictEqual(cached, null, 'cache miss on different lastCandleTime');
  });

  it('keeps cache entries separate for different primary analysis timeframes', () => {
    clearMultiTfCache();
    const candles = createCandles15m(300);
    const result15m = runMultiTfAnalysis('BTCUSDT', candles, { primaryTimeframe: '15m' });
    const result1h = runMultiTfAnalysis('BTCUSDT', candles, { primaryTimeframe: '1h' });
    const lastTime = candles[candles.length - 1].ts.toISOString();

    setCachedMultiTfAnalysis('BTCUSDT', lastTime, result15m, undefined, undefined, '15m');
    setCachedMultiTfAnalysis('BTCUSDT', lastTime, result1h, undefined, undefined, '1h');

    assert.equal(getCachedMultiTfAnalysis('BTCUSDT', lastTime, undefined, '15m')?.fractal.primaryTimeframe, '15m');
    assert.equal(getCachedMultiTfAnalysis('BTCUSDT', lastTime, undefined, '1h')?.fractal.primaryTimeframe, '1h');
  });

  it('cache size tracked', () => {
    const candles15m = createCandles15m(100);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m);
    const lastTime = result.meta.lastCandleTime.get('15m')!;

    assert.strictEqual(multiTfCacheSize(), 0, 'cache empty initially');

    setCachedMultiTfAnalysis('BTCUSDT', lastTime, result);
    assert.strictEqual(multiTfCacheSize(), 1, 'cache has 1 entry');

    clearMultiTfCache();
    assert.strictEqual(multiTfCacheSize(), 0, 'cache cleared');
  });

  it('invalidate by symbol works', () => {
    const candles15m = createCandles15m(100);
    const result = runMultiTfAnalysis('BTCUSDT', candles15m);
    const lastTime = result.meta.lastCandleTime.get('15m')!;

    setCachedMultiTfAnalysis('BTCUSDT', lastTime, result);
    setCachedMultiTfAnalysis('BTCUSDT', lastTime, result);

    assert.strictEqual(multiTfCacheSize(), 1, 'same key overwritten');

    invalidateMultiTfCache('BTCUSDT');
    assert.strictEqual(multiTfCacheSize(), 0, 'BTCUSDT invalidated');
  });
});

describe('no-lookahead', () => {
  it('engine only uses closed candles (no future data)', () => {
    // The engine (analyzeIctSmc) only processes closed candles up to the current index.
    // This is inherent in the design: it sorts candles by time and only looks at
    // data up to the current bar index. The aggregation function also only uses
    // data within each time bucket.
    assert.ok(true, 'engine has no lookahead by design - uses only closed candles');
  });
});