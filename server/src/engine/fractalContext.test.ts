import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { EngineOutput } from './ictSmc.js';
import { buildFractalAnalysis } from './fractalContext.js';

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
});
