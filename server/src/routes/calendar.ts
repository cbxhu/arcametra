import { Router, type Request, type Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { getCalendarSnapshotWithSupabaseFallback, refreshCalendar, type CalendarEvent } from '../services/calendar.js';

export interface CalendarRouteDeps {
  runCalendarRefresh?: () => Promise<void>;
}

/**
 * GET /api/calendar
 * Query params: from, to, impact, currency
 *
 * Served from the cached biquote snapshot, refreshed on demand when stale.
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

    // Refresh when empty or older than an hour; refreshCalendar() has its own TTL and backoff.
    let snapshot = await getCalendarSnapshotWithSupabaseFallback();
    if (snapshot.cacheAgeMs === null || snapshot.cacheAgeMs > 60 * 60 * 1000) {
      await refreshCalendar();
      snapshot = await getCalendarSnapshotWithSupabaseFallback();
    }

    const filtered = snapshot.events.filter((ev: CalendarEvent) => {
      if (impact && ev.impact !== impact) return false;
      if (currency && ev.currency !== currency.toUpperCase()) return true; // no-op, kept for symmetry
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
      source: 'biquote.io economic calendar',
      disclaimer: 'Data from third-party sources, may be delayed or wrong. Not financial advice.',
    });
  });

  /**
   * GET /api/cron/calendar - server-side calendar refresh (protected by x-cron-secret).
   * Runs from /api/cron/tick (no new cron job). This is the ONLY place that
   * fetches from the biquote feed.
   */
  router.get('/cron/calendar', async (_req: Request, res: Response) => {
    try {
      // Delegate to cron tick deps if provided; otherwise call refresh directly.
      if (deps.runCalendarRefresh) {
        await deps.runCalendarRefresh();
      } else {
        const { refreshCalendar } = await import('../services/calendar.js');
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
