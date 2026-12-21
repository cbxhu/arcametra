import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { filterLiveSetups, isActionableTradeIdea, selectPrimaryEntryModelCandidate } from './liveSetupDiscovery.js';
import type { EngineCandle, EngineMarketQuote, EngineSetup } from './ictSmc.js';
import type { EntryModelCandidate } from './entryModelScanner.js';

const quote = (bid: number, ask: number, status: EngineMarketQuote['status'] = 'normal'): EngineMarketQuote => ({
  bid, ask, mid: (bid + ask) / 2, spread: ask - bid, spreadAtrRatio: 0,
  timestamp: '2026-12-19T12:00:00.000Z', ageMs: 10, status,
});
const setup = (direction: 'long' | 'short', entry: number, stop: number, target: number): EngineSetup => ({
  direction, entry,
  entryZone: { bottom: entry - 2, top: entry + 2 },
  stop, targets: [target], rr: 2, confidence: 80, postNews: false,
});
const candidate = (direction: 'long' | 'short', bottom: number, top: number, invalidation: number, target: number): EntryModelCandidate => ({
  model: 'fvg_mitigation', label: 'FVG mitigation', direction, status: 'confirmed', score: 75,
  entryZone: { bottom, top }, invalidation, target, reasons: [],
});

describe('filterLiveSetups', () => {
  it('keeps pending long and short setups and rejects already crossed legacy entries', () => {
    const result = filterLiveSetups([
      setup('long', 100, 95, 110),
      setup('short', 110, 115, 100),
      { ...setup('long', 105, 95, 110), entryZone: undefined },
      { ...setup('short', 95, 105, 90), entryZone: undefined },
    ], [], quote(99.9, 100.1));
    assert.equal(result.setups.length, 1);
    assert.equal(result.rejectedSetups, 3);
  });

  it('keeps long and short setups while price retraces into their POI and marks them touched', () => {
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), entryZone: { bottom: 98, top: 102 } },
      { ...setup('short', 100, 105, 90), entryZone: { bottom: 98, top: 102 } },
    ], [], quote(99.9, 100.1));
    assert.equal(result.setups.length, 1);
    assert.deepEqual(result.lifecycle.map((item) => item.status), ['poi_touched', 'poi_touched']);
  });

  it('marks a POI invalidated only after price trades through its far edge', () => {
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), entryZone: { bottom: 98, top: 102 } },
      { ...setup('short', 100, 105, 90), entryZone: { bottom: 98, top: 102 } },
    ], [], quote(97.8, 97.9));
    assert.equal(result.setups.length, 1);
    assert.equal(result.setups[0].direction, 'short');
    assert.equal(result.lifecycle[0].status, 'invalidated');
    assert.equal(result.lifecycle[1].status, 'pending');
  });

  it('returns one highest-confidence live engine setup', () => {
    const weaker = { ...setup('long', 100, 95, 110), confidence: 62 };
    const stronger = { ...setup('short', 110, 115, 100), confidence: 91 };
    const result = filterLiveSetups([weaker, stronger], [], quote(100, 100.1));
    assert.deepEqual(result.setups, [stronger]);
    assert.equal(result.rejectedSetups, 1);
  });

  it('records stop and target hits as terminal lifecycle states', () => {
    const result = filterLiveSetups([
      setup('long', 100, 95, 110),
      setup('short', 100, 105, 90),
    ], [], quote(110.1, 110.2));
    assert.equal(result.setups.length, 0);
    assert.deepEqual(result.lifecycle.map((item) => item.status), ['target_hit', 'stop_hit']);
    assert.ok(result.lifecycle.every((item) => item.terminal));
  });

  it('expires setups after twelve bars of their selected timeframe', () => {
    const formedAt = '2026-12-19T00:00:00.000Z';
    const expiredQuote = {
      ...quote(100, 100.1),
      timestamp: '2026-12-19T00:13:00.000Z',
    };
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), formedAt },
    ], [], expiredQuote, '1m');
    assert.equal(result.setups.length, 0);
    assert.equal(result.lifecycle[0].status, 'expired');
    assert.equal(result.lifecycle[0].terminal, true);
  });


  it('expires a 15m setup at the twelve-bar boundary instead of keeping a three-hour-old entry live', () => {
    const formedAt = '2026-12-19T00:00:00.000Z';
    const currentQuote = {
      ...quote(100, 100.1),
      timestamp: '2026-12-19T03:00:00.000Z',
    };
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), formedAt },
    ], [], currentQuote, '15m');
    assert.equal(result.setups.length, 0);
    assert.equal(result.lifecycle[0].status, 'expired');
    assert.equal(result.lifecycle[0].terminal, true);
  });

  it('does not expire a setup early on a slower selected timeframe', () => {
    const formedAt = '2026-12-19T00:00:00.000Z';
    const currentQuote = {
      ...quote(103, 103.1),
      timestamp: '2026-12-19T02:00:00.000Z',
    };
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), formedAt },
    ], [], currentQuote, '15m');
    assert.equal(result.setups.length, 1);
    assert.equal(result.lifecycle[0].status, 'pending');
  });

  it('marks setups unavailable rather than using an old candle price when quote is stale/closed', () => {
    const result = filterLiveSetups([setup('long', 100, 95, 110)], [], quote(100, 100.1, 'closed'));
    assert.equal(result.setups.length, 0);
    assert.equal(result.lifecycle[0].status, 'unavailable');
    assert.equal(result.lifecycle[0].terminal, false);
  });

  it('preserves candle-derived candidates as context when the market is closed', () => {
    const developing = candidate('long', 98, 99, 97, 110);
    const result = filterLiveSetups(
      [setup('long', 100, 95, 110)],
      [developing],
      quote(100, 100.1, 'closed'),
    );
    assert.equal(result.setups.length, 0);
    assert.deepEqual(result.candidates, [developing]);
    assert.equal(result.lifecycle[0].status, 'unavailable');
  });


  it('returns only the highest-ranked valid candidate as the single trade idea', () => {
    const lower = { ...candidate('short', 100.5, 101.5, 102.5, 90), score: 61 };
    const higher = { ...candidate('long', 98, 99, 97, 110), score: 84 };
    const result = filterLiveSetups([], [lower, higher], quote(99.9, 100.1));
    assert.deepEqual(result.candidates, [higher]);
    assert.equal(result.rejectedCandidates, 1);
  });

  it('remembers a POI touch after price has bounced away from the zone', () => {
    const formedAt = '2026-12-19T11:55:00.000Z';
    const candles: EngineCandle[] = [{
      ts: new Date('2026-12-19T11:56:00.000Z'),
      open: 104, high: 105, low: 99, close: 103, volume: 1,
    }];
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), formedAt, entryZone: { bottom: 98, top: 102 } },
    ], [], quote(103.9, 104.1), '1m', candles);
    assert.equal(result.lifecycle[0].status, 'poi_touched');
    assert.equal(result.setups.length, 1);
  });

  it('marks a setup invalidated when the candle path trades through the far POI edge', () => {
    const formedAt = '2026-12-19T11:55:00.000Z';
    const candles: EngineCandle[] = [{
      ts: new Date('2026-12-19T11:56:00.000Z'),
      open: 104, high: 105, low: 97, close: 99, volume: 1,
    }];
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), formedAt, entryZone: { bottom: 98, top: 102 } },
    ], [], quote(99.9, 100.1), '1m', candles);
    assert.equal(result.lifecycle[0].status, 'invalidated');
    assert.equal(result.setups.length, 0);
  });

  it('does not guess the order when a candle touches the POI and stop in the same bar', () => {
    const formedAt = '2026-12-19T11:55:00.000Z';
    const candles: EngineCandle[] = [{
      ts: new Date('2026-12-19T11:56:00.000Z'),
      open: 104, high: 105, low: 94, close: 99, volume: 1,
    }];
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), formedAt, entryZone: { bottom: 98, top: 102 } },
    ], [], quote(99.9, 100.1), '1m', candles);
    assert.equal(result.lifecycle[0].status, 'ambiguous');
    assert.equal(result.setups.length, 0);
  });

  it('removes POIs already traversed or invalidated while preserving valid developing zones', () => {
    const result = filterLiveSetups([], [
      candidate('long', 98, 99, 97, 110),
      candidate('short', 101, 102, 103, 90),
      candidate('long', 101, 102, 100, 110),
      candidate('short', 98, 99, 100, 90),
    ], quote(99.9, 100.1));
    assert.equal(result.candidates.length, 1);
    assert.equal(result.candidates[0].direction, 'long');
    assert.equal(result.rejectedCandidates, 3);
  });
});


test('billable trade idea requires exactly one complete live-validated plan with at least 2R', () => {
  const valid = { ...setup('long', 100, 95, 110), entryZone: { bottom: 98, top: 102 }, rr: 2, confidence: 80 };
  assert.equal(isActionableTradeIdea([valid], quote(99.9, 100.1)), true);
  assert.equal(isActionableTradeIdea([], quote(99.9, 100.1)), false);
  assert.equal(isActionableTradeIdea([valid, valid], quote(99.9, 100.1)), false);
  assert.equal(isActionableTradeIdea([valid], quote(99.9, 100.1, 'closed')), false);
  assert.equal(isActionableTradeIdea([{ ...valid, rr: 1.5 }], quote(99.9, 100.1)), false);
  assert.equal(isActionableTradeIdea([{ ...valid, stop: 99 }], quote(99.9, 100.1)), false);
});

test('confirmed candidate outranks a higher-scoring developing scenario', () => {
  const confirmed = { ...candidate('long', 98, 99, 97, 110), score: 66 };
  const developing = { ...candidate('short', 101, 102, 103, 90), status: 'developing' as const, score: 99 };
  assert.deepEqual(selectPrimaryEntryModelCandidate([developing, confirmed]), [confirmed]);
});
