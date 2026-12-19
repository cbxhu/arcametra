import type { EngineSetup, EngineMarketQuote } from './ictSmc.js';
import type { EntryModelCandidate } from './entryModelScanner.js';

export interface LiveSetupScan {
  setups: EngineSetup[];
  candidates: EntryModelCandidate[];
  rejectedSetups: number;
  rejectedCandidates: number;
}

/**
 * Keep only setups whose entry has not already been crossed and whose first
 * target/stop has not already traded. Long entries use ask; short entries use
 * bid so the spread is respected at the decision boundary.
 */
export function filterLiveSetups(
  setups: EngineSetup[],
  candidates: EntryModelCandidate[],
  quote: EngineMarketQuote,
): LiveSetupScan {
  if (quote.status !== 'normal' && quote.status !== 'wide') {
    return {
      setups: [],
      candidates: [],
      rejectedSetups: setups.length,
      rejectedCandidates: candidates.length,
    };
  }

  const liveSetups = setups.filter((setup) => {
    if (!Number.isFinite(setup.entry) || !Number.isFinite(setup.stop)) return false;
    const firstTarget = setup.targets[0];
    if (!Number.isFinite(firstTarget)) return false;
    if (setup.entryZone) {
      const { top, bottom } = setup.entryZone;
      if (![top, bottom].every(Number.isFinite) || top < bottom) return false;
      // A setup remains actionable while price is above a long POI (waiting)
      // or trading inside it (mitigation). It is missed only after price
      // trades through the far edge. Short setups are symmetric.
      if (setup.direction === 'long' && quote.ask < bottom) return false;
      if (setup.direction === 'short' && quote.bid > top) return false;
    } else {
      // Compatibility for setups produced by older/custom engines without POI bounds.
      if (setup.direction === 'long' && quote.ask < setup.entry) return false;
      if (setup.direction === 'short' && quote.bid > setup.entry) return false;
    }
    if (setup.direction === 'long') {
      return quote.bid > setup.stop && quote.bid < firstTarget;
    }
    return quote.ask < setup.stop && quote.ask > firstTarget;
  });

  const liveCandidates = candidates.filter((candidate) => {
    if (!candidate.entryZone) return candidate.status === 'developing';
    const { top, bottom } = candidate.entryZone;
    if (![top, bottom].every(Number.isFinite) || top < bottom) return false;
    if (candidate.invalidation !== null) {
      if (candidate.direction === 'long' && quote.bid <= candidate.invalidation) return false;
      if (candidate.direction === 'short' && quote.ask >= candidate.invalidation) return false;
    }
    if (candidate.target !== null) {
      if (candidate.direction === 'long' && quote.bid >= candidate.target) return false;
      if (candidate.direction === 'short' && quote.ask <= candidate.target) return false;
    }
    // A long POI is missed once price has traded below its full zone; a short
    // POI is missed once price has traded above it.
    if (candidate.direction === 'long' && quote.ask < bottom) return false;
    if (candidate.direction === 'short' && quote.bid > top) return false;
    return true;
  });

  return {
    setups: liveSetups,
    candidates: liveCandidates,
    rejectedSetups: setups.length - liveSetups.length,
    rejectedCandidates: candidates.length - liveCandidates.length,
  };
}
