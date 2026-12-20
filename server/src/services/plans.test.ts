import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clearProfileCache, setCachedProfile } from '../lib/profileCache.js';
import {
  buildQuotaSummary,
  ensureProfile,
  getCurrentPeriodKey,
  resolveEffectivePlan,
} from './plans.js';

test.beforeEach(() => {
  clearProfileCache();
});

const NOW = new Date('2026-12-06T20:00:00.000Z');
const FUTURE = '2026-12-20T00:00:00.000Z';
const PAST = '2026-11-01T00:00:00.000Z';

test('getCurrentPeriodKey formats YYYY-MM-DD for day period', () => {
  assert.equal(getCurrentPeriodKey(new Date('2026-01-15T23:59:59Z'), 'day'), '2026-01-15');
  assert.equal(getCurrentPeriodKey(new Date('2026-12-06T00:00:00Z'), 'day'), '2026-12-06');
});

test('getCurrentPeriodKey formats YYYY-MM for month period', () => {
  assert.equal(getCurrentPeriodKey(new Date('2026-01-15T23:59:59Z'), 'month'), '2026-01');
  assert.equal(getCurrentPeriodKey(new Date('2026-12-06T00:00:00Z'), 'month'), '2026-12');
});

test('getCurrentPeriodKey returns unlimited for null period', () => {
  assert.equal(getCurrentPeriodKey(new Date('2026-12-06T00:00:00Z'), null), 'unlimited');
});

test('free user with no trial gets Free features (3/day)', () => {
  const info = resolveEffectivePlan(
    { plan: 'free', plan_expires_at: null, is_super_admin: false },
    NOW,
  );
  assert.equal(info.storedPlan, 'free');
  assert.equal(info.effectivePlan, 'free');
  assert.deepEqual(info.quotaConfig, { period: 'day', limit: 3 });
  assert.equal(info.isSuperAdmin, false);
});

test('active Pro plan grants 350/month', () => {
  const info = resolveEffectivePlan(
    { plan: 'pro', plan_expires_at: FUTURE, is_super_admin: false },
    NOW,
  );
  assert.equal(info.effectivePlan, 'pro');
  assert.deepEqual(info.quotaConfig, { period: 'month', limit: 350 });
});

test('expired paid plan falls back to Free', () => {
  const info = resolveEffectivePlan(
    { plan: 'pro', plan_expires_at: PAST, is_super_admin: false },
    NOW,
  );
  assert.equal(info.storedPlan, 'pro');
  assert.equal(info.effectivePlan, 'free');
  assert.deepEqual(info.quotaConfig, { period: 'day', limit: 3 });
});

test('active Max plan grants unlimited analyses', () => {
  const info = resolveEffectivePlan(
    { plan: 'max', plan_expires_at: FUTURE, is_super_admin: false },
    NOW,
  );
  assert.equal(info.effectivePlan, 'max');
  assert.deepEqual(info.quotaConfig, { period: null, limit: null });

  const summary = buildQuotaSummary('unlimited', 'month', null, 42);
  assert.deepEqual(summary, {
    period: 'unlimited',
    periodType: 'month',
    limit: null,
    used: 42,
    remaining: null,
    unlimited: true,
  });
});

test('super_admin flag is passed through', () => {
  const info = resolveEffectivePlan(
    { plan: 'free', plan_expires_at: null, is_super_admin: true },
    NOW,
  );
  assert.equal(info.isSuperAdmin, true);
});

test('buildQuotaSummary clamps remaining at 0 for daily', () => {
  assert.deepEqual(buildQuotaSummary('2026-12-06', 'day', 3, 1), {
    period: '2026-12-06',
    periodType: 'day',
    limit: 3,
    used: 1,
    remaining: 2,
    unlimited: false,
  });
  assert.deepEqual(buildQuotaSummary('2026-12-06', 'day', 3, 5), {
    period: '2026-12-06',
    periodType: 'day',
    limit: 3,
    used: 5,
    remaining: 0,
    unlimited: false,
  });
});

