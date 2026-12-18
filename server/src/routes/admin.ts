import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { TtlCache, cacheKey } from '../lib/cache.js';
import type { AdminAuthenticatedRequest, AdminPermissionRequest } from '../middleware/adminAuth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  extendUserPlan,
  getAdminOverview,
  getAdminUser,
  insertAuditLog,
  listAdminUsers,
  listAuditLog,
  resetUserQuota,
  revokeUserSessions,
  setAdminNote,
  setUserBanStatus,
  updateUserPlan,
  listAdmins,
  removeAdmin,
  upsertAdmin,
  getServerConfig,
  type AdminListOptions,
  type AdminListResult,
  type AdminServiceDeps,
  type AdminOverview,
  type AuditLogEntry,
  type AuditLogOptions,
} from '../services/admin.js';
import { getAllSymbolHealth } from '../services/marketData.js';
import { storedCandleCacheStats } from '../lib/storedCandleCache.js';
import { getClientIp, validateReason } from '../middleware/adminPermission.js';
import {
  requireUsersRead,
  requireUsersPlan,
  requireUsersBan,
  requireUsersQuota,
  requireConfigWrite,
  requireHealthRead,
  requireAuditRead,
  requireAdminsManage,
} from '../middleware/adminPermission.js';
import { ALL_ADMIN_PERMISSIONS, type AdminPermission } from '../config/adminPermissions.js';

/**
 * /api/admin/users cache: 60 seconds TTL, keyed by normalized query string.
 * Admin member lists don't change second-to-second; caching avoids repeated
 * Supabase profile/usage scans when admins page through the dashboard.
 */
const adminUsersCache = new TtlCache<string, {
  items: unknown[];
  total: number;
  page: number;
  pageSize: number;
}>(60 * 1000);

/**
 * /api/admin/overview cache: 60 seconds TTL.
 */
