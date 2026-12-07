import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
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

export function createMeRouter(deps: MeRouteDeps = {}) {
  const router = Router();

  router.get('/me', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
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

      res.json({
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
      });
    } catch (err) {
      res.status(500).json({
        error: 'me_failed',
        message: err instanceof Error ? err.message : 'Unable to load account',
      });
    }
  });

  return router;
}
