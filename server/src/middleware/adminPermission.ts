import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import {
  getProfileCached,
  clearProfileCache,
  type CachedProfile,
} from '../lib/profileCache.js';
import type { AuthenticatedRequest } from './auth.js';
import { createRequireSuperAdmin } from './adminAuth.js';
import { env } from '../config/env.js';
import {
  type AdminPermission,
  ALL_ADMIN_PERMISSIONS,
  DEFAULT_ADMIN_PERMISSIONS,
  SUPER_ADMIN_PERMISSIONS,
  isSuperAdminOnly,
} from '../config/adminPermissions.js';

export interface AdminPermissionRequest extends AuthenticatedRequest {
  admin?: {
    id: string;
    email: string;
    is_super_admin: boolean;
    permissions: AdminPermission[];
  };
  supabase?: SupabaseClient; // For test injection
}

/**
 * Rate limiter for admin write operations.
 * In-memory, per-admin, sliding window.
 */
interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const adminWriteRateLimits = new Map<string, RateLimitEntry>();
const ADMIN_WRITE_WINDOW_MS = 60 * 1000; // 1 minute
const ADMIN_WRITE_MAX_REQUESTS = 30; // per window

function checkAdminWriteRateLimit(adminId: string): { allowed: boolean; retryAfterMs?: number } {
  const now = Date.now();
  const entry = adminWriteRateLimits.get(adminId);

  if (!entry || entry.resetAt <= now) {
    adminWriteRateLimits.set(adminId, { count: 1, resetAt: now + ADMIN_WRITE_WINDOW_MS });
    return { allowed: true };
  }

  if (entry.count >= ADMIN_WRITE_MAX_REQUESTS) {
    return { allowed: false, retryAfterMs: entry.resetAt - now };
  }

  entry.count++;
  return { allowed: true };
}

function clearAdminWriteRateLimit(adminId: string): void {
  adminWriteRateLimits.delete(adminId);
}

/**
 * Middleware factory that creates a requirePermission middleware.
 * Checks if the authenticated admin has the required permission.
 * 
 * @param permission - The permission to check
 * @param options - Optional: custom supabase client, rateLimit flag
 * 
 * Usage:
 *   router.put('/users/:id/plan', requirePermission('users.plan'), handler)
 */
export function createRequirePermission(
  permission: AdminPermission,
  options: { supabase?: SupabaseClient; rateLimit?: boolean } = {}
) {
  const { supabase: customSupabase, rateLimit = true } = options;

  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    // Check for Supabase client in order: req.supabase (test injection), customSupabase (option), getSupabaseAdmin() (production)
    const supabase = (req as AdminPermissionRequest).supabase ?? customSupabase ?? getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    const profile = await getProfileCached(user.id, supabase, async (client) => {
      const { data } = await client
        .from('profiles')
        .select('id, email, is_super_admin')
        .eq('id', user.id)
        .maybeSingle<{ id: string; email: string; is_super_admin: boolean }>();
      if (!data) return null;
      return {
        id: data.id,
        email: data.email,
        plan: 'free',
        planExpiresAt: null,
        isSuperAdmin: data.is_super_admin ?? false,
        isBanned: false,
        bannedReason: null,
        monthlyUsage: 0,
        monthlyLimit: 5,
        updatedAt: null,
      };
    });

    if (!profile) {
      res.status(403).json({ error: 'forbidden', message: 'User profile not found' });
      return;
    }

    let permissions: AdminPermission[] = [];

    if (profile.isSuperAdmin) {
      permissions = SUPER_ADMIN_PERMISSIONS;
    } else {
      // Fetch admin permissions from admins table
      const { data: adminRow } = await supabase
        .from('admins')
        .select('permissions')
        .eq('user_id', user.id)
        .maybeSingle<{ permissions: AdminPermission[] }>();

      if (adminRow) {
        permissions = Array.isArray(adminRow.permissions)
          ? adminRow.permissions.filter((p): p is AdminPermission => ALL_ADMIN_PERMISSIONS.includes(p))
          : DEFAULT_ADMIN_PERMISSIONS;
      }
    }

    // Admin-role management is reserved for the super admin even if a
    // malformed or stale admins row contains admins.manage.
    if (isSuperAdminOnly(permission) && !profile.isSuperAdmin) {
      res.status(403).json({
        error: 'forbidden',
        message: 'Only the super admin can manage admin roles.',
        required: permission,
      });
      return;
    }

    // Check permission
    if (!permissions.includes(permission)) {
      // Log the permission denial for audit
      console.warn(`[admin-permission] Denied: user=${user.id} email=${profile.email} permission=${permission} hasPermissions=${JSON.stringify(permissions)}`);
      res.status(403).json({
        error: 'forbidden',
        message: `Permission required: ${permission}`,
        required: permission,
      });
      return;
    }

    // Rate limit for write operations
    if (rateLimit && ['PUT', 'POST', 'DELETE', 'PATCH'].includes(req.method)) {
      const rl = checkAdminWriteRateLimit(user.id);
      if (!rl.allowed) {
        res.set('Retry-After', String(Math.ceil((rl.retryAfterMs ?? 60000) / 1000)));
        res.status(429).json({
          error: 'rate_limited',
          message: 'Admin write rate limit exceeded. Try again in a moment.',
          retryAfterSeconds: Math.ceil((rl.retryAfterMs ?? 60000) / 1000),
        });
        return;
      }
    }

    // Attach admin info to request
    (req as AdminPermissionRequest).admin = {
      id: profile.id,
      email: profile.email,
      is_super_admin: profile.isSuperAdmin,
      permissions,
    };

    next();
  };
}

/**
 * Pre-built middleware for each permission
 */
export const requireUsersRead = createRequirePermission('users.read');
export const requireUsersPlan = createRequirePermission('users.plan');
export const requireUsersBan = createRequirePermission('users.ban');
export const requireUsersQuota = createRequirePermission('users.quota');
export const requireConfigWrite = createRequirePermission('config.write');
export const requireHealthRead = createRequirePermission('health.read');
export const requireAuditRead = createRequirePermission('audit.read');
export const requireAdminsManage = createRequirePermission('admins.manage');

/**
 * Middleware that requires super admin (bypasses permission checks)
 */
export const requireSuperAdmin = createRequireSuperAdmin();

/**
 * Validate that a reason string is provided and meets minimum length
 */
export function validateReason(
  req: Request,
  res: Response,
  minLength = 5
): { valid: boolean; reason: string } {
  const { reason } = req.body as { reason?: string };
  const reasonStr = reason?.trim() ?? '';
  if (!reasonStr || reasonStr.length < minLength) {
    res.status(400).json({
      error: 'invalid_reason',
      message: `Reason is required (minimum ${minLength} characters)`,
    });
    return { valid: false, reason: '' };
  }
  return { valid: true, reason: reasonStr };
}

/**
 * Get client IP address for audit logging
 */
export function getClientIp(req: Request): string {
  const forwarded = req.header('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip ?? req.socket.remoteAddress ?? 'unknown';
}