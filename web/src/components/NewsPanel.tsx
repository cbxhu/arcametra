import { useCallback, useEffect, useState } from 'react';
import { ApiError, fetchNews, type NewsItem } from '../lib/api';

const LEARN_LABELS: Record<'bullish' | 'bearish' | 'neutral', string> = {
  bullish: 'Bullish',
  bearish: 'Bearish',
  neutral: 'Neutral',
};

const LEARN_COLORS: Record<'bullish' | 'bearish' | 'neutral', string> = {
  bullish: '#10b981',
  bearish: '#ef4444',
  neutral: '#6b7280',
};

const IMPORTANCE_LABELS: Record<number, string> = {
  1: 'Low',
  2: 'Medium',
  3: 'High',
};

const IMPORTANCE_COLORS: Record<number, string> = {
  1: '#94a3b8',
  2: '#f59e0b',
  3: '#ef4444',
};

interface NewsPanelProps {
  accessToken: string;
}

function formatRelative(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = date.getTime() - now.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  // Future dates (upcoming events)
  if (diffMs > 0) {
    if (diffMins < 60) return `in ${diffMins} min`;
    if (diffHours < 24) return `in ${diffHours} h`;
    return `in ${diffDays} d`;
  }

  // Past dates
  const pastMs = -diffMs;
  const pastMins = Math.floor(pastMs / 60000);
  const pastHours = Math.floor(pastMs / 3600000);
  const pastDays = Math.floor(pastMs / 86400000);

  if (pastMins < 1) return 'Just now';
  if (pastMins < 60) return `${pastMins}m ago`;
  if (pastHours < 24) return `${pastHours}h ago`;
  return `${pastDays}d ago`;
}

function formatEventTime(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

export function NewsPanel({ accessToken }: NewsPanelProps) {
  const [items, setItems] = useState<NewsItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterMarkets, setFilterMarkets] = useState<string>('all');
  const [filterImportance, setFilterImportance] = useState<number | null>(null);

  const loadNews = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: {
        markets?: string;
        lean?: 'bullish' | 'bearish' | 'neutral';
        importance?: number;
        limit?: number;
        offset?: number;
      } = { limit: 50 };

      if (filterMarkets !== 'all') params.markets = filterMarkets;
      if (filterImportance !== null) params.importance = filterImportance;

      const data = await fetchNews(accessToken, params);
      setItems(data.items);
      setTotal(data.total);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.payload.message || err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load news');
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, filterMarkets, filterImportance]);

  useEffect(() => {
    void loadNews();
  }, [loadNews]);

  const filteredItems = items.filter((item) => {
    if (filterMarkets !== 'all' && !item.markets.includes(filterMarkets)) return false;
    if (filterImportance !== null && item.importance < filterImportance) return false;
    return true;
  });

  return (
    <section className="card stack">
      <div className="row-between">
        <div>
          <h1>Market News</h1>
          <p className="muted-sm">
            Economic calendar events and headlines affecting gold, crypto, and crude oil.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void loadNews()}>
          Refresh
        </button>
      </div>

      {error && <p className="error-text">{error}</p>}

      <div className="controls-grid">
        <label className="field">
          <span>Markets</span>
          <select
            value={filterMarkets}
            onChange={(e) => setFilterMarkets(e.target.value as string)}
          >
            <option value="all">All</option>
            <option value="gold">Gold (XAUUSD)</option>
            <option value="crude">Crude Oil</option>
            <option value="crypto">Crypto (BTC/ETH)</option>
          </select>
        </label>
        <label className="field">
          <span>Min Importance</span>
          <select
            value={filterImportance ?? ''}
            onChange={(e) =>
              setFilterImportance(e.target.value ? Number(e.target.value) : null)
            }
          >
            <option value="">Any</option>
            <option value={1}>1 — Low</option>
            <option value={2}>2 — Medium</option>
            <option value={3}>3 — High</option>
          </select>
        </label>
      </div>

      <div className="status-box">
        <span>Showing {filteredItems.length} of {total} news items</span>
      </div>

      {loading && <p className="muted-sm">Loading news...</p>}

      {!loading && filteredItems.length === 0 && (
        <p className="muted-sm">No news items found.</p>
      )}

      <div className="news-list">
        {filteredItems.map((item) => {
          const hasEventTime = Boolean(item.event_time);
          const displayTime = hasEventTime
            ? formatEventTime(item.event_time)
            : formatRelative(item.published_at);
          const isUpcoming = hasEventTime && new Date(item.event_time!) > new Date();
          return (
            <article key={item.id} className={`news-item ${isUpcoming ? 'news-upcoming' : ''}`}>
              <div className="news-header">
                <span
                  className={`news-learn ${item.lean}`}
                  style={{ color: LEARN_COLORS[item.lean] }}
                >
                  {LEARN_LABELS[item.lean]}
                </span>
                <span
                  className="news-importance"
                  style={{
                    color: IMPORTANCE_COLORS[item.importance],
                    borderColor: IMPORTANCE_COLORS[item.importance] + '80',
                  }}
                >
                  {IMPORTANCE_LABELS[item.importance]}
                </span>
                <span className={`news-time ${isUpcoming ? 'news-time-upcoming' : ''}`}>
                  {displayTime}
                </span>
              </div>
              <h3 className="news-title">{item.title}</h3>
              {item.summary && <p className="news-summary">{item.summary}</p>}
              <div className="news-meta">
                <span className="news-source">{item.source}</span>
                <span className="news-markets">
                  {item.markets.map((m) => (
                    <span key={m} className="news-market-tag">{m}</span>
                  ))}
                </span>
              </div>
              <a href={item.url} target="_blank" rel="noopener noreferrer" className="news-link">
                Read more →
              </a>
            </article>
          );
        })}
      </div>

      <p className="muted-sm">
        Disclaimer: News summaries are aggregated from public RSS feeds and economic calendar
        patterns. Not financial advice.
      </p>
    </section>
  );
}
