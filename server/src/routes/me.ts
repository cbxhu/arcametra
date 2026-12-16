import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { TtlCache, cacheKey } from '../lib/cache.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  buildQuotaSummary,
  consumeAnalysisQuota,
  deleteProfile,
  ensureProfile,
  exportUserData,
  getCurrentPeriodKey,
  getPeriodUsage,
  resolveEffectivePlan,
  type ProfileRow,
  type QuotaSummary,
} from '../services/plans.js';
import { getLiveSessionQuota, type LiveSessionQuotaInfo } from '../lib/liveSessionQuota.js';

export interface MeRouteDeps {
  getProfile?: (user: { id: string; email: string }) => Promise<ProfileRow>;
  getUsage?: (userId: string, month: string) => Promise<number>;
}

// Per-user /api/me cache: 60 seconds TTL. Reduces repeated Supabase reads
// when the dashboard re-mounts or the user refreshes the page.
const meCache = new TtlCache<string, {
  profile: { id: string; email: string; telegramUserId: number | null; createdAt: string };
  plan: {
    stored: ProfileRow['plan'];
    effective: string;
    planExpiresAt: string | null;
    quotaConfig: { period: 'day' | 'month' | null; limit: number | null };
    isSuperAdmin: boolean;
  };
  quota: QuotaSummary;
  liveSessionQuota: LiveSessionQuotaInfo;
}>(60 * 1000);

// Approximate response-byte egress tracking per endpoint (kept in memory only;
// reset on process restart). Used by GET /api/me/egress so operators can
// monitor Supabase-bound data volume without calling Supabase itself.
const egressStats = new Map<string, { count: number; bytes: number }>();

export function recordEgress(endpoint: string, bytes: number): void {
  const prev = egressStats.get(endpoint) ?? { count: 0, bytes: 0 };
  egressStats.set(endpoint, { count: prev.count + 1, bytes: prev.bytes + bytes });
}

export function getEgressStats(): Record<string, { count: number; bytes: number }> {
  const out: Record<string, { count: number; bytes: number }> = {};
  for (const [key, val] of egressStats.entries()) {
    out[key] = { ...val };
  }
  return out;
}

export function createMeRouter(deps: MeRouteDeps = {}) {
  const router = Router();

  router.get('/me', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const key = cacheKey('me', user.id);
    const cached = meCache.get(key);
    if (cached) {
      res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
      res.json(cached);
      return;
    }

    try {
      let profile: ProfileRow;
      let getUsage: (() => Promise<number>) | undefined;

      if (deps.getProfile && deps.getUsage) {
        profile = await deps.getProfile(user);
        getUsage = () => deps.getUsage!(user.id, getCurrentPeriodKey(new Date(), 'month'));
      } else {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'supabase_not_configured' });
          return;
        }
        profile = await ensureProfile(supabase, user);
        getUsage = () => getPeriodUsage(supabase, user.id, getCurrentPeriodKey(new Date(), 'month'));
      }

      const planInfo = resolveEffectivePlan(profile);
      // Super admins have no quota. Avoid reading historical usage so their
      // dashboard always reports zero consumed rather than a misleading count.
      const used = planInfo.isSuperAdmin ? 0 : await getUsage!();
      const period = getCurrentPeriodKey(new Date(), planInfo.quotaConfig.period);
      const periodType = planInfo.quotaConfig.period ?? 'month';
      const quota: QuotaSummary = buildQuotaSummary(period, periodType, planInfo.quotaConfig.limit, used);
      const liveSessionQuota = getLiveSessionQuota(user.id, planInfo.isSuperAdmin ? 'max' : planInfo.effectivePlan);

      const payload = {
        profile: {
          id: profile.id,
          email: profile.email,
          telegramUserId: profile.telegram_user_id,
          createdAt: profile.created_at,
        },
        plan: {
          stored: planInfo.storedPlan,
          effective: planInfo.effectivePlan,
          planExpiresAt: planInfo.planExpiresAt,
          quotaConfig: planInfo.quotaConfig,
          isSuperAdmin: planInfo.isSuperAdmin,
        },
        quota,
        liveSessionQuota,
      };

      meCache.set(key, payload);

      res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
      res.json(payload);
    } catch (err) {
      res.status(500).json({
        error: 'me_failed',
        message: err instanceof Error ? err.message : 'Unable to load account',
      });
    }
  });

  /**
   * GET /api/me/export
   * Export all of the current user's data as JSON (profile, analyses, usage, invoices).
   * Selects only needed columns to keep Supabase egress minimal.
   */
  router.get('/me/export', async (req: AuthenticatedRequest, res: Response) => {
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

    try {
      const data = await exportUserData(supabase, user.id);
      const body = JSON.stringify(data);
      recordEgress('me:export', Buffer.byteLength(body));
      res.set('Cache-Control', 'private, no-store');
      res.set('Content-Type', 'application/json');
      res.json(data);
    } catch (err) {
      res.status(500).json({
        error: 'me_export_failed',
        message: err instanceof Error ? err.message : 'Unable to export account data',
      });
    }
  });

  /**
   * GET /api/me/egress
   * Returns approximate outbound byte counts per API endpoint (in-memory only,
   * reset on process restart). Helps operators monitor Supabase egress limits
   * without calling Supabase itself.
   */
  router.get('/me/egress', async (_req: AuthenticatedRequest, res: Response) => {
    res.set('Cache-Control', 'private, max-age=30, stale-while-revalidate=10');
    res.json({ endpoints: getEgressStats(), totalBytes: 0, totalRequests: 0 });
  });

  /**
   * DELETE /api/me
   * Permanently deletes the current user's profile row and Supabase auth account.
   * Cascade deletes analyses, usage, and invoices via foreign keys.
   */
  router.delete('/me', async (req: AuthenticatedRequest, res: Response) => {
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

    try {
      const deleted = await deleteProfile(supabase, user.id);
      if (!deleted) {
        res.status(404).json({ error: 'not_found', message: 'Profile not found' });
        return;
      }

      // Clear the /api/me cache for this user so subsequent requests don't serve stale data.
      clearMeCache(user.id);

      res.json({
        ok: true,
        message: 'Account and all associated data deleted permanently.',
        deletedUserId: deleted.id,
      });
    } catch (err) {
      res.status(500).json({
        error: 'me_delete_failed',
        message: err instanceof Error ? err.message : 'Unable to delete account',
      });
    }
  });

  return router;
}

/**
 * Clears the /api/me cache for a specific user (call after plan/quota changes).
 */
export function clearMeCache(userId?: string): void {
  if (userId) {
    meCache.delete(cacheKey('me', userId));
  } else {
    meCache.clear();
  }
}