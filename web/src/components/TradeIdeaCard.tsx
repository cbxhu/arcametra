import { format } from 'date-fns';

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

  const confidenceColor = confidence === 'high' ? '#26a69a' : confidence === 'medium' ? '#ffa726' : confidence === 'low' ? '#ef5350' : '#787b86';
  const biasColor = bias === 'bullish' ? '#26a69a' : bias === 'bearish' ? '#ef5350' : '#787b86';
  const directionColor = direction === 'buy' ? '#26a69a' : direction === 'sell' ? '#ef5350' : '#787b86';

  // Format price with appropriate decimals
  const fmt = (price: number | null) => price === null ? '—' : price.toFixed(price >= 1000 ? 2 : price >= 100 ? 2 : price >= 10 ? 3 : 4);

  if (dataStatus === 'unavailable') {
    return (
      <div className="trade-idea-card unavailable">
        <div className="card-header">
          <span className="market-name">{market}</span>
          <span className="status-badge unavailable">Unavailable</span>
        </div>
        <p className="unavailable-message">
          {unavailableReason === 'market_closed' ? 'Market is currently closed' :
           unavailableReason === 'no_candle_data' ? 'Unable to fetch market data' :
           'Trade idea not available for this market'}
        </p>
        <p className="last-updated">Updated {updatedTime}</p>
      </div>
    );
  }

  if (dataStatus === 'stale') {
    return (
      <div className="trade-idea-card stale">
        <div className="card-header">
          <span className="market-name">{market}</span>
          <span className="status-badge stale">Stale Data</span>
        </div>
        <p className="stale-message">Trade idea is based on data older than 45 minutes. Refreshing on next candle close.</p>
        <p className="last-updated">Updated {updatedTime}</p>
      </div>
    );
  }

  return (
    <div className="trade-idea-card">
      <div className="card-header">
        <span className="market-name">{market}</span>
        <div className="badges">
          <span className={`bias-badge ${bias}`}>{bias}</span>
          {confidence && <span className="confidence-badge" style={{ background: confidenceColor }}>{confidence}</span>}
        </div>
      </div>

      {isNewsBlocked ? (
        <div className="news-blocked">
          <span className="news-icon">⏸</span>
          <span>New setups paused for high-impact news{newsEvent}.</span>
        </div>
      ) : direction ? (
        <div className="setup-details">
          <div className="setup-row">
            <span className="setup-label">Direction</span>
            <span className="setup-value" style={{ color: directionColor }}>
              {direction === 'buy' ? 'Buy' : 'Sell'}
            </span>
          </div>
          <div className="setup-row">
            <span className="setup-label">Entry</span>
            <span className="setup-value">{fmt(entry)}</span>
          </div>
          <div className="setup-row">
            <span className="setup-label">Stop Loss</span>
            <span className="setup-value">{fmt(stop)}</span>
          </div>
          <div className="setup-row">
            <span className="setup-label">Take Profit 1</span>
            <span className="setup-value">{fmt(targets[0])}</span>
          </div>
          {targets[1] && (
            <div className="setup-row">
              <span className="setup-label">Take Profit 2</span>
              <span className="setup-value">{fmt(targets[1])}</span>
            </div>
          )}
          <div className="setup-row rr-row">
            <span className="setup-label">Risk/Reward</span>
            <span className="setup-value rr-value">1:{rr?.toFixed(1)}</span>
          </div>
        </div>
      ) : (
        <div className="no-setup">
          <p className="no-setup-message">No clear setup right now</p>
          <p className="bias-message">Bias: <span style={{ color: biasColor }}>{bias}</span></p>
          <p className="levels-hint">Watch key levels for a valid entry</p>
        </div>
      )}

      <div className="card-footer">
        <span className="last-updated">Updated {updatedTime}</span>
        <button
          className="deep-analysis-btn"
          onClick={onDeepAnalysis}
          disabled={!direction}
        >
          Deep Analysis
        </button>
      </div>
    </div>
  );
}