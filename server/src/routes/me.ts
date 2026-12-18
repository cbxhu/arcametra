import { Router, type Response } from 'express';
import { isIP } from 'node:net';
import { getSupabaseAdmin } from '../lib/supabase.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { getClientIp } from '../middleware/adminPermission.js';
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
import { ALL_ADMIN_PERMISSIONS, DEFAULT_ADMIN_PERMISSIONS } from '../config/adminPermissions.js';

export interface MeRouteDeps {
  getProfile?: (user: { id: string; email: string }) => Promise<ProfileRow>;
  getUsage?: (userId: string, period: string) => Promise<number>;
  isAdmin?: (userId: string) => Promise<boolean>;
}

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

    try {
      let profile: ProfileRow;
      let supabase: ReturnType<typeof getSupabaseAdmin> = null;
      let getUsage: ((period: string) => Promise<number>) | undefined;

      if (deps.getProfile && deps.getUsage) {
        profile = await deps.getProfile(user);
        getUsage = (period: string) => deps.getUsage!(user.id, period);
      } else {
        supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'supabase_not_configured' });
          return;
        }
        profile = await ensureProfile(supabase, user);
        getUsage = (period: string) => getPeriodUsage(supabase!, user.id, period);

        // Capture the registration IP once, on the first authenticated request
        // shortly after profile creation. Older accounts cannot be backfilled.
        const createdAtMs = Date.parse(profile.created_at);
        const signupAgeMs = Date.now() - createdAtMs;
        const signupIp = getClientIp(req);
        if (Number.isFinite(createdAtMs) && signupAgeMs >= 0 && signupAgeMs <= 30 * 60 * 1000 && isIP(signupIp)) {
          const { data: captured } = await supabase
            .from('profiles')
            .update({ signup_ip: signupIp })
            .eq('id', user.id)
            .is('signup_ip', null)
            .select('id')
            .maybeSingle();
          if (captured) {
            const { error: auditError } = await supabase.from('user_audit_log').insert({
              user_id: user.id,
              user_email: user.email,
              event_type: 'account_created',
              plan: profile.plan,
              ip_address: signupIp,
              status: 'recorded',
            });
            if (auditError) console.warn('[user-audit] registration event insert failed:', auditError.message);
          }
        }
      }

      const planInfo = resolveEffectivePlan(profile);
      let isAdmin = planInfo.isSuperAdmin;
      let adminPermissions: string[] = planInfo.isSuperAdmin ? [...ALL_ADMIN_PERMISSIONS] : [];
      if (!isAdmin) {
        if (deps.isAdmin) {
          isAdmin = await deps.isAdmin(user.id);
          if (isAdmin) adminPermissions = [...DEFAULT_ADMIN_PERMISSIONS];
        } else if (supabase) {
          const { data, error } = await supabase
            .from('admins')
            .select('user_id, permissions')
            .eq('user_id', user.id)
            .maybeSingle<{ user_id: string; permissions: string[] | null }>();
          if (error) throw new Error(`Failed to verify admin status: ${error.message}`);
          isAdmin = Boolean(data);
          if (data) {
            adminPermissions = Array.isArray(data.permissions)
              ? data.permissions.filter((permission): permission is typeof ALL_ADMIN_PERMISSIONS[number] =>
                  permission !== 'admins.manage' &&
                  ALL_ADMIN_PERMISSIONS.includes(permission as typeof ALL_ADMIN_PERMISSIONS[number]))
              : [...DEFAULT_ADMIN_PERMISSIONS];
          }
        }
      }
      // Read usage for the effective plan's actual quota period. Free plans
      // use a UTC day key; Pro uses a UTC month key. Super admins bypass all
      // analysis quotas regardless of their stored plan.
      const quotaConfig = isAdmin
        ? { period: null, limit: null }
        : planInfo.quotaConfig;
      const period = getCurrentPeriodKey(new Date(), quotaConfig.period);
      const periodType = quotaConfig.period ?? 'month';
      const used =
        isAdmin || quotaConfig.period === null
          ? 0
          : await getUsage!(period);
      const quota: QuotaSummary = buildQuotaSummary(period, periodType, quotaConfig.limit, used);
      const liveSessionQuota = getLiveSessionQuota(user.id, isAdmin ? 'max' : planInfo.effectivePlan);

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
          quotaConfig,
          isSuperAdmin: planInfo.isSuperAdmin,
          isAdmin,
          adminPermissions,
        },
        quota,
        liveSessionQuota,
      };

      // Quota is mutable after every successful analysis; never cache this response.
      res.set('Cache-Control', 'private, no-store');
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
 * Backwards-compatible invalidation hook. /api/me responses are no-store and
 * are no longer cached, so there is nothing to invalidate.
 */
export function clearMeCache(_userId?: string): void {
  // Intentionally empty.
}
