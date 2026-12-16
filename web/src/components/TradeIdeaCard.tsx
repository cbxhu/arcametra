import { format } from 'date-fns';
import { Badge, Chip, Button } from '../components/ui';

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
  dataStatus: 'ok' | 'stale' | 'unavailable';
  unavailableReason?: string;
  news?: {
    state: string;
    blocked: boolean;
    eventTitle?: string | null;
    minutesUntil?: number | null;
  } | null;
  onDeepAnalysis?: () => void;
}

/**
 * Trade Idea card showing direction, entry, stop, targets, RR, confidence.
 * Shows "Paused for news" when news blocks new entries.
 * Shows "No clear setup" when no valid setup exists.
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
}: TradeIdeaCardProps) {
  const isNewsBlocked = news?.blocked ?? false;
  const newsEvent = news?.eventTitle ? ` (${news.eventTitle})` : '';
  const updatedTime = format(new Date(updatedAt), 'HH:mm');

  // Format price with appropriate decimals
  const fmt = (price: number | null) => price === null ? '—' : price.toFixed(price >= 1000 ? 2 : price >= 100 ? 2 : price >= 10 ? 3 : 4);

  const biasVariant = bias === 'bullish' ? 'success' : bias === 'bearish' ? 'usage' : 'usage-accent';
  const biasLabel = bias === 'bullish' ? 'Bullish' : bias === 'bearish' ? 'Bearish' : 'Neutral';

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
        <div className="flex items-center gap-gutter-sm flex-wrap">
          <Badge variant={biasVariant}>{biasLabel}</Badge>
          {confidence && (
            <Badge variant={confidence === 'high' ? 'success' : confidence === 'medium' ? 'usage-accent' : 'usage'}
              className={confidence === 'high' ? '' : confidence === 'medium' ? 'bg-dark-tertiary/15 text-dark-tertiary border-dark-tertiary/40' : 'bg-dark-error/15 text-dark-error border-dark-error/40'}
            >
              {confidence.charAt(0).toUpperCase() + confidence.slice(1)} confidence
            </Badge>
          )}
        </div>
      </div>

      {isNewsBlocked ? (
        <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-tertiary/40 flex items-center gap-gutter-sm">
          <span className="material-symbols-outlined text-title-md text-dark-tertiary" aria-hidden="true">pause_circle</span>
          <span className="font-body text-body-md text-dark-on-surface-variant">New setups paused for high-impact news{newsEvent}.</span>
        </div>
      ) : direction ? (
        <div className="space-y-gutter-sm">
          <div className="grid grid-cols-2 gap-gutter-sm">
            <div className="p-3 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
              <span className="font-label text-label-sm text-dark-on-surface-variant">Direction</span>
              <span className="font-mono text-mono-md text-dark-primary block mt-gutter-xs">
                {direction === 'buy' ? 'Buy' : 'Sell'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
              <span className="font-label text-label-sm text-dark-on-surface-variant">Entry</span>
              <span className="font-mono text-mono-md text-dark-on-surface tabular-nums block mt-gutter-xs">
                {fmt(entry)}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
              <span className="font-label text-label-sm text-dark-on-surface-variant">Stop Loss</span>
              <span className="font-mono text-mono-md text-dark-error tabular-nums block mt-gutter-xs">
                {fmt(stop)}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
              <span className="font-label text-label-sm text-dark-on-surface-variant">Take Profit 1</span>
              <span className="font-mono text-mono-md text-dark-secondary tabular-nums block mt-gutter-xs">
                {fmt(targets[0])}
              </span>
            </div>
            {targets[1] && (
              <div className="p-3 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                <span className="font-label text-label-sm text-dark-on-surface-variant">Take Profit 2</span>
                <span className="font-mono text-mono-md text-dark-secondary tabular-nums block mt-gutter-xs">
                  {fmt(targets[1])}
                </span>
              </div>
            )}
            <div className="p-3 rounded-lg bg-dark-surface-container-low border border-dark-secondary/40">
              <span className="font-label text-label-sm text-dark-on-surface-variant">Risk/Reward</span>
              <span className="font-mono text-mono-md text-dark-secondary tabular-nums block mt-gutter-xs font-semibold">
                1:{rr?.toFixed(1)}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-gutter-lg text-center">
          <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant mb-gutter-sm" aria-hidden="true">analytics</span>
          <p className="font-body text-body-md text-dark-on-surface-variant">No clear setup right now</p>
          <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-sm">Bias: <span className="font-mono text-mono-md text-dark-primary">{biasLabel}</span></p>
          <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-xs">Watch key levels for a valid entry</p>
        </div>
      )}

      <div className="flex items-center justify-between pt-gutter-md border-t border-dark-outline-variant">
        <span className="font-mono text-label-sm text-dark-on-surface-variant tabular-nums">Updated {updatedTime}</span>
        <Button variant="secondary-accent" size="sm" onClick={onDeepAnalysis} disabled={!direction}>
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">psychology</span>
          Deep Analysis
        </Button>
      </div>
    </div>
  );
}