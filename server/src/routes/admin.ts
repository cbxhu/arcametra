import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { TtlCache, cacheKey } from '../lib/cache.js';
import type { AdminAuthenticatedRequest } from '../middleware/adminAuth.js';
import {
  getAdminUser,
  insertAuditLog,
  isUserBanned,
  listAdminUsers,
  listAuditLog,
  setUserBanStatus,
  updateUserPlan,
  type AdminListOptions,
  type AdminServiceDeps,
} from '../services/admin.js';
import { getAllSymbolHealth } from '../services/marketData.js';

/**
 * /api/admin/users cache: 60 seconds TTL, keyed by normalized query string.
 * Admin member lists don't change second-to-second; caching avoids repeated
 * Supabase profile/usage scans when admins page through the dashboard.
 */
const adminUsersCache = new TtlCache<string, {
  users: unknown[];
  total: number;
  page: number;
  pageSize: number;
}>(60 * 1000);

export interface AdminRouteDeps {
  adminServiceDeps?: AdminServiceDeps;
  requireSuperAdmin?: (
    req: AdminAuthenticatedRequest,
    res: Response,
    next: () => void,
  ) => void | Promise<void>;
}

export function createAdminRouter(deps: AdminRouteDeps = {}) {
  const router = Router();
  const svc: AdminServiceDeps = deps.adminServiceDeps ?? {
    supabase: getSupabaseAdmin()!,
  };
  const requireSuperAdmin = deps.requireSuperAdmin ?? ((_req, _res, next) => {
    next();
  });

  /**
   * GET /api/admin/users
   * List all user profiles with plan, ban status, and usage.
   * Query params: page, pageSize, search, plan, banned
   */
  router.get('/users', requireSuperAdmin, async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const callerId = req.admin!.id;
      const options: AdminListOptions = {
        page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
        pageSize: typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        plan: typeof req.query.plan === 'string' ? (req.query.plan as AdminListOptions['plan']) : undefined,
        banned: typeof req.query.banned === 'string' ? (req.query.banned === 'true' ? true : req.query.banned === 'false' ? false : '') : '',
      };

      // Normalize options into a cache key (undefined -> 'null').
      const key = cacheKey(
        'admin:users',
        callerId,
        options.page ?? 'null',
        options.pageSize ?? 'null',
        options.search ?? 'null',
        options.plan ?? 'null',
        options.banned ?? 'null',
      );
      const cached = adminUsersCache.get(key);
      if (cached) {
        res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
        res.json(cached);
        return;
      }

      const result = await listAdminUsers(svc, callerId, options);

      adminUsersCache.set(key, result);
      res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to list users';
      if (message === 'super_admin_required') {
        res.status(403).json({ error: 'forbidden', message: 'Super admin access required' });
      } else {
        res.status(500).json({ error: 'admin_list_failed', message });
      }
    }
  });

  /**
   * GET /api/admin/users/:id
   * Get a single user's full details.
   */
  router.get(
    '/users/:id',
    requireSuperAdmin,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const user = await getAdminUser(svc, callerId, req.params.id as string);
        if (!user) {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
          return;
        }
        res.json(user);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to fetch user';
        if (message === 'super_admin_required') {
          res.status(403).json({ error: 'forbidden', message: 'Super admin access required' });
        } else {
          res.status(500).json({ error: 'admin_user_failed', message });
        }
      }
    },
  );

  /**
   * PUT /api/admin/users/:id/plan
   * Update a user's plan (free / pro / max) and optional expiry.
   * Body: { plan: 'free'|'pro'|'max', plan_expires_at: string | null }
   * Requires AAL2 (2FA).
   */
  router.put(
    '/users/:id/plan',
    requireSuperAdmin,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { plan, plan_expires_at } = req.body as {
          plan?: string;
          plan_expires_at?: string | null;
        };

        if (!plan || !['free', 'pro', 'max'].includes(plan)) {
          res.status(400).json({
            error: 'invalid_plan',
            message: "Plan must be one of: free, pro, max",
          });
          return;
        }

        const updated = await updateUserPlan(
          svc,
          callerId,
          req.params.id as string,
          plan as 'free' | 'pro' | 'max',
          plan_expires_at ?? null,
        );

        if (!updated) {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
          return;
        }

        clearAdminUsersCache();
        res.json(updated);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update plan';
        if (message === 'super_admin_required') {
          res.status(403).json({ error: 'forbidden', message: 'Super admin access required' });
        } else if (message === 'cannot_modify_own_plan') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot modify your own plan' });
        } else {
          res.status(500).json({ error: 'admin_plan_failed', message });
        }
      }
    },
  );

  /**
   * PUT /api/admin/users/:id/ban
   * Ban or unban a user.
   * Body: { is_banned: boolean, reason?: string }
   * Requires AAL2 (2FA).
   */
  router.put(
    '/users/:id/ban',
    requireSuperAdmin,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { is_banned, reason } = req.body as {
          is_banned?: boolean;
          reason?: string | null;
        };

        if (typeof is_banned !== 'boolean') {
          res.status(400).json({ error: 'invalid_ban', message: 'is_banned must be a boolean' });
          return;
        }

        const updated = await setUserBanStatus(svc, callerId, req.params.id as string, is_banned, reason ?? null);

        if (!updated) {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
          return;
        }

        clearAdminUsersCache();
        res.json(updated);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update ban status';
        if (message === 'super_admin_required') {
          res.status(403).json({ error: 'forbidden', message: 'Super admin access required' });
        } else if (message === 'cannot_modify_own_ban_status') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot modify your own ban status' });
        } else {
          res.status(500).json({ error: 'admin_ban_failed', message });
        }
      }
    },
  );

  /**
   * GET /api/admin/audit-log
   * List audit log entries.
   * Query params: page, pageSize, action
   */
  router.get('/audit-log', requireSuperAdmin, async (req: AdminAuthenticatedRequest, res: Response) => {
    try {
      const callerId = req.admin!.id;
      const result = await listAuditLog(svc, callerId, {
        page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
        pageSize: typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : undefined,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
      });
      res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch audit log';
      if (message === 'super_admin_required') {
        res.status(403).json({ error: 'forbidden', message: 'Super admin access required' });
      } else {
        res.status(500).json({ error: 'admin_audit_failed', message });
      }
    }
  });

  /**
   * GET /api/admin/users/:id/banned
   * Check whether a specific user is banned.
   */
  router.get(
    '/users/:id/banned',
    requireSuperAdmin,
    async (req: AdminAuthenticatedRequest, res: Response) => {
      try {
        const result = await isUserBanned(svc, req.params.id as string);
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to check ban status';
        res.status(500).json({ error: 'admin_ban_check_failed', message });
      }
    },
  );

  /**
   * GET /api/admin/data-health
   * Per-symbol data health from in-memory tick counters (no extra Supabase queries).
   * Returns: last candle time, last tick time, upstream status/error per symbol.
   */
  router.get('/data-health', requireSuperAdmin, (_req: AdminAuthenticatedRequest, res: Response) => {
    const health = getAllSymbolHealth();
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      symbols: health.map((h) => ({
        symbol: h.symbol,
        lastTickAt: h.lastTickAt,
        newestCandleTime: h.newestCandleTime,
        newestCandleAgeMinutes: h.newestCandleAgeMinutes,
        rowsFetched: h.rowsFetched,
        rowsUpserted: h.rowsUpserted,
        upstreamStatus: h.lastUpstreamStatus,
        lastError: h.lastError,
        twelveDataCreditsUsedToday: h.twelveDataCreditsUsedToday,
      })),
      serverTime: new Date().toISOString(),
    });
  });

  return router;
}

/**
 * Clears the /api/admin/users cache (call after plan or ban changes).
 */
export function clearAdminUsersCache(): void {
  adminUsersCache.clear();
}
