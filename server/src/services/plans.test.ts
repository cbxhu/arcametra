import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clearProfileCache } from '../lib/profileCache.js';
import {
  buildQuotaSummary,
  ensureProfile,
  getCurrentMonthUtc,
  resolveEffectivePlan,
} from './plans.js';

test.beforeEach(() => {
  clearProfileCache();
});

const NOW = new Date('2026-12-06T20:00:00.000Z');
const FUTURE = '2026-12-20T00:00:00.000Z';
const PAST = '2026-11-01T00:00:00.000Z';

test('getCurrentMonthUtc formats YYYY-MM in UTC', () => {
  assert.equal(getCurrentMonthUtc(new Date('2026-01-15T23:59:59Z')), '2026-01');
  assert.equal(getCurrentMonthUtc(new Date('2026-12-06T00:00:00Z')), '2026-12');
});

test('free user with no trial gets Free features (5/month)', () => {
  const info = resolveEffectivePlan(
    { plan: 'free', plan_expires_at: null, is_super_admin: false },
    NOW,
  );
  assert.equal(info.storedPlan, 'free');
  assert.equal(info.effectivePlan, 'free');
  assert.equal(info.monthlyLimit, 5);
  assert.equal(info.isSuperAdmin, false);
});

test('active Pro plan grants 15/month', () => {
  const info = resolveEffectivePlan(
    { plan: 'pro', plan_expires_at: FUTURE, is_super_admin: false },
    NOW,
  );
  assert.equal(info.effectivePlan, 'pro');
  assert.equal(info.monthlyLimit, 15);
});

test('expired paid plan falls back to Free', () => {
  const info = resolveEffectivePlan(
    { plan: 'pro', plan_expires_at: PAST, is_super_admin: false },
    NOW,
  );
  assert.equal(info.storedPlan, 'pro');
  assert.equal(info.effectivePlan, 'free');
  assert.equal(info.monthlyLimit, 5);
});

test('active Max plan grants unlimited analyses', () => {
  const info = resolveEffectivePlan(
    { plan: 'max', plan_expires_at: FUTURE, is_super_admin: false },
    NOW,
  );
  assert.equal(info.effectivePlan, 'max');
  assert.equal(info.monthlyLimit, null);

  const summary = buildQuotaSummary('2026-12', info.monthlyLimit, 42);
  assert.deepEqual(summary, {
    month: '2026-12',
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

test('buildQuotaSummary clamps remaining at 0', () => {
  assert.deepEqual(buildQuotaSummary('2026-12', 5, 3), {
    month: '2026-12',
    limit: 5,
    used: 3,
    remaining: 2,
    unlimited: false,
  });
  assert.deepEqual(buildQuotaSummary('2026-12', 5, 7), {
    month: '2026-12',
    limit: 5,
    used: 7,
    remaining: 0,
    unlimited: false,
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
    telegram_channel_link: null,
    telegram_channel_link_created_at: null,
    telegram_channel_link_expires_at: null,
    is_super_admin: false,
    created_at: NOW.toISOString(),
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