const adminOverviewCache = new TtlCache<string, AdminOverview>(60 * 1000);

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

  /**
   * GET /api/admin/overview
   * Admin dashboard overview statistics.
   * Cached for 60s in memory.
   * Requires: health.read
   */
  router.get('/overview', requireHealthRead, async (req: AdminPermissionRequest, res: Response) => {
    try {
      const callerId = req.admin!.id;
      const cacheKey = `admin:overview:${callerId}`;
      const cached = adminOverviewCache.get(cacheKey);
      if (cached) {
        res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
        res.json(cached);
        return;
      }

      const result = await getAdminOverview(svc, callerId);
      adminOverviewCache.set(cacheKey, result);
      res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch overview';
      if (message.startsWith('permission_denied')) {
        res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
      } else {
        res.status(500).json({ error: 'admin_overview_failed', message });
      }
    }
  });

  /**
   * GET /api/admin/users
   * List all user profiles with plan, ban status, and usage.
   * Query params: page, pageSize, search, plan, banned, trial
   * Requires: users.read
   */
  router.get('/users', requireUsersRead, async (req: AdminPermissionRequest, res: Response) => {
    try {
      const callerId = req.admin!.id;
      const options: AdminListOptions = {
        page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
        pageSize: typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        plan: typeof req.query.plan === 'string' ? (req.query.plan as AdminListOptions['plan']) : undefined,
        banned: typeof req.query.banned === 'string' ? (req.query.banned === 'true' ? true : req.query.banned === 'false' ? false : '') : '',
        trial: typeof req.query.trial === 'string' ? (req.query.trial === 'true' ? true : req.query.trial === 'false' ? false : '') : '',
      };

      // Normalize options into a cache key
      const key = cacheKey(
        'admin:users',
        callerId,
        options.page ?? 'null',
        options.pageSize ?? 'null',
        options.search ?? 'null',
        options.plan ?? 'null',
        options.banned ?? 'null',
        options.trial ?? 'null',
      );
      const cached = adminUsersCache.get(key);
      if (cached) {
        res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
        res.json(cached);
        return;
      }

      const result = await listAdminUsers(svc, callerId, options);

      adminUsersCache.set(key, result);
      res.set('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to list users';
      if (message.startsWith('permission_denied')) {
        res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
      } else {
        res.status(500).json({ error: 'admin_list_failed', message });
      }
    }
  });

  /**
   * GET /api/admin/users/:id
   * Get a single user's full details including usage and admin notes.
   * Requires: users.read
   */
  router.get(
    '/users/:id',
    requireUsersRead,
    async (req: AdminPermissionRequest, res: Response) => {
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
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Super admin cannot be viewed via detail endpoint' });
        } else {
          res.status(500).json({ error: 'admin_user_failed', message });
        }
      }
    },
  );

  /**
   * PUT /api/admin/users/:id/plan
   * Update a user's plan (free / pro / max) and optional expiry.
   * Body: { plan: 'free'|'pro'|'max', plan_expires_at: string | null, reason: string }
   * Requires: users.plan, reason (min 5 chars)
   */
  router.put(
    '/users/:id/plan',
    requireUsersPlan,
    async (req: AdminPermissionRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { plan, plan_expires_at, reason } = req.body as {
          plan?: string;
          plan_expires_at?: string | null;
          reason?: string;
        };

        const validation = validateReason(req, res);
        if (!validation.valid) return;

        const reasonStr = validation.reason;

        if (!plan || !['free', 'pro', 'max'].includes(plan)) {
          res.status(400).json({
            error: 'invalid_plan',
            message: "Plan must be one of: free, pro, max",
          });
          return;
        }

        const ipAddress = getClientIp(req);
        const updated = await updateUserPlan(
          svc,
          callerId,
          req.params.id as string,
          plan as 'free' | 'pro' | 'max',
          plan_expires_at ?? null,
          reasonStr,
          ipAddress,
        );

        if (!updated) {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
          return;
        }

        clearAdminUsersCache();
        clearAdminOverviewCache();
        res.json(updated);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update plan';
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_modify_own_plan') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot modify your own plan' });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Cannot modify super admin' });
        } else if (message === 'plan_grant_exceeds_max_days') {
          res.status(400).json({ error: 'invalid_expiry', message: `Plan grants cannot exceed 365 days unless you are a super admin` });
        } else if (message === 'plan_expires_at_must_be_future') {
          res.status(400).json({ error: 'invalid_expiry', message: 'Plan expiry must be in the future' });
        } else if (message === 'user_not_found') {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
        } else {
          res.status(500).json({ error: 'admin_plan_failed', message });
        }
      }
    },
  );

  /**
   * POST /api/admin/users/:id/plan/extend
   * Extend a user's plan by N days.
   * Body: { days: number, reason: string }
   * Requires: users.plan, reason (min 5 chars)
   */
  router.post(
    '/users/:id/plan/extend',
    requireUsersPlan,
    async (req: AdminPermissionRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { days, reason } = req.body as { days?: number; reason?: string };

        const validation = validateReason(req, res);
        if (!validation.valid) return;

        const reasonStr = validation.reason;

        const daysNum = Number(days);
        if (!Number.isInteger(daysNum) || daysNum <= 0) {
          res.status(400).json({ error: 'invalid_days', message: 'Days must be a positive integer' });
          return;
        }

        const ipAddress = getClientIp(req);
        const updated = await extendUserPlan(
          svc,
          callerId,
          req.params.id as string,
          daysNum,
          reasonStr,
          ipAddress,
        );

        if (!updated) {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
          return;
        }

        clearAdminUsersCache();
        clearAdminOverviewCache();
        res.json(updated);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to extend plan';
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_modify_own_plan') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot modify your own plan' });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Cannot modify super admin' });
        } else if (message === 'invalid_days') {
          res.status(400).json({ error: 'invalid_days', message: `Days must be between 1 and 365` });
        } else if (message === 'user_not_found') {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
        } else {
          res.status(500).json({ error: 'admin_extend_failed', message });
        }
      }
    },
  );

  /**
   * POST /api/admin/users/:id/quota/reset
   * Reset a user's monthly analysis quota to 0.
   * Body: { reason: string }
   * Requires: users.quota, reason (min 5 chars)
   */
  router.post(
    '/users/:id/quota/reset',
    requireUsersQuota,
    async (req: AdminPermissionRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { reason } = req.body as { reason?: string };

        const validation = validateReason(req, res);
        if (!validation.valid) return;

        const reasonStr = validation.reason;

        const ipAddress = getClientIp(req);
        const result = await resetUserQuota(
          svc,
          callerId,
          req.params.id as string,
          reasonStr,
          ipAddress,
        );

        clearAdminUsersCache();
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to reset quota';
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_modify_own_quota') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot modify your own quota' });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Cannot modify super admin' });
        } else if (message === 'user_not_found') {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
        } else {
          res.status(500).json({ error: 'admin_quota_failed', message });
        }
      }
    },
  );

  /**
   * PUT /api/admin/users/:id/ban
   * Ban or unban a user.
   * Body: { is_banned: boolean, reason?: string }
   * Requires: users.ban, reason (min 5 chars) when banning
   */
  router.put(
    '/users/:id/ban',
    requireUsersBan,
    async (req: AdminPermissionRequest, res: Response) => {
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

        if (is_banned && (!reason || reason.trim().length < 5)) {
          res.status(400).json({ error: 'ban_reason_required', message: 'Ban reason must be at least 5 characters' });
          return;
        }

        const ipAddress = getClientIp(req);
        const updated = await setUserBanStatus(
          svc,
          callerId,
          req.params.id as string,
          is_banned,
          reason?.trim() ?? null,
          ipAddress,
        );

        if (!updated) {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
          return;
        }

        clearAdminUsersCache();
        clearAdminOverviewCache();
        res.json(updated);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to update ban status';
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_modify_own_ban_status') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot modify your own ban status' });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Cannot modify super admin' });
        } else if (message === 'ban_reason_required') {
          res.status(400).json({ error: 'ban_reason_required', message: 'Ban reason must be at least 5 characters' });
        } else if (message === 'user_not_found') {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
        } else {
          res.status(500).json({ error: 'admin_ban_failed', message });
        }
      }
    },
  );

  /**
   * POST /api/admin/users/:id/sessions/revoke
   * Revoke all user sessions (sign out everywhere).
   * Body: { reason: string }
   * Requires: users.ban, reason (min 5 chars)
   */
  router.post(
    '/users/:id/sessions/revoke',
    requireUsersBan,
    async (req: AdminPermissionRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { reason } = req.body as { reason?: string };

        const validation = validateReason(req, res);
        if (!validation.valid) return;

        const reasonStr = validation.reason;

        const ipAddress = getClientIp(req);
        const result = await revokeUserSessions(
          svc,
          callerId,
          req.params.id as string,
          reasonStr,
          ipAddress,
        );

        clearAdminUsersCache();
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to revoke sessions';
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_modify_own_sessions') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot revoke your own sessions' });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Cannot modify super admin' });
        } else if (message === 'user_not_found') {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
        } else {
          res.status(500).json({ error: 'admin_revoke_failed', message });
        }
      }
    },
  );

  /**
   * PUT /api/admin/users/:id/note
   * Add or update admin-only notes on a user profile (max 500 chars).
   * Body: { note: string, reason: string }
   * Requires: users.read, reason (min 5 chars)
   */
  router.put(
    '/users/:id/note',
    requireUsersRead,
    async (req: AdminPermissionRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { note, reason } = req.body as { note?: string; reason?: string };

        const validation = validateReason(req, res);
        if (!validation.valid) return;

        const reasonStr = validation.reason;

        if (note && note.length > 500) {
          res.status(400).json({ error: 'note_too_long', message: 'Note must be 500 characters or less' });
          return;
        }

        const ipAddress = getClientIp(req);
        const updated = await setAdminNote(
          svc,
          callerId,
          req.params.id as string,
          note?.trim() ?? '',
          reasonStr,
          ipAddress,
        );

        if (!updated) {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
          return;
        }

        clearAdminUsersCache();
        res.json(updated);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to set admin note';
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_modify_own_note') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot modify your own note' });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Cannot modify super admin' });
        } else if (message === 'note_too_long') {
          res.status(400).json({ error: 'note_too_long', message: 'Note must be 500 characters or less' });
        } else if (message === 'user_not_found') {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
        } else {
          res.status(500).json({ error: 'admin_note_failed', message });
        }
      }
    },
  );

  /**
   * GET /api/admin/audit-log
   * List audit log entries with filtering.
   * Query params: page, pageSize, action, admin_id, from, to
   * Requires: audit.read
   */
  router.get('/audit-log', requireAuditRead, async (req: AdminPermissionRequest, res: Response) => {
    try {
      const callerId = req.admin!.id;
      const options: AuditLogOptions = {
        page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
        pageSize: typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : undefined,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
        admin_id: typeof req.query.admin_id === 'string' ? req.query.admin_id : undefined,
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
      };
      const result = await listAuditLog(svc, callerId, options);
      res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch audit log';
      if (message.startsWith('permission_denied')) {
        res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
      } else {
        res.status(500).json({ error: 'admin_audit_failed', message });
      }
    }
  });

  /**
   * GET /api/admin/user-audit-log
   * User registration and subscription purchase events.
   * Requires: audit.read
   */
  router.get('/user-audit-log', requireAuditRead, async (req: AdminPermissionRequest, res: Response) => {
    try {
      const page = Math.max(1, Number(req.query.page ?? 1) || 1);
      const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 20) || 20));
      const offset = (page - 1) * pageSize;
      const { data, error, count } = await svc.supabase
        .from('user_audit_log')
        .select('id, user_id, user_email, event_type, plan, amount_minor, currency, payment_id, subscription_id, status, ip_address, metadata, created_at', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) throw new Error(error.message);
      res.set('Cache-Control', 'private, no-store');
      res.json({ entries: data ?? [], total: count ?? 0, page, pageSize });
    } catch (err) {
      res.status(500).json({
        error: 'admin_user_audit_failed',
        message: err instanceof Error ? err.message : 'Failed to fetch user audit log',
      });
    }
  });

  /**
   * GET /api/admin/audit-log/export
   * Export current page of audit log as CSV.
   * Requires: audit.read
   */
  router.get('/audit-log/export', requireAuditRead, async (req: AdminPermissionRequest, res: Response) => {
    try {
      const callerId = req.admin!.id;
      const options: AuditLogOptions = {
        page: typeof req.query.page === 'string' ? Number(req.query.page) : 1,
        pageSize: typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : 50,
        action: typeof req.query.action === 'string' ? req.query.action : undefined,
        admin_id: typeof req.query.admin_id === 'string' ? req.query.admin_id : undefined,
        from: typeof req.query.from === 'string' ? req.query.from : undefined,
        to: typeof req.query.to === 'string' ? req.query.to : undefined,
      };
      const result = await listAuditLog(svc, callerId, options);

      // Generate CSV
      const headers = ['ID', 'Admin ID', 'Admin Email', 'Action', 'Target', 'Details', 'Reason', 'Created At'];
      const rows = result.entries.map((entry) => [
        entry.id,
        entry.admin_id,
        entry.admin_email,
        entry.action,
        entry.target ?? '',
        JSON.stringify(entry.details),
        entry.reason ?? '',
        entry.created_at,
      ]);

      const csv = [headers.join(','), ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))].join('\n');

      res.set('Content-Type', 'text/csv');
      res.set('Content-Disposition', `attachment; filename="audit-log-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.send(csv);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to export audit log';
      if (message.startsWith('permission_denied')) {
        res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
      } else {
        res.status(500).json({ error: 'admin_export_failed', message });
      }
    }
  });

  /**
   * GET /api/admin/users/:id/banned
   * Check whether a specific user is banned.
   * Requires: users.read
   */
  router.get(
    '/users/:id/banned',
    requireUsersRead,
    async (req: AdminPermissionRequest, res: Response) => {
      try {
        const { isUserBanned } = await import('../services/admin.js');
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
   * Requires: health.read
   */
  router.get('/data-health', requireHealthRead, (_req: AdminPermissionRequest, res: Response) => {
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
      })),
      cache: {
        storedCandles: storedCandleCacheStats(),
      },
      serverTime: new Date().toISOString(),
    });
  });

  /**
   * GET /api/admin/admins
   * List all admins with their roles and permissions.
   * Requires: admins.manage
   */
  router.get('/admins', requireAdminsManage, async (req: AdminPermissionRequest, res: Response) => {
    try {
      const callerId = req.admin!.id;
      const options: AdminListOptions = {
        page: typeof req.query.page === 'string' ? Number(req.query.page) : undefined,
        pageSize: typeof req.query.pageSize === 'string' ? Number(req.query.pageSize) : undefined,
      };
      const result = await listAdmins(svc, callerId, options);
      res.set('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to list admins';
      if (message.startsWith('permission_denied')) {
        res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
      } else {
        res.status(500).json({ error: 'admin_admins_list_failed', message });
      }
    }
  });

  /**
   * POST /api/admin/admins
   * Add a new admin by email (looks up user_id, then upserts admin role).
   * Body: { email: string, role: 'super_admin'|'admin', permissions: string[], reason: string }
   * Requires: admins.manage, reason (min 5 chars)
   */
  router.post(
    '/admins',
    requireAdminsManage,
    async (req: AdminPermissionRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { email, role, permissions, reason } = req.body as {
          email?: string;
          role?: 'super_admin' | 'admin';
          permissions?: string[];
          reason?: string;
        };

        const validation = validateReason(req, res);
        if (!validation.valid) return;

        const reasonStr = validation.reason;

        if (!email || typeof email !== 'string') {
          res.status(400).json({ error: 'invalid_email', message: 'Email is required' });
          return;
        }

        if (!role || !['super_admin', 'admin'].includes(role)) {
          res.status(400).json({ error: 'invalid_role', message: "Role must be 'super_admin' or 'admin'" });
          return;
        }

        const permArray = Array.isArray(permissions)
          ? permissions.filter((p): p is AdminPermission => ALL_ADMIN_PERMISSIONS.includes(p as AdminPermission))
          : [];

        // Look up user_id by email
        const adminSupabase = getSupabaseAdmin();
        if (!adminSupabase) {
          res.status(503).json({ error: 'supabase_not_configured', message: 'Supabase admin not configured' });
          return;
        }
        const { data: profile, error: profileError } = await adminSupabase
          .from('profiles')
          .select('id')
          .eq('email', email)
          .maybeSingle<{ id: string }>();

        if (profileError || !profile) {
          res.status(404).json({ error: 'user_not_found', message: `No user found with email: ${email}` });
          return;
        }

        const ipAddress = getClientIp(req);
        const updated = await upsertAdmin(
          svc,
          callerId,
          profile.id,
          role,
          permArray,
          reasonStr,
          ipAddress,
        );

        if (!updated) {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
          return;
        }

        res.json(updated);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to create admin';
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_modify_own_admin_role') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot modify your own admin role' });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Cannot modify super admin' });
        } else if (message === 'user_not_found') {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
        } else {
          res.status(500).json({ error: 'admin_create_failed', message });
        }
      }
    },
  );

  /**
   * PUT /api/admin/admins/:userId
   * Add or update an admin's role and permissions.
   * Body: { role: 'super_admin'|'admin', permissions: string[], reason: string }
   * Requires: admins.manage, reason (min 5 chars)
   */
  router.put(
    '/admins/:userId',
    requireAdminsManage,
    async (req: AdminPermissionRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { role, permissions, reason } = req.body as {
          role?: 'super_admin' | 'admin';
          permissions?: string[];
          reason?: string;
        };

        const validation = validateReason(req, res);
        if (!validation.valid) return;

        const reasonStr = validation.reason;

        if (!role || !['super_admin', 'admin'].includes(role)) {
          res.status(400).json({ error: 'invalid_role', message: "Role must be 'super_admin' or 'admin'" });
          return;
        }

        const permArray = Array.isArray(permissions)
          ? permissions.filter((p): p is AdminPermission => ALL_ADMIN_PERMISSIONS.includes(p as AdminPermission))
          : [];

        const ipAddress = getClientIp(req);
        const updated = await upsertAdmin(
          svc,
          callerId,
          req.params.userId as string,
          role,
          permArray,
          reasonStr,
          ipAddress,
        );

        if (!updated) {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
          return;
        }

        res.json(updated);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to upsert admin';
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_modify_own_admin_role') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot modify your own admin role' });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Cannot modify super admin' });
        } else if (message === 'user_not_found') {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
        } else {
          res.status(500).json({ error: 'admin_upsert_failed', message });
        }
      }
    },
  );

  /**
   * DELETE /api/admin/admins/:userId
   * Remove an admin (revoke all admin permissions).
   * Body: { reason: string }
   * Requires: admins.manage, reason (min 5 chars)
   */
  router.delete(
    '/admins/:userId',
    requireAdminsManage,
    async (req: AdminPermissionRequest, res: Response) => {
      try {
        const callerId = req.admin!.id;
        const { reason } = req.body as { reason?: string };

        const validation = validateReason(req, res);
        if (!validation.valid) return;

        const reasonStr = validation.reason;

        const ipAddress = getClientIp(req);
        const result = await removeAdmin(
          svc,
          callerId,
          req.params.userId as string,
          reasonStr,
          ipAddress,
        );

        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to remove admin';
        if (message.startsWith('permission_denied')) {
          res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
        } else if (message === 'cannot_remove_own_admin_role') {
          res.status(400).json({ error: 'bad_request', message: 'Cannot remove your own admin role' });
        } else if (message === 'cannot_modify_super_admin') {
          res.status(403).json({ error: 'forbidden', message: 'Cannot modify super admin' });
        } else if (message === 'user_not_found') {
          res.status(404).json({ error: 'not_found', message: 'User not found' });
        } else if (message === 'admin_not_found') {
          res.status(404).json({ error: 'not_found', message: 'Admin not found' });
        } else {
          res.status(500).json({ error: 'admin_remove_failed', message });
        }
      }
    },
  );

  /**
   * GET /api/admin/config
   * Get server configuration (read-only, no secrets).
   * Requires: config.write
   */
  router.get('/config', requireConfigWrite, async (req: AdminPermissionRequest, res: Response) => {
    try {
      const callerId = req.admin!.id;
      const config = await getServerConfig(svc, callerId);
      res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=30');
      res.json(config);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch config';
      if (message.startsWith('permission_denied')) {
        res.status(403).json({ error: 'forbidden', message: message.replace('permission_denied: ', '') });
      } else {
        res.status(500).json({ error: 'admin_config_failed', message });
      }
    }
  });


  return router;
}

/**
 * Clears the /api/admin/users cache (call after plan or ban changes).
 */
export function clearAdminUsersCache(): void {
  adminUsersCache.clear();
}

/**
 * Clears the /api/admin/overview cache.
 */
export function clearAdminOverviewCache(): void {
  adminOverviewCache.clear();
}