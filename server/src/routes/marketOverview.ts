import { Router, type Response } from 'express';
import { createHash } from 'crypto';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { getMarketOverview, getAllCachedOverviews, getTwelveDataUsage } from '../services/marketOverview.js';
import { MARKET_CONFIGS, isValidMarketKey, DEFAULT_MARKET_KEY } from '../config/marketOverview.js';

export interface MarketOverviewResponse {
  market: string;
  direction: 'buy' | 'sell' | null;
  entry: number | null;
  stop: number | null;
  targets: number[];
  rr: number | null;
  confidence: 'low' | 'medium' | 'high' | null;
  bias: 'bullish' | 'bearish' | 'range';
  explanation: string;
  updatedAt: string;
  dataStatus: 'ok' | 'stale' | 'unavailable';
  candleAgeMinutes: number | null;
  unavailableReason?: string;
}

export interface MarketOverviewListResponse {
  markets: MarketOverviewResponse[];
  timestamp: string;
}

function generateETag(payload: unknown): string {
  const str = JSON.stringify(payload);
  return createHash('sha256').update(str).digest('hex').slice(0, 32);
}

export function createMarketOverviewRouter() {
  const router = Router();

  /**
   * GET /api/market-overview?market=XAUUSD
   * Returns the cached trade idea overview for a single market.
   * Auth required, NOT quota-gated, gzip, ETag.
   */
  router.get('/market-overview', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const rawMarket = typeof req.query.market === 'string' ? req.query.market.trim().toUpperCase() : '';

    if (!rawMarket) {
      res.status(400).json({ error: 'missing_market', message: 'Query parameter "market" is required' });
      return;
    }

    if (!isValidMarketKey(rawMarket)) {
      res.status(400).json({
        error: 'invalid_market',
        message: `Market must be one of: ${MARKET_CONFIGS.map((m) => m.key).join(', ')}`,
      });
      return;
    }

    // ETag/304 support
    const ifNoneMatch = req.headers['if-none-match'];

    try {
      const overview = await getMarketOverview(rawMarket);

      const responsePayload: MarketOverviewResponse = {
        market: overview.market,
        direction: overview.direction,
        entry: overview.entry,
        stop: overview.stop,
        targets: overview.targets,
        rr: overview.rr,
        confidence: overview.confidence,
        bias: overview.bias,
        explanation: overview.explanation,
        updatedAt: overview.updatedAt,
        dataStatus: overview.dataStatus,
        candleAgeMinutes: overview.candleAgeMinutes,
        unavailableReason: overview.unavailableReason,
      };

      // ETag/304 support
      const etag = generateETag(responsePayload);
      res.set('ETag', etag);

      if (ifNoneMatch && ifNoneMatch === etag) {
        return res.status(304).end();
      }

      // Gzip handled by compression middleware
      res.json(responsePayload);
    } catch (err) {
      console.error('[market-overview] Error:', err instanceof Error ? err.message : err);
      res.status(500).json({
        error: 'internal_error',
        message: 'Failed to fetch market overview',
      });
    }
  });

  /**
   * GET /api/market-overview/all
   * Returns overviews for all 7 markets (admin/health check).
   * Auth required, super admin only.
   */
  router.get('/market-overview/all', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    // Check super admin (reuse existing logic)
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('is_super_admin')
      .eq('id', user.id)
      .single();

    if (!profile?.is_super_admin) {
      res.status(403).json({ error: 'forbidden', message: 'Super admin required' });
      return;
    }

    try {
      const overviews = await Promise.all(
        MARKET_CONFIGS.map((config) => getMarketOverview(config.key)),
      );

      const responsePayload: MarketOverviewListResponse = {
        markets: overviews,
        timestamp: new Date().toISOString(),
      };

      res.json(responsePayload);
    } catch (err) {
      console.error('[market-overview/all] Error:', err instanceof Error ? err.message : err);
      res.status(500).json({
        error: 'internal_error',
        message: 'Failed to fetch all market overviews',
      });
    }
  });

  /**
   * GET /api/market-overview/twelve-data-usage
   * Returns Twelve Data API usage stats (admin only).
   */
  router.get('/market-overview/twelve-data-usage', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('is_super_admin')
      .eq('id', user.id)
      .single();

    if (!profile?.is_super_admin) {
      res.status(403).json({ error: 'forbidden', message: 'Super admin required' });
      return;
    }

    const usage = getTwelveDataUsage();
    res.json({
      ...usage,
      limits: {
        daily: 800,
        dailySoftStop: 700,
        perMinute: 8,
      },
    });
  });

  return router;
}