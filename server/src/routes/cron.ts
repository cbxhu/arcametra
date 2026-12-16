import { Router, type Request, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { downgradeExpiredPlans } from '../services/plans.js';
import { tickFetchAndStore } from '../services/marketData.js';
import { runPaymentWatcher, type PaymentWatcherSummary } from '../services/payments.js';
import { refreshCalendar } from '../services/calendar.js';
import { computeAllMarketOverviews } from '../services/marketOverview.js';
import { cleanupExpiredTelegramLinkCodes } from '../routes/telegram.js';

export interface CronRouteDeps {
  runPayments?: () => Promise<PaymentWatcherSummary>;
  runCalendarRefresh?: () => Promise<void>;
  runMarketOverviewCompute?: () => Promise<{ computed: string[]; skipped: string[]; errors: string[] }>;
}

export async function handleTick(
  _req: Request,
  res: Response,
  deps?: CronRouteDeps,
): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    res.status(503).json({ error: 'supabase_not_configured' });
    return;
  }

  let result: Awaited<ReturnType<typeof tickFetchAndStore>> | null = null;
  let tickError: Error | null = null;

  try {
    result = await tickFetchAndStore(supabase);
  } catch (err) {
    tickError = err instanceof Error ? err : new Error('Tick job failed');
  }

  // Refresh economic calendar from the biquote feed (non-fatal if it fails).
  if (deps?.runCalendarRefresh) {
    try {
      await deps.runCalendarRefresh();
    } catch (err) {
      console.warn('[calendar] cron tick refresh failed:', err);
    }
  }

  // Compute market overviews for all 7 markets (non-fatal if it fails).
  // This runs after the tick so we have fresh 15m candles.
  let marketOverviewResult: Awaited<ReturnType<typeof computeAllMarketOverviews>> | null = null;
  if (deps?.runMarketOverviewCompute) {
    try {
      marketOverviewResult = await deps.runMarketOverviewCompute();
      console.warn(
        `[marketOverview] tick compute: computed=${marketOverviewResult.computed.join(', ') || 'none'} ` +
        `skipped=${marketOverviewResult.skipped.join(', ') || 'none'} ` +
        `errors=${marketOverviewResult.errors.join(', ') || 'none'}`,
      );
    } catch (err) {
      console.warn('[marketOverview] cron tick compute failed:', err instanceof Error ? err.message : err);
    }
  }

  if (tickError) {
    res.status(500).json({
      error: 'tick_failed',
      message: tickError.message,
    });
    return;
  }

  res.json({
    ok: true,
    signalsCreated: result?.signalsCreated ?? 0,
    delayed: result?.delayed ?? [],
    errors: result?.errors ?? [],
    marketOverview: marketOverviewResult
      ? {
          computed: marketOverviewResult.computed,
          skipped: marketOverviewResult.skipped,
          errors: marketOverviewResult.errors,
        }
      : null,
    timestamp: new Date().toISOString(),
  });
}

export function createCronRouter(deps: CronRouteDeps = {}) {
  const router = Router();

  router.get('/downgrade', async (_req: Request, res: Response) => {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    try {
      const downgraded = await downgradeExpiredPlans(supabase);
      res.json({ ok: true, downgraded, timestamp: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({
        error: 'downgrade_failed',
        message: err instanceof Error ? err.message : 'Failed to downgrade expired plans',
      });
    }
  });

  router.get('/payments', async (_req: Request, res: Response) => {
    try {
      let summary: PaymentWatcherSummary;
      if (deps.runPayments) {
        summary = await deps.runPayments();
      } else {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'supabase_not_configured' });
          return;
        }
        summary = await runPaymentWatcher(supabase);
      }

      res.json({
        ok: true,
        ...summary,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        error: 'payment_watcher_failed',
        message: err instanceof Error ? err.message : 'Payment watcher failed',
      });
    }
  });

  router.get('/tick', (_req, res) => void handleTick(_req, res, deps));

  router.get('/cleanup-telegram-codes', async (_req: Request, res: Response) => {
    try {
      const deleted = await cleanupExpiredTelegramLinkCodes();
      res.json({ ok: true, deleted, timestamp: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({
        error: 'cleanup_failed',
        message: err instanceof Error ? err.message : 'Failed to cleanup expired telegram link codes',
      });
    }
  });

  return router;
}