test('buildQuotaSummary clamps remaining at 0 for monthly', () => {
  assert.deepEqual(buildQuotaSummary('2026-12', 'month', 350, 100), {
    period: '2026-12',
    periodType: 'month',
    limit: 350,
    used: 100,
    remaining: 250,
    unlimited: false,
  });
  assert.deepEqual(buildQuotaSummary('2026-12', 'month', 350, 400), {
    period: '2026-12',
    periodType: 'month',
    limit: 350,
    used: 400,
    remaining: 0,
    unlimited: false,
  });
});

test('buildQuotaSummary returns unlimited for null limit', () => {
  assert.deepEqual(buildQuotaSummary('unlimited', 'month', null, 42), {
    period: 'unlimited',
    periodType: 'month',
    limit: null,
    used: 42,
    remaining: null,
    unlimited: true,
  });
});

test('ensureProfile retries reading briefly when trigger-created profile is not visible on first read', async () => {
  let selectCalls = 0;
  let upsertCalls = 0;
  const triggerRow = {
    id: 'user-1',
    email: 'trader@example.com',
    plan: 'free' as const,
    plan_expires_at: null,
    telegram_user_id: null,
    is_super_admin: false,
    is_banned: false,
    banned_at: null,
    banned_reason: null,
    created_at: NOW.toISOString(),
    updated_at: NOW.toISOString(),
  };

  const mockSupabase = {
    from(table: string) {
      assert.equal(table, 'profiles');
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  selectCalls += 1;
                  return { data: selectCalls >= 2 ? triggerRow : null, error: null };
                },
              };
            },
          };
        },
        upsert() {
          upsertCalls += 1;
          throw new Error('upsert should not be called when trigger row appears');
        },
      };
    },
  } as unknown as SupabaseClient;

  const profile = await ensureProfile(
    mockSupabase,
    { id: 'user-1', email: 'trader@example.com' },
    { readAttempts: 3, retryDelayMs: 0 },
  );

  assert.equal(profile.id, 'user-1');
  assert.equal(selectCalls, 2);
  assert.equal(upsertCalls, 0);
});


test('ensureProfile refreshes a cached Free profile before resolving a newly granted Max plan', async () => {
  setCachedProfile('user-max', {
    id: 'user-max',
    email: 'trader@example.com',
    plan: 'free',
    planExpiresAt: null,
    isSuperAdmin: false,
    isBanned: false,
    bannedReason: null,
    monthlyUsage: 3,
    monthlyLimit: 3,
    updatedAt: NOW.toISOString(),
  });

  const maxProfile = {
    id: 'user-max',
    email: 'trader@example.com',
    plan: 'max' as const,
    plan_expires_at: null,
    telegram_user_id: null,
    is_super_admin: false,
    is_banned: false,
    banned_at: null,
    banned_reason: null,
    created_at: NOW.toISOString(),
    updated_at: NOW.toISOString(),
  };

  const mockSupabase = {
    from(table: string) {
      assert.equal(table, 'profiles');
      return {
        select() {
          const query = {
            limit: async () => ({ error: null }),
            eq: () => query,
            maybeSingle: async () => ({ data: maxProfile, error: null }),
          };
          return query;
        },
      };
    },
  } as unknown as SupabaseClient;

  const profile = await ensureProfile(
    mockSupabase,
    { id: 'user-max', email: 'trader@example.com' },
    { readAttempts: 1, retryDelayMs: 0 },
  );

  assert.equal(profile.plan, 'max');
  assert.equal(profile.plan_expires_at, null);
});

test('ensureProfile fails clearly without inserting when SUPABASE_SERVICE_ROLE_KEY is a publishable/anon key', async () => {
  let upsertCalls = 0;
  const mockSupabase = {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                async maybeSingle() {
                  return { data: null, error: null };
                },
              };
            },
          };
        },
        upsert() {
          upsertCalls += 1;
          throw new Error('upsert should not run with publishable key');
        },
      };
    },
  } as unknown as SupabaseClient;

  await assert.rejects(
    () =>
      ensureProfile(
        mockSupabase,
        { id: 'user-1', email: 'trader@example.com' },
        { readAttempts: 2, retryDelayMs: 0, serviceRoleKey: 'sb_publishable_demo_key' },
      ),
    /002_profile_trigger\.sql/,
  );
  assert.equal(upsertCalls, 0);
});