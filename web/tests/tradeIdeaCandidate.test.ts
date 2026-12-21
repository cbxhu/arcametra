import assert from 'node:assert/strict';
import test from 'node:test';
import { selectPrimaryTradeCandidate } from '../src/lib/tradeIdeaCandidate.ts';
import type { EngineSetup, EntryModelCandidate } from '../src/lib/api.ts';

function candidate(overrides: Partial<EntryModelCandidate> = {}): EntryModelCandidate {
  return {
    model: 'sweep_mss_fvg',
    label: 'Sweep and displacement',
    direction: 'long',
    status: 'confirmed',
    score: 86,
    entryZone: { top: 2005, bottom: 2000 },
    invalidation: 1992,
    target: 2025,
    reasons: ['Selected-timeframe conditions confirmed.'],
    ...overrides,
  };
}

function setup(overrides: Partial<EngineSetup> = {}): EngineSetup {
  return {
    direction: 'short',
    entry: 2010,
    stop: 2020,
    targets: [1990, 1980],
    rr: 2,
    confidence: 80,
    ...overrides,
  };
}

test('shows a complete selected-timeframe projection when no live-validated setup exists', () => {
  const result = selectPrimaryTradeCandidate([], [
    candidate({ score: 61 }),
    candidate({ direction: 'short', score: 91, entryZone: { top: 2012, bottom: 2008 }, invalidation: 2020, target: 1985 }),
  ]);
  assert.ok(result);
  assert.equal(result.direction, 'short');
  assert.equal(result.score, 91);
  assert.deepEqual(result.entryZone, { top: 2012, bottom: 2008 });
  assert.equal(result.invalidation, 2020);
  assert.equal(result.target, 1985);
});

test('does not display a candidate with missing entry, invalidation or target as a complete plan', () => {
  assert.equal(selectPrimaryTradeCandidate([], [
    candidate({ invalidation: null }),
    candidate({ target: null }),
    candidate({ entryZone: null }),
  ]), null);
});

test('prefers the one server-validated setup over projected candidates', () => {
  const result = selectPrimaryTradeCandidate([setup()], [
    candidate({ direction: 'long', score: 99 }),
  ]);
  assert.ok(result);
  assert.equal(result.direction, 'short');
  assert.equal(result.label, 'Validated setup');
  assert.deepEqual(result.entryZone, { top: 2010, bottom: 2010 });
  assert.equal(result.invalidation, 2020);
  assert.equal(result.target, 1990);
});
