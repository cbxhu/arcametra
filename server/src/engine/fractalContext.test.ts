import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { EngineOutput } from './ictSmc.js';
import { buildFractalAnalysis } from './fractalContext.js';
import type { EngineMarker } from './markers.js';

function output(timeframe: string, trend: EngineOutput['trend'], levels: EngineOutput['levels'] = []): EngineOutput {
  return {
    symbol: 'XAUUSD', timeframe, trend, levels, zones: [], liquidity: [],
    structure: [], setups: [],
    news: { state: 'none', eventTitle: null, eventTimeUtc: null, minutesUntil: null, blocked: false },
  };
}

describe('buildFractalAnalysis', () => {
  it('links each timeframe to the nearest available higher timeframe', () => {
    const result = buildFractalAnalysis(new Map([
      ['1m', output('1m', 'bullish')],
      ['15m', output('15m', 'bearish')],
      ['4h', output('4h', 'bullish')],
    ]), '1m');

    assert.equal(result.contexts['1m'].parentTimeframe, '15m');
    assert.equal(result.contexts['15m'].parentTimeframe, '4h');
    assert.equal(result.contexts['4h'].parentTimeframe, null);
  });

  it('classifies a lower-timeframe concept inside its parent dealing range', () => {
    const parent = output('4h', 'bearish', [
      { type: 'swing_high', price: 2100 },
      { type: 'swing_low', price: 2000 },
    ]);
    const child = output('15m', 'bullish');
    child.zones.push({
      type: 'ob', top: 2070, bottom: 2060, direction: 'long',
      mitigated: false, startTs: '2026-01-01T00:00:00.000Z',
    });

    const result = buildFractalAnalysis(new Map([['15m', child], ['4h', parent]]), '15m');
    const zone = result.contexts['15m'].concepts.find((concept) => concept.kind === 'order_block');

    assert.ok(zone);
    assert.equal(zone.scope, 'internal');
    assert.equal(zone.parentTimeframe, '4h');
    assert.equal(zone.alignment, 'countertrend');
  });

  it('does not invent a parent range when parent swing boundaries are missing', () => {
    const result = buildFractalAnalysis(new Map([
      ['1m', output('1m', 'bullish')],
      ['15m', output('15m', 'range')],
    ]), '1m');

    assert.equal(result.contexts['1m'].concepts.length, 0);
    assert.equal(result.contexts['1m'].dealingRange, null);
  });

  it('keeps lower-timeframe signals even when they conflict with parent trend', () => {
    const child = output('1m', 'bullish');
    child.zones.push({
      type: 'fvg', top: 101, bottom: 100, direction: 'long',
      mitigated: false, startTs: '2026-01-01T00:00:00.000Z',
    });
    const parent = output('15m', 'bearish', [
      { type: 'swing_high', price: 110 },
      { type: 'swing_low', price: 90 },
    ]);

    const result = buildFractalAnalysis(new Map([['1m', child], ['15m', parent]]), '1m');
    assert.equal(result.contexts['1m'].concepts.length, 1);
    assert.equal(result.contexts['1m'].concepts[0].alignment, 'countertrend');
  });

  it('keeps a 1h liquidity pool attached to 1h instead of duplicating it on 1m', () => {
    const poolMarker: EngineMarker = {
      id: 'pool-1h',
      kind: 'liquidity_pool_1h',
      timeframe: '1h',
      direction: 'short',
      priceRange: { top: 100, bottom: 100, mid: 100 },
      timeRange: { start: '2026-01-01T00:00:00.000Z', end: null },
      status: 'fresh',
      confirmedAt: '2026-01-01T00:00:00.000Z',
      reason: '1h buy-side liquidity pool',
      poolStatus: 'untouched',
    };
    const result = buildFractalAnalysis(new Map([
      ['1m', output('1m', 'bullish')],
      ['15m', output('15m', 'range')],
      ['1h', output('1h', 'bearish')],
      ['4h', output('4h', 'bullish', [
        { type: 'swing_high', price: 110 },
        { type: 'swing_low', price: 90 },
      ])],
    ]), '1m', new Map([
      ['1m', [poolMarker]],
      ['1h', [poolMarker]],
    ]));

    assert.equal(result.contexts['1m'].concepts.some((concept) => concept.id === 'pool-1h'), false);
    const pool = result.contexts['1h'].concepts.find((concept) => concept.id === 'pool-1h');
    assert.ok(pool);
    assert.equal(pool.parentTimeframe, '4h');
    assert.equal(pool.scope, 'internal');
  });

  it('preserves CISD and MSS as distinct concepts inside the parent range', () => {
    const parent = output('15m', 'bearish', [
      { type: 'swing_high', price: 110 },
      { type: 'swing_low', price: 90 },
    ]);
    const child = output('1m', 'bullish');
    const markerBase = {
      timeframe: '1m',
      direction: 'long' as const,
      priceRange: { top: 100, bottom: 100, mid: 100 },
      timeRange: { start: '2026-01-01T00:00:00.000Z', end: null },
      status: 'fresh' as const,
      confirmedAt: '2026-01-01T00:01:00.000Z',
      htfTrend: 'bearish' as const,
    };
    const markers: EngineMarker[] = [
      { ...markerBase, id: 'cisd-1', kind: 'cisd', reason: 'Bullish CISD' },
      { ...markerBase, id: 'mss-1', kind: 'mss', reason: 'Bullish MSS' },
    ];

    const result = buildFractalAnalysis(
      new Map([['1m', child], ['15m', parent]]),
      '1m',
      new Map([['1m', markers]]),
    );
    const concepts = result.contexts['1m'].concepts;

    assert.equal(concepts.find((concept) => concept.id === 'cisd-1')?.kind, 'cisd');
    assert.equal(concepts.find((concept) => concept.id === 'mss-1')?.kind, 'mss');
    assert.equal(concepts.every((concept) => concept.scope === 'internal'), true);
    assert.equal(concepts.every((concept) => concept.alignment === 'countertrend'), true);
  });

  it('uses the nearest valid higher dealing range and gives 1d its own range', () => {
    const range1d = output('1d', 'bullish', [
      { type: 'swing_high', price: 110 },
      { type: 'swing_low', price: 90 },
    ]);
    const marker = (id: string, timeframe: string, price: number): EngineMarker => ({
      id,
      kind: 'internal_trigger',
      timeframe,
      direction: 'neutral',
      priceRange: { top: price, bottom: price, mid: price },
      timeRange: { start: '2026-01-01T00:00:00.000Z', end: null },
      status: 'fresh',
      confirmedAt: '2026-01-01T00:00:00.000Z',
      reason: 'Test concept',
    });
    const result = buildFractalAnalysis(
      new Map([
        ['1h', output('1h', 'range')],
        ['4h', output('4h', 'range')],
        ['1d', range1d],
      ]),
      '1h',
      new Map([
        ['1h', [marker('1h-concept', '1h', 100)]],
        ['4h', [marker('4h-concept', '4h', 105)]],
        ['1d', [marker('1d-concept', '1d', 95)]],
      ]),
    );

    for (const [timeframe, id] of [['1h', '1h-concept'], ['4h', '4h-concept'], ['1d', '1d-concept']] as const) {
      const context = result.contexts[timeframe];
      const concept = context.concepts.find((item) => item.id === id);
      assert.ok(concept);
      assert.equal(context.rangeTimeframe, '1d');
      assert.equal(context.scopeRange?.high, 110);
      assert.equal(context.scopeRange?.low, 90);
      assert.equal(concept.scopeRangeTimeframe, '1d');
      assert.equal(concept.scope, 'internal');
    }
  });

  it('keeps unknown only when neither a higher nor local dealing range exists', () => {
    const child = output('1h', 'range');
    child.zones.push({
      type: 'fvg', top: 101, bottom: 100, direction: 'long',
      mitigated: false, startTs: '2026-01-01T00:00:00.000Z',
    });
    const result = buildFractalAnalysis(new Map([['1h', child]]), '1h');
    assert.equal(result.contexts['1h'].concepts[0].scope, 'unknown');
    assert.equal(result.contexts['1h'].rangeTimeframe, null);
  });

});
