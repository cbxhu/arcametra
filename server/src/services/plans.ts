import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { inspectServiceRoleKey } from '../lib/supabase.js';
import { getCachedProfile, setCachedProfile, clearProfileCache } from '../lib/profileCache.js';
import type { AuthenticatedUser } from '../middleware/auth.js';

export type PlanTier = 'free' | 'pro' | 'max';

export const PLAN_MONTHLY_LIMITS: Record<PlanTier, number | null> = {
  free: 5,
  pro: 15,
  max: null,
};

export interface ProfileRow {
  id: string;
  email: string;
  plan: PlanTier;
  plan_expires_at: string | null;
  telegram_user_id: number | null;
  telegram_channel_link: string | null;
  telegram_channel_link_created_at: string | null;
  telegram_channel_link_expires_at: string | null;
  is_super_admin: boolean;
  created_at: string;
}

export interface EffectivePlanInfo {
  storedPlan: PlanTier;
  effectivePlan: PlanTier;
  planExpiresAt: string | null;
  monthlyLimit: number | null;
  isSuperAdmin: boolean;
}

export interface QuotaSummary {
  month: string;
  limit: number | null;
  used: number;
  remaining: number | null;
  unlimited: boolean;
}

export function getCurrentMonthUtc(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Resolves the user's effective plan, falling back to Free when paid plans expire.
 * No free trial - users start on Free plan.
 */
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

  return {
    storedPlan: profile.plan,
    effectivePlan,
    planExpiresAt: profile.plan_expires_at,
    monthlyLimit: PLAN_MONTHLY_LIMITS[effectivePlan],
    isSuperAdmin: profile.is_super_admin ?? false,
  };
}

export function buildQuotaSummary(month: string, limit: number | null, used: number): QuotaSummary {
  if (limit === null) {
    return {
      month,
      limit: null,
      used,
      remaining: null,
      unlimited: true,
    };
  }
  return {
    month,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    unlimited: false,
  };
}

const PROFILE_COLUMNS_WITH_SUPER_ADMIN =
  'id, email, plan, plan_expires_at, telegram_user_id, telegram_channel_link, telegram_channel_link_created_at, telegram_channel_link_expires_at, is_super_admin, created_at';

const PROFILE_COLUMNS_WITHOUT_SUPER_ADMIN =
  'id, email, plan, plan_expires_at, telegram_user_id, telegram_channel_link, telegram_channel_link_created_at, telegram_channel_link_expires_at, created_at';

let profilesHasSuperAdminColumn: boolean | null = null;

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

export interface EnsureProfileOptions {
  readAttempts?: number;
  retryDelayMs?: number;
  serviceRoleKey?: string;
}

/**
 * Loads the user's profile (retrying briefly if the auth.users trigger is still committing),
 * falling back to a server-side service_role insert only if still missing.
 */
