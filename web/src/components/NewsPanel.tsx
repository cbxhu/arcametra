import { useCallback, useEffect, useState } from 'react';
import { Clock, DollarSign, RefreshCw, AlertCircle, Info } from 'lucide-react';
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

  const MARKET_LABELS: Record<string, { label: string; icon: React.FC<{ className?: string }> }> = {
    gold: { label: 'Gold', icon: DollarSign },
    crude: { label: 'Oil', icon: AlertCircle },
    crypto: { label: 'Crypto', icon: DollarSign },
  };

  return (
    <section className="card">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900 mb-1">
            <span className="mr-2 inline-block w-6 h-6 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold">
              N
            </span>
            Market News
          </h2>
          <p className="text-muted text-sm">
            Economic calendar events and headlines affecting gold, crypto, and crude oil.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadNews()}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 bg-white border border-border rounded-xl text-sm font-semibold hover:bg-surface/50 hover:border-accent transition-all active:scale-95"
        >
          <RefreshCw className="w-4 h-4" />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="p-4 mb-6 bg-red-50 border border-red-100 rounded-xl flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm text-red-700 font-medium">{error}</p>
            <button
              type="button"
              onClick={() => void loadNews()}
              className="mt-2 text-xs text-red-600 hover:underline font-medium"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        <label className="field-group">
          <span className="block text-xs font-semibold text-muted mb-2 uppercase tracking-wider">Markets</span>
          <select
            value={filterMarkets}
            onChange={(e) => setFilterMarkets(e.target.value as string)}
            className="w-full px-3 py-2.5 bg-surface border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all"
          >
            <option value="all">All Markets</option>
            <option value="gold">Gold (XAUUSD)</option>
            <option value="crude">Crude Oil</option>
            <option value="crypto">Crypto (BTC/ETH)</option>
          </select>
        </label>
        <label className="field-group">
          <span className="block text-xs font-semibold text-muted mb-2 uppercase tracking-wider">Min Importance</span>
          <select
            value={filterImportance ?? ''}
            onChange={(e) =>
              setFilterImportance(e.target.value ? Number(e.target.value) : null)
            }
            className="w-full px-3 py-2.5 bg-surface border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all"
          >
            <option value="">Any Importance</option>
            <option value={1}>1 — Low</option>
            <option value={2}>2 — Medium</option>
            <option value={3}>3 — High</option>
          </select>
        </label>
        <div className="field-group flex flex-col justify-end">
          <span className="block text-xs font-semibold text-muted mb-2 uppercase tracking-wider">Results</span>
          <span className="px-3 py-2.5 bg-surface border border-border rounded-lg text-sm font-semibold text-slate-700">
            {filteredItems.length} of {total}
          </span>
        </div>
      </div>

      {loading && (
        <div className="flex flex-col items-center justify-center py-12">
          <div className="w-8 h-8 border-4 border-border border-t-accent rounded-full animate-spin mb-3" />
          <p className="text-muted text-sm">Loading news...</p>
        </div>
      )}

      {!loading && filteredItems.length === 0 && (
        <div className="py-16 text-center">
          <Info className="w-10 h-10 text-muted mx-auto mb-3" />
          <p className="text-lg text-muted font-medium">No news items found.</p>
          <p className="text-muted text-sm">Try adjusting your market or importance filters.</p>
        </div>
      )}

      <div className="space-y-3">
        {filteredItems.map((item) => {
          const hasEventTime = Boolean(item.event_time);
          const displayTime = hasEventTime
            ? formatEventTime(item.event_time)
            : formatRelative(item.published_at);
          const isUpcoming = hasEventTime && new Date(item.event_time!) > new Date();
          const marketTag = item.markets[0] || 'all';
          const marketInfo = MARKET_LABELS[marketTag] || { label: 'All', icon: Info };

          return (
            <article
              key={item.id}
              className={`news-card group relative overflow-hidden rounded-xl border border-border bg-white transition-all hover:border-accent/50 hover:shadow-lg hover:-translate-y-1`}
            >
              {/* Importance accent border */}
              <div
                className={`absolute top-0 left-0 h-0.5 w-full bg-gradient-to-r from-transparent ${
                  item.importance === 3
                    ? 'via-red-400 to-red-400'
                    : item.importance === 2
                      ? 'via-amber-400 to-amber-400'
                      : 'via-slate-200 to-slate-200'
                }`}
              />

              <div className="p-4">
                <div className="flex flex-wrap items-start gap-2 mb-3">
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-bold uppercase tracking-tighter text-slate-700 bg-surface border border-border`}
                  >
                    {LEARN_LABELS[item.lean]}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-bold uppercase tracking-tighter ${
                      item.importance === 3
                        ? 'text-red-600 bg-red-50 border-red-100'
                        : item.importance === 2
                          ? 'text-amber-600 bg-amber-50 border-amber-100'
                          : 'text-slate-600 bg-slate-50 border-slate-100'
                    }`}
                  >
                    {IMPORTANCE_LABELS[item.importance]}
                  </span>
                  {isUpcoming && (
                    <span className="ml-auto px-2 py-0.5 rounded text-xs font-bold uppercase tracking-tighter text-blue-600 bg-blue-50 border-blue-100">
                      Upcoming
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 mb-3 text-xs">
                  {item.markets.map((m) => (
                    <span
                      key={m}
                      className="px-2 py-0.5 rounded bg-surface/50 border border-border/50 text-muted text-xs font-medium uppercase tracking-tighter"
                    >
                      {m.toUpperCase()}
                    </span>
                  ))}
                </div>

                <h3 className="text-lg font-bold text-slate-900 mb-2 group-hover:text-accent transition-colors line-clamp-2">
                  {item.title}
                </h3>

                {item.summary && (
                  <p className="text-muted text-sm mb-3 line-clamp-2 leading-relaxed">
                    {item.summary}
                  </p>
                )}

                <div className="flex items-center justify-between pt-3 border-t border-border/50">
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <Clock className="w-3 h-3" />
                    <span>{displayTime}</span>
                    <span className="mx-1">•</span>
                    <span>{item.source}</span>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-3 py-1.5 bg-accent text-slate-900 rounded-lg text-xs font-bold hover:bg-accent/90 hover:shadow-md transition-all active:scale-95"
                  >
                    Read more <span className="text-[10px]">→</span>
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <p className="mt-8 text-xs text-muted text-center">
        Disclaimer: News summaries are aggregated from public RSS feeds and economic calendar
        patterns. Not financial advice.
      </p>
    </section>
  );
}
