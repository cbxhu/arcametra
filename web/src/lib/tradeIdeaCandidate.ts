import type { EngineSetup, EntryModelCandidate } from './api.js';

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasCompleteProjectedPlan(candidate: EntryModelCandidate): boolean {
  return Boolean(
    candidate.entryZone &&
    isFiniteNumber(candidate.entryZone.top) &&
    isFiniteNumber(candidate.entryZone.bottom) &&
    candidate.entryZone.top >= candidate.entryZone.bottom &&
    isFiniteNumber(candidate.invalidation) &&
    isFiniteNumber(candidate.target),
  );
}

/**
 * Select the single plan shown in the trade-idea card and on the chart.
 * A server-validated setup always wins. If live validation did not produce
 * an executable setup, show the best complete selected-timeframe projection
 * without changing server-side billing or presenting it as actionable.
 */
export function selectPrimaryTradeCandidate(
  setups: EngineSetup[],
  candidates: EntryModelCandidate[],
): EntryModelCandidate | null {
  if (setups.length === 1) {
    const setup = setups[0];
    const matching = candidates.find((candidate) =>
      candidate.status === 'confirmed' &&
      candidate.direction === setup.direction &&
      hasCompleteProjectedPlan(candidate),
    );
    if (matching) return matching;

    return {
      model: 'sweep_mss_fvg',
      label: 'Validated setup',
      direction: setup.direction,
      status: 'confirmed',
      score: setup.confidence ?? 70,
      entryZone: setup.entryZone ?? { top: setup.entry, bottom: setup.entry },
      invalidation: setup.stop,
      target: setup.targets.find(isFiniteNumber) ?? null,
      targetSource: setup.targetSource,
      reasons: ['One selected-timeframe setup passed server validation.'],
    };
  }

  return [...candidates]
    .filter(hasCompleteProjectedPlan)
    .sort((a, b) => b.score - a.score)[0] ?? null;
}
