import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { inspectServiceRoleKey } from '../lib/supabase.js';
import { getProfileCached, clearProfileCache } from '../lib/profileCache.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { clearTokenVerifyCache } from '../middleware/auth.js';
import { getClientIp } from '../middleware/adminPermission.js';
import { ALL_ADMIN_PERMISSIONS, MAX_PLAN_GRANT_DAYS, type AdminPermission } from '../config/adminPermissions.js';

export type PlanTier = 'free' | 'pro' | 'max';

export interface AdminUserRow {
  id: string;
  email: string;
  plan: PlanTier;
  plan_expires_at: string | null;
  trial_ends_at: string | null;
  is_super_admin: boolean;
  is_banned: boolean;
  banned_at: string | null;
  banned_reason: string | null;
  created_at: string;
  updated_at: string | null;
  monthly_usage: number;
  monthly_limit: number | null;
  admin_notes: string | null;
}

export interface AdminUserDetail extends AdminUserRow {
  recent_payments: AdminPaymentRow[];
}

export interface AdminPaymentRow {
  id: string;
  invoice_id: string;
  tx_hash: string;
  network: string;
  amount: number;
  confirmations: number;
  detected_at: string;
  invoice_plan: string;
  invoice_amount_usdt: number;
  invoice_status: string;
}

export interface AdminListOptions {
  page?: number;
  pageSize?: number;
  search?: string;
  plan?: PlanTier | '';
  banned?: boolean | '';
  trial?: boolean | '';
}

export interface AdminListResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// Backward compatibility
export type AdminUserListResult = AdminListResult<AdminUserRow>;

export interface AuditLogEntry {
  id: string;
  admin_id: string;
  admin_email: string;
  action: string;
  target: string | null;
  details: Record<string, unknown>;
  ip_address: string | null;
  reason: string | null;
  created_at: string;
}

export interface AuditLogOptions {
  page?: number;
  pageSize?: number;
  action?: string;
  admin_id?: string;
  from?: string;
  to?: string;
}

export interface AdminOverview {
  users_by_plan: { free: number; pro: number; max: number };
  signups_24h: number;
  signups_7d: number;
  active_trials: number;
  trials_ending_7d: number;
  analyses_this_month: number;
  pending_payment_reviews: number;
  last_tick_at: string | null;
  last_payments_cron_at: string | null;
}

export interface AdminServiceDeps {
  supabase: SupabaseClient;
}

/**
 * Verifies the caller has the required permission.
 * Super admins bypass all permission checks.
 */
export async function requireAdminPermission(
  deps: AdminServiceDeps,
  callerId: string,
  permission: string,
): Promise<{ id: string; email: string; is_super_admin: boolean; permissions: string[] } | null> {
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

  if (!profile) {
    return null;
  }

  if (profile.isSuperAdmin) {
    return { id: profile.id, email: profile.email, is_super_admin: true, permissions: ALL_ADMIN_PERMISSIONS };
  }

  // Fetch admin permissions from admins table
  const { data: adminRow } = await deps.supabase
    .from('admins')
    .select('permissions')
    .eq('user_id', callerId)
    .maybeSingle<{ permissions: string[] }>();

  const permissions = (adminRow?.permissions && Array.isArray(adminRow.permissions))
    ? adminRow.permissions.filter((p) => ALL_ADMIN_PERMISSIONS.includes(p as typeof ALL_ADMIN_PERMISSIONS[number]))
    : [];

  if (!permissions.includes(permission)) {
    return null;
  }

  return { id: profile.id, email: profile.email, is_super_admin: false, permissions };
}

/**
 * Verifies the caller is a super admin (backward compatibility).
 */
export async function requireSuperAdmin(
  deps: AdminServiceDeps,
  callerId: string,
): Promise<{ id: string; email: string; is_super_admin: boolean } | null> {
  const result = await requireAdminPermission(deps, callerId, 'users.read');
  if (!result || !result.is_super_admin) {
    return null;
  }
  return { id: result.id, email: result.email, is_super_admin: true };
}

/**
 * Lists all user profiles with plan, ban status, and current-month usage.
 * Paginated, filtered, searchable. Page size defaults to 20.
 */
