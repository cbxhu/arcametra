import { Router, type Request, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { TtlCache, cacheKey } from '../lib/cache.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { pollNews, getNewsItems } from '../services/news.js';

export interface NewsRouteDeps {
  runNewsPoll?: () => Promise<{ inserted: number; skipped: number; errors: string[] }>;
}

/**
 * /api/news cache: 5 minutes TTL. News is polled server-side every 15-30 min,
 * so caching the read path avoids repeated Supabase queries for the same feed.
 */
const newsCache = new TtlCache<string, { items: unknown[]; total: number }>(5 * 60 * 1000);

export function createNewsRouter(deps: NewsRouteDeps = {}) {
  const router = Router();
  let lastPollAt = 0;

  /**
   * GET /api/news
   * Query params: markets, lean, importance, limit, offset
   *
   * If the news_items table is empty (first run / no cron poll yet),
   * we auto-run pollNews() inline so the user sees content immediately
   * instead of waiting for a scheduled cron-job.org hit.
   */
  router.get('/news', async (req: AuthenticatedRequest, res: Response) => {
    const markets = typeof req.query.markets === 'string' ? req.query.markets : undefined;
    const lean = req.query.lean as 'bullish' | 'bearish' | 'neutral' | undefined;
    const importance = req.query.importance ? Number(req.query.importance) : undefined;
    const limit = req.query.limit ? Math.min(Number(req.query.limit), 100) : 50;
    const offset = req.query.offset ? Math.max(Number(req.query.offset), 0) : 0;

    const key = cacheKey('news', markets ?? 'null', lean ?? 'null', importance ?? 'null', limit, offset);
    const cached = newsCache.get(key);
    if (cached) {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      res.json({ items: cached.items, total: cached.total, cached: true });
      return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    try {
      let result = await getNewsItems(supabase, { markets, lean, importance, limit, offset });

      // Poll inline when empty or not polled for 15 minutes, so headlines
      // stay fresh without depending on an external cron.
      if (result.total === 0 || Date.now() - lastPollAt > 15 * 60 * 1000) {
        lastPollAt = Date.now();
        const { inserted, skipped, errors } = await pollNews(supabase);
        newsCache.clear();

        result = await getNewsItems(supabase, { markets, lean, importance, limit, offset });

        if (errors.length > 0) {
          console.warn('[news] auto-poll errors:', errors);
        }
      }

      newsCache.set(key, result);

      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=60');
      res.json({ items: result.items, total: result.total, cached: false });
    } catch (err) {
      res.status(500).json({
        error: 'news_failed',
        message: err instanceof Error ? err.message : 'Unable to fetch news',
      });
    }
  });

  /**
   * GET /api/cron/news - server-side news poll (protected by x-cron-secret)
   */
  router.get('/cron/news', async (_req: Request, res: Response) => {
    try {
      let summary: { inserted: number; skipped: number; errors: string[] };
      if (deps.runNewsPoll) {
        summary = await deps.runNewsPoll();
      } else {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'supabase_not_configured' });
          return;
        }
        summary = await pollNews(supabase);
      }

      // Invalidate news cache after polling
      newsCache.clear();

      res.json({
        ok: true,
        ...summary,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({
        error: 'news_poll_failed',
        message: err instanceof Error ? err.message : 'News poll failed',
      });
    }
  });

  return router;
}
