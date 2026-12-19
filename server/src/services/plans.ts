import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { inspectServiceRoleKey } from '../lib/supabase.js';
import { getCachedProfile, setCachedProfile, clearProfileCache } from '../lib/profileCache.js';
import type { AuthenticatedUser } from '../middleware/auth.js';

export type PlanTier = 'free' | 'pro' | 'max';

export interface PlanQuotaConfig {
  period: 'day' | 'month' | null;
  limit: number | null;
}

export const PLAN_QUOTAS: Record<PlanTier, PlanQuotaConfig> = {
  free: { period: 'day', limit: 3 },
  pro: { period: 'month', limit: 350 },
  max: { period: null, limit: null },
};

export interface ProfileRow {
  id: string;
  email: string;
  plan: PlanTier;
  plan_expires_at: string | null;
  telegram_user_id: number | null;
  is_super_admin: boolean;
  is_banned: boolean;
  banned_at: string | null;
  banned_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface EffectivePlanInfo {
  storedPlan: PlanTier;
  effectivePlan: PlanTier;
  planExpiresAt: string | null;
  quotaConfig: PlanQuotaConfig;
  isSuperAdmin: boolean;
}

export interface QuotaSummary {
  period: string;
  periodType: 'day' | 'month';
  limit: number | null;
  used: number;
  remaining: number | null;
  unlimited: boolean;
}

export function getCurrentPeriodKey(
  now: Date = new Date(),
  periodType: 'day' | 'month' | null = 'month',
): string {
  if (periodType === 'day') {
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const day = String(now.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  if (periodType === 'month') {
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  }
  return 'unlimited';
}

export function getCurrentMonthUtc(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function getCurrentDayUtc(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function resolveEffectivePlan(
  profile: Pick<ProfileRow, 'plan' | 'plan_expires_at' | 'is_super_admin'>,
  now: Date = new Date(),
): EffectivePlanInfo {
  const nowMs = now.getTime();
  const planExpiresMs = profile.plan_expires_at ? Date.parse(profile.plan_expires_at) : null;

  const isPaidPlan = profile.plan === 'pro' || profile.plan === 'max';
  const isPaidActive =
    isPaidPlan && (planExpiresMs === null || (Number.isFinite(planExpiresMs) && planExpiresMs > nowMs));

  let effectivePlan: PlanTier = 'free';

  if (isPaidActive) {
    effectivePlan = profile.plan;
  }

  const quotaConfig = PLAN_QUOTAS[effectivePlan];

  return {
    storedPlan: profile.plan,
    effectivePlan,
    planExpiresAt: profile.plan_expires_at,
    quotaConfig,
    isSuperAdmin: profile.is_super_admin ?? false,
  };
}

export function buildQuotaSummary(
  period: string,
  periodType: 'day' | 'month',
  limit: number | null,
  used: number,
): QuotaSummary {
  if (limit === null) {
    return {
      period,
      periodType,
      limit: null,
      used,
      remaining: null,
      unlimited: true,
    };
  }
  return {
    period,
    periodType,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    unlimited: false,
  };
}

const PROFILE_COLUMNS_WITH_SUPER_ADMIN =
  'id, email, plan, plan_expires_at, telegram_user_id, is_super_admin, is_banned, banned_at, banned_reason, created_at, updated_at';

const PROFILE_COLUMNS_WITHOUT_SUPER_ADMIN =
  'id, email, plan, plan_expires_at, telegram_user_id, is_banned, banned_at, banned_reason, created_at, updated_at';

let profilesHasSuperAdminColumn: boolean | null = null;
let profilesHasBanColumns: boolean | null = null;

async function hasSuperAdminColumn(supabase: SupabaseClient): Promise<boolean> {
  if (profilesHasSuperAdminColumn !== null) {
    return profilesHasSuperAdminColumn;
  }
  try {
    const { error } = await supabase
      .from('profiles')
      .select('is_super_admin')
      .limit(1);
    profilesHasSuperAdminColumn = !error;
    return profilesHasSuperAdminColumn;
  } catch {
    profilesHasSuperAdminColumn = false;
    return false;
  }
}

async function hasBanColumns(supabase: SupabaseClient): Promise<boolean> {
  if (profilesHasBanColumns !== null) {
    return profilesHasBanColumns;
  }
  try {
    const { error } = await supabase
      .from('profiles')
      .select('is_banned')
      .limit(1);
    profilesHasBanColumns = !error;
    return profilesHasBanColumns;
  } catch {
    profilesHasBanColumns = false;
    return false;
  }
}

export interface EnsureProfileOptions {
  readAttempts?: number;
  retryDelayMs?: number;
  serviceRoleKey?: string;
}

export async function ensureProfile(
  supabase: SupabaseClient,
  user: AuthenticatedUser,
  options: EnsureProfileOptions = {},
): Promise<ProfileRow> {
  const readAttempts = options.readAttempts ?? 3;
  const retryDelayMs = options.retryDelayMs ?? 250;

  const hasSuper = await hasSuperAdminColumn(supabase);
  const hasBan = await hasBanColumns(supabase);

  let profileColumns = 'id, email, plan, plan_expires_at, telegram_user_id, is_super_admin, created_at';
  if (hasSuper) profileColumns += ', is_super_admin';
  if (hasBan) profileColumns += ', is_banned, banned_at, banned_reason, updated_at';

  const cached = getCachedProfile(user.id);
  if (cached) {
    return {
      id: cached.id,
      email: cached.email,
      plan: cached.plan,
      plan_expires_at: cached.planExpiresAt,
      telegram_user_id: null,
      is_super_admin: cached.isSuperAdmin,
      is_banned: cached.isBanned ?? false,
      banned_at: null,
      banned_reason: null,
      created_at: cached.updatedAt ?? '',
      updated_at: cached.updatedAt ?? '',
    } as ProfileRow;
  }

  for (let attempt = 0; attempt < readAttempts; attempt += 1) {
    const { data: existing, error: selectError } = await supabase
      .from('profiles')
      .select(profileColumns)
      .eq('id', user.id)
      .maybeSingle<ProfileRow>();

    if (selectError) {
      throw new Error(`Failed to fetch profile: ${selectError.message}`);
    }
    if (existing) {
      setCachedProfile(user.id, {
        id: existing.id,
        email: existing.email,
        plan: existing.plan,
        planExpiresAt: existing.plan_expires_at,
        isSuperAdmin: existing.is_super_admin ?? false,
        isBanned: existing.is_banned ?? false,
        bannedReason: existing.banned_reason ?? null,
        monthlyUsage: 0,
        monthlyLimit: PLAN_QUOTAS[existing.plan]?.limit ?? null,
        updatedAt: existing.updated_at ?? existing.created_at,
      });
      return existing;
    }

    if (attempt < readAttempts - 1 && retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }

  const keyToCheck = options.serviceRoleKey ?? env.supabaseServiceRoleKey;
  if (keyToCheck) {
    const keyCheck = inspectServiceRoleKey(keyToCheck);
    if (!keyCheck.valid) {
      throw new Error(
        `Profile row missing and ${keyCheck.reason}. Run supabase/migrations/002_profile_trigger.sql and verify Render SUPABASE_SERVICE_ROLE_KEY.`,
      );
    }
  }

  const upsertPayload: Record<string, unknown> = {
    id: user.id,
    email: user.email,
    plan: 'free',
  };
  if (await hasSuperAdminColumn(supabase)) {
    upsertPayload.is_super_admin = false;
  }
  if (await hasBanColumns(supabase)) {
    upsertPayload.is_banned = false;
  }

  const { data: inserted, error: insertError } = await supabase
    .from('profiles')
    .upsert(upsertPayload, { onConflict: 'id' })
    .select(profileColumns)
    .single<ProfileRow>();

  if (insertError || !inserted) {
    const msg = insertError?.message ?? 'unknown error';
    if (/row-level security/i.test(msg)) {
      throw new Error(
        `Failed to initialize profile: ${msg}. Run supabase/migrations/002_profile_trigger.sql and 003_remove_trial_add_admin.sql in Supabase SQL Editor and verify Render SUPABASE_SERVICE_ROLE_KEY is the secret/service_role key (not anon/publishable).`,
      );
    }
    throw new Error(`Failed to initialize profile: ${msg}`);
  }

  setCachedProfile(user.id, {
    id: inserted.id,
    email: inserted.email,
    plan: inserted.plan,
    planExpiresAt: inserted.plan_expires_at,
    isSuperAdmin: inserted.is_super_admin ?? false,
    isBanned: inserted.is_banned ?? false,
    bannedReason: inserted.banned_reason ?? null,
    monthlyUsage: 0,
    monthlyLimit: PLAN_QUOTAS[inserted.plan]?.limit ?? null,
    updatedAt: inserted.updated_at ?? inserted.created_at,
  });

  return inserted;
}

export async function getPeriodUsage(
  supabase: SupabaseClient,
  userId: string,
  period: string,
): Promise<number> {
  const { data, error } = await supabase
    .from('analysis_usage')
    .select('count')
    .eq('user_id', userId)
    .eq('month', period)
    .maybeSingle<{ count: number }>();

  if (error) {
    throw new Error(`Failed to read analysis usage: ${error.message}`);
  }
  return data?.count ?? 0;
}

export interface ConsumeQuotaResult {
  allowed: boolean;
  quota: QuotaSummary;
}

export async function consumeAnalysisQuota(
  supabase: SupabaseClient,
  userId: string,
  period: string,
  periodType: 'day' | 'month',
  limit: number | null,
): Promise<ConsumeQuotaResult> {
  const maxAttempts = 4;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const { data: row, error: readError } = await supabase
      .from('analysis_usage')
      .select('id, count')
      .eq('user_id', userId)
      .eq('month', period)
      .maybeSingle<{ id: string; count: number }>();

    if (readError) {
      throw new Error(`Failed to read quota: ${readError.message}`);
    }

    const currentCount = row?.count ?? 0;
    if (limit !== null && currentCount >= limit) {
      return {
        allowed: false,
        quota: buildQuotaSummary(period, periodType, limit, currentCount),
      };
    }

    if (!row) {
      const { error: insertError } = await supabase.from('analysis_usage').insert({
        user_id: userId,
        month: period,
        count: 1,
      });

      if (!insertError) {
        return {
          allowed: true,
          quota: buildQuotaSummary(period, periodType, limit, 1),
        };
      }
      if (insertError.code === '23505') {
        continue;
      }
      throw new Error(`Failed to insert analysis usage: ${insertError.message}`);
    }

    const nextCount = currentCount + 1;
    const { data: updated, error: updateError } = await supabase
      .from('analysis_usage')
      .update({ count: nextCount })
      .eq('id', row.id)
      .eq('count', currentCount)
      .select('count')
      .maybeSingle<{ count: number }>();

    if (updateError) {
      throw new Error(`Failed to update analysis usage: ${updateError.message}`);
    }
    if (updated) {
      return {
        allowed: true,
        quota: buildQuotaSummary(period, periodType, limit, updated.count),
      };
    }
  }

  throw new Error('Concurrent quota update conflict; please retry');
}

export async function downgradeExpiredPlans(
  supabase: SupabaseClient,
  now: Date = new Date(),
): Promise<number> {
  const { data, error } = await supabase
    .from('profiles')
    .update({ plan: 'free', plan_expires_at: null })
    .in('plan', ['pro', 'max'])
    .lt('plan_expires_at', now.toISOString())
    .select('id');

  if (error) {
    throw new Error(`Failed to downgrade expired plans: ${error.message}`);
  }

  for (const row of data ?? []) {
    clearProfileCache(row.id);
  }

  return data?.length ?? 0;
}

export async function deleteProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ id: string; email: string } | null> {
  const { data: profile, error: readError } = await supabase
    .from('profiles')
    .select('id, email')
    .eq('id', userId)
    .maybeSingle();

  if (readError) {
    throw new Error(`Failed to read profile for deletion: ${readError.message}`);
  }
  if (!profile) {
    return null;
  }

  const { error: deleteError } = await supabase.from('profiles').delete().eq('id', userId);

  if (deleteError) {
    throw new Error(`Failed to delete profile: ${deleteError.message}`);
  }

  const { error: authError } = await supabase.auth.admin.deleteUser(userId);

  if (authError) {
    throw new Error(`Failed to delete auth account: ${authError.message}`);
  }

  return { id: profile.id, email: profile.email };
}

export async function exportUserData(
  supabase: SupabaseClient,
  userId: string,
): Promise<{
  profile: { id: string; email: string; plan: string; created_at: string; is_super_admin: boolean; signup_ip: string | null } | null;
  analyses: Array<{ id: string; symbol: string; timeframe: string; explanation: string | null; created_at: string }>;
  usage: Array<{ month: string; count: number }>;
  userAuditLog: Array<Record<string, unknown>>;
  exportedAt: string;
}> {
  const [profileResult, analysesResult, usageResult, userAuditResult] = await Promise.all([
    supabase.from('profiles').select('id, email, plan, created_at, is_super_admin, signup_ip').eq('id', userId).maybeSingle(),

    supabase.from('analyses').select('id, symbol, timeframe, explanation, created_at').eq('user_id', userId).order('created_at', { ascending: false }),

    supabase.from('analysis_usage').select('month, count').eq('user_id', userId).order('month', { ascending: true }),

    supabase.from('user_audit_log').select('id, event_type, plan, amount_minor, currency, payment_id, subscription_id, status, ip_address, metadata, created_at').eq('user_id', userId).order('created_at', { ascending: false }),

  ]);

  if (profileResult.error) throw new Error(`Failed to read profile: ${profileResult.error.message}`);
  if (analysesResult.error) throw new Error(`Failed to read analyses: ${analysesResult.error.message}`);
  if (usageResult.error) throw new Error(`Failed to read usage: ${usageResult.error.message}`);
  if (userAuditResult.error) throw new Error(`Failed to read payment audit history: ${userAuditResult.error.message}`);

  return {
    profile: profileResult.data,
    analyses: analysesResult.data ?? [],
    usage: usageResult.data ?? [],
    userAuditLog: userAuditResult.data ?? [],
    exportedAt: new Date().toISOString(),
  };
}

/**
 * Releases one quota reservation after a downstream analysis-save failure.
 * Uses compare-and-set so concurrent analysis requests cannot overwrite each
 * other's counters. A zero count is retained as the period's row.
 */
export async function releaseAnalysisQuota(
  supabase: SupabaseClient,
  userId: string,
  period: string,
): Promise<void> {
  const maxAttempts = 4;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const { data: row, error: readError } = await supabase
      .from('analysis_usage')
      .select('id, count')
      .eq('user_id', userId)
      .eq('month', period)
      .maybeSingle<{ id: string; count: number }>();

    if (readError) throw new Error(`Failed to read quota for rollback: ${readError.message}`);
    if (!row || row.count <= 0) return;

    const { data: updated, error: updateError } = await supabase
      .from('analysis_usage')
      .update({ count: row.count - 1 })
      .eq('id', row.id)
      .eq('count', row.count)
      .select('count')
      .maybeSingle<{ count: number }>();

    if (updateError) throw new Error(`Failed to roll back analysis quota: ${updateError.message}`);
    if (updated) return;
  }
  throw new Error('Concurrent quota rollback conflict; please retry');
}