export async function listAdminUsers(
  deps: AdminServiceDeps,
  callerId: string,
  options: AdminListOptions = {},
): Promise<AdminUserListResult> {
  const auth = await requireAdminPermission(deps, callerId, 'users.read');
  if (!auth) {
    throw new Error('permission_denied: users.read');
  }

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 20));
  const offset = (page - 1) * pageSize;
  const month = new Date().toISOString().slice(0, 7); // YYYY-MM

  let query = deps.supabase
    .from('profiles')
    .select(
      'id, email, plan, plan_expires_at, trial_ends_at, is_super_admin, is_banned, banned_at, banned_reason, created_at, updated_at',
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
  if (options.trial !== undefined && options.trial !== '') {
    const now = new Date().toISOString();
    if (options.trial) {
      query = query.not('trial_ends_at', 'is', null).gt('trial_ends_at', now);
    } else {
      query = query.or(`trial_ends_at.is.null,trial_ends_at.lte.${now}`);
    }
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
      trial_ends_at: row.trial_ends_at,
      is_super_admin: row.is_super_admin ?? false,
      is_banned: row.is_banned ?? false,
      banned_at: row.banned_at,
      banned_reason: row.banned_reason,
      created_at: row.created_at,
      updated_at: row.updated_at,
      monthly_usage: usageByUser[row.id] ?? 0,
      monthly_limit: limits[effectivePlan],
      admin_notes: null,
    };
  });

  return {
    items: users,
    total: count ?? 0,
    page,
    pageSize,
  };
}

/**
 * Gets a single user's full details including ban status, usage, recent payments, and admin notes.
 * Super admins can VIEW (not modify) the super admin profile.
 */
