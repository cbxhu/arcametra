import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { TtlCache, cacheKey } from '../lib/cache.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  buildQuotaSummary,
  ensureProfile,
  getCurrentMonthUtc,
  getMonthlyUsage,
  resolveEffectivePlan,
  type ProfileRow,
  type QuotaSummary,
} from '../services/plans.js';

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
    monthlyLimit: number | null;
    isSuperAdmin: boolean;
  };
  quota: QuotaSummary;
}>(60 * 1000);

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
      let used: number;
      const month = getCurrentMonthUtc();

      if (deps.getProfile && deps.getUsage) {
        profile = await deps.getProfile(user);
        used = await deps.getUsage(user.id, month);
      } else {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'supabase_not_configured' });
          return;
        }
        profile = await ensureProfile(supabase, user);
        used = await getMonthlyUsage(supabase, user.id, month);
      }

      const planInfo = resolveEffectivePlan(profile);
      const quota: QuotaSummary = buildQuotaSummary(month, planInfo.monthlyLimit, used);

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
          monthlyLimit: planInfo.monthlyLimit,
          isSuperAdmin: planInfo.isSuperAdmin,
        },
        quota,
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
