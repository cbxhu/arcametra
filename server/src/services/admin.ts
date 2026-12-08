import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { inspectServiceRoleKey } from '../lib/supabase.js';
import { getProfileCached, clearProfileCache } from '../lib/profileCache.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { clearTokenVerifyCache } from '../middleware/auth.js';

export type PlanTier = 'free' | 'pro' | 'max';

export interface AdminUserRow {
  id: string;
  email: string;
  plan: PlanTier;
  plan_expires_at: string | null;
  is_super_admin: boolean;
  is_banned: boolean;
  banned_at: string | null;
  banned_reason: string | null;
  created_at: string;
  updated_at: string | null;
  monthly_usage: number;
  monthly_limit: number | null;
}

export interface AdminListOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  plan?: PlanTier | '';
  banned?: boolean | '';
}

export interface AdminListResult {
  users: AdminUserRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuditLogEntry {
  id: string;
  admin_id: string;
  admin_email: string;
  action: string;
  target: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AdminServiceDeps {
  supabase: SupabaseClient;
}

/**
 * Verifies the caller is a super admin by checking the profiles table.
 * Returns the caller's profile row if authorized, otherwise null.
 */
export async function requireSuperAdmin(
  deps: AdminServiceDeps,
  callerId: string,
): Promise<{ id: string; email: string; is_super_admin: boolean } | null> {
  const profile = await getProfileCached(callerId, deps.supabase, async (client) => {
    const { data } = await client
      .from('profiles')
      .select('id, email, is_super_admin')
      .eq('id', callerId)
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

  if (!profile || !profile.isSuperAdmin) {
    return null;
  }
  return { id: profile.id, email: profile.email, is_super_admin: true };
}

/**
 * Lists all user profiles with plan, ban status, and current-month usage.
 * Only callable by super admins.
 */
export async function listAdminUsers(
  deps: AdminServiceDeps,
  callerId: string,
  options: AdminListOptions = {},
): Promise<AdminListResult> {
  const caller = await requireSuperAdmin(deps, callerId);
  if (!caller) {
    throw new Error('super_admin_required');
  }

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 25));
  const offset = (page - 1) * pageSize;
  const month = new Date().toISOString().slice(0, 7); // YYYY-MM

  let query = deps.supabase
    .from('profiles')
    .select(
      'id, email, plan, plan_expires_at, is_super_admin, is_banned, banned_at, banned_reason, created_at, updated_at',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (options.search) {
    query = query.ilike('email', `%${options.search}%`);
  }
  if (options.plan) {
    query = query.eq('plan', options.plan);
  }
  if (options.banned !== undefined && options.banned !== '') {
    query = query.eq('is_banned', options.banned);
  }

  const { data, error, count } = await query;

  if (error) {
    throw new Error(`Failed to list users: ${error.message}`);
  }

  // Fetch usage for all returned users in this month
  const userIds = (data ?? []).map((row) => row.id);
  const usageByUser: Record<string, number> = {};
  if (userIds.length > 0) {
    const { data: usageRows, error: usageError } = await deps.supabase
      .from('analysis_usage')
      .select('user_id, count')
      .eq('month', month)
      .in('user_id', userIds);

    if (!usageError && usageRows) {
      for (const row of usageRows) {
        usageByUser[row.user_id] = row.count;
      }
    }
  }

  const users: AdminUserRow[] = (data ?? []).map((row) => {
    const planExpiresMs = row.plan_expires_at ? Date.parse(row.plan_expires_at) : null;
    const nowMs = Date.now();
    const isPaidActive =
      (row.plan === 'pro' || row.plan === 'max') &&
      (planExpiresMs === null || (Number.isFinite(planExpiresMs) && planExpiresMs > nowMs));

    let effectivePlan: PlanTier = 'free';
    if (isPaidActive) {
      effectivePlan = row.plan;
    }

    const limits: Record<PlanTier, number | null> = { free: 5, pro: 15, max: null };

    return {
      id: row.id,
      email: row.email,
      plan: effectivePlan,
      plan_expires_at: row.plan_expires_at,
      is_super_admin: row.is_super_admin ?? false,
      is_banned: row.is_banned ?? false,
      banned_at: row.banned_at,
      banned_reason: row.banned_reason,
      created_at: row.created_at,
      updated_at: row.updated_at,
      monthly_usage: usageByUser[row.id] ?? 0,
      monthly_limit: limits[effectivePlan],
    };
  });

  return {
    users,
    total: count ?? 0,
    page,
    pageSize,
  };
}

/**
 * Gets a single user's profile with full details including ban status and usage.
 */
export async function getAdminUser(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
): Promise<AdminUserRow | null> {
  const caller = await requireSuperAdmin(deps, callerId);
  if (!caller) {
    throw new Error('super_admin_required');
  }

  const month = new Date().toISOString().slice(0, 7);

  const { data, error } = await deps.supabase
    .from('profiles')
    .select('id, email, plan, plan_expires_at, is_super_admin, is_banned, banned_at, banned_reason, created_at, updated_at')
    .eq('id', targetUserId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch user: ${error.message}`);
  }
  if (!data) {
    return null;
  }

  const { data: usageRow } = await deps.supabase
    .from('analysis_usage')
    .select('count')
    .eq('user_id', targetUserId)
    .eq('month', month)
    .maybeSingle<{ count: number }>();

  const planExpiresMs = data.plan_expires_at ? Date.parse(data.plan_expires_at) : null;
  const nowMs = Date.now();
  const isPaidActive =
    (data.plan === 'pro' || data.plan === 'max') &&
    (planExpiresMs === null || (Number.isFinite(planExpiresMs) && planExpiresMs > nowMs));

  let effectivePlan: PlanTier = 'free';
  if (isPaidActive) {
    effectivePlan = data.plan;
  }

  const limits: Record<PlanTier, number | null> = { free: 5, pro: 15, max: null };

  return {
    id: data.id,
    email: data.email,
    plan: effectivePlan,
    plan_expires_at: data.plan_expires_at,
    is_super_admin: data.is_super_admin ?? false,
    is_banned: data.is_banned ?? false,
    banned_at: data.banned_at,
    banned_reason: data.banned_reason,
    created_at: data.created_at,
    updated_at: data.updated_at,
    monthly_usage: usageRow?.count ?? 0,
    monthly_limit: limits[effectivePlan],
  };
}

/**
 * Updates a user's plan (free / pro / max) and optional expiry.
 * Only callable by super admins.
 */
export async function updateUserPlan(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  plan: PlanTier,
  planExpiresAt: string | null,
): Promise<{ id: string; email: string; plan: PlanTier; plan_expires_at: string | null } | null> {
  const caller = await requireSuperAdmin(deps, callerId);
  if (!caller) {
    throw new Error('super_admin_required');
  }

  if (targetUserId === caller.id) {
    throw new Error('cannot_modify_own_plan');
  }

  const keyCheck = inspectServiceRoleKey(env.supabaseServiceRoleKey);
  if (!keyCheck.valid) {
    throw new Error(`Service role key invalid: ${keyCheck.reason}`);
  }

  const { data, error } = await deps.supabase
    .from('profiles')
    .update({
      plan,
      plan_expires_at: planExpiresAt,
      updated_at: new Date().toISOString(),
    })
    .eq('id', targetUserId)
    .select('id, email, plan, plan_expires_at')
    .single<{ id: string; email: string; plan: string; plan_expires_at: string | null }>();

  if (error) {
    throw new Error(`Failed to update plan: ${error.message}`);
  }
  if (!data) {
    return null;
  }

  await insertAuditLog(deps, caller.id, 'admin_update_plan', targetUserId, {
    target_email: data.email,
    new_plan: plan,
    plan_expires_at: planExpiresAt,
  });

  // Invalidate profile cache so the change is reflected within one request, not 60s.
  clearProfileCache(targetUserId);
  // Invalidate token verify cache so banned/downgraded users lose access quickly.
  clearTokenVerifyCache();

  return {
    id: data.id,
    email: data.email,
    plan: data.plan as PlanTier,
    plan_expires_at: data.plan_expires_at,
  };
}

/**
 * Bans or unbans a user. Banned users cannot sign in or use the app.
 * Only callable by super admins.
 */
export async function setUserBanStatus(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  isBanned: boolean,
  reason: string | null,
): Promise<{ id: string; email: string; is_banned: boolean } | null> {
  const caller = await requireSuperAdmin(deps, callerId);
  if (!caller) {
    throw new Error('super_admin_required');
  }

  if (targetUserId === caller.id) {
    throw new Error('cannot_modify_own_ban_status');
  }

  const keyCheck = inspectServiceRoleKey(env.supabaseServiceRoleKey);
  if (!keyCheck.valid) {
    throw new Error(`Service role key invalid: ${keyCheck.reason}`);
  }

  const updateData: Record<string, unknown> = {
    is_banned: isBanned,
    updated_at: new Date().toISOString(),
  };
  if (isBanned) {
    updateData.banned_at = new Date().toISOString();
    updateData.banned_reason = reason ?? null;
  } else {
    updateData.banned_at = null;
    updateData.banned_reason = null;
  }

  const { data, error } = await deps.supabase
    .from('profiles')
    .update(updateData)
    .eq('id', targetUserId)
    .select('id, email, is_banned')
    .single<{ id: string; email: string; is_banned: boolean }>();

  if (error) {
    throw new Error(`Failed to update ban status: ${error.message}`);
  }
  if (!data) {
    return null;
  }

  await insertAuditLog(deps, caller.id, isBanned ? 'admin_ban_user' : 'admin_unban_user', targetUserId, {
    target_email: data.email,
    reason,
  });

  // Invalidate profile cache so the ban status is reflected within one request, not 60s.
  clearProfileCache(targetUserId);
  // Invalidate token verify cache so banned users lose access quickly.
  clearTokenVerifyCache();

  return {
    id: data.id,
    email: data.email,
    is_banned: data.is_banned,
  };
}

/**
 * Inserts an audit log entry for an admin action.
 */
export async function insertAuditLog(
  deps: AdminServiceDeps,
  adminId: string,
  action: string,
  target: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  await deps.supabase.from('audit_log').insert({
    admin_id: adminId,
    action,
    target,
    details,
  });
}

/**
 * Lists audit log entries, newest first.
 */
export async function listAuditLog(
  deps: AdminServiceDeps,
  callerId: string,
  options: { page?: number; pageSize?: number; action?: string } = {},
): Promise<{ entries: AuditLogEntry[]; total: number }> {
  const caller = await requireSuperAdmin(deps, callerId);
  if (!caller) {
    throw new Error('super_admin_required');
  }

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  let query = deps.supabase
    .from('audit_log')
    .select(
      'id, admin_id, action, target, details, created_at, profiles!inner(email)',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (options.action) {
    query = query.eq('action', options.action);
  }

  const { data, error, count } = await query;

  if (error) {
    throw new Error(`Failed to fetch audit log: ${error.message}`);
  }

  const entries: AuditLogEntry[] = (data ?? []).map((row: unknown) => {
    const r = row as { id: string; admin_id: string; action: string; target: string | null; details: unknown; created_at: string; profiles: { email: string }[] };
    return {
      id: r.id,
      admin_id: r.admin_id,
      admin_email: r.profiles?.[0]?.email ?? '',
      action: r.action,
      target: r.target,
      details: (r.details as Record<string, unknown>) ?? {},
      created_at: r.created_at,
    };
  });

  return { entries, total: count ?? 0 };
}

/**
 * Checks whether a user is banned. Used by auth middleware to reject banned users.
 */
export async function isUserBanned(
  deps: AdminServiceDeps,
  userId: string,
): Promise<{ banned: boolean; reason: string | null }> {
  const profile = await getProfileCached(userId, deps.supabase, async (client) => {
    const { data } = await client
      .from('profiles')
      .select('id, email, plan, plan_expires_at, is_super_admin, is_banned, banned_reason, updated_at')
      .eq('id', userId)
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
    const isPaidPlan = data.plan === 'pro' || data.plan === 'max';
    const planExpiresMs = data.plan_expires_at ? Date.parse(data.plan_expires_at) : null;
    const isPaidActive = isPaidPlan && planExpiresMs !== null && planExpiresMs > Date.now();
    const effectivePlan: 'free' | 'pro' | 'max' = isPaidActive ? (data.plan as 'free' | 'pro' | 'max') : 'free';
    const limits: Record<'free' | 'pro' | 'max', number | null> = { free: 5, pro: 15, max: null };

    return {
      id: data.id,
      email: data.email,
      plan: effectivePlan,
      planExpiresAt: data.plan_expires_at,
      isSuperAdmin: data.is_super_admin ?? false,
      isBanned: data.is_banned ?? false,
      bannedReason: data.banned_reason ?? null,
      monthlyUsage: 0,
      monthlyLimit: limits[effectivePlan],
      updatedAt: data.updated_at ?? null,
    };
  });

  if (!profile) {
    return { banned: false, reason: null };
  }
  return { banned: profile.isBanned, reason: profile.bannedReason ?? null };
}
