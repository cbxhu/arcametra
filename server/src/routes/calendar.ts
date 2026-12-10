import { Router, type Request, type Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  getCalendarSnapshotWithSupabaseFallback,
  refreshCalendar,
  type CalendarEvent,
} from '../services/calendar.js';

export interface CalendarRouteDeps {
  runCalendarRefresh?: () => Promise<void>;
}

/**
 * GET /api/calendar
 * Query params: from, to, impact, currency
 *
 * Served primarily from memory (zero Supabase calls on warm reads).
 * On cold start (empty memory), loads the last-good snapshot from the
 * `calendar_snapshot` Supabase row (one call, at most once per 2 hours).
 *
 * If the snapshot is empty or stale (>2h old or never fetched), triggers a
 * refresh so the first request after a deploy returns events immediately.
 *
 * Response includes `cacheAgeMs`, `stale`, `unavailable`, and `lastError`
 * fields so the UI can distinguish "no events match your filters" from
 * "calendar temporarily unavailable".
 */
export function createCalendarRouter(deps: CalendarRouteDeps = {}) {
  const router = Router();

  router.get('/calendar', async (req: AuthenticatedRequest, res: Response) => {
    const impact = req.query.impact as
      | 'high'
      | 'medium'
      | 'low'
      | 'holiday'
      | undefined;
    const currency = typeof req.query.currency === 'string' ? req.query.currency : undefined;

    // Load snapshot (memory or Supabase fallback on cold start).
    let snapshot = await getCalendarSnapshotWithSupabaseFallback();

    // If the snapshot is empty or stale, trigger a refresh.
    if (
      snapshot.events.length === 0 ||
      snapshot.stale ||
      snapshot.cacheAgeMs === null ||
      snapshot.unavailable
    ) {
      try {
        const result = await refreshCalendar();
        snapshot = result.snapshot;
      } catch {
        // Ignore refresh errors — serve whatever we have (may be empty/stale).
        snapshot = await getCalendarSnapshotWithSupabaseFallback();
      }
    }

    const filtered = snapshot.events.filter((ev: CalendarEvent) => {
      if (impact && ev.impact !== impact) return false;
      if (currency && ev.currency !== currency.toUpperCase()) return false;
      return true;
    });

    res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=60');
    res.json({
      events: filtered,
      total: snapshot.count,
      count: filtered.length,
      cacheAgeMs: snapshot.cacheAgeMs,
      lastRefreshedAt: snapshot.lastRefreshedAt,
      stale: snapshot.stale,
      unavailable: snapshot.unavailable,
      lastError: snapshot.lastError,
      source: 'ForexFactory (weekly feed) + FRED actuals (US only)',
      disclaimer: 'Data from third-party sources, may be delayed or wrong. Not financial advice.',
    });
  });

  /**
   * GET /api/cron/calendar - server-side calendar refresh (protected by x-cron-secret).
   * Runs from /api/cron/tick (no new cron job).
   */
  router.get('/cron/calendar', async (_req: Request, res: Response) => {
    try {
      if (deps.runCalendarRefresh) {
        await deps.runCalendarRefresh();
      } else {
        await refreshCalendar();
      }
      const snapshot = await getCalendarSnapshotWithSupabaseFallback();
      res.json({
        ok: true,
        count: snapshot.count,
        lastRefreshedAt: snapshot.lastRefreshedAt,
        stale: snapshot.stale,
        unavailable: snapshot.unavailable,
        lastError: snapshot.lastError,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        error: 'calendar_refresh_failed',
        message: err instanceof Error ? err.message : 'Calendar refresh failed',
      });
    }
  });

  return router;
}