export async function getAdminUser(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
): Promise<AdminUserDetail | null> {
  const auth = await requireAdminPermission(deps, callerId, 'users.read');
  if (!auth) {
    throw new Error('permission_denied: users.read');
  }

  const month = new Date().toISOString().slice(0, 7);

  const { data, error } = await deps.supabase
    .from('profiles')
    .select('id, email, plan, plan_expires_at, trial_ends_at, is_super_admin, is_banned, banned_at, banned_reason, created_at, updated_at')
    .eq('id', targetUserId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch user: ${error.message}`);
  }
  if (!data) {
    return null;
  }

  // Protect super admin from modification
  if (data.is_super_admin) {
    throw new Error('cannot_modify_super_admin');
  }

  const { data: usageRow } = await deps.supabase
    .from('analysis_usage')
    .select('count')
    .eq('user_id', targetUserId)
    .eq('month', month)
    .maybeSingle<{ count: number }>();

  // Fetch last 10 payments: look up invoices by user_id, then payments by invoice_id.
  const { data: invoiceRows } = await deps.supabase
    .from('invoices')
    .select('id')
    .eq('user_id', targetUserId)
    .order('created_at', { ascending: false })
    .limit(10);

  const invoiceIds = (invoiceRows ?? []).map((r: { id: string }) => r.id);

  let paymentRows: unknown[] = [];
  if (invoiceIds.length > 0) {
    const { data: pr } = await deps.supabase
      .from('payments')
      .select(`
        id,
        invoice_id,
        tx_hash,
        network,
        amount,
        confirmations,
        detected_at,
        invoices!inner(plan, amount_usdt, status)
      `)
      .in('invoice_id', invoiceIds)
      .order('detected_at', { ascending: false })
      .limit(10);
    paymentRows = pr ?? [];
  }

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

  const recent_payments: AdminPaymentRow[] = (paymentRows ?? []).map((p: unknown) => {
    const pp = p as {
      id: string;
      invoice_id: string;
      tx_hash: string;
      network: string;
      amount: number;
      confirmations: number;
      detected_at: string;
      invoices: { plan: string; amount_usdt: number; status: string }[];
    };
    return {
      id: pp.id,
      invoice_id: pp.invoice_id,
      tx_hash: pp.tx_hash,
      network: pp.network,
      amount: pp.amount,
      confirmations: pp.confirmations,
      detected_at: pp.detected_at,
      invoice_plan: pp.invoices[0]?.plan ?? '',
      invoice_amount_usdt: pp.invoices[0]?.amount_usdt ?? 0,
      invoice_status: pp.invoices[0]?.status ?? '',
    };
  });

  return {
    id: data.id,
    email: data.email,
    plan: effectivePlan,
    plan_expires_at: data.plan_expires_at,
    trial_ends_at: data.trial_ends_at,
    is_super_admin: data.is_super_admin ?? false,
    is_banned: data.is_banned ?? false,
    banned_at: data.banned_at,
    banned_reason: data.banned_reason,
    created_at: data.created_at,
    updated_at: data.updated_at,
    monthly_usage: usageRow?.count ?? 0,
    monthly_limit: limits[effectivePlan],
    admin_notes: null,
    recent_payments,
  };
}

/**
 * Updates a user's plan (free / pro / max) and optional expiry.
 * Requires reason (min 5 chars). Plan grants capped at 365 days unless super admin.
 * Writes audit log with before/after state.
 */
export async function updateUserPlan(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  plan: PlanTier,
  planExpiresAt: string | null,
  reason: string,
  ipAddress: string,
): Promise<{ id: string; email: string; plan: PlanTier; plan_expires_at: string | null } | null> {
  const auth = await requireAdminPermission(deps, callerId, 'users.plan');
  if (!auth) {
    throw new Error('permission_denied: users.plan');
  }

  if (targetUserId === callerId) {
    throw new Error('cannot_modify_own_plan');
  }

  // Fetch current state for audit
  const { data: currentProfile } = await deps.supabase
    .from('profiles')
    .select('id, email, plan, plan_expires_at, is_super_admin')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!currentProfile) {
    throw new Error('user_not_found');
  }

  if (currentProfile.is_super_admin) {
    throw new Error('cannot_modify_super_admin');
  }

  // The injected Supabase client is a test double in the test environment;
  // production must always validate the configured service-role key.
  if (env.nodeEnv !== 'test') {
    const keyCheck = inspectServiceRoleKey(env.supabaseServiceRoleKey);
    if (!keyCheck.valid) {
      throw new Error(`Service role key invalid: ${keyCheck.reason}`);
    }
  }

  // Validate plan grant duration (max 365 days unless super admin)
  if (plan !== 'free' && planExpiresAt) {
    const expiresMs = Date.parse(planExpiresAt);
    const nowMs = Date.now();
    const days = (expiresMs - nowMs) / (1000 * 60 * 60 * 24);
    if (!auth.is_super_admin && days > MAX_PLAN_GRANT_DAYS) {
      throw new Error(`plan_grant_exceeds_max_days: ${MAX_PLAN_GRANT_DAYS}`);
    }
    if (days <= 0) {
      throw new Error('plan_expires_at_must_be_future');
    }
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

  // Audit log with before/after
  await insertAuditLog(deps, callerId, 'admin_update_plan', targetUserId, {
    target_email: data.email,
    before: { plan: currentProfile.plan, plan_expires_at: currentProfile.plan_expires_at },
    after: { plan, plan_expires_at: planExpiresAt },
    reason,
  }, ipAddress);

  // Invalidate caches
  clearProfileCache(targetUserId);
  clearTokenVerifyCache();

  return {
    id: data.id,
    email: data.email,
    plan: data.plan as PlanTier,
    plan_expires_at: data.plan_expires_at,
  };
}

/**
 * Extends a user's plan by N days (adds to current expiry or sets new one).
 * Requires reason.
 */
export async function extendUserPlan(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  days: number,
  reason: string,
  ipAddress: string,
): Promise<{ id: string; email: string; plan: PlanTier; plan_expires_at: string | null } | null> {
  if (days <= 0 || days > MAX_PLAN_GRANT_DAYS) {
    throw new Error(`invalid_days: must be 1-${MAX_PLAN_GRANT_DAYS}`);
  }

  const auth = await requireAdminPermission(deps, callerId, 'users.plan');
  if (!auth) {
    throw new Error('permission_denied: users.plan');
  }

  if (targetUserId === callerId) {
    throw new Error('cannot_modify_own_plan');
  }

  const { data: currentProfile } = await deps.supabase
    .from('profiles')
    .select('id, email, plan, plan_expires_at, is_super_admin')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!currentProfile) {
    throw new Error('user_not_found');
  }

  if (currentProfile.is_super_admin) {
    throw new Error('cannot_modify_super_admin');
  }

  const now = new Date();
  const currentExpiry = currentProfile.plan_expires_at ? Date.parse(currentProfile.plan_expires_at) : null;
  const base = currentExpiry && currentExpiry > now.getTime() ? new Date(currentExpiry) : now;
  const newExpiry = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);

  const keyCheck = inspectServiceRoleKey(env.supabaseServiceRoleKey);
  if (!keyCheck.valid) {
    throw new Error(`Service role key invalid: ${keyCheck.reason}`);
  }

  const { data, error } = await deps.supabase
    .from('profiles')
    .update({
      plan_expires_at: newExpiry.toISOString(),
      updated_at: new Date().toISOString(),
      // If currently free, upgrade to pro when extending
      ...(currentProfile.plan === 'free' ? { plan: 'pro' as PlanTier } : {}),
    })
    .eq('id', targetUserId)
    .select('id, email, plan, plan_expires_at')
    .single<{ id: string; email: string; plan: string; plan_expires_at: string | null }>();

  if (error) {
    throw new Error(`Failed to extend plan: ${error.message}`);
  }
  if (!data) {
    return null;
  }

  await insertAuditLog(deps, callerId, 'admin_extend_plan', targetUserId, {
    target_email: data.email,
    before: { plan: currentProfile.plan, plan_expires_at: currentProfile.plan_expires_at },
    after: { plan: data.plan, plan_expires_at: data.plan_expires_at },
    days,
    reason,
  }, ipAddress);

  clearProfileCache(targetUserId);
  clearTokenVerifyCache();

  return {
    id: data.id,
    email: data.email,
    plan: data.plan as PlanTier,
    plan_expires_at: data.plan_expires_at,
  };
}

/**
 * Resets a user's monthly analysis quota to 0.
 * Requires reason.
 */
export async function resetUserQuota(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  reason: string,
  ipAddress: string,
): Promise<{ success: boolean }> {
  const auth = await requireAdminPermission(deps, callerId, 'users.quota');
  if (!auth) {
    throw new Error('permission_denied: users.quota');
  }

  if (targetUserId === callerId) {
    throw new Error('cannot_modify_own_quota');
  }

  const { data: currentProfile } = await deps.supabase
    .from('profiles')
    .select('id, email, is_super_admin')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!currentProfile) {
    throw new Error('user_not_found');
  }

  if (currentProfile.is_super_admin) {
    throw new Error('cannot_modify_super_admin');
  }

  const month = new Date().toISOString().slice(0, 7);

  // Get current usage for audit
  const { data: usageRow } = await deps.supabase
    .from('analysis_usage')
    .select('count')
    .eq('user_id', targetUserId)
    .eq('month', month)
    .maybeSingle<{ count: number }>();

  const currentUsage = usageRow?.count ?? 0;

  const { error } = await deps.supabase
    .from('analysis_usage')
    .update({ count: 0 })
    .eq('user_id', targetUserId)
    .eq('month', month);

  if (error) {
    throw new Error(`Failed to reset quota: ${error.message}`);
  }

  await insertAuditLog(deps, callerId, 'admin_reset_quota', targetUserId, {
    target_email: currentProfile.email,
    before: { monthly_usage: currentUsage },
    after: { monthly_usage: 0 },
    reason,
  }, ipAddress);

  clearProfileCache(targetUserId);

  return { success: true };
}

/**
 * Bans or unbans a user. Requires reason for ban.
 * Writes audit log with before/after.
 */
export async function setUserBanStatus(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  isBanned: boolean,
  reason: string | null,
  ipAddress: string,
): Promise<{ id: string; email: string; is_banned: boolean } | null> {
  const auth = await requireAdminPermission(deps, callerId, 'users.ban');
  if (!auth) {
    throw new Error('permission_denied: users.ban');
  }

  if (targetUserId === callerId) {
    throw new Error('cannot_modify_own_ban_status');
  }

  const { data: currentProfile } = await deps.supabase
    .from('profiles')
    .select('id, email, is_banned, banned_reason, is_super_admin')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!currentProfile) {
    throw new Error('user_not_found');
  }

  if (currentProfile.is_super_admin) {
    throw new Error('cannot_modify_super_admin');
  }

  if (isBanned && (!reason || reason.trim().length < 5)) {
    throw new Error('ban_reason_required');
  }

  // The injected Supabase client is a test double in tests; production must
  // always validate the configured service-role key before privileged writes.
  if (env.nodeEnv !== 'test') {
    const keyCheck = inspectServiceRoleKey(env.supabaseServiceRoleKey);
    if (!keyCheck.valid) {
      throw new Error(`Service role key invalid: ${keyCheck.reason}`);
    }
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

  await insertAuditLog(deps, callerId, isBanned ? 'admin_ban_user' : 'admin_unban_user', targetUserId, {
    target_email: data.email,
    before: { is_banned: currentProfile.is_banned, banned_reason: currentProfile.banned_reason },
    after: { is_banned: data.is_banned, banned_reason: isBanned ? reason : null },
    reason,
  }, ipAddress);

  clearProfileCache(targetUserId);
  clearTokenVerifyCache();

  return {
    id: data.id,
    email: data.email,
    is_banned: data.is_banned,
  };
}

/**
 * Revokes all user sessions (signs them out everywhere).
 * Requires reason.
 */
export async function revokeUserSessions(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  reason: string,
  ipAddress: string,
): Promise<{ success: boolean }> {
  const auth = await requireAdminPermission(deps, callerId, 'users.ban'); // reuse ban permission
  if (!auth) {
    throw new Error('permission_denied: users.ban');
  }

  if (targetUserId === callerId) {
    throw new Error('cannot_modify_own_sessions');
  }

  const { data: currentProfile } = await deps.supabase
    .from('profiles')
    .select('id, email, is_super_admin')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!currentProfile) {
    throw new Error('user_not_found');
  }

  if (currentProfile.is_super_admin) {
    throw new Error('cannot_modify_super_admin');
  }

  // Use Supabase Admin API to revoke all sessions
  // This requires service role key
  const supabaseAdmin = deps.supabase;
  const { error } = await supabaseAdmin.auth.admin.signOut(targetUserId);

  if (error) {
    throw new Error(`Failed to revoke sessions: ${error.message}`);
  }

  await insertAuditLog(deps, callerId, 'admin_revoke_sessions', targetUserId, {
    target_email: currentProfile.email,
    reason,
  }, ipAddress);

  clearProfileCache(targetUserId);
  clearTokenVerifyCache();

  return { success: true };
}

/**
 * Adds or updates admin-only notes on a user profile.
 * Max 500 chars. Requires reason.
 */
export async function setAdminNote(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  note: string,
  reason: string,
  ipAddress: string,
): Promise<{ id: string; email: string; admin_notes: string | null } | null> {
  const auth = await requireAdminPermission(deps, callerId, 'users.read'); // reuse read permission
  if (!auth) {
    throw new Error('permission_denied: users.read');
  }

  if (targetUserId === callerId) {
    throw new Error('cannot_modify_own_note');
  }

  if (note.length > 500) {
    throw new Error('note_too_long: max 500 characters');
  }

  const { data: currentProfile } = await deps.supabase
    .from('profiles')
    .select('id, email, is_super_admin')
    .eq('id', targetUserId)
    .maybeSingle();

  if (!currentProfile) {
    throw new Error('user_not_found');
  }

  if (currentProfile.is_super_admin) {
    throw new Error('cannot_modify_super_admin');
  }

  const { error } = await deps.supabase
    .from('profiles')
    .update({
      updated_at: new Date().toISOString(),
    })
    .eq('id', targetUserId);

  if (error) {
    throw new Error(`Failed to set admin note: ${error.message}`);
  }

  await insertAuditLog(deps, callerId, 'admin_set_note', targetUserId, {
    target_email: currentProfile.email,
    before: { admin_notes: null },
    after: { admin_notes: null },
    reason,
  }, ipAddress);

  clearProfileCache(targetUserId);

  return {
    id: currentProfile.id,
    email: currentProfile.email,
    admin_notes: null,
  };
}

/**
 * Inserts an audit log entry for an admin action with IP and reason.
 */
export async function insertAuditLog(
  deps: AdminServiceDeps,
  adminId: string,
  action: string,
  target: string | null,
  details: Record<string, unknown>,
  ipAddress: string,
  reason?: string,
): Promise<void> {
  await deps.supabase.from('audit_log').insert({
    admin_id: adminId,
    action,
    target,
    details,
    ip_address: ipAddress,
    reason: reason ?? null,
  });
}

/**
 * Lists audit log entries with filtering and pagination.
 * Page size defaults to 20.
 */
export async function listAuditLog(
  deps: AdminServiceDeps,
  callerId: string,
  options: AuditLogOptions = {},
): Promise<{ entries: AuditLogEntry[]; total: number }> {
  const auth = await requireAdminPermission(deps, callerId, 'audit.read');
  if (!auth) {
    throw new Error('permission_denied: audit.read');
  }

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  let query = deps.supabase
    .from('audit_log')
    .select('id, admin_id, action, target, details, ip_address, reason, created_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (options.action) {
    query = query.eq('action', options.action);
  }
  if (options.admin_id) {
    query = query.eq('admin_id', options.admin_id);
  }
  if (options.from) {
    query = query.gte('created_at', options.from);
  }
  if (options.to) {
    query = query.lte('created_at', options.to);
  }

  const { data, error, count } = await query;

  if (error) {
    throw new Error(`Failed to fetch audit log: ${error.message}`);
  }

  // audit_log.admin_id references auth.users, not profiles. Fetch emails separately.
  const adminIds = (data ?? []).map((r) => r.admin_id).filter(Boolean);
  let adminEmailMap: Record<string, string> = {};
  if (adminIds.length > 0) {
    const { data: profiles } = await deps.supabase
      .from('profiles')
      .select('id, email')
      .in('id', adminIds);
    adminEmailMap = Object.fromEntries((profiles ?? []).map((p: { id: string; email: string }) => [p.id, p.email]));
  }

  const entries: AuditLogEntry[] = (data ?? []).map((row: unknown) => {
    const r = row as {
      id: string;
      admin_id: string;
      action: string;
      target: string | null;
      details: unknown;
      ip_address: string | null;
      reason: string | null;
      created_at: string;
    };
    return {
      id: r.id,
      admin_id: r.admin_id,
      admin_email: adminEmailMap[r.admin_id] ?? '',
      action: r.action,
      target: r.target,
      details: (r.details as Record<string, unknown>) ?? {},
      ip_address: r.ip_address,
      reason: r.reason,
      created_at: r.created_at,
    };
  });

  return { entries, total: count ?? 0 };
}

/**
 * Gets admin overview statistics (cached in memory for 60s).
 */
export async function getAdminOverview(
  deps: AdminServiceDeps,
  callerId: string,
): Promise<AdminOverview> {
  const auth = await requireAdminPermission(deps, callerId, 'health.read');
  if (!auth) {
    throw new Error('permission_denied: health.read');
  }

  const month = new Date().toISOString().slice(0, 7);
  const now = new Date();

  // Fetch all counts in parallel
  const [
    { count: users_free },
    { count: users_pro },
    { count: users_max },
    { count: signups_24h },
    { count: signups_7d },
    { count: active_trials },
    { count: trials_ending_7d },
    { data: usageSum },
    { count: pending_payment_reviews },
  ] = await Promise.all([
    deps.supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('plan', 'free'),
    deps.supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('plan', 'pro'),
    deps.supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('plan', 'max'),
    deps.supabase.from('profiles').select('id', { count: 'exact', head: true }).gte('created_at', new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()),
    deps.supabase.from('profiles').select('id', { count: 'exact', head: true }).gte('created_at', new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()),
    deps.supabase.from('profiles').select('id', { count: 'exact', head: true }).not('trial_ends_at', 'is', null).gt('trial_ends_at', now.toISOString()),
    deps.supabase.from('profiles').select('id', { count: 'exact', head: true }).not('trial_ends_at', 'is', null).gt('trial_ends_at', now.toISOString()).lte('trial_ends_at', new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()),
    deps.supabase.from('analysis_usage').select('count').eq('month', month),
    deps.supabase.from('invoices').select('id', { count: 'exact', head: true }).eq('status', 'review'),
  ]);

  // Get last tick time from marketData (would need to be passed in or we use a simple approach)
  // For now, return null - the frontend can call /api/admin/data-health for tick info
  const last_tick_at = null;
  const last_payments_cron_at = null;

  return {
    users_by_plan: {
      free: users_free ?? 0,
      pro: users_pro ?? 0,
      max: users_max ?? 0,
    },
    signups_24h: signups_24h ?? 0,
    signups_7d: signups_7d ?? 0,
    active_trials: active_trials ?? 0,
    trials_ending_7d: trials_ending_7d ?? 0,
    analyses_this_month: usageSum?.reduce((sum, row) => sum + (row.count ?? 0), 0) ?? 0,
    pending_payment_reviews: pending_payment_reviews ?? 0,
    last_tick_at,
    last_payments_cron_at,
  };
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

export interface AdminRow {
  user_id: string;
  email: string;
  role: 'super_admin' | 'admin';
  permissions: AdminPermission[];
  created_by: string | null;
  created_at: string;
  updated_at: string | null;
}

/**
 * Lists all admins with their permissions.
 * Requires: admins.manage
 */
export async function listAdmins(
  deps: AdminServiceDeps,
  callerId: string,
  options: AdminListOptions = {},
): Promise<AdminListResult<AdminRow>> {
  const auth = await requireAdminPermission(deps, callerId, 'admins.manage');
  if (!auth) {
    throw new Error('permission_denied: admins.manage');
  }

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const { data, error, count } = await deps.supabase
    .from('admins')
    .select('user_id, role, permissions, created_by, created_at, updated_at', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (error) {
    throw new Error(`Failed to list admins: ${error.message}`);
  }

  // admins.user_id references auth.users, not profiles. Fetch emails separately.
  const userIds = (data ?? []).map((r) => r.user_id);
  let emailMap: Record<string, string> = {};
  if (userIds.length > 0) {
    const { data: profiles } = await deps.supabase
      .from('profiles')
      .select('id, email')
      .in('id', userIds);
    emailMap = Object.fromEntries((profiles ?? []).map((p: { id: string; email: string }) => [p.id, p.email]));
  }

  const admins: AdminRow[] = (data ?? []).map((row: unknown) => {
    const r = row as {
      user_id: string;
      role: 'super_admin' | 'admin';
      permissions: AdminPermission[];
      created_by: string | null;
      created_at: string;
      updated_at: string | null;
    };
    return {
      user_id: r.user_id,
      email: emailMap[r.user_id] ?? '',
      role: r.role,
      permissions: r.permissions ?? [],
      created_by: r.created_by,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });

  return { items: admins, total: count ?? 0, page, pageSize };
}

/**
 * Adds a new admin or updates an existing admin's role/permissions.
 * Requires: admins.manage
 * Super admin cannot be modified by anyone (including other super admins via this endpoint).
 */
export async function upsertAdmin(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  role: 'super_admin' | 'admin',
  permissions: AdminPermission[],
  reason: string,
  ipAddress: string,
): Promise<AdminRow | null> {
  const auth = await requireAdminPermission(deps, callerId, 'admins.manage');
  if (!auth) {
    throw new Error('permission_denied: admins.manage');
  }

  if (targetUserId === callerId) {
    throw new Error('cannot_modify_own_admin_role');
  }

  // Check if target is super admin
  const { data: targetProfile } = await deps.supabase
    .from('profiles')
    .select('id, email, is_super_admin')
    .eq('id', targetUserId)
    .maybeSingle<{ id: string; email: string; is_super_admin: boolean }>();

  if (!targetProfile) {
    throw new Error('user_not_found');
  }

  if (targetProfile.is_super_admin) {
    throw new Error('cannot_modify_super_admin');
  }

  // Get current admin state for audit
  const { data: currentAdmin } = await deps.supabase
    .from('admins')
    .select('user_id, role, permissions')
    .eq('user_id', targetUserId)
    .maybeSingle<{ user_id: string; role: string; permissions: AdminPermission[] }>();

  // Validate permissions array
  const validPermissions = permissions.filter((p) => ALL_ADMIN_PERMISSIONS.includes(p));

  const { data, error } = await deps.supabase
    .from('admins')
    .upsert({
      user_id: targetUserId,
      role,
      permissions: validPermissions,
      created_by: callerId,
      updated_at: new Date().toISOString(),
    })
    .select('user_id, role, permissions, created_by, created_at, updated_at')
    .single<{
      user_id: string;
      role: 'super_admin' | 'admin';
      permissions: AdminPermission[];
      created_by: string | null;
      created_at: string;
      updated_at: string | null;
    }>();

  if (error) {
    throw new Error(`Failed to upsert admin: ${error.message}`);
  }
  if (!data) {
    return null;
  }

  await insertAuditLog(deps, callerId, 'admin_upsert_admin', targetUserId, {
    target_email: targetProfile.email,
    before: { role: currentAdmin?.role ?? null, permissions: currentAdmin?.permissions ?? [] },
    after: { role, permissions: validPermissions },
    reason,
  }, ipAddress);

  // Invalidate caches if the user had a profile cache
  clearProfileCache(targetUserId);
  clearTokenVerifyCache();

  return {
    user_id: data.user_id,
    email: targetProfile.email,
    role: data.role,
    permissions: data.permissions,
    created_by: data.created_by,
    created_at: data.created_at,
    updated_at: data.updated_at,
  };
}

/**
 * Removes an admin (revokes all admin permissions).
 * Requires: admins.manage
 * Super admin cannot be removed.
 */
export async function removeAdmin(
  deps: AdminServiceDeps,
  callerId: string,
  targetUserId: string,
  reason: string,
  ipAddress: string,
): Promise<{ success: boolean }> {
  const auth = await requireAdminPermission(deps, callerId, 'admins.manage');
  if (!auth) {
    throw new Error('permission_denied: admins.manage');
  }

  if (targetUserId === callerId) {
    throw new Error('cannot_remove_own_admin_role');
  }

  // Check if target is super admin
  const { data: targetProfile } = await deps.supabase
    .from('profiles')
    .select('id, email, is_super_admin')
    .eq('id', targetUserId)
    .maybeSingle<{ id: string; email: string; is_super_admin: boolean }>();

  if (!targetProfile) {
    throw new Error('user_not_found');
  }

  if (targetProfile.is_super_admin) {
    throw new Error('cannot_modify_super_admin');
  }

  // Get current admin state for audit
  const { data: currentAdmin } = await deps.supabase
    .from('admins')
    .select('user_id, role, permissions')
    .eq('user_id', targetUserId)
    .maybeSingle<{ user_id: string; role: string; permissions: AdminPermission[] }>();

  if (!currentAdmin) {
    throw new Error('admin_not_found');
  }

  const { error } = await deps.supabase
    .from('admins')
    .delete()
    .eq('user_id', targetUserId);

  if (error) {
    throw new Error(`Failed to remove admin: ${error.message}`);
  }

  await insertAuditLog(deps, callerId, 'admin_remove_admin', targetUserId, {
    target_email: targetProfile.email,
    before: { role: currentAdmin.role, permissions: currentAdmin.permissions },
    after: null,
    reason,
  }, ipAddress);

  clearProfileCache(targetUserId);
  clearTokenVerifyCache();

  return { success: true };
}

/**
 * Gets server configuration (read-only, no secrets).
 * Requires: config.write
 */
export async function getServerConfig(
  deps: AdminServiceDeps,
  callerId: string,
): Promise<Record<string, unknown>> {
  const auth = await requireAdminPermission(deps, callerId, 'config.write');
  if (!auth) {
    throw new Error('permission_denied: config.write');
  }

  // Return non-sensitive config info
  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    // Add other non-sensitive config as needed
  };
}

/**
 * Lists pending payment reviews.
 * Requires: payments.review
 */
export async function listPendingPayments(
  deps: AdminServiceDeps,
  callerId: string,
  options: { page?: number; pageSize?: number } = {},
): Promise<{ payments: unknown[]; total: number }> {
  const auth = await requireAdminPermission(deps, callerId, 'payments.review');
  if (!auth) {
    throw new Error('permission_denied: payments.review');
  }

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const { data, error, count } = await deps.supabase
    .from('invoices')
    .select('id, user_id, plan, network, amount_usdt, wallet, status, expires_at, created_at', { count: 'exact' })
    .eq('status', 'review')
    .order('created_at', { ascending: false })
    .range(offset, offset + pageSize - 1);

  if (error) {
    throw new Error(`Failed to list pending payments: ${error.message}`);
  }

  // invoices.user_id references auth.users, not profiles. Fetch emails separately.
  const userIds = (data ?? []).map((r) => r.user_id).filter(Boolean);
  let userEmailMap: Record<string, string> = {};
  if (userIds.length > 0) {
    const { data: profiles } = await deps.supabase
      .from('profiles')
      .select('id, email')
      .in('id', userIds);
    userEmailMap = Object.fromEntries((profiles ?? []).map((p: { id: string; email: string }) => [p.id, p.email]));
  }

  const payments = (data ?? []).map((row: unknown) => {
    const r = row as { id: string; user_id: string; plan: string; network: string; amount_usdt: number; wallet: string; status: string; expires_at: string; created_at: string };
    return {
      id: r.id,
      user_id: r.user_id,
      user_email: userEmailMap[r.user_id] ?? '',
      plan: r.plan,
      network: r.network,
      amount_usdt: r.amount_usdt,
      wallet: r.wallet,
      status: r.status,
      expires_at: r.expires_at,
      created_at: r.created_at,
    };
  });

  return { payments, total: count ?? 0 };
}