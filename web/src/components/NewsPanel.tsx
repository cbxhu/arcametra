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

  if (diffMs > 0) {
    if (diffMins < 60) return `in ${diffMins} min`;
    if (diffHours < 24) return `in ${diffHours} h`;
    return `in ${diffDays} d`;
  }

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

  const importanceVariant = (importance: number) => {
    if (importance === 3) return 'text-red-400 bg-red-500/10 border-red-500/20 badge-pulse';
    if (importance === 2) return 'text-amber-400 bg-amber-500/10 border-amber-500/20';
    return 'text-slate-400 bg-slate-500/10 border-slate-500/20';
  };

  return (
    <section className="alive-card p-0">
      {/* Header */}
      <div className="p-6 border-b border-border/50 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
              <span className="text-white text-xs font-bold">N</span>
            </div>
            <h2 className="text-xl font-bold text-gradient">Market News</h2>
          </div>
          <p className="text-muted text-sm">
            Economic calendar events and headlines affecting gold, crypto, and crude oil.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadNews()}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-surface border border-border text-sm font-semibold hover:bg-accent/10 hover:border-accent transition-all duration-200 active:scale-95"
        >
          <RefreshCw className="w-4 h-4" />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="p-6 mb-4 flex items-start gap-3 bg-red-500/10 border border-red-500/20 rounded-xl">
          <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm text-red-400 font-medium">{error}</p>
            <button
              type="button"
              onClick={() => void loadNews()}
              className="mt-2 text-xs text-red-400 hover:underline font-medium"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="field-group">
          <span className="block text-xs font-semibold text-muted mb-2 uppercase tracking-wider">Markets</span>
          <select
            value={filterMarkets}
            onChange={(e) => setFilterMarkets(e.target.value as string)}
            className="w-full px-4 py-3 rounded-xl bg-surface border border-border text-sm focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all duration-200"
          >
            <option value="all">All Markets</option>
            <option value="gold">Gold (XAUUSD)</option>
            <option value="crude">Crude Oil</option>
            <option value="crypto">Crypto (BTC/ETH)</option>
          </select>
        </div>
        <div className="field-group">
          <span className="block text-xs font-semibold text-muted mb-2 uppercase tracking-wider">Min Importance</span>
          <select
            value={filterImportance ?? ''}
            onChange={(e) =>
              setFilterImportance(e.target.value ? Number(e.target.value) : null)
            }
            className="w-full px-4 py-3 rounded-xl bg-surface border border-border text-sm focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all duration-200"
          >
            <option value="">Any Importance</option>
            <option value={1}>1 — Low</option>
            <option value={2}>2 — Medium</option>
            <option value={3}>3 — High</option>
          </select>
        </div>
        <div className="field-group flex flex-col justify-end">
          <span className="block text-xs font-semibold text-muted mb-2 uppercase tracking-wider">Results</span>
          <span className="px-4 py-3 rounded-xl bg-surface border border-border text-sm font-semibold text-text">
            {filteredItems.length} of {total}
          </span>
        </div>
      </div>

      {loading && (
        <div className="p-12 flex flex-col items-center justify-center">
          <div className="w-10 h-10 border-4 border-border border-t-accent rounded-full animate-spin mb-4" />
          <p className="text-muted text-sm">Loading news...</p>
        </div>
      )}

      {!loading && filteredItems.length === 0 && (
        <div className="p-16 text-center">
          <div className="placeholder-box h-48 flex flex-col items-center justify-center gap-3">
            <Info className="w-10 h-10 text-muted mx-auto" />
            <p className="text-lg text-muted font-medium">No news items found.</p>
            <p className="text-muted text-sm">Try adjusting your market or importance filters.</p>
          </div>
        </div>
      )}

      <div className="p-6 space-y-3">
        {filteredItems.map((item) => {
          const hasEventTime = Boolean(item.event_time);
          const displayTime = hasEventTime
            ? formatEventTime(item.event_time)
            : formatRelative(item.published_at);
          const isUpcoming = hasEventTime && new Date(item.event_time!) > new Date();
          const marketTag = item.markets[0] || 'all';
          const marketInfo = MARKET_LABELS[marketTag] || { label: 'All', icon: Info };

          const MarketIcon = marketInfo.icon;

          return (
            <article
              key={item.id}
              className="group relative overflow-hidden rounded-2xl border border-border bg-surface transition-all duration-300 hover:border-accent/60 hover:shadow-xl hover:shadow-accent/10 hover:-translate-y-1"
            >
              {/* Importance accent border */}
              <div
                className={`absolute -top-1 -left-1 -right-1 h-1 bg-gradient-to-r from-transparent ${
                  item.importance === 3
                    ? 'via-red-400 to-red-400'
                    : item.importance === 2
                      ? 'via-amber-400 to-amber-400'
                      : 'via-accent to-accent'
                }`}
              />

              <div className="p-5">
                <div className="flex flex-wrap items-start gap-2 mb-3">
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-tighter ${
                      item.lean === 'bullish'
                        ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                        : item.lean === 'bearish'
                          ? 'text-red-400 bg-red-500/10 border-red-500/20'
                          : 'text-slate-400 bg-slate-500/10 border-slate-500/20'
                    }`}
                  >
                    {LEARN_LABELS[item.lean]}
                  </span>
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-tighter ${importanceVariant(
                      item.importance,
                    )}`}
                  >
                    {IMPORTANCE_LABELS[item.importance]}
                  </span>
                  {isUpcoming && (
                    <span className="ml-auto px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-tighter text-blue-400 bg-blue-500/10 border-blue-500/20 badge-pulse-blue">
                      Upcoming
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 mb-3 text-xs">
                  {item.markets.map((m) => (
                    <span
                      key={m}
                      className="px-3 py-1 rounded-lg bg-surface/50 border border-border/50 text-muted text-xs font-medium uppercase tracking-tighter"
                    >
                      {m.toUpperCase()}
                    </span>
                  ))}
                </div>

                <h3 className="text-lg font-bold text-text mb-2 group-hover:text-accent transition-colors duration-200 line-clamp-2">
                  {item.title}
                </h3>

                {item.summary && (
                  <p className="text-muted text-sm mb-4 line-clamp-2 leading-relaxed">
                    {item.summary}
                  </p>
                )}

                <div className="flex items-center justify-between pt-4 border-t border-border/50">
                  <div className="flex items-center gap-2 text-xs text-muted">
                    <Clock className="w-3 h-3" />
                    <span>{displayTime}</span>
                    <span className="mx-1 opacity-50">•</span>
                    <span>{item.source}</span>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-3 py-2 bg-gradient-to-r from-accent to-blue-600 text-slate-900 rounded-xl text-xs font-bold shadow-lg shadow-accent/25 hover:shadow-accent/40 hover:-translate-y-0.5 transition-all duration-200 active:scale-95"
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
