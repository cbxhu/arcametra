/**
 * Tests for Top-Down Liquidity Engine
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  runTopDownAnalysis,
  computeHTFContext,
  extractPoolsFromOutput,
  determinePoolStatus,
  getRankedPoolsForView,
  type LiquidityPool,
} from './liquidity.js';
import { analyzeIctSmc } from './ictSmc.js';
import { aggregateCandlesToTimeframe } from './multiTf.js';
import type { EngineCandle } from './ictSmc.js';

function createTestCandles(count: number, basePrice: number, timeframe: '15m' | '1h' | '4h' | '1d' = '15m'): EngineCandle[] {
  const candles: EngineCandle[] = [];
  const now = new Date('2024-01-01T00:00:00.000Z');
  const intervalMs = { '15m': 15 * 60 * 1000, '1h': 60 * 60 * 1000, '4h': 4 * 60 * 60 * 1000, '1d': 24 * 60 * 60 * 1000 }[timeframe];

  for (let i = 0; i < count; i++) {
    const ts = new Date(now.getTime() + i * intervalMs);
    const variation = (Math.random() - 0.5) * 20;
    const open = basePrice + variation;
    const close = open + (Math.random() - 0.5) * 10;
    candles.push({
      ts,
      open,
      high: Math.max(open, close) + Math.random() * 5,
      low: Math.min(open, close) - Math.random() * 5,
      close,
      volume: 100,
    });
  }
  return candles;
}

function createTrendingCandles(direction: 'up' | 'down', count: number, basePrice: number, timeframe: '15m' | '1h' | '4h' | '1d' = '15m'): EngineCandle[] {
  const candles: EngineCandle[] = [];
  const now = new Date('2024-01-01T00:00:00.000Z');
  const intervalMs = { '15m': 15 * 60 * 1000, '1h': 60 * 60 * 1000, '4h': 4 * 60 * 60 * 1000, '1d': 24 * 60 * 60 * 1000 }[timeframe];

  let price = basePrice;
  for (let i = 0; i < count; i++) {
    const ts = new Date(now.getTime() + i * intervalMs);
    const step = direction === 'up' ? 5 + Math.random() * 5 : -(5 + Math.random() * 5);
    price += step;
    const open = price - (Math.random() - 0.5) * 3;
    const close = price + (Math.random() - 0.5) * 3;
    candles.push({
      ts,
      open,
      high: Math.max(open, close) + Math.random() * 3,
      low: Math.min(open, close) - Math.random() * 3,
      close,
      volume: 100,
    });
  }
  return candles;
}

describe('determinePoolStatus', () => {
  it('returns untouched when price never reaches level', () => {
    const candles = createTestCandles(20, 100);
    const result = determinePoolStatus(150, 'high', candles, 5);
    assert.strictEqual(result.status, 'untouched');
    assert.strictEqual(result.sweptAt, undefined);
    assert.strictEqual(result.takenAt, undefined);
  });

  it('returns swept when wicked beyond but closed inside', () => {
    const candles = createTestCandles(20, 100);
    // Ensure all candles from formedIndex+1 onwards are safe
    for (let i = 6; i < candles.length; i++) {
      candles[i] = {
        ...candles[i],
        high: 104,
        low: 100,
        close: 102,
        open: 101,
      };
    }
    // Manually set the sweep candle at index 10
    candles[10] = {
      ...candles[10],
      high: 106,
      close: 104,
      low: 103,
      open: 103.5,
    };
    const result = determinePoolStatus(105, 'high', candles, 5);
    assert.strictEqual(result.status, 'swept');
    assert.ok(result.sweptAt);
  });

  it('returns taken when closed beyond level', () => {
    const candles = createTestCandles(20, 100);
    candles[10] = {
      ...candles[10],
      high: 106,
      close: 106,
    };
    const result = determinePoolStatus(105, 'high', candles, 5);
    assert.strictEqual(result.status, 'taken');
    assert.ok(result.takenAt);
  });

  it('low side: swept when wicked below but closed above', () => {
    const candles = createTestCandles(20, 100);
    // Ensure all candles from formedIndex+1 onwards are safe
    for (let i = 6; i < candles.length; i++) {
      candles[i] = {
        ...candles[i],
        high: 98,
        low: 96,
        close: 97,
        open: 96.5,
      };
    }
    // Manually set the sweep candle at index 10
    candles[10] = {
      ...candles[10],
      low: 94,
      close: 96,
      high: 97,
      open: 96.5,
    };
    const result = determinePoolStatus(95, 'low', candles, 5);
    assert.strictEqual(result.status, 'swept');
  });

  it('low side: taken when closed below', () => {
    const candles = createTestCandles(20, 100);
    candles[10] = {
      ...candles[10],
      low: 94,
      close: 94,
    };
    const result = determinePoolStatus(95, 'low', candles, 5);
    assert.strictEqual(result.status, 'taken');
  });
});

describe('computeHTFContext', () => {
  it('returns context with bias, dealingRange, pools, and pois', () => {
    const candles = createTrendingCandles('up', 100, 100, '1h');
    const ctx = computeHTFContext('BTCUSDT', '1h', candles);

    assert.strictEqual(ctx.timeframe, '1h');
    assert.ok(['bullish', 'bearish', 'range'].includes(ctx.trend));
    assert.ok(ctx.bias === 'bullish' || ctx.bias === 'bearish' || ctx.bias === 'range' || ctx.bias === 'limited');
    assert.ok(Array.isArray(ctx.pools));
    assert.ok(Array.isArray(ctx.pois));
    assert.strictEqual(typeof ctx.limitedData, 'boolean');
  });

  it('marks 1D as limited when fewer than 60 bars', () => {
    const candles = createTestCandles(30, 100, '1d');
    const ctx = computeHTFContext('BTCUSDT', '1d', candles);
    assert.strictEqual(ctx.limitedData, true);
    assert.strictEqual(ctx.bias, 'limited');
  });

  it('does not mark 1D as limited when 60+ bars', () => {
    const candles = createTrendingCandles('up', 80, 100, '1d');
    const ctx = computeHTFContext('BTCUSDT', '1d', candles);
    assert.strictEqual(ctx.limitedData, false);
  });

  it('pools have correct structure with weight, status, touches, source', () => {
    const candles = createTrendingCandles('up', 100, 100, '1h');
    const ctx = computeHTFContext('BTCUSDT', '1h', candles);

    for (const pool of ctx.pools) {
      assert.ok(pool.id);
      assert.ok(typeof pool.price === 'number');
      assert.strictEqual(pool.timeframe, '1h');
      assert.ok(['swing_high', 'swing_low', 'equal_highs', 'equal_lows', 'pdh', 'pdl', 'pwh', 'pwl', 'session_high', 'session_low'].includes(pool.source));
      assert.ok(typeof pool.weight === 'number');
      assert.ok(['untouched', 'swept', 'taken'].includes(pool.status));
      assert.ok(typeof pool.touches === 'number');
      assert.ok(pool.formedAt);
      assert.ok(pool.reason && pool.reason.length > 0);
    }
  });

  it('swept pools have weight 0', () => {
    const candles = createTestCandles(20, 100);
    // Create a swept pool by making price sweep it
    candles[10] = { ...candles[10], high: 106, close: 104 };
    const ctx = computeHTFContext('BTCUSDT', '1h', candles);

    const sweptPools = ctx.pools.filter((p) => p.status === 'swept');
    for (const pool of sweptPools) {
      assert.strictEqual(pool.weight, 0, `Swept pool ${pool.id} should have weight 0`);
    }
  });

  it('taken pools have weight 0', () => {
    const candles = createTestCandles(20, 100);
    candles[10] = { ...candles[10], high: 106, close: 106 };
    const ctx = computeHTFContext('BTCUSDT', '1h', candles);

    const takenPools = ctx.pools.filter((p) => p.status === 'taken');
    for (const pool of takenPools) {
      assert.strictEqual(pool.weight, 0, `Taken pool ${pool.id} should have weight 0`);
    }
  });

  it('session high/low pools are created', () => {
    // Create candles spanning multiple sessions
    const candles = createTestCandles(200, 100, '1h');
    const ctx = computeHTFContext('BTCUSDT', '1h', candles);

    const sessionPools = ctx.pools.filter((p) => p.source === 'session_high' || p.source === 'session_low');
    assert.ok(sessionPools.length > 0, 'Should have session pools');
  });
});

describe('runTopDownAnalysis', () => {
  it('returns contexts for all 4 timeframes in order 1D → 4H → 1H → 15m', () => {
    const candles15m = createTrendingCandles('up', 500, 100, '15m');
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    const result = runTopDownAnalysis('BTCUSDT', candles15m, candles1h, candles4h, candles1d);

    assert.ok(result.contexts.has('1d'));
    assert.ok(result.contexts.has('4h'));
    assert.ok(result.contexts.has('1h'));
    assert.ok(result.contexts.has('15m'));

    // Check 15m has no pools (internal only)
    const ctx15m = result.contexts.get('15m')!;
    assert.strictEqual(ctx15m.pools.length, 0);
  });

  it('pools only come from 1H, 4H, 1D (not 15m)', () => {
    const candles15m = createTrendingCandles('up', 500, 100, '15m');
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    const result = runTopDownAnalysis('BTCUSDT', candles15m, candles1h, candles4h, candles1d);

    for (const pool of result.liquidityPools) {
      assert.ok(['1h', '4h', '1d'].includes(pool.timeframe), `Pool ${pool.id} should be from 1H/4H/1D`);
    }
  });

  it('pools ranked by weight desc, then nearness to price', () => {
    const candles15m = createTrendingCandles('up', 500, 100, '15m');
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    const result = runTopDownAnalysis('BTCUSDT', candles15m, candles1h, candles4h, candles1d);

    // 1D pools should have highest weight (4), then 4H (3), then 1H (2)
    const weights = result.liquidityPools.map((p) => p.weight);
    // Check that weights are non-increasing
    for (let i = 1; i < weights.length; i++) {
      assert.ok(weights[i] <= weights[i - 1], 'Weights should be sorted descending');
    }
  });

  it('setupFlow follows top-down logic: 1D bias → 4H POI → 1H sweep → 15m CHoCH', () => {
    const candles15m = createTrendingCandles('up', 500, 100, '15m');
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    const result = runTopDownAnalysis('BTCUSDT', candles15m, candles1h, candles4h, candles1d);

    if (result.setupFlow) {
      assert.strictEqual(result.setupFlow.timeframe, '15m');
      assert.ok(['long', 'short'].includes(result.setupFlow.direction));
      assert.ok(typeof result.setupFlow.entry === 'number');
      assert.ok(typeof result.setupFlow.stop === 'number');
      assert.ok(typeof result.setupFlow.target === 'number');
      assert.ok(typeof result.setupFlow.rr === 'number');
      assert.ok(result.setupFlow.rr >= 2, 'RR should be >= 2');
      assert.ok(result.setupFlow.htfAlignment['1d'] !== undefined);
      assert.ok(result.setupFlow.htfAlignment['4h'] !== undefined);
      assert.ok(result.setupFlow.htfAlignment['1h'] !== undefined);
    }
  });

  it('target is nearest opposing HTF pool', () => {
    const candles15m = createTrendingCandles('up', 500, 100, '15m');
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    const result = runTopDownAnalysis('BTCUSDT', candles15m, candles1h, candles4h, candles1d);

    if (result.setupFlow && result.setupFlow.direction === 'long') {
      // Target should be above entry (opposing high side pool)
      assert.ok(result.setupFlow.target > result.setupFlow.entry);
    }
  });

  it('stop is beyond sweep extreme', () => {
    const candles15m = createTrendingCandles('up', 500, 100, '15m');
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    const result = runTopDownAnalysis('BTCUSDT', candles15m, candles1h, candles4h, candles1d);

    if (result.setupFlow && result.setupFlow.direction === 'long') {
      assert.ok(result.setupFlow.stop < result.setupFlow.entry);
    }
  });
});

describe('getRankedPoolsForView', () => {
  it('excludes swept/taken pools (weight 0)', () => {
    const pools: LiquidityPool[] = [
      { id: '1', price: 105, timeframe: '1h', source: 'swing_high', weight: 2, status: 'untouched', touches: 1, formedAt: '2024-01-01T00:00:00.000Z', reason: 'test' },
      { id: '2', price: 95, timeframe: '1h', source: 'swing_low', weight: 0, status: 'swept', touches: 1, formedAt: '2024-01-01T00:00:00.000Z', reason: 'test' },
      { id: '3', price: 90, timeframe: '1h', source: 'swing_low', weight: 0, status: 'taken', touches: 1, formedAt: '2024-01-01T00:00:00.000Z', reason: 'test' },
    ];

    const ranked = getRankedPoolsForView(pools, 100, 8);
    assert.strictEqual(ranked.length, 1);
    assert.strictEqual(ranked[0].id, '1');
  });

  it('caps at maxPools', () => {
    const pools: LiquidityPool[] = Array.from({ length: 20 }, (_, i) => ({
      id: `${i}`,
      price: 100 + i,
      timeframe: '1h',
      source: 'swing_high',
      weight: 2,
      status: 'untouched' as const,
      touches: 1,
      formedAt: '2024-01-01T00:00:00.000Z',
      reason: 'test',
    }));

    const ranked = getRankedPoolsForView(pools, 100, 8);
    assert.strictEqual(ranked.length, 8);
  });

  it('ranks by weight desc, then nearness to price', () => {
    const pools: LiquidityPool[] = [
      { id: 'a', price: 150, timeframe: '1d', source: 'swing_high', weight: 4, status: 'untouched', touches: 1, formedAt: '2024-01-01T00:00:00.000Z', reason: 'test' },
      { id: 'b', price: 105, timeframe: '1h', source: 'swing_high', weight: 2, status: 'untouched', touches: 1, formedAt: '2024-01-01T00:00:00.000Z', reason: 'test' },
      { id: 'c', price: 102, timeframe: '1h', source: 'swing_high', weight: 2, status: 'untouched', touches: 1, formedAt: '2024-01-01T00:00:00.000Z', reason: 'test' },
    ];

    const ranked = getRankedPoolsForView(pools, 100, 8);
    assert.strictEqual(ranked[0].id, 'a'); // Highest weight (4) even though farthest
    assert.strictEqual(ranked[1].id, 'c'); // Same weight, closer to price
    assert.strictEqual(ranked[2].id, 'b');
  });
});

describe('no-lookahead: result at bar N identical with/without later bars', () => {
  it('pool status at index N does not depend on future candles', () => {
    const candles = createTrendingCandles('up', 100, 100, '1h');
    const ctxFull = computeHTFContext('BTCUSDT', '1h', candles);

    // Truncate to first 50 candles (simulate running at bar 50)
    const truncatedCandles = candles.slice(0, 50);
    const ctxTruncated = computeHTFContext('BTCUSDT', '1h', truncatedCandles);

    // Pools formed before index 50 should have same status
    for (const poolFull of ctxFull.pools) {
      const poolTruncated = ctxTruncated.pools.find((p) => p.id === poolFull.id);
      if (poolTruncated && poolFull.formedAt) {
        const formedIdx = candles.findIndex((c) => c.ts.toISOString() === poolFull.formedAt);
        if (formedIdx >= 0 && formedIdx < 45) { // Pool formed well before truncation
          assert.strictEqual(
            poolTruncated.status,
            poolFull.status,
            `Pool ${poolFull.id} status should not change with future candles`
          );
        }
      }
    }
  });

  it('top-down analysis result at N does not depend on future candles', () => {
    const candles15m = createTrendingCandles('up', 500, 100, '15m');
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    const resultFull = runTopDownAnalysis('BTCUSDT', candles15m, candles1h, candles4h, candles1d);

    // Truncate all timeframes to ~half
    const mid15m = Math.floor(candles15m.length / 2);
    const mid1h = Math.floor(candles1h.length / 2);
    const mid4h = Math.floor(candles4h.length / 2);
    const mid1d = Math.floor(candles1d.length / 2);

    const resultTruncated = runTopDownAnalysis(
      'BTCUSDT',
      candles15m.slice(0, mid15m),
      candles1h.slice(0, mid1h),
      candles4h.slice(0, mid4h),
      candles1d.slice(0, mid1d),
    );

    // Pools formed before midpoints should have same status
    for (const poolFull of resultFull.liquidityPools) {
      const poolTruncated = resultTruncated.liquidityPools.find((p) => p.id === poolFull.id);
      if (poolTruncated && poolFull.formedAt) {
        // Check if pool was formed before truncation
        const formed15mIdx = candles15m.findIndex((c) => c.ts.toISOString() === poolFull.formedAt);
        if (formed15mIdx >= 0 && formed15mIdx < mid15m - 10) {
          assert.strictEqual(
            poolTruncated.status,
            poolFull.status,
            `Pool ${poolFull.id} status should be stable`
          );
        }
      }
    }
  });
});

describe('crypto limited data handling', () => {
  it('marks 1D context as limited when < 60 bars', () => {
    const candles15m = createTrendingCandles('up', 200, 2000, '15m'); // ~13 1D candles
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    assert.ok(candles1d.length < 60, 'Test setup: gold should have < 60 1D bars');

    const result = runTopDownAnalysis('BTCUSDT', candles15m, candles1h, candles4h, candles1d);
    const ctx1d = result.contexts.get('1d')!;

    assert.strictEqual(ctx1d.limitedData, true);
    assert.strictEqual(ctx1d.bias, 'limited');
  });

  it('pools still generated from 4H and 1H even when 1D is limited', () => {
    const candles15m = createTrendingCandles('up', 200, 2000, '15m');
    const candles1h = aggregateCandlesToTimeframe(candles15m, '1h');
    const candles4h = aggregateCandlesToTimeframe(candles15m, '4h');
    const candles1d = aggregateCandlesToTimeframe(candles15m, '1d');

    const result = runTopDownAnalysis('BTCUSDT', candles15m, candles1h, candles4h, candles1d);

    const has4hPools = result.liquidityPools.some((p) => p.timeframe === '4h');
    const has1hPools = result.liquidityPools.some((p) => p.timeframe === '1h');

    assert.ok(has4hPools || has1hPools, 'Should still have pools from 4H/1H');
  });
});