import { Router, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { incrementSupabaseCalls } from '../lib/supabaseCounter.js';
import {
  checkOpenSignals,
  getSignalOutcomeStats,
  getSignalOutcomes,
  type SignalOutcomeRow,
} from '../lib/signalOutcome.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

export interface SignalOutcomesRouteDeps {
  supabase?: SupabaseClient;
}

/**
 * Creates the /api/signal-outcomes router.
 *
 * GET  /api/signal-outcomes         — list signal outcomes (with optional symbol/timeframe/status filters)
 * GET  /api/signal-outcomes/stats   — aggregate win/loss stats
 * POST /api/signal-outcomes/check   — check open signals against latest prices (cron + manual)
 *
 * All routes require authentication.
 */
export function createSignalOutcomesRouter(deps: SignalOutcomesRouteDeps = {}) {
  const router = Router();

  function getSupabase(): SupabaseClient | null {
    return deps.supabase ?? null;
  }

  /**
   * GET /api/signal-outcomes
   * List signal outcomes. Query params: symbol, timeframe, status, limit.
   */
  router.get(
    '/signal-outcomes',
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.user;
      if (!user) {
        res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
        return;
      }

      const supabase = getSupabase();
      if (!supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      const { symbol, timeframe, status, limit } = req.query as {
        symbol?: string;
        timeframe?: string;
        status?: string;
        limit?: string;
      };

      try {
        incrementSupabaseCalls('signals');
        const outcomes = await getSignalOutcomes(supabase, {
          symbol,
          timeframe,
          status,
          limit: limit ? parseInt(limit, 10) : 100,
        });

        res.json({ outcomes, count: outcomes.length });
      } catch (err) {
        res.status(500).json({
          error: 'signal_outcomes_failed',
          message: err instanceof Error ? err.message : 'Failed to read signal outcomes',
        });
      }
    },
  );

  /**
   * GET /api/signal-outcomes/stats
   * Aggregate win/loss stats across all signals.
   */
  router.get(
    '/signal-outcomes/stats',
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.user;
      if (!user) {
        res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
        return;
      }

      const supabase = getSupabase();
      if (!supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      try {
        incrementSupabaseCalls('signals');
        const stats = await getSignalOutcomeStats(supabase);
        res.json(stats);
      } catch (err) {
        res.status(500).json({
          error: 'signal_stats_failed',
          message: err instanceof Error ? err.message : 'Failed to compute signal stats',
        });
      }
    },
  );

  /**
   * POST /api/signal-outcomes/check
   * Check all open signals against the latest close prices and mark hit_tp/hit_sl/expired.
   * Intended for the /tick cron job, but can also be called manually.
   * Body (optional): { prices: { "SYMBOL:TIMEFRAME": price, ... } }
   * If no prices are provided, fetches the latest candle close per symbol/timeframe from Supabase.
   */
  router.post(
    '/signal-outcomes/check',
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.user;
      if (!user) {
        res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
        return;
      }

      const supabase = getSupabase();
      if (!supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      const { prices } = req.body as { prices?: Record<string, number> };

      try {
        let latestPrices: Map<string, number>;

        if (prices) {
          latestPrices = new Map(Object.entries(prices).map(([k, v]) => [k, v]));
        } else {
          incrementSupabaseCalls('candles');
          const { data: latestCandles, error } = await supabase
            .from('candles')
            .select('symbol, timeframe, close')
            .order('ts', { ascending: false });

          if (error) {
            throw new Error(`Failed to fetch latest candles: ${error.message}`);
          }

          latestPrices = new Map();
          for (const row of latestCandles ?? []) {
            const key = `${row.symbol}:${row.timeframe}`;
            if (!latestPrices.has(key)) {
              latestPrices.set(key, Number(row.close));
            }
          }
        }

        const results = await checkOpenSignals(supabase, latestPrices);

        const resolved = results.filter((r) => r.newStatus !== 'unchanged');
        res.json({
          checked: results.length,
          resolved: resolved.length,
          results,
        });
      } catch (err) {
        res.status(500).json({
          error: 'signal_check_failed',
          message: err instanceof Error ? err.message : 'Failed to check signal outcomes',
        });
      }
    },
  );

  return router;
}
