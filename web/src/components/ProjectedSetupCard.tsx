import type { EntryModelCandidate } from '../lib/api.js';

interface ProjectedSetupCardProps {
  market: string;
  timeframe: string;
  primary: EntryModelCandidate | null;
  validatedSetup: boolean;
  scanStatus: 'idle' | 'snapshot' | 'closed' | 'unavailable';
  scannedAt: string | null;
}

const price = (value: number | null) => value === null || !Number.isFinite(value)
  ? '—'
  : value.toLocaleString(undefined, { maximumFractionDigits: 5 });

const directionLabel = (direction: EntryModelCandidate['direction']) =>
  direction === 'long' ? 'LONG' : 'SHORT';

function ScenarioLevels({ candidate }: { candidate: EntryModelCandidate }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <div className="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-3 min-w-0">
        <p className="text-[10px] uppercase tracking-wider text-dark-on-surface-variant">{candidate.status === 'developing' ? 'Conditional entry' : 'Entry zone'}</p>
        {candidate.entryZone ? (
          <>
            <p className="mt-1 text-sm font-semibold tabular-nums text-dark-on-surface">{price(candidate.entryZone.bottom)}</p>
            <p className="text-xs tabular-nums text-dark-on-surface-variant">{price(candidate.entryZone.top)}</p>
          </>
        ) : (
          <p className="mt-1 text-xs font-medium leading-snug text-dark-tertiary">Waiting for trigger</p>
        )}
      </div>
      <div className="rounded-xl border border-dark-error/30 bg-dark-error/5 p-3 min-w-0">
        <p className="text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Invalidation</p>
        <p className="mt-1 text-sm font-semibold tabular-nums text-dark-error">{candidate.invalidation === null ? 'Not set' : price(candidate.invalidation)}</p>
      </div>
      <div className="rounded-xl border border-dark-secondary/30 bg-dark-secondary/5 p-3 min-w-0">
        <p className="text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Liquidity target</p>
        <p className="mt-1 text-sm font-semibold tabular-nums text-dark-secondary">{candidate.target === null ? 'Not set' : price(candidate.target)}</p>
        {candidate.targetSource && (
          <p className="mt-1 text-[10px] uppercase tracking-wide text-dark-on-surface-variant">
            {candidate.targetSource.timeframe} · {candidate.targetSource.classification} liquidity
          </p>
        )}
      </div>
    </div>
  );
}

export function ProjectedSetupCard({ market, timeframe, primary, validatedSetup, scanStatus, scannedAt }: ProjectedSetupCardProps) {
  const scanLabel = scanStatus === 'snapshot' ? 'Snapshot checked'
    : scanStatus === 'closed' ? 'Market closed'
    : scanStatus === 'unavailable' ? 'Live scan unavailable'
    : 'Waiting for scan';

  return (
    <section className="mt-3 overflow-hidden rounded-2xl border border-dark-outline-variant bg-dark-surface-container shadow-lg">
      <div className="flex items-center justify-between gap-3 border-b border-dark-outline-variant px-4 py-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-dark-on-surface-variant">Arcametra trade idea</p>
          <h3 className="mt-0.5 text-base font-semibold text-dark-on-surface">{market} · {timeframe.toUpperCase()}</h3>
        </div>
        <span className="rounded-full border border-dark-tertiary/40 bg-dark-tertiary/10 px-3 py-1 text-xs font-semibold text-dark-tertiary">
          {scanStatus === 'closed' || scanStatus === 'unavailable' ? 'CANDLE SNAPSHOT'
            : validatedSetup ? 'LIVE-VALIDATED'
            : primary?.status === 'confirmed' ? 'MODEL CONFIRMED'
            : primary ? 'DEVELOPING' : 'WAITING'}
        </span>
      </div>

      {primary ? (
        <div className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className={`text-2xl font-black tracking-tight ${primary.direction === 'long' ? 'text-dark-secondary' : 'text-dark-error'}`}>
                  {directionLabel(primary.direction)}
                </span>
                <span className="rounded-md bg-dark-surface px-2 py-1 text-xs text-dark-on-surface-variant">{primary.label}</span>
              </div>
              <p className="mt-1 text-xs text-dark-on-surface-variant">{validatedSetup ? 'Actionable setup returned by the server for this selected timeframe' : primary.status === 'developing' ? 'Conditional plan · wait for the selected-timeframe trigger' : 'Model conditions confirmed · projected levels await live setup validation'}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-2xl font-bold tabular-nums text-dark-on-surface">{primary.score}<span className="text-xs font-medium text-dark-on-surface-variant">/100</span></p>
              <p className="text-[10px] uppercase tracking-wider text-dark-on-surface-variant">Setup score</p>
            </div>
          </div>

          <div className="mt-4">
            <ScenarioLevels candidate={primary} />
          </div>

          {primary.reasons.length > 0 && (
            <div className="mt-3 rounded-xl bg-dark-surface/70 px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-dark-on-surface-variant">Why this scenario ranks first</p>
              <p className="mt-1 text-sm leading-relaxed text-dark-on-surface">{primary.reasons.slice(0, 2).join(' · ')}</p>
            </div>
          )}

          <div className="mt-3 flex items-center gap-2 rounded-lg border border-dark-tertiary/30 bg-dark-tertiary/5 px-3 py-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-dark-tertiary" />
            <p className="text-xs text-dark-on-surface-variant">
              {scanStatus === 'closed'
                ? 'Market closed: this is a last-session candle snapshot, not a live-validated trade. Recheck when the market reopens.'
                : scanStatus === 'unavailable'
                  ? 'Live quote unavailable: this candle-derived scenario is context only, not a live-validated trade.'
                  : validatedSetup
                    ? 'The server validated one actionable setup for this analysis. The marked invalidation is the point where the idea is no longer valid.'
                    : primary.status === 'confirmed'
                      ? 'The model identified a complete plan on this timeframe, but it did not pass live setup validation. Treat these levels as a projection, not an active trade.'
                      : 'Conditional scenario only. Wait for the selected-timeframe trigger at the mapped entry area; invalidate beyond the marked level.'}
            </p>
          </div>

        </div>
      ) : (
        <div className="px-4 py-5">
          <p className="text-base font-semibold text-dark-on-surface">No actionable setup in this analysis</p>
          <p className="mt-1 text-sm text-dark-on-surface-variant">No confirmed, executable setup passed this analysis. Click Analyze again when you want a fresh, independent scan.</p>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-dark-outline-variant px-4 py-2 text-[11px] text-dark-on-surface-variant">
        <span>{scanLabel}{scannedAt ? ` · ${new Date(scannedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
        <span>Score is a confluence rank, not a probability</span>
      </div>
    </section>
  );
}
