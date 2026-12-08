import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { env, normalizeSecret } from '../config/env.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { TtlCache } from '../lib/cache.js';

/**
 * Short-TTL cache for Supabase Auth token verification.
 *
 * `supabase.auth.getUser(token)` is a network call to Supabase Auth. Without
 * caching, every authenticated API request hits Supabase Auth, which is the
 * largest source of Supabase egress on this server. A 30s TTL keeps revoked
 * tokens out within 30s while dramatically reducing repeated Auth calls for
 * the same user within a session.
 */
const tokenVerifyCache = new TtlCache<string, AuthenticatedUser | null>(30 * 1000);

/**
 * Clears the token verification cache for a user (call on ban/unban/plan
 * change so the new state takes effect immediately).
 */
export function clearTokenVerifyCache(token?: string): void {
  if (token) {
    tokenVerifyCache.delete(token);
  } else {
    tokenVerifyCache.clear();
  }
}

export interface AuthenticatedUser {
  id: string;
  email: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export type TokenVerifier = (
  token: string,
  supabase?: SupabaseClient | null,
) => Promise<AuthenticatedUser | null>;

export async function defaultVerifyToken(
  token: string,
  supabase?: SupabaseClient | null,
): Promise<AuthenticatedUser | null> {
  // Check short-TTL cache first to avoid repeated Supabase Auth network calls.
  const cached = tokenVerifyCache.get(token);
  if (cached !== undefined) {
    return cached;
  }

  const client = supabase ?? getSupabaseAdmin();
  if (!client) {
    return null;
  }

  const { data, error } = await client.auth.getUser(token);
  const user = error || !data?.user
    ? null
    : { id: data.user.id, email: data.user.email ?? '' };

  tokenVerifyCache.set(token, user);
  return user;
}

/**
 * Middleware that validates a Supabase Bearer token and attaches `req.user`.
 */
export function createRequireAuth(verifyToken: TokenVerifier = defaultVerifyToken) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.header('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match) {
      res.status(401).json({ error: 'unauthorized', message: 'Missing Bearer token' });
      return;
    }

    const token = match[1].trim();
    if (!token) {
      res.status(401).json({ error: 'unauthorized', message: 'Empty Bearer token' });
      return;
    }

    try {
      const user = await verifyToken(token);
      if (!user) {
        res.status(401).json({ error: 'unauthorized', message: 'Invalid or expired token' });
        return;
      }
      req.user = user;
      next();
    } catch (err) {
      res.status(503).json({
        error: 'auth_unavailable',
        message: err instanceof Error ? err.message : 'Unable to verify token',
      });
    }
  };
}

export const requireAuth = createRequireAuth();

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Middleware protecting cron endpoints with the x-cron-secret header.
 */
export function createRequireCronSecret(expectedSecret?: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const secret = normalizeSecret(expectedSecret ?? env.cronSecret, 'CRON_SECRET');
    if (!secret) {
      res.status(503).json({ error: 'cron_not_configured', message: 'CRON_SECRET is not set' });
      return;
    }

    const provided = normalizeSecret(req.header('x-cron-secret'));
    if (!provided || !safeEqual(provided, secret)) {
      const hint = !provided
        ? 'Missing x-cron-secret header.'
        : provided.length !== secret.length
          ? 'Header length differs from server CRON_SECRET. Check Render CRON_SECRET and ensure Render redeployed after saving.'
          : 'Header value differs from server CRON_SECRET. Check Render CRON_SECRET and ensure Render redeployed after saving.';

      res.status(401).json({
        error: 'unauthorized',
        message: 'Invalid cron secret',
        hint,
      });
      return;
    }

    next();
  };
}

export const requireCronSecret = createRequireCronSecret();
