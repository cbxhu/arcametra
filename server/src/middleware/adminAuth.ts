import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { isUserBanned } from '../services/admin.js';
import type { AuthenticatedRequest } from './auth.js';

export interface AdminAuthenticatedRequest extends AuthenticatedRequest {
  admin?: { id: string; email: string; is_super_admin: boolean };
}

export interface RequireSuperAdminDeps {
  supabase?: SupabaseClient;
}

/**
 * Factory that creates a requireSuperAdmin middleware with an injectable Supabase client.
 * Useful for testing without live Supabase credentials.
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

    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, is_super_admin')
      .eq('id', user.id)
      .maybeSingle<{ id: string; email: string; is_super_admin: boolean }>();

    if (error || !data || !data.is_super_admin) {
      res.status(403).json({ error: 'forbidden', message: 'Super admin access required' });
      return;
    }

    (req as AdminAuthenticatedRequest).admin = data;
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

  // Re-fetch the user from Supabase to get the latest AAL claim from the JWT.
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    res.status(503).json({ error: 'supabase_not_configured' });
    return;
  }

  const { data, error } = await supabase.auth.getUser(
    req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? '',
  );

  if (error || !data.user) {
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
      banned = await isUserBanned({ supabase }, user.id);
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

