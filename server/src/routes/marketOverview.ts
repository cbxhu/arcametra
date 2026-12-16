import { Router, type Response } from 'express';
import { createHash } from 'crypto';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { getMarketOverview } from '../services/marketOverview.js';
import { MARKET_CONFIGS, isValidMarketKey } from '../config/marketOverview.js';
import {
  ensureProfile,
  resolveEffectivePlan,
  getPeriodUsage,
  consumeAnalysisQuota,
  buildQuotaSummary,
  getCurrentPeriodKey,
  type EffectivePlanInfo,
  type ConsumeQuotaResult,
  type QuotaSummary,
} from '../services/plans.js';
import { consumeLiveSessionQuota, getLiveSessionQuota, type LiveSessionQuotaInfo } from '../lib/liveSessionQuota.js';
import { llmFriendlyError } from '../lib/llm.js';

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
  dataStatus: 'ok' | 'stale' | 'market_closed' | 'unavailable';
  candleAgeMinutes: number | null;
  unavailableReason?: string;
  news?: {
    state: string;
    blocked: boolean;
    eventTitle?: string | null;
    minutesUntil?: number | null;
  };
}

export interface MarketOverviewListResponse {
  markets: MarketOverviewResponse[];
  timestamp: string;
}

export interface AnalyzeChartResponse {
  overview: MarketOverviewResponse;
  quota: QuotaSummary;
  liveSessionQuota: LiveSessionQuotaInfo;
  disclaimer: string;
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
   * SUPER ADMIN ONLY - regular users must use POST /market-overview/analyze-chart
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

    // Check super admin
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
      res.status(403).json({
        error: 'forbidden',
        message: 'Super admin required. Use POST /market-overview/analyze-chart to request an analysis.',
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
   * POST /api/market-overview/analyze-chart
   * Requests a fresh trade idea analysis for a market.
   * Consumes 1 analysis quota and 1 live session quota.
   * Returns { overview, quota, liveSessionQuota }.
   */
  router.post('/market-overview/analyze-chart', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const rawMarket = typeof req.body?.market === 'string' ? req.body.market.trim().toUpperCase() : '';

    if (!rawMarket) {
      res.status(400).json({ error: 'missing_market', message: 'Request body must include "market"' });
      return;
    }

    if (!isValidMarketKey(rawMarket)) {
      res.status(400).json({
        error: 'invalid_market',
        message: `Market must be one of: ${MARKET_CONFIGS.map((m) => m.key).join(', ')}`,
      });
      return;
    }

    const ifNoneMatch = req.headers['if-none-match'];

    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      const profile = await ensureProfile(supabase, user);
      const planInfo = resolveEffectivePlan(profile);

      // Admin-table members and super admins have unlimited analysis access.
      const { data: adminRow, error: adminError } = await supabase
        .from('admins')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle<{ user_id: string }>();
      if (adminError) throw new Error(`Failed to verify admin analysis access: ${adminError.message}`);
      const hasUnlimitedAnalysis = planInfo.isSuperAdmin || Boolean(adminRow);

      // Pre-check analysis quota
      if (!hasUnlimitedAnalysis) {
        const period = getCurrentPeriodKey(new Date(), planInfo.quotaConfig.period);
        const used = await getPeriodUsage(supabase, user.id, period);
        if (planInfo.quotaConfig.limit !== null && used >= planInfo.quotaConfig.limit) {
          const quota = buildQuotaSummary(period, planInfo.quotaConfig.period!, planInfo.quotaConfig.limit, used);
          const periodLabel = planInfo.quotaConfig.period === 'day' ? 'Daily' : 'Monthly';
          res.status(403).json({
            error: 'quota_exceeded',
            message: `${periodLabel} analysis limit reached. Upgrade options coming soon.`,
            plan: planInfo.effectivePlan,
            quota,
          });
          return;
        }
      }

      // Pre-check live session quota
      const liveSessionInfo = getLiveSessionQuota(user.id, hasUnlimitedAnalysis ? 'max' : planInfo.effectivePlan);
      if (!liveSessionInfo.unlimited && liveSessionInfo.remaining !== null && liveSessionInfo.remaining <= 0) {
        res.status(403).json({
          error: 'session_quota_exceeded',
          message: 'Live session analysis limit reached. Try again in an hour, or upgrade for more analyses.',
          plan: planInfo.effectivePlan,
          quota: liveSessionInfo,
        });
        return;
      }

      // Build the overview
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
        news: overview.news,
      };

      // Consume analysis quota only after successful overview generation
      let quotaResult: ConsumeQuotaResult;
      if (hasUnlimitedAnalysis) {
        quotaResult = { allowed: true, quota: buildQuotaSummary('unlimited', 'month', null, 0) };
      } else {
        const period = getCurrentPeriodKey(new Date(), planInfo.quotaConfig.period);
        quotaResult = await consumeAnalysisQuota(supabase, user.id, period, planInfo.quotaConfig.period!, planInfo.quotaConfig.limit);
      }

      if (!quotaResult.allowed) {
        const periodLabel = planInfo.quotaConfig.period === 'day' ? 'Daily' : 'Monthly';
        res.status(403).json({
          error: 'quota_exceeded',
          message: `${periodLabel} analysis limit reached. Upgrade options coming soon.`,
          plan: planInfo.effectivePlan,
          quota: quotaResult.quota,
        });
        return;
      }

      // Consume live session quota
      const liveSessionResult = consumeLiveSessionQuota(user.id, hasUnlimitedAnalysis ? 'max' : planInfo.effectivePlan);
      if (!liveSessionResult.allowed) {
        res.status(403).json({
          error: 'session_quota_exceeded',
          message: 'Live session analysis limit reached. Try again in an hour, or upgrade for more analyses.',
          plan: planInfo.effectivePlan,
          quota: liveSessionResult.quota,
        });
        return;
      }

      const analyzeChartResponse: AnalyzeChartResponse = {
        overview: responsePayload,
        quota: quotaResult.quota,
        liveSessionQuota: liveSessionResult.quota,
        disclaimer: 'Not financial advice.',
      };

      // ETag/304 support
      const etag = generateETag(analyzeChartResponse);
      res.set('ETag', etag);

      if (ifNoneMatch && ifNoneMatch === etag) {
        return res.status(304).end();
      }

      res.status(201).json(analyzeChartResponse);
    } catch (err) {
      const { statusCode, message } = llmFriendlyError(err);
      res.status(statusCode).json({
        error: 'analyze_chart_failed',
        message,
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

  return router;
}