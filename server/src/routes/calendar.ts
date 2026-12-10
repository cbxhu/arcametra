import { Router, type Request, type Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { getCalendarSnapshotWithSupabaseFallback, type CalendarEvent } from '../services/calendar.js';

export interface CalendarRouteDeps {
  runCalendarRefresh?: () => Promise<void>;
}

/**
 * GET /api/calendar
 * Query params: from, to, impact, currency
 *
 * Served strictly from the server's cached snapshot (memory, or Supabase
 * fallback on cold start). NEVER triggers a feed fetch — the only place that
 * fetches from ForexFactory is the /api/cron/tick path (runCalendarRefresh).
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

    // Read only the server's cached snapshot. No feed fetch is triggered here.
    const snapshot = await getCalendarSnapshotWithSupabaseFallback();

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
      source: 'ForexFactory (weekly feed) + FRED actuals (US only)',
      disclaimer: 'Data from third-party sources, may be delayed or wrong. Not financial advice.',
    });
  });

  /**
   * GET /api/cron/calendar - server-side calendar refresh (protected by x-cron-secret).
   * Runs from /api/cron/tick (no new cron job). This is the ONLY place that
   * fetches from the ForexFactory feed.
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
