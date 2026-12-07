import { Router, type Request, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { downgradeExpiredPlans } from '../services/plans.js';
import { tickFetchAndStore } from '../services/marketData.js';
import { runPaymentWatcher, type PaymentWatcherSummary } from '../services/payments.js';
import { createChannelInviteLink } from '../services/telegram.js';
import { invalidateCandlesCache } from '../routes/candles.js';
import { SUPPORTED_SYMBOLS, SUPPORTED_TIMEFRAMES } from '../config/markets.js';

export interface CronRouteDeps {
  runPayments?: () => Promise<PaymentWatcherSummary>;
}

export async function handleTick(_req: Request, res: Response): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    res.status(503).json({ error: 'supabase_not_configured' });
    return;
  }

  try {
    const result = await tickFetchAndStore(supabase);

    // Invalidate per-symbol/timeframe candle cache entries after storing fresh candles.
    // This ensures the next /api/candles read fetches from Supabase once (shared cache),
    // then serves all users from memory until the next tick.
    for (const symbol of SUPPORTED_SYMBOLS) {
      for (const timeframe of SUPPORTED_TIMEFRAMES) {
        invalidateCandlesCache(symbol, timeframe);
      }
    }

    res.json({
      ok: true,
      stored: result.stored,
      signalsCreated: result.signalsCreated,
      delayed: result.delayed,
      errors: result.errors,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      error: 'tick_failed',
      message: err instanceof Error ? err.message : 'Tick job failed',
    });
  }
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
        summary = await runPaymentWatcher(supabase, {
          onMaxPlanActivated: async (userId) => {
            const created = await createChannelInviteLink({ memberLimit: 1, expireInDays: 7 });
            if (created.ok && created.link) {
              const now = new Date();
              const expiresAt = new Date(
                now.getTime() + 7 * 24 * 60 * 60 * 1000,
              ).toISOString();
              const { error } = await supabase
                .from('profiles')
                .update({
                  telegram_channel_link: created.link.inviteLink,
                  telegram_channel_link_created_at: now.toISOString(),
                  telegram_channel_link_expires_at: expiresAt,
                })
                .eq('id', userId);
              if (error) {
                throw error;
              }
            }
          },
        });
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

  router.get('/tick', handleTick);

  return router;
}