import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { EngineOutput } from './ictSmc.js';
import { scanProjectedEntries } from './projectedEntryScanner.js';

function output(timeframe: string, zones: EngineOutput['zones']): EngineOutput {
  return {
    symbol: 'XAUUSD',
    timeframe,
    trend: 'bullish',
    levels: [{ type: 'swing_high', price: 4020 }],
    zones,
    liquidity: [],
    structure: [],
    setups: [],
    news: { state: 'none', eventTitle: null, eventTimeUtc: null, minutesUntil: null, blocked: false },
  };
}

describe('scanProjectedEntries', () => {
  it('projects unmitigated 5m and 15m zones from a live 1m snapshot', () => {
    const timeframes = new Map<string, EngineOutput>([
      ['5m', output('5m', [{ type: 'fvg', top: 3998, bottom: 3995, direction: 'long', mitigated: false, startTs: '5m-a' }])],
      ['15m', output('15m', [{ type: 'fvg', top: 3992, bottom: 3988, direction: 'long', mitigated: false, startTs: '15m-b' }])],
    ]);
    const result = scanProjectedEntries(timeframes, 4000, '1m', '2026-12-19T08:00:00.000Z');
    assert.equal(result.length, 2);
    assert.ok(result.every((candidate) => candidate.status === 'pending'));
    assert.ok(result.every((candidate) => candidate.role === 'context_poi'));
    assert.ok(result.every((candidate) => candidate.executionTimeframe === '1m'));
    assert.deepEqual(result.map((candidate) => candidate.timeframe).sort(), ['15m', '5m']);
    assert.ok(result.every((candidate) => candidate.snapshotPrice === 4000));
  });

  it('marks a POI containing the live quote as at-price, not confirmed', () => {
    const timeframes = new Map<string, EngineOutput>([
      ['5m', output('5m', [{ type: 'fvg', top: 4002, bottom: 3998, direction: 'long', mitigated: false, startTs: '5m-a' }])],
    ]);
    const result = scanProjectedEntries(timeframes, 4000, '1m', '2026-12-19T08:00:00.000Z');
    assert.equal(result[0]?.status, 'at_price');
    assert.ok(result[0]?.reasons.some((reason) => reason.includes('confirmation')));
  });

  it('excludes mitigated zones and zones behind price', () => {
    const timeframes = new Map<string, EngineOutput>([
      ['5m', output('5m', [
        { type: 'fvg', top: 3998, bottom: 3995, direction: 'long', mitigated: true, startTs: 'used' },
        { type: 'ob', top: 4010, bottom: 4007, direction: 'long', mitigated: false, startTs: 'behind' },
      ])],
    ]);
    assert.deepEqual(scanProjectedEntries(timeframes, 4000, '1m', '2026-12-19T08:00:00.000Z'), []);
  });

  it('prioritizes 1H and 4H order blocks for a 1m analysis and ignores lower-timeframe OBs', () => {
    const timeframes = new Map<string, EngineOutput>([
      ['1m', output('1m', [{ type: 'ob', top: 3999, bottom: 3997, direction: 'long', mitigated: false, startTs: '1m-ob' }])],
      ['5m', output('5m', [{ type: 'ob', top: 3998, bottom: 3996, direction: 'long', mitigated: false, startTs: '5m-ob' }])],
      ['15m', output('15m', [{ type: 'fvg', top: 3997, bottom: 3995, direction: 'long', mitigated: false, startTs: '15m-fvg' }])],
      ['1h', output('1h', [{ type: 'ob', top: 3996, bottom: 3992, direction: 'long', mitigated: false, startTs: '1h-ob' }])],
      ['4h', output('4h', [{ type: 'ob', top: 3990, bottom: 3985, direction: 'long', mitigated: false, startTs: '4h-ob' }])],
    ]);
    const result = scanProjectedEntries(timeframes, 4000, '1m', '2026-12-19T08:00:00.000Z');
    const blocks = result.filter((candidate) => candidate.model === 'order_block');
    assert.deepEqual(blocks.map((candidate) => candidate.timeframe), ['1h', '4h']);
    assert.deepEqual(blocks.map((candidate) => candidate.priority), ['major', 'major']);
    assert.ok(blocks.every((candidate) => candidate.role === 'context_poi'));
    assert.ok(blocks.every((candidate) => candidate.executionTimeframe === '1m'));
    assert.ok(blocks.every((candidate) => candidate.reasons.some((reason) => reason.includes('not a 1m entry'))));
    assert.ok(!blocks.some((candidate) => candidate.timeframe === '1m' || candidate.timeframe === '5m' || candidate.timeframe === '15m'));
  });

  it('does not mix lower timeframes into a selected 15m execution scan', () => {
    const timeframes = new Map<string, EngineOutput>([
      ['1h', output('1h', [{ type: 'fvg', top: 3998, bottom: 3995, direction: 'long', mitigated: false, startTs: '1h-a' }])],
      ['5m', output('5m', [{ type: 'fvg', top: 3998, bottom: 3995, direction: 'long', mitigated: false, startTs: '5m-a' }])],
    ]);
    const result = scanProjectedEntries(timeframes, 4000, '15m', '2026-12-19T08:00:00.000Z');
    assert.equal(result.length, 1);
    assert.equal(result[0].timeframe, '1h');
    assert.equal(result[0].executionTimeframe, '15m');
    assert.equal(result[0].role, 'context_poi');
  });
});
