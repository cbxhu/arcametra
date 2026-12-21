import type { EngineCandle, EngineSetup, EngineMarketQuote } from './ictSmc.js';
import type { EntryModelCandidate } from './entryModelScanner.js';

export type SetupLifecycleStatus =
  | 'pending'
  | 'poi_touched'
  | 'invalidated'
  | 'stop_hit'
  | 'target_hit'
  | 'expired'
  | 'ambiguous'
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


/** A billable result must contain exactly one fully specified, executable plan. */
export function isActionableTradeIdea(
  setups: EngineSetup[],
  quote: EngineMarketQuote | null | undefined,
): boolean {
  if (setups.length !== 1 || !quote || (quote.status !== 'normal' && quote.status !== 'wide')) return false;
  const setup = setups[0];
  const zone = setup.entryZone;
  const target = setup.targets[0];
  if (!zone || ![setup.entry, setup.stop, target, zone.top, zone.bottom, setup.rr, setup.confidence].every(Number.isFinite)) return false;
  if (zone.top <= zone.bottom || setup.entry < zone.bottom || setup.entry > zone.top) return false;
  if (setup.direction === 'long' ? !(setup.stop < zone.bottom && target > setup.entry) : !(setup.stop > zone.top && target < setup.entry)) return false;
  const risk = Math.abs(setup.entry - setup.stop);
  const reward = Math.abs(target - setup.entry);
  const actualRr = reward / risk;
  return risk > 0 && Number.isFinite(actualRr) && actualRr >= 2 && setup.rr >= 2 && setup.confidence >= 65;
}

/** One scan produces one customer-facing trade idea, not one idea per model. */
export function selectPrimaryEntryModelCandidate(
  candidates: EntryModelCandidate[],
): EntryModelCandidate[] {
  if (candidates.length === 0) return [];
  const ranked = [...candidates].sort((a, b) =>
    b.score - a.score ||
    Number(b.status === 'confirmed') - Number(a.status === 'confirmed'));
  return [ranked[0]];
}

const TIMEFRAME_MS: Record<string, number> = {
  '1m': 60_000,
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  '1d': 24 * 60 * 60_000,
};
const MAX_SETUP_AGE_BARS = 12;

function classifyFromCandlePath(
  setup: EngineSetup,
  candles: EngineCandle[],
): SetupLifecycleStatus | null {
  if (!setup.formedAt || !setup.entryZone) return null;
  const formedAt = Date.parse(setup.formedAt);
  if (!Number.isFinite(formedAt)) return null;

  // EngineSetup records the CHoCH formation time; replay only subsequent
  // selected-timeframe candles. Do not rely on an untyped zone timestamp.
  const path = candles.filter((candle) => candle.ts.getTime() > formedAt);
  if (path.length === 0) return null;

  const { top, bottom } = setup.entryZone;
  if (![top, bottom, setup.stop, setup.targets[0]].every(Number.isFinite) || top < bottom) {
    return 'invalidated';
  }

  let touched = false;
  for (const candle of path) {
    const zoneTouched = candle.low <= top && candle.high >= bottom;
    const farEdgeCrossed = setup.direction === 'long'
      ? candle.low < bottom
      : candle.high > top;
    const stopHit = setup.direction === 'long'
      ? candle.low <= setup.stop
      : candle.high >= setup.stop;
    const targetHit = setup.direction === 'long'
      ? candle.high >= setup.targets[0]
      : candle.low <= setup.targets[0];

    // OHLC cannot reveal the order of stop and target when both are reached
    // in one bar. A far-edge breach itself is terminal: price must traverse
    // the POI boundary to reach that edge, so it is invalidated, not ambiguous.
    if ((stopHit && targetHit) || (!touched && zoneTouched && (stopHit || targetHit))) return 'ambiguous';
    if (!touched && farEdgeCrossed) return 'invalidated';
    if (!touched && targetHit) return 'invalidated'; // target passed before the POI entry
    if (!touched && stopHit) return 'invalidated'; // stop traded before the POI entry
    if (zoneTouched) touched = true;
    if (touched && stopHit) return 'stop_hit';
    if (touched && targetHit) return 'target_hit';
  }
  return touched ? 'poi_touched' : null;
}

