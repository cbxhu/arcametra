import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, DollarSign, RefreshCw, AlertCircle, Info } from 'lucide-react';
import { ApiError, fetchCalendar, type CalendarEvent } from '../lib/api';

const IMPACT_LABELS: Record<string, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  holiday: 'Holiday',
};

const IMPACT_COLORS: Record<string, string> = {
  high: '#ef4444',
  medium: '#f59e0b',
  low: '#eab308',
  holiday: '#64748b',
};

interface CalendarPanelProps {
  accessToken: string;
}

function formatTimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'shortOffset',
  });
}

function formatDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatRelativeCountdown(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const diffMs = d.getTime() - now.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 0) return 'Released';
  if (diffMins < 1) return 'Any moment';
  if (diffMins < 60) return `in ${diffMins} min`;
  const diffHours = Math.floor(diffMins / 60);
  return `in ${diffHours}h ${diffMins % 60}min`;
}

function impactChipClass(impact: string, active: boolean): string {
  if (!active) return 'bg-surface border-border text-muted';
  const base = impact === 'high' ? 'red' : impact === 'medium' ? 'amber' : impact === 'low' ? 'yellow' : 'slate';
  return `bg-${base}-500/10 text-${base}-400 border-${base}-500/20`;
}

export function CalendarPanel({ accessToken }: CalendarPanelProps) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [calendarMeta, setCalendarMeta] = useState<{
    unavailable: boolean;
    lastError: string | null;
    lastRefreshedAt: string | null;
    cacheAgeMs: number | null;
    total: number;
  } | null>(null);
  const [filterImpact, setFilterImpact] = useState<string>('all');
  const [filterCurrency, setFilterCurrency] = useState<string>('all');
  const [autoRefreshTimer, setAutoRefreshTimer] = useState<ReturnType<typeof setInterval> | null>(null);
  const tabVisible = useRef(true);

  const loadCalendar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: {
        from?: string;
        to?: string;
        impact?: 'high' | 'medium' | 'low' | 'holiday';
        currency?: string;
      } = {};

      if (filterImpact !== 'all') params.impact = filterImpact as any;
      if (filterCurrency !== 'all') params.currency = filterCurrency;

      const data = await fetchCalendar(accessToken, params);
      setEvents(data.events);
      setCalendarMeta({
        unavailable: data.unavailable,
        lastError: data.lastError,
        lastRefreshedAt: data.lastRefreshedAt,
        cacheAgeMs: data.cacheAgeMs,
        total: data.total,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.payload.message || err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load calendar');
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, filterImpact, filterCurrency]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  // Auto-refresh every 5 minutes while the tab is visible.
  useEffect(() => {
    if (!tabVisible.current) return;
    if (autoRefreshTimer) clearInterval(autoRefreshTimer);
    const timer = setInterval(() => void loadCalendar(), 5 * 60 * 1000);
    setAutoRefreshTimer(timer);
    return () => clearInterval(timer);
  }, [loadCalendar, autoRefreshTimer]);

  useEffect(() => {
    const onVisibilityChange = () => {
      tabVisible.current = !document.hidden;
      if (tabVisible.current) {
        void loadCalendar();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [loadCalendar]);

  // Group events by day in user's local timezone.
  const eventsByDay = new Map<string, CalendarEvent[]>();
  for (const ev of events) {
    const day = formatDayKey(ev.timestamp);
    const arr = eventsByDay.get(day) ?? [];
    arr.push(ev);
    eventsByDay.set(day, arr);
  }
  const sortedDays = Array.from(eventsByDay.keys()).sort((a, b) => a.localeCompare(b));

  const impactVariant = (impact: string) => {
    if (impact === 'high') return 'text-red-400 bg-red-500/10 border-red-500/20';
    if (impact === 'medium') return 'text-amber-400 bg-amber-500/10 border-amber-500/20';
    if (impact === 'low') return 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20';
    return 'text-slate-400 bg-slate-500/10 border-slate-500/20';
  };

  return (
    <section className="alive-card p-0">
      {/* Header */}
      <div className="p-6 border-b border-border/50 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-yellow-500 flex items-center justify-center shadow-lg shadow-amber/30">
              <span className="text-white text-xs font-bold">C</span>
            </div>
            <h2 className="text-xl font-bold text-gradient">Economic Calendar</h2>
          </div>
          <p className="text-muted text-sm">
            Upcoming economic events with Previous, Forecast, and Actual. Data from ForexFactory
            (weekly feed) with FRED-verified actuals for US releases.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadCalendar()}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-surface border border-border text-sm font-semibold hover:bg-accent/10 hover:border-accent transition-all duration-200 active:scale-95"
        >
          <RefreshCw className="w-4 h-4" />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {calendarMeta?.unavailable && (
        <div className="p-6 mb-4 flex items-start gap-3 bg-amber-500/10 border border-amber-500/20 rounded-xl">
          <AlertCircle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm text-amber-400 font-medium">
              Calendar temporarily unavailable
            </p>
            {calendarMeta.lastError && (
              <p className="text-sm text-amber-300/80 mt-1">
                {calendarMeta.lastError}
              </p>
            )}
            {calendarMeta.lastRefreshedAt && (
              <p className="text-xs text-amber-300/80 mt-1">
                Last updated:{' '}
                {new Date(calendarMeta.lastRefreshedAt).toLocaleString()}
              </p>
            )}
            <button
              type="button"
              onClick={() => void loadCalendar()}
              className="mt-2 text-xs text-amber-400 hover:underline font-medium"
            >
              Try again
            </button>
          </div>
        </div>
      )}
      {!calendarMeta?.unavailable && error && (
        <div className="p-6 mb-4 flex items-start gap-3 bg-red-500/10 border border-red-500/20 rounded-xl">
          <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm text-red-400 font-medium">{error}</p>
            <button
              type="button"
              onClick={() => void loadCalendar()}
              className="mt-2 text-xs text-red-400 hover:underline font-medium"
            >
              Try again
            </button>
          </div>
        </div>
      )}

      {/* Filter chips */}
      <div className="p-6 flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
        <button
          type="button"
          onClick={() => setFilterImpact('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
            filterImpact === 'all'
              ? 'bg-accent text-slate-900 border-accent'
              : 'bg-surface border-border text-muted'
          }`}
        >
          All Impact
        </button>
        {['high', 'medium', 'low', 'holiday'].map((impact) => (
          <button
            key={impact}
            type="button"
            onClick={() => setFilterImpact(impact)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${impactChipClass(impact, filterImpact === impact)}`}
          >
            {IMPACT_LABELS[impact]}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setFilterCurrency('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
            filterCurrency === 'all'
              ? 'bg-accent text-slate-900 border-accent'
              : 'bg-surface border-border text-muted'
          }`}
        >
          All Currencies
        </button>
        {['USD', 'EUR'].map((curr) => (
          <button
            key={curr}
            type="button"
            onClick={() => setFilterCurrency(curr)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              filterCurrency === curr
                ? 'bg-accent text-slate-900 border-accent'
                : 'bg-surface border-border text-muted'
            }`}
          >
            {curr}
          </button>
        ))}
      </div>

      {loading && (
        <div className="p-12 flex flex-col items-center justify-center">
          <div className="w-10 h-10 border-4 border-border border-t-accent rounded-full animate-spin mb-4" />
          <p className="text-muted text-sm">Loading calendar...</p>
        </div>
      )}

      {!loading && events.length === 0 && !calendarMeta?.unavailable && (
        <div className="p-16 text-center">
          <div className="placeholder-box h-48 flex flex-col items-center justify-center gap-3">
            <Info className="w-10 h-10 text-muted mx-auto" />
            <p className="text-lg text-muted font-medium">No calendar events found.</p>
            {calendarMeta?.total === 0 ? (
              <p className="text-muted text-sm">
                The ForexFactory feed returned no events. Try again later.
              </p>
            ) : (
              <p className="text-muted text-sm">
                Try adjusting your impact or currency filters.
              </p>
            )}
          </div>
        </div>
      )}

      <div className="p-6 space-y-4">
        {sortedDays.map((day) => {
          const dayEvents = eventsByDay.get(day) ?? [];
          return (
            <section key={day} className="space-y-2">
              <h3 className="text-xs font-semibold text-muted uppercase tracking-wider pl-2">
                {day}
              </h3>
              {dayEvents.map((ev) => {
                const isUpcoming = new Date(ev.timestamp) > new Date();
                const countdown = isUpcoming ? formatRelativeCountdown(ev.timestamp) : 'Released';
                const impactColor = IMPACT_COLORS[ev.impact] ?? '#64748b';
                return (
                  <article
                    key={ev.id}
                    className={`group relative overflow-hidden rounded-xl border border-border bg-surface transition-all duration-300 hover:border-accent/60 hover:shadow-xl hover:shadow-accent/10`}
                  >
                    <div
                      className={`absolute -top-1 -left-1 -right-1 h-1 bg-gradient-to-r from-transparent via-${impactColor} to-${impactColor}`}
                    />
                    <div className="p-4">
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <span
                          className={`text-xs font-bold ${impactColor} flex items-center gap-1`}
                        >
                          <span className="w-2 h-2 rounded-full bg-current inline-block" />
                          {IMPACT_LABELS[ev.impact]}
                        </span>
                        <span
                          className={`text-xs font-medium ${isUpcoming ? 'text-blue-400' : 'text-slate-400'} flex items-center gap-1`}
                        >
                          <Clock className="w-3 h-3 shrink-0" />
                          {formatTimeLocal(ev.timestamp)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-muted uppercase tracking-tighter w-12">
                          {ev.currency}
                        </span>
                        <h4 className="text-sm font-bold text-text line-clamp-1 flex-1 min-w-0 ml-2 group-hover:text-accent transition-colors">
                          {ev.title}
                        </h4>
                        <span
                          className={`text-xs ${isUpcoming ? 'text-blue-400 bg-blue-500/10 border-blue-500/20' : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'} px-2 py-0.5 rounded`}
                        >
                          {countdown}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="px-2 py-1.5 rounded-lg bg-surface/50 border border-border/50">
                          <div className="text-[10px] text-muted uppercase font-semibold">Previous</div>
                          <div className="text-sm font-mono text-text">{ev.previous ?? '-'}</div>
                        </div>
                        <div className="px-2 py-1.5 rounded-lg bg-surface/50 border border-border/50">
                          <div className="text-[10px] text-muted uppercase font-semibold">Forecast</div>
                          <div className="text-sm font-mono text-text">{ev.forecast ?? '-'}</div>
                        </div>
                        <div className="px-2 py-1.5 rounded-lg bg-surface/50 border border-border/50">
                          <div className="text-[10px] text-muted uppercase font-semibold">Actual</div>
                          <div className={`text-sm font-mono font-bold ${ev.actual ? 'text-emerald-600' : 'text-slate-400'}`}>
                            {ev.actual ?? '-'}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-1 text-[10px] text-muted">
                        <Info className="w-3 h-3 shrink-0" />
                        <span>{ev.source}</span>
                        <span className="mx-1 opacity-50">•</span>
                        <span>{ev.country}</span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          );
        })}
      </div>

      <p className="mt-6 text-xs text-muted text-center">
        {events.length > 0 ? 'Data from third-party sources, may be delayed or wrong. Not financial advice.' : ''}
      </p>
    </section>
  );
}
