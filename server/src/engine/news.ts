/**
 * NEWS layer for the ICT/SMC engine.
 *
 * Pure function: given a reference time and a list of calendar events, it
 * returns the current news state. Zero network, zero Supabase, zero side
 * effects.
 *
 * States:
 *   - none:        no relevant events in the calendar
 *   - upcoming:    a high-impact event is within the upcoming window (default 30 min)
 *   - active:      we are within the active window after release (default 15 min)
 *   - settling:    past the active window, but the first 15m candle after the
 *                  release has not yet closed (handled by the engine/caller)
 *   - cleared:     enough time has passed since the last relevant event
 *   - unknown:     calendar unavailable/empty — do not block or change anything
 *
 * Only HIGH-impact USD events count by default (configurable via options).
 * All times are UTC.
 */

export type NewsState = 'none' | 'upcoming' | 'active' | 'settling' | 'cleared' | 'unknown';

export interface NewsEventLike {
  /** Event title, e.g. "Non-Farm Payrolls". */
  title: string;
  /** ISO currency code, e.g. "USD". */
  currency: string;
  /** Impact level. */
  impact: 'high' | 'medium' | 'low' | 'holiday';
  /** Event time, UTC ISO string. */
  timestamp: string;
}

export interface NewsStateResult {
  state: NewsState;
  /** The relevant event driving this state (null for none/unknown). */
  event: NewsEventLike | null;
  /** Minutes until the event (only meaningful for 'upcoming'). */
  minutesUntil: number | null;
  /** True if new entry setups should be suppressed. */
  blocked: boolean;
}

export interface NewsStateOptions {
  /** Impact levels that count (default: only 'high'). */
  impacts?: Set<'high' | 'medium' | 'low' | 'holiday'>;
  /** Currencies that count (default: only 'USD'). */
  currencies?: Set<string>;
  /** Minutes before an event to consider it "upcoming" (default: 30). */
  upcomingWindowMinutes?: number;
  /** Minutes after release to consider it "active" (default: 15). */
  activeMinutes?: number;
  /** Minutes after active window to consider it "settling" (default: 15). */
  settlingMinutes?: number;
}

/** Default options: only high-impact USD events, 30-min upcoming, 15-min active, 15-min settling. */
const DEFAULT_OPTIONS: Required<NewsStateOptions> = {
  impacts: new Set(['high']),
  currencies: new Set(['USD']),
  upcomingWindowMinutes: 30,
  activeMinutes: 15,
  settlingMinutes: 15,
};

/**
 * Determine the news state at a given reference time.
 *
 * @param nowOrCandleTime - Reference time (Date or ISO string). All comparisons are UTC.
 * @param events - Calendar events (any source; only matching impact/currency are considered).
 * @param options - Optional configuration overrides.
 * @returns NewsStateResult with state, driving event, minutes until, and blocked flag.
 */
export function newsState(
  nowOrCandleTime: Date | string,
  events: NewsEventLike[],
  options: NewsStateOptions = {},
): NewsStateResult {
  const now = typeof nowOrCandleTime === 'string' ? new Date(nowOrCandleTime) : nowOrCandleTime;
  if (!Number.isFinite(now.getTime())) {
    return { state: 'unknown', event: null, minutesUntil: null, blocked: false };
  }

  const opts: Required<NewsStateOptions> = {
    impacts: options.impacts ?? DEFAULT_OPTIONS.impacts,
    currencies: options.currencies ?? DEFAULT_OPTIONS.currencies,
    upcomingWindowMinutes: options.upcomingWindowMinutes ?? DEFAULT_OPTIONS.upcomingWindowMinutes,
    activeMinutes: options.activeMinutes ?? DEFAULT_OPTIONS.activeMinutes,
    settlingMinutes: options.settlingMinutes ?? DEFAULT_OPTIONS.settlingMinutes,
  };

  const nowMs = now.getTime();

  // Filter to relevant events: matching impact + currency, valid timestamp.
  const relevant: Array<NewsEventLike & { tsMs: number }> = [];
  for (const ev of events) {
    if (!opts.impacts.has(ev.impact)) continue;
    if (!opts.currencies.has(ev.currency)) continue;
    const tsMs = new Date(ev.timestamp).getTime();
    if (!Number.isFinite(tsMs)) continue;
    relevant.push({ ...ev, tsMs });
  }

  // No relevant events at all.
  if (relevant.length === 0) {
    return { state: 'none', event: null, minutesUntil: null, blocked: false };
  }

  // Sort by timestamp ascending.
  relevant.sort((a, b) => a.tsMs - b.tsMs);

  // --- ACTIVE / SETTLING / CLEARED: most recent past event ---
  // Check past events first: an event that just happened (active) is more
  // immediate than one coming in the future.
  let lastPast: NewsEventLike & { tsMs: number } | null = null;
  for (let i = relevant.length - 1; i >= 0; i -= 1) {
    if (relevant[i].tsMs <= nowMs) {
      lastPast = relevant[i];
      break;
    }
  }

  if (lastPast) {
    const minsSince = (nowMs - lastPast.tsMs) / 60000;

    if (minsSince >= 0 && minsSince <= opts.activeMinutes) {
      return {
        state: 'active',
        event: { title: lastPast.title, currency: lastPast.currency, impact: lastPast.impact, timestamp: lastPast.timestamp },
        minutesUntil: null,
        blocked: true,
      };
    }

    // Settling: past the active window, but still within the settling window
    // (i.e. the first 15m candle after release has not yet "cleared").
    // Upper bound is exclusive: exactly active+settling minutes is cleared.
    if (minsSince > opts.activeMinutes && minsSince < opts.activeMinutes + opts.settlingMinutes) {
      return {
        state: 'settling',
        event: { title: lastPast.title, currency: lastPast.currency, impact: lastPast.impact, timestamp: lastPast.timestamp },
        minutesUntil: null,
        blocked: true,
      };
    }

    // Cleared: enough time has passed since the last relevant event.
    return {
      state: 'cleared',
      event: { title: lastPast.title, currency: lastPast.currency, impact: lastPast.impact, timestamp: lastPast.timestamp },
      minutesUntil: null,
      blocked: false,
    };
  }

  // --- UPCOMING: nearest event in the future within the upcoming window ---
  // Only checked when there is no past event (or all past events are cleared).
  for (const ev of relevant) {
    if (ev.tsMs > nowMs) {
      const minsUntil = (ev.tsMs - nowMs) / 60000;
      if (minsUntil > 0 && minsUntil <= opts.upcomingWindowMinutes) {
        return {
          state: 'upcoming',
          event: { title: ev.title, currency: ev.currency, impact: ev.impact, timestamp: ev.timestamp },
          minutesUntil: Math.round(minsUntil),
          blocked: true,
        };
      }
      // Events are sorted; if the nearest future event is beyond the window,
      // no later event can be within it either.
      break;
    }
  }

  // No past event (all events are in the future but beyond the upcoming window).
  return { state: 'none', event: null, minutesUntil: null, blocked: false };
}
