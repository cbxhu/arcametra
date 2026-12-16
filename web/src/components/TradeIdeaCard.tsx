import { format } from 'date-fns';
import { useState } from 'react';
import { Badge, Chip, Button, Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../components/ui';

interface TradeIdeaCardProps {
  market: string;
  direction: 'buy' | 'sell' | null;
  entry: number | null;
  stop: number | null;
  targets: number[];
  rr: number | null;
  confidence: 'low' | 'medium' | 'high' | null;
  bias: 'bullish' | 'bearish' | 'range';
  explanation: string;
  updatedAt: string;
  dataStatus: 'ok' | 'stale' | 'market_closed' | 'unavailable';
  unavailableReason?: string;
  news?: {
    state: string;
    blocked: boolean;
    eventTitle?: string | null;
    minutesUntil?: number | null;
  } | null;
  onDeepAnalysis?: () => void;
  showDeepAnalysisAction?: boolean;
  deepAnalysisLoading?: boolean;
}

/**
 * Trade Idea card showing direction, entry, stop, targets, RR, confidence.
 * Shows "Paused for news" when news blocks new entries.
 * Shows "No clear setup" when no valid setup exists.
 * Deep Analysis button opens confirmation dialog before running POST /analyze.
 */
export function TradeIdeaCard({
  market,
  direction,
  entry,
  stop,
  targets,
  rr,
  confidence,
  bias,
  explanation,
  updatedAt,
  dataStatus,
  unavailableReason,
  news,
  onDeepAnalysis,
  showDeepAnalysisAction = true,
  deepAnalysisLoading = false,
}: TradeIdeaCardProps) {
  const safeTargets = Array.isArray(targets) ? targets.filter((target) => typeof target === 'number' && Number.isFinite(target)) : [];
  const isNewsBlocked = news?.blocked ?? false;
  const newsEvent = news?.eventTitle ? ` (${news.eventTitle})` : '';
  const updatedDate = new Date(updatedAt);
  const updatedTime = Number.isFinite(updatedDate.getTime()) ? format(updatedDate, 'HH:mm') : '—';

  // Format price with appropriate decimals
  const fmt = (price: number | null) => price === null ? '—' : price.toFixed(price >= 1000 ? 2 : price >= 100 ? 2 : price >= 10 ? 3 : 4);

  const biasVariant = bias === 'bullish' ? 'success' : bias === 'bearish' ? 'usage' : 'usage-accent';
  const biasLabel = bias === 'bullish' ? 'Bullish' : bias === 'bearish' ? 'Bearish' : 'Neutral';

  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleConfirmDeepAnalysis = () => {
    setConfirmOpen(false);
    onDeepAnalysis?.();
  };

  if (dataStatus === 'unavailable') {
    return (
      <div className="flex flex-col gap-gutter-md p-6">
        <div className="flex items-center justify-between">
          <span className="font-headline text-title-md text-dark-on-surface">{market}</span>
          <Badge variant="usage" className="border-dark-error/40 text-dark-error bg-dark-error/10">
            <span className="material-symbols-outlined text-title-sm" aria-hidden="true">error</span>
            Unavailable
          </Badge>
        </div>
        <p className="font-body text-body-md text-dark-on-surface-variant">
          {unavailableReason === 'market_closed' ? 'Market is currently closed' :
           unavailableReason === 'no_candle_data' ? 'Unable to fetch market data' :
           'Trade idea not available for this market'}
        </p>
        <p className="font-mono text-label-sm text-dark-on-surface-variant">Updated {updatedTime}</p>
      </div>
    );
  }

  if (dataStatus === 'stale') {
    return (
      <div className="flex flex-col gap-gutter-md p-6">
        <div className="flex items-center justify-between">
          <span className="font-headline text-title-md text-dark-on-surface">{market}</span>
          <Badge variant="usage" className="border-dark-tertiary/40 text-dark-tertiary bg-dark-tertiary/10">
            <span className="material-symbols-outlined text-title-sm" aria-hidden="true">schedule</span>
            Stale Data
          </Badge>
        </div>
        <p className="font-body text-body-md text-dark-on-surface-variant">Trade idea is based on data older than 45 minutes. Refreshing on next candle close.</p>
        <p className="font-mono text-label-sm text-dark-on-surface-variant">Updated {updatedTime}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-gutter-md p-6">
      <div className="flex items-center justify-between flex-wrap gap-gutter-sm">
        <span className="font-headline text-title-md text-dark-on-surface">{market}</span>
        {dataStatus === 'market_closed' && (
          <Badge variant="usage-accent" className="border-dark-tertiary/40 text-dark-tertiary bg-dark-tertiary/10">
            <span className="material-symbols-outlined text-title-sm" aria-hidden="true">schedule</span>
            Market Closed · Last completed candles
          </Badge>
        )}
        {direction && (
          <Badge variant={direction === 'buy' ? 'success' : 'usage'}>
            {direction === 'buy' ? 'Buy' : 'Sell'}
          </Badge>
        )}
        <Badge variant={biasVariant}>{biasLabel}</Badge>
        {isNewsBlocked && (
          <Badge variant="usage-accent" className="border-dark-tertiary/40 text-dark-tertiary bg-dark-tertiary/10">
            Paused for news{newsEvent}
          </Badge>
        )}
      </div>

      {direction && entry !== null && stop !== null ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-md">
          <div className="p-4 bg-dark-surface-container rounded-lg border border-dark-outline-variant">
            <p className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Entry</p>
            <p className="font-display text-headline-md text-dark-on-surface mt-gutter-xs tabular-nums">{fmt(entry)}</p>
          </div>
          <div className="p-4 bg-dark-surface-container rounded-lg border border-dark-outline-variant">
            <p className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Stop Loss</p>
            <p className="font-display text-headline-md text-dark-error mt-gutter-xs tabular-nums">{fmt(stop)}</p>
          </div>
          <div className="p-4 bg-dark-surface-container rounded-lg border border-dark-outline-variant">
            <p className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Target 1</p>
            <p className="font-display text-headline-md text-dark-primary mt-gutter-xs tabular-nums">{fmt(safeTargets[0] ?? null)}</p>
          </div>
          <div className="p-4 bg-dark-surface-container rounded-lg border border-dark-outline-variant">
            <p className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">R:R</p>
            <p className="font-display text-headline-md text-dark-tertiary mt-gutter-xs tabular-nums">{rr?.toFixed(2) ?? '—'}</p>
          </div>
        </div>
      ) : (
        <div className="text-center py-gutter-lg">
          <p className="font-body text-body-md text-dark-on-surface-variant">No clear setup right now</p>
          <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-sm">Bias: <span className="font-mono text-mono-md text-dark-primary">{biasLabel}</span></p>
          <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-xs">Watch key levels for a valid entry</p>
        </div>
      )}

      {safeTargets.length > 1 && direction && (
        <div className="p-4 bg-dark-surface-container rounded-lg border border-dark-outline-variant">
          <p className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider mb-gutter-sm">Additional Targets</p>
          <div className="flex flex-wrap gap-gutter-sm">
            {safeTargets.slice(1).map((t, i) => (
              <Chip key={i} variant="market">
                TP{i + 2}: {fmt(t)}
              </Chip>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between pt-gutter-md border-t border-dark-outline-variant">
        <span className="font-mono text-label-sm text-dark-on-surface-variant tabular-nums">Updated {updatedTime}</span>
        {showDeepAnalysisAction && <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary-accent" size="sm" disabled={deepAnalysisLoading}>
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">psychology</span>
              Deep analysis (uses 1 more analysis)
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-md" onClose={() => setConfirmOpen(false)}>
            <DialogHeader>
              <DialogTitle>Confirm Deep Analysis</DialogTitle>
              <DialogDescription>
                This will run a full multi-timeframe ICT/SMC analysis for <strong>{market}</strong> and save it to your history.
              </DialogDescription>
            </DialogHeader>
            <div className="p-4 space-y-4">
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                <strong>Cost:</strong> 1 analysis from your quota (Free: 3/day, Pro: 350/month, Max: Unlimited).
              </p>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Deep analysis provides an expanded market assessment and scenario details.
              </p>
              <p className="font-body text-body-sm text-dark-on-surface-variant italic">
                This is a scenario outlook, not a prediction or financial advice. Markets can move either way.
              </p>
            </div>
            <DialogFooter>
              <Button variant="ghost" size="sm" onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button variant="secondary-accent" size="sm" onClick={handleConfirmDeepAnalysis}>
                Run Deep Analysis
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>}
      </div>
    </div>
  );
}