export async function ensureProfile(
  supabase: SupabaseClient,
  user: AuthenticatedUser,
  options: EnsureProfileOptions = {},
): Promise<ProfileRow> {
  const readAttempts = options.readAttempts ?? 3;
  const retryDelayMs = options.retryDelayMs ?? 250;

  const profileColumns = (await hasSuperAdminColumn(supabase))
    ? PROFILE_COLUMNS_WITH_SUPER_ADMIN
    : PROFILE_COLUMNS_WITHOUT_SUPER_ADMIN;

  // Check server-side profile cache first (60s TTL) to avoid repeated Supabase reads.
  const cached = getCachedProfile(user.id);
  if (cached) {
    return {
      id: cached.id,
      email: cached.email,
      plan: cached.plan,
      plan_expires_at: cached.planExpiresAt,
      telegram_user_id: null, // cache doesn't store telegram fields; read again if needed
      telegram_channel_link: null,
      telegram_channel_link_created_at: null,
      telegram_channel_link_expires_at: null,
      is_super_admin: cached.isSuperAdmin,
      created_at: cached.updatedAt ?? '',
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
      // Populate cache for subsequent requests (60s TTL).
      setCachedProfile(user.id, {
        id: existing.id,
        email: existing.email,
        plan: existing.plan,
        planExpiresAt: existing.plan_expires_at,
        isSuperAdmin: existing.is_super_admin ?? false,
        isBanned: false, // not stored in this profile row; banned checked separately
        bannedReason: null,
        monthlyUsage: 0, // not stored here; checked separately
        monthlyLimit: PLAN_MONTHLY_LIMITS[existing.plan],
        updatedAt: existing.created_at,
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

  // Cache the newly inserted profile.
  setCachedProfile(user.id, {
    id: inserted.id,
    email: inserted.email,
    plan: inserted.plan,
    planExpiresAt: inserted.plan_expires_at,
    isSuperAdmin: inserted.is_super_admin ?? false,
    isBanned: false,
    bannedReason: null,
    monthlyUsage: 0,
    monthlyLimit: PLAN_MONTHLY_LIMITS[inserted.plan],
    updatedAt: inserted.created_at,
  });

  return inserted;
}

export async function getMonthlyUsage(
  supabase: SupabaseClient,
  userId: string,
  month: string,
): Promise<number> {
  const { data, error } = await supabase
    .from('analysis_usage')
    .select('count')
    .eq('user_id', userId)
    .eq('month', month)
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

/**
 * Atomically checks and increments the monthly analysis usage counter using optimistic CAS.
 */
export async function consumeAnalysisQuota(
  supabase: SupabaseClient,
  userId: string,
  month: string,
  limit: number | null,
): Promise<ConsumeQuotaResult> {
  const maxAttempts = 4;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const { data: row, error: readError } = await supabase
      .from('analysis_usage')
      .select('id, count')
      .eq('user_id', userId)
      .eq('month', month)
      .maybeSingle<{ id: string; count: number }>();

    if (readError) {
      throw new Error(`Failed to read quota: ${readError.message}`);
    }

    const currentCount = row?.count ?? 0;
    if (limit !== null && currentCount >= limit) {
      return {
        allowed: false,
        quota: buildQuotaSummary(month, limit, currentCount),
      };
    }

    if (!row) {
      const { error: insertError } = await supabase.from('analysis_usage').insert({
        user_id: userId,
        month,
        count: 1,
      });

      if (!insertError) {
        return {
          allowed: true,
          quota: buildQuotaSummary(month, limit, 1),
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
        quota: buildQuotaSummary(month, limit, updated.count),
      };
    }
  }

  throw new Error('Concurrent quota update conflict; please retry');
}

/**
 * Downgrades paid profiles whose plan_expires_at has passed back to Free.
 */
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

  // Invalidate profile cache for all downgraded users so their plan change
  // is reflected within one request, not 60s.
  for (const row of data ?? []) {
    clearProfileCache(row.id);
  }

  return data?.length ?? 0;
}

/**
 * Deletes a user's profile row and their Supabase auth account.
 * Uses the service_role client so it can delete from auth.users (browser clients cannot).
 * Returns the deleted user's email for audit logging.
 */
export async function deleteProfile(
  supabase: SupabaseClient,
  userId: string,
): Promise<{ id: string; email: string } | null> {
  // Read the profile first (for the email / audit record) using only needed columns.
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

  // Delete the profile row (cascade deletes analyses, usage, invoices via FK on delete cascade).
  const { error: deleteError } = await supabase.from('profiles').delete().eq('id', userId);

  if (deleteError) {
    throw new Error(`Failed to delete profile: ${deleteError.message}`);
  }

  // Delete the Supabase auth account (service_role only).
  const { error: authError } = await supabase.auth.admin.deleteUser(userId);

  if (authError) {
    throw new Error(`Failed to delete auth account: ${authError.message}`);
  }

  return { id: profile.id, email: profile.email };
}

/**
 * Exports all of a user's data for GDPR-style portability.
 * Selects only the columns needed for each table to keep Supabase egress minimal.
 */
export async function exportUserData(
  supabase: SupabaseClient,
  userId: string,
): Promise<{
  profile: { id: string; email: string; plan: string; created_at: string; is_super_admin: boolean } | null;
  analyses: Array<{ id: string; symbol: string; timeframe: string; explanation: string | null; created_at: string }>;
  usage: Array<{ month: string; count: number }>;
  invoices: Array<{ id: string; plan: string; network: string; amount_usdt: number; status: string; created_at: string }>;
  exportedAt: string;
}> {
  const [profileResult, analysesResult, usageResult, invoicesResult] = await Promise.all([
    // Profile: only the columns we need.
    supabase.from('profiles').select('id, email, plan, created_at, is_super_admin').eq('id', userId).maybeSingle(),

    // Analyses: exclude heavy result_json to keep the export lightweight.
    supabase.from('analyses').select('id, symbol, timeframe, explanation, created_at').eq('user_id', userId).order('created_at', { ascending: false }),

    // Monthly usage.
    supabase.from('analysis_usage').select('month, count').eq('user_id', userId).order('month', { ascending: true }),

    // Invoices.
    supabase.from('invoices').select('id, plan, network, amount_usdt, status, created_at').eq('user_id', userId).order('created_at', { ascending: false }),
  ]);

  if (profileResult.error) throw new Error(`Failed to read profile: ${profileResult.error.message}`);
  if (analysesResult.error) throw new Error(`Failed to read analyses: ${analysesResult.error.message}`);
  if (usageResult.error) throw new Error(`Failed to read usage: ${usageResult.error.message}`);
  if (invoicesResult.error) throw new Error(`Failed to read invoices: ${invoicesResult.error.message}`);

  return {
    profile: profileResult.data,
    analyses: analysesResult.data ?? [],
    usage: usageResult.data ?? [],
    invoices: invoicesResult.data ?? [],
    exportedAt: new Date().toISOString(),
  };
}
