import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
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

      const result = await listAdminUsers(svc, callerId, options);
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

  return router;
}
