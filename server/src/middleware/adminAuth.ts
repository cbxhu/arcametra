import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import {
  getProfileCached,
  clearProfileCache,
  type CachedProfile,
} from '../lib/profileCache.js';
import type { AuthenticatedRequest } from './auth.js';

export interface AdminAuthenticatedRequest extends AuthenticatedRequest {
  admin?: { id: string; email: string; is_super_admin: boolean };
}

export interface AdminPermissionRequest extends AuthenticatedRequest {
  admin?: { id: string; email: string; is_super_admin: boolean; permissions: string[] };
}

export interface RequireSuperAdminDeps {
  supabase?: SupabaseClient;
}

/**
 * Builds a minimal CachedProfile from a Supabase profiles row.
 * Selects only the columns needed for authz.
 */
function profileFromRow(row: {
  id: string;
  email: string;
  plan: string;
  plan_expires_at: string | null;
  is_super_admin: boolean;
  is_banned: boolean;
  banned_reason: string | null;
  updated_at: string | null;
  monthly_usage?: number;
}): CachedProfile {
  const isPaidPlan = row.plan === 'pro' || row.plan === 'max';
  const planExpiresMs = row.plan_expires_at ? Date.parse(row.plan_expires_at) : null;
  const isPaidActive = isPaidPlan && planExpiresMs !== null && planExpiresMs > Date.now();
  const effectivePlan: 'free' | 'pro' | 'max' = isPaidActive
    ? (row.plan as 'free' | 'pro' | 'max')
    : 'free';
  const limits: Record<'free' | 'pro' | 'max', number | null> = { free: 5, pro: 15, max: null };

  return {
    id: row.id,
    email: row.email,
    plan: effectivePlan,
    planExpiresAt: row.plan_expires_at,
    isSuperAdmin: row.is_super_admin ?? false,
    isBanned: row.is_banned ?? false,
    bannedReason: row.banned_reason ?? null,
    monthlyUsage: row.monthly_usage ?? 0,
    monthlyLimit: limits[effectivePlan],
    updatedAt: row.updated_at ?? null,
  };
}

/**
 * Factory that creates a requireSuperAdmin middleware with an injectable Supabase client.
 * Uses the 60s profile cache to avoid repeated Supabase reads.
 */
export function createRequireSuperAdmin(deps: RequireSuperAdminDeps = {}) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const supabase = deps.supabase ?? getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    const profile = await getProfileCached(user.id, supabase, async (client) => {
      const { data } = await client
        .from('profiles')
        .select('id, email, plan, plan_expires_at, is_super_admin, is_banned, banned_reason, updated_at')
        .eq('id', user.id)
        .maybeSingle<{
          id: string;
          email: string;
          plan: string;
          plan_expires_at: string | null;
          is_super_admin: boolean;
          is_banned: boolean;
          banned_reason: string | null;
          updated_at: string | null;
        }>();
      if (!data) return null;
      return profileFromRow(data);
    });

    if (!profile || !profile.isSuperAdmin) {
      res.status(403).json({ error: 'forbidden', message: 'Super admin access required' });
      return;
    }

    (req as AdminAuthenticatedRequest).admin = {
      id: profile.id,
      email: profile.email,
      is_super_admin: true,
    };
    next();
  };
}

/**
 * Default requireSuperAdmin middleware using getSupabaseAdmin().
 */
export const requireSuperAdmin = createRequireSuperAdmin();

/**
 * Middleware that requires AAL2 (multi-factor authentication) for sensitive admin operations.
 * Checks the Supabase Auth session's AAL level.
 */
export async function requireAdminMfa(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
    return;
  }

  // Ask Supabase Auth to validate the token and return the session (incl. AAL).
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    res.status(503).json({ error: 'supabase_not_configured' });
    return;
  }

  const authHeader = req.header('authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) {
    res.status(401).json({ error: 'unauthorized', message: 'Invalid session' });
    return;
  }

  const aal = (data.user as { aal?: string }).aal;
  if (aal !== 'aal2') {
    res.status(403).json({
      error: 'mfa_required',
      message: 'Two-factor authentication (2FA) is required for this admin action. Enable TOTP in Supabase Auth.',
      aal: aal ?? 'aal1',
    });
    return;
  }

  next();
}

/**
 * Middleware that rejects banned users from all authenticated routes.
 * Accepts an optional `checkBanned` function for testing.
 */
export interface RequireNotBannedDeps {
  checkBanned?: (userId: string) => Promise<{ banned: boolean; reason: string | null }>;
}

export function createRequireNotBanned(deps: RequireNotBannedDeps = {}) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    let banned: { banned: boolean; reason: string | null };
    if (deps.checkBanned) {
      banned = await deps.checkBanned(user.id);
    } else {
      const supabase = getSupabaseAdmin();
      if (!supabase) {
        // Cannot check ban status without Supabase; allow request to proceed.
        next();
        return;
      }
      const profile = await getProfileCached(user.id, supabase, async (client) => {
        const { data } = await client
          .from('profiles')
          .select('id, email, plan, plan_expires_at, is_super_admin, is_banned, banned_reason, updated_at')
          .eq('id', user.id)
          .maybeSingle<{
            id: string;
            email: string;
            plan: string;
            plan_expires_at: string | null;
            is_super_admin: boolean;
            is_banned: boolean;
            banned_reason: string | null;
            updated_at: string | null;
          }>();
        if (!data) return null;
        return profileFromRow(data);
      });
      banned = {
        banned: profile?.isBanned ?? false,
        reason: profile?.bannedReason ?? null,
      };
    }

    if (banned.banned) {
      res.status(403).json({
        error: 'user_banned',
        message: 'Your account has been banned. Contact support for details.',
        reason: banned.reason ?? null,
      });
      return;
    }

    next();
  };
}

