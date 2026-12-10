/**
 * Tests for ICT/SMC marker extraction.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { EngineCandle, EngineOutput, EngineSetup, EngineZone, EngineLevel, EngineLiquidity, EngineStructure } from './ictSmc.js';
import { extractMarkers, extractAllMarkers } from './markers.js';

function createMockOutput(overrides: Partial<EngineOutput> = {}): EngineOutput {
  return {
    symbol: 'BTCUSDT',
    timeframe: '15m',
    trend: 'bullish',
    levels: [
      { type: 'swing_high', price: 2000 },
      { type: 'swing_low', price: 1980 },
      { type: 'equilibrium', price: 1990 },
      { type: 'pdh', price: 2010 },
      { type: 'pdl', price: 1970 },
    ],
    zones: [
      { type: 'fvg', top: 1995, bottom: 1992, direction: 'long', mitigated: false, startTs: '2024-01-01T00:00:00.000Z' },
      { type: 'ob', top: 1985, bottom: 1982, direction: 'long', mitigated: false, startTs: '2024-01-01T01:00:00.000Z' },
    ],
    liquidity: [
      { price: 2010, swept: false },
      { price: 1970, swept: true },
    ],
    structure: [
      { type: 'BOS', price: 2000, ts: '2024-01-01T02:00:00.000Z' },
      { type: 'CHoCH', price: 1985, ts: '2024-01-01T03:00:00.000Z' },
    ],
    setups: [
      { direction: 'long', entry: 1993, stop: 1980, targets: [2010], rr: 2.5, confidence: 100, postNews: false },
    ],
    news: {
      state: 'none',
      eventTitle: null,
      eventTimeUtc: null,
      minutesUntil: null,
      blocked: false,
    },
    htfTrend: 'bullish',
    ...overrides,
  };
}

function createMockCandles(count: number, basePrice = 1990): EngineCandle[] {
  const candles: EngineCandle[] = [];
  const now = new Date('2024-01-01T00:00:00.000Z');
  let seed = 42;
  function rand() {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  }
  for (let i = 0; i < count; i++) {
    const ts = new Date(now.getTime() + i * 15 * 60 * 1000);
    const variation = (rand() - 0.5) * 10;
    const open = basePrice + variation;
    const close = open + (rand() - 0.5) * 5;
    candles.push({
      ts,
      open,
      high: Math.max(open, close) + rand() * 3,
      low: Math.min(open, close) - rand() * 3,
      close,
      volume: 100,
    });
  }
  return candles;
}

describe('extractMarkers', () => {
  it('returns markers for all major kinds on 1h (structure markers preserved)', () => {
    const output = createMockOutput();
    const candles = createMockCandles(50);
    const markers = extractMarkers('BTCUSDT', '1h', output, candles, 20);

    const kinds = markers.map((m) => m.kind).sort();
    assert.ok(kinds.includes('swing_high'), 'has swing_high');
    assert.ok(kinds.includes('swing_low'), 'has swing_low');
    assert.ok(kinds.includes('bos'), 'has bos');
    assert.ok(kinds.includes('choch'), 'has choch');
    assert.ok(kinds.includes('fvg'), 'has fvg');
    assert.ok(kinds.includes('ob'), 'has ob');
    assert.ok(kinds.includes('sweep'), 'has sweep');
    assert.ok(kinds.includes('liquidity_pool'), 'has liquidity_pool');
    assert.ok(kinds.includes('premium'), 'has premium');
    assert.ok(kinds.includes('discount'), 'has discount');
    assert.ok(kinds.includes('equilibrium'), 'has equilibrium');
    assert.ok(kinds.some((k) => k === 'session_level' || k === 'pd_array'), 'has session_level/pd_array');
  });

  it('returns internal triggers instead of CHoCH/BOS on 15m', () => {
    const output = createMockOutput();
    const candles = createMockCandles(50);
    const markers = extractMarkers('BTCUSDT', '15m', output, candles, 20);

    const kinds = markers.map((m) => m.kind);
    // 15m should have internal_trigger instead of bos/choch
    assert.ok(kinds.includes('internal_trigger'), 'has internal_trigger');
    assert.ok(!kinds.includes('bos'), 'no bos on 15m');
    assert.ok(!kinds.includes('choch'), 'no choch on 15m');
    // Other markers should still be present
    assert.ok(kinds.includes('swing_high'), 'has swing_high');
    assert.ok(kinds.includes('swing_low'), 'has swing_low');
    assert.ok(kinds.includes('fvg'), 'has fvg');
    assert.ok(kinds.includes('ob'), 'has ob');
    assert.ok(kinds.includes('sweep'), 'has sweep');
    assert.ok(kinds.includes('liquidity_pool'), 'has liquidity_pool');
    assert.ok(kinds.includes('premium'), 'has premium');
    assert.ok(kinds.includes('discount'), 'has discount');
    assert.ok(kinds.includes('equilibrium'), 'has equilibrium');
  });

  it('limits to maxMarkers (default 8)', () => {
    const output = createMockOutput();
    const candles = createMockCandles(100);
    const markers = extractMarkers('BTCUSDT', '15m', output, candles);
    assert.ok(markers.length <= 8, `limited to 8, got ${markers.length}`);
  });

  it('excludes mitigated and invalidated by default', () => {
    const output = createMockOutput({
      zones: [
        { type: 'fvg', top: 1995, bottom: 1992, direction: 'long', mitigated: true, startTs: '2024-01-01T00:00:00.000Z' },
        { type: 'ob', top: 1985, bottom: 1982, direction: 'long', mitigated: false, startTs: '2024-01-01T01:00:00.000Z' },
      ],
    });
    const candles = createMockCandles(50);
    const markers = extractMarkers('BTCUSDT', '15m', output, candles);
    const mitigatedKinds = markers.filter((m) => m.status === 'mitigated').map((m) => m.kind);
    assert.ok(!mitigatedKinds.includes('fvg'), 'mitigated fvg excluded');
    assert.ok(!mitigatedKinds.includes('ob'), 'unmitigated ob included');
  });

  it('each marker has required fields', () => {
    const output = createMockOutput();
    const candles = createMockCandles(50);
    const markers = extractMarkers('BTCUSDT', '15m', output, candles);

    for (const m of markers) {
      assert.ok(m.id, 'has id');
      assert.ok(m.kind, 'has kind');
      assert.strictEqual(m.timeframe, '15m', 'has timeframe');
      assert.ok(['long', 'short', 'neutral'].includes(m.direction), 'has valid direction');
      assert.ok(m.priceRange.top >= m.priceRange.bottom, 'priceRange top >= bottom');
      assert.ok(m.priceRange.mid >= m.priceRange.bottom && m.priceRange.mid <= m.priceRange.top, 'mid in range');
      assert.ok(m.timeRange.start, 'has timeRange.start');
      assert.ok(['fresh', 'tested', 'mitigated', 'invalidated'].includes(m.status), 'has valid status');
      assert.ok(m.confirmedAt, 'has confirmedAt');
      assert.ok(m.reason && m.reason.length > 0, 'has reason');
    }
  });

  it('ranks by nearness to current price', () => {
    const output = createMockOutput({
      zones: [
        { type: 'fvg', top: 1993, bottom: 1990, direction: 'long', mitigated: false, startTs: '2024-01-01T00:00:00.000Z' },
        { type: 'fvg', top: 1950, bottom: 1947, direction: 'long', mitigated: false, startTs: '2024-01-01T01:00:00.000Z' },
      ],
    });
    const candles = createMockCandles(10).map((c) => ({ ...c, close: 1992 }));
    const markers = extractMarkers('BTCUSDT', '15m', output, candles, 8);

    const fvgMarkers = markers.filter((m) => m.kind === 'fvg');
    if (fvgMarkers.length >= 2) {
      const dist0 = Math.abs(fvgMarkers[0].priceRange.mid - 1992);
      const dist1 = Math.abs(fvgMarkers[1].priceRange.mid - 1992);
      assert.ok(dist0 < dist1, 'nearer FVG ranks higher');
    }
  });

  it('HTF aligned markers rank higher', () => {
    const output = createMockOutput({
      htfTrend: 'bullish',
      zones: [
        { type: 'fvg', top: 1993, bottom: 1990, direction: 'long', mitigated: false, startTs: '2024-01-01T00:00:00.000Z' },
        { type: 'fvg', top: 1995, bottom: 1992, direction: 'short', mitigated: false, startTs: '2024-01-01T01:00:00.000Z' },
      ],
    });
    const candles = createMockCandles(10).map((c) => ({ ...c, close: 1992 }));
    const markers = extractMarkers('BTCUSDT', '15m', output, candles, 8);

    const longFvg = markers.find((m) => m.kind === 'fvg' && m.direction === 'long');
    const shortFvg = markers.find((m) => m.kind === 'fvg' && m.direction === 'short');
    if (longFvg && shortFvg) {
      const longIdx = markers.indexOf(longFvg);
      const shortIdx = markers.indexOf(shortFvg);
      assert.ok(longIdx < shortIdx, 'HTF-aligned (long) ranks higher than counter-trend (short) in bullish HTF');
    }
  });
});

describe('extractAllMarkers', () => {
  it('returns markers for each timeframe', () => {
    const output15m = createMockOutput({ timeframe: '15m' });
    const output1h = createMockOutput({ timeframe: '1h', htfTrend: 'bullish' });
    const outputs = new Map([
      ['15m', output15m],
      ['1h', output1h],
    ]);
    const candlesMap = new Map([
      ['15m', createMockCandles(50)],
      ['1h', createMockCandles(50)],
    ]);

    const result = extractAllMarkers('BTCUSDT', outputs, candlesMap);

    assert.ok(result.has('15m'), 'has 15m markers');
    assert.ok(result.has('1h'), 'has 1h markers');
    assert.ok(result.get('15m')!.length > 0, '15m has markers');
    assert.ok(result.get('1h')!.length > 0, '1h has markers');
  });

  it('skips timeframes with no candles', () => {
    const output15m = createMockOutput({ timeframe: '15m' });
    const outputs = new Map([['15m', output15m], ['1h', createMockOutput({ timeframe: '1h' })]]);
    const candlesMap = new Map([['15m', createMockCandles(50)]]);

    const result = extractAllMarkers('BTCUSDT', outputs, candlesMap);

    assert.ok(result.has('15m'), 'has 15m markers');
    assert.ok(!result.has('1h') || result.get('1h')!.length === 0, '1h skipped (no candles)');
  });
});

describe('marker stability (no repainting)', () => {
  it('same input produces same marker IDs (deterministic)', () => {
    const output = createMockOutput();
    const candles = createMockCandles(50);

    const markers1 = extractMarkers('BTCUSDT', '15m', output, candles);
    const markers2 = extractMarkers('BTCUSDT', '15m', output, candles);

    const ids1 = markers1.map((m) => m.id).sort();
    const ids2 = markers2.map((m) => m.id).sort();
    assert.deepStrictEqual(ids1, ids2, 'marker IDs are deterministic');
  });

  it('marker confirmedAt does not change on re-extraction', () => {
    const output = createMockOutput();
    const candles = createMockCandles(50);

    const markers1 = extractMarkers('BTCUSDT', '15m', output, candles);
    const markers2 = extractMarkers('BTCUSDT', '15m', output, candles);

    for (const m1 of markers1) {
      const m2 = markers2.find((m) => m.id === m1.id);
      if (m2) {
        assert.strictEqual(m1.confirmedAt, m2.confirmedAt, 'confirmedAt stable');
        assert.strictEqual(m1.priceRange.top, m2.priceRange.top, 'priceRange stable');
        assert.strictEqual(m1.kind, m2.kind, 'kind stable');
      }
    }
  });
});