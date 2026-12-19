import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterLiveSetups } from './liveSetupDiscovery.js';
import type { EngineMarketQuote, EngineSetup } from './ictSmc.js';
import type { EntryModelCandidate } from './entryModelScanner.js';

const quote = (bid: number, ask: number, status: EngineMarketQuote['status'] = 'normal'): EngineMarketQuote => ({
  bid, ask, mid: (bid + ask) / 2, spread: ask - bid, spreadAtrRatio: 0,
  timestamp: '2026-12-19T12:00:00.000Z', ageMs: 10, status,
});
const setup = (direction: 'long' | 'short', entry: number, stop: number, target: number): EngineSetup => ({
  direction, entry,
  entryZone: direction === 'long' ? { bottom: entry - 2, top: entry + 2 } : { bottom: entry - 2, top: entry + 2 },
  stop, targets: [target], rr: 2, confidence: 80, postNews: false,
});
const candidate = (direction: 'long' | 'short', bottom: number, top: number, invalidation: number, target: number): EntryModelCandidate => ({
  model: 'fvg_mitigation', label: 'FVG mitigation', direction, status: 'confirmed', score: 75,
  entryZone: { bottom, top }, invalidation, target, reasons: [],
});

describe('filterLiveSetups', () => {
  it('keeps unpassed long and short entries and rejects entries already crossed', () => {
    const result = filterLiveSetups([
      setup('long', 100, 95, 110),
      setup('short', 110, 115, 100),
      setup('long', 105, 95, 110),
      setup('short', 95, 105, 90),
    ], [], quote(99.9, 100.1));
    assert.equal(result.setups.length, 2);
    assert.equal(result.rejectedSetups, 2);
  });

  it('keeps long and short setups while price retraces into their POI', () => {
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), entryZone: { bottom: 98, top: 102 } },
      { ...setup('short', 100, 105, 90), entryZone: { bottom: 98, top: 102 } },
    ], [], quote(99.9, 100.1));
    assert.equal(result.setups.length, 2);
    assert.equal(result.rejectedSetups, 0);
  });

  it('rejects setups only after price has traded through the far side of the POI', () => {
    const result = filterLiveSetups([
      { ...setup('long', 100, 95, 110), entryZone: { bottom: 98, top: 102 } },
      { ...setup('short', 100, 105, 90), entryZone: { bottom: 98, top: 102 } },
    ], [], quote(97.8, 97.9));
    assert.equal(result.setups.length, 1);
    assert.equal(result.setups[0].direction, 'short');
  });

  it('rejects setups whose stop or first target has already traded', () => {
    const result = filterLiveSetups([
      setup('long', 100, 95, 110),
      setup('short', 100, 105, 90),
    ], [], quote(110.1, 110.2));
    assert.equal(result.setups.length, 0);
  });

  it('rejects stale/closed quotes instead of falling back to an old candle price', () => {
    const result = filterLiveSetups([setup('long', 100, 95, 110)], [], quote(100, 100.1, 'closed'));
    assert.equal(result.setups.length, 0);
    assert.equal(result.rejectedSetups, 1);
  });

  it('removes POIs already traversed or invalidated while preserving valid developing zones', () => {
    const result = filterLiveSetups([], [
      candidate('long', 98, 99, 97, 110),
      candidate('short', 101, 102, 103, 90),
      candidate('long', 101, 102, 100, 110),
      candidate('short', 98, 99, 100, 90),
    ], quote(99.9, 100.1));
    assert.equal(result.candidates.length, 2);
    assert.equal(result.rejectedCandidates, 2);
  });
});
