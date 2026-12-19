import type { EngineSetup, EngineMarketQuote } from './ictSmc.js';
import type { EntryModelCandidate } from './entryModelScanner.js';

export type SetupLifecycleStatus =
  | 'pending'
  | 'poi_touched'
  | 'invalidated'
  | 'stop_hit'
  | 'target_hit'
  | 'expired'
  | 'unavailable';

export interface SetupLifecycleRecord {
  setupIndex: number;
  direction: EngineSetup['direction'];
  status: SetupLifecycleStatus;
  terminal: boolean;
}

export interface LiveSetupScan {
  setups: EngineSetup[];
  candidates: EntryModelCandidate[];
  rejectedSetups: number;
  rejectedCandidates: number;
  lifecycle: SetupLifecycleRecord[];
}

const TIMEFRAME_MS: Record<string, number> = {
  '1m': 60_000,
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  '1d': 24 * 60 * 60_000,
};
const MAX_SETUP_AGE_BARS = 12;

function classifySetup(
  setup: EngineSetup,
  quote: EngineMarketQuote,
  timeframe?: string,
): SetupLifecycleStatus {
  const firstTarget = setup.targets[0];
  if (!Number.isFinite(setup.entry) || !Number.isFinite(setup.stop) || !Number.isFinite(firstTarget)) {
    return 'invalidated';
  }

  // Use the CHoCH timestamp as setup birth. Twelve bars matches the engine's
  // existing structure-recency window; unknown/legacy timestamps are not guessed.
  const barMs = timeframe ? TIMEFRAME_MS[timeframe] : undefined;
  if (setup.formedAt && barMs) {
    const formedAtMs = Date.parse(setup.formedAt);
    const quoteAtMs = Date.parse(quote.timestamp);
    if (Number.isFinite(formedAtMs) && Number.isFinite(quoteAtMs) &&
        quoteAtMs - formedAtMs > MAX_SETUP_AGE_BARS * barMs) {
      return 'expired';
    }
  }

  if (setup.direction === 'long') {
    if (quote.bid <= setup.stop) return 'stop_hit';
    if (quote.bid >= firstTarget) return 'target_hit';
    if (setup.entryZone) {
      const { top, bottom } = setup.entryZone;
      if (![top, bottom].every(Number.isFinite) || top < bottom || quote.ask < bottom) {
        return 'invalidated';
      }
      return quote.ask >= bottom && quote.bid <= top ? 'poi_touched' : 'pending';
    }
    return quote.ask < setup.entry ? 'invalidated' : 'pending';
  }

  if (quote.ask >= setup.stop) return 'stop_hit';
  if (quote.ask <= firstTarget) return 'target_hit';
  if (setup.entryZone) {
    const { top, bottom } = setup.entryZone;
    if (![top, bottom].every(Number.isFinite) || top < bottom || quote.bid > top) {
      return 'invalidated';
    }
    return quote.bid <= top && quote.ask >= bottom ? 'poi_touched' : 'pending';
  }
  return quote.bid > setup.entry ? 'invalidated' : 'pending';
}

/**
 * Classifies every setup against the latest quote. This is a deterministic
 * snapshot, not persisted trade-state history or intrabar structure confirmation.
 */
export function filterLiveSetups(
  setups: EngineSetup[],
  candidates: EntryModelCandidate[],
  quote: EngineMarketQuote,
  timeframe?: string,
): LiveSetupScan {
  if (quote.status !== 'normal' && quote.status !== 'wide') {
    return {
      setups: [],
      candidates: [],
      rejectedSetups: setups.length,
      rejectedCandidates: candidates.length,
      lifecycle: setups.map((setup, setupIndex) => ({
        setupIndex,
        direction: setup.direction,
        status: 'unavailable',
        terminal: false,
      })),
    };
  }

  const lifecycle = setups.map((setup, setupIndex): SetupLifecycleRecord => {
    const status = classifySetup(setup, quote, timeframe);
    return {
      setupIndex,
      direction: setup.direction,
      status,
      terminal: status !== 'pending' && status !== 'poi_touched' && status !== 'unavailable',
    };
  });
  const liveSetups = setups.filter((_setup, index) => {
    const status = lifecycle[index].status;
    return status === 'pending' || status === 'poi_touched';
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
    if (candidate.direction === 'long' && quote.ask < bottom) return false;
    if (candidate.direction === 'short' && quote.bid > top) return false;
    return true;
  });

  return {
    setups: liveSetups,
    candidates: liveCandidates,
    rejectedSetups: setups.length - liveSetups.length,
    rejectedCandidates: candidates.length - liveCandidates.length,
    lifecycle,
  };
}
