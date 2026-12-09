import { Router, type Request, type Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  getCalendarSnapshot,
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
 * Served entirely from memory (zero Supabase calls). The snapshot is refreshed
 * through /api/cron/tick every 2 hours (TTL); this endpoint never initiates
 * a network fetch itself.
 *
 * Response includes a `cacheAgeMs` field so the UI can show data age.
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

    const snapshot = getCalendarSnapshot();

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
      const snapshot = getCalendarSnapshot();
      res.json({
        ok: true,
        count: snapshot.count,
        lastRefreshedAt: snapshot.lastRefreshedAt,
        stale: snapshot.stale,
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