function classifySetup(
  setup: EngineSetup,
  quote: EngineMarketQuote,
  timeframe?: string,
  candles: EngineCandle[] = [],
): SetupLifecycleStatus {
  const firstTarget = setup.targets[0];
  if (!Number.isFinite(setup.entry) || !Number.isFinite(setup.stop) || !Number.isFinite(firstTarget)) {
    return 'invalidated';
  }

  const barMs = timeframe ? TIMEFRAME_MS[timeframe] : undefined;
  if (setup.formedAt && barMs) {
    const formedAtMs = Date.parse(setup.formedAt);
    const quoteAtMs = Date.parse(quote.timestamp);
    if (Number.isFinite(formedAtMs) && Number.isFinite(quoteAtMs) &&
        quoteAtMs - formedAtMs >= MAX_SETUP_AGE_BARS * barMs) return 'expired';
  }

  const pathStatus = classifyFromCandlePath(setup, candles);
  if (pathStatus === 'ambiguous' || pathStatus === 'invalidated' ||
      pathStatus === 'stop_hit' || pathStatus === 'target_hit') return pathStatus;
  if (pathStatus === 'poi_touched') {
    if (setup.direction === 'long') {
      if (quote.bid <= setup.stop) return 'stop_hit';
      if (quote.bid >= firstTarget) return 'target_hit';
    } else {
      if (quote.ask >= setup.stop) return 'stop_hit';
      if (quote.ask <= firstTarget) return 'target_hit';
    }
    return 'poi_touched';
  }

  if (setup.direction === 'long') {
    if (quote.bid <= setup.stop) return 'stop_hit';
    if (quote.bid >= firstTarget) return 'target_hit';
    if (setup.entryZone) {
      const { top, bottom } = setup.entryZone;
      if (![top, bottom].every(Number.isFinite) || top < bottom || quote.ask < bottom) return 'invalidated';
      return quote.ask >= bottom && quote.bid <= top ? 'poi_touched' : 'pending';
    }
    return quote.ask < setup.entry ? 'invalidated' : 'pending';
  }

  if (quote.ask >= setup.stop) return 'stop_hit';
  if (quote.ask <= firstTarget) return 'target_hit';
  if (setup.entryZone) {
    const { top, bottom } = setup.entryZone;
    if (![top, bottom].every(Number.isFinite) || top < bottom || quote.bid > top) return 'invalidated';
    return quote.bid <= top && quote.ask >= bottom ? 'poi_touched' : 'pending';
  }
  return quote.bid > setup.entry ? 'invalidated' : 'pending';
}

export function filterLiveSetups(
  setups: EngineSetup[],
  candidates: EntryModelCandidate[],
  quote: EngineMarketQuote,
  timeframe?: string,
  candles: EngineCandle[] = [],
): LiveSetupScan {
  if (quote.status !== 'normal' && quote.status !== 'wide') {
    // Without a fresh executable quote, never expose a setup as live or use
    // old prices to invalidate it. Keep candle-derived model candidates as
    // context so closed/stale markets do not erase the ICT scan entirely.
    return {
      setups: [],
      candidates: selectPrimaryEntryModelCandidate(candidates),
      rejectedSetups: setups.length,
      rejectedCandidates: Math.max(0, candidates.length - 1),
      lifecycle: setups.map((setup, setupIndex) => ({
        setupIndex, direction: setup.direction, status: 'unavailable', terminal: false,
      })),
    };
  }

  const lifecycle = setups.map((setup, setupIndex): SetupLifecycleRecord => {
    const status = classifySetup(setup, quote, timeframe, candles);
    return {
      setupIndex,
      direction: setup.direction,
      status,
      terminal: !['pending', 'poi_touched', 'unavailable'].includes(status),
    };
  });
  const validLiveSetups = setups.filter((_setup, index) =>
    lifecycle[index].status === 'pending' || lifecycle[index].status === 'poi_touched');
  // A customer-facing scan has one active plan. Keep the strongest engine
  // setup rather than exposing multiple competing entries for one analysis.
  const primaryLiveSetups = [...validLiveSetups]
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 1);

  const validCandidates = candidates.filter((candidate) => {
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

  const primaryCandidate = selectPrimaryEntryModelCandidate(validCandidates);
  return {
    setups: primaryLiveSetups,
    candidates: primaryCandidate,
    rejectedSetups: setups.length - primaryLiveSetups.length,
    rejectedCandidates: candidates.length - primaryCandidate.length,
    lifecycle,
  };
}
