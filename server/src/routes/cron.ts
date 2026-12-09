import { Router, type Request, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { downgradeExpiredPlans } from '../services/plans.js';
import { tickFetchAndStore } from '../services/marketData.js';
import { runPaymentWatcher, type PaymentWatcherSummary } from '../services/payments.js';
import { invalidateCandlesCache } from '../routes/candles.js';
import { checkOpenSignals } from '../lib/signalOutcome.js';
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

  let result: Awaited<ReturnType<typeof tickFetchAndStore>> | null = null;
  let tickError: Error | null = null;

  try {
    result = await tickFetchAndStore(supabase);
  } catch (err) {
    tickError = err instanceof Error ? err : new Error('Tick job failed');
  }

  // Always invalidate candle cache on any tick attempt (success or failure).
  // This prevents stale data from being served indefinitely when ticks fail
  // (e.g., rate limit exhaustion, network issues). The next request will
  // re-fetch from providers or Supabase.
  for (const symbol of SUPPORTED_SYMBOLS) {
    for (const timeframe of SUPPORTED_TIMEFRAMES) {
      invalidateCandlesCache(symbol, timeframe);
    }
  }

  // Check open signals against the latest close prices and mark hit_tp/hit_sl/expired.
  // Only run if we have a Supabase client and no fatal tick error.
  let signalChecks = 0;
  let signalResolved = 0;

  if (!tickError) {
    try {
      const { data: latestCandles, error: candlesError } = await supabase
        .from('candles')
        .select('symbol, timeframe, close')
        .order('ts', { ascending: false });

      if (!candlesError) {
        const latestPrices = new Map<string, number>();
        for (const row of latestCandles ?? []) {
          const key = `${row.symbol}:${row.timeframe}`;
          if (!latestPrices.has(key)) {
            latestPrices.set(key, Number(row.close));
          }
        }

        const signalResults = await checkOpenSignals(supabase, latestPrices);
        signalChecks = signalResults.length;
        signalResolved = signalResults.filter((r) => r.newStatus !== 'unchanged').length;
      }
    } catch {
      // Signal check failures are non-fatal for the tick response.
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
    stored: result?.stored ?? 0,
    signalsCreated: result?.signalsCreated ?? 0,
    delayed: result?.delayed ?? [],
    errors: result?.errors ?? [],
    signalChecks,
    signalResolved,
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

  router.get('/tick', handleTick);

  return router;
}
