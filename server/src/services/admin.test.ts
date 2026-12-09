import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clearProfileCache } from '../lib/profileCache.js';
import {
  getAdminUser,
  insertAuditLog,
  isUserBanned,
  listAdminUsers,
  listAuditLog,
  setUserBanStatus,
  updateUserPlan,
  type AdminServiceDeps,
} from './admin.js';

test.beforeEach(() => {
  clearProfileCache();
});

/** Creates a chainable mock Supabase client with per-table handlers. */
function chainableMock(handlers: Record<string, unknown>): SupabaseClient {
  function chainEq() {
    return {
      eq: () => chainEq(),
      ilike: () => chainEq(),
      in: () => Promise.resolve({ data: [], error: null, count: 0 }),
      order: () => chainRange(),
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: null, error: null }),
      range: async () => ({ data: [], error: null, count: 0 }),
    };
  }
  function chainRange() {
    return {
      range: async () => ({ data: [], error: null, count: 0 }),
    };
  }
  return {
    from: (_table: string) => {
      const h = (handlers[_table] ?? {}) as Record<string, unknown>;
      return {
        select: (cols?: string) => {
          const sel = h.select;
          if (typeof sel === 'function') {
            return sel(cols);
          }
          return chainEq();
        },
        insert: () => ({
          select: () => ({ single: async () => ({ data: null, error: null }) }),
        }),
        update: () => ({
          eq: () => ({
            select: () => ({ single: async () => ({ data: null, error: null }) }),
          }),
        }),
        upsert: () => ({
          select: () => ({ single: async () => ({ data: null, error: null }) }),
        }),
        in: () => ({
          select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
        }),
      } as unknown;
    },
  } as unknown as SupabaseClient;
}

function profileRow(
  id: string,
  email: string,
  isSuperAdmin = false,
  isBanned = false,
): unknown {
  return {
    id,
    email,
    plan: 'free',
    plan_expires_at: null,
    is_super_admin: isSuperAdmin,
    is_banned: isBanned,
    banned_at: null,
    banned_reason: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };
}

function superAdminHandlers(): Record<string, unknown> {
  return {
    profiles: {
      select: (_cols?: string) => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: profileRow('caller-1', 'admin@arcametra.com', true),
            error: null,
          }),
        }),
        ilike: () => ({
          order: () => ({
            range: async () => ({
              data: [profileRow('user-1', 'trader@example.com', false)],
              error: null,
              count: 1,
            }),
          }),
        }),
        order: () => ({
          range: async () => ({
            data: [profileRow('user-1', 'trader@example.com', false)],
            error: null,
            count: 1,
          }),
        }),
      }),
      upsert: () => ({
        select: () => ({ single: async () => ({ data: null, error: null }) }),
      }),
      update: () => ({
        eq: () => ({
          select: () => ({ single: async () => ({ data: null, error: null }) }),
        }),
      }),
      in: () => ({
        select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
      }),
      insert: () => ({
        select: () => ({ single: async () => ({ data: null, error: null }) }),
      }),
    },
    analysis_usage: {
      select: () => ({
        eq: () => ({
          in: () =>
            Promise.resolve({
              data: [{ user_id: 'user-1', count: 3 }],
              error: null,
              count: 1,
            }),
        }),
      }),
    },
  };
}

test('listAdminUsers requires super admin', async () => {
  const handlers = {
    profiles: {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: profileRow('caller-1', 'trader@example.com', false),
            error: null,
          }),
        }),
      }),
    },
  };
  await assert.rejects(
    () => listAdminUsers({ supabase: chainableMock(handlers) }, 'caller-1', {}),
    /permission_denied: users.read/,
  );
});

test('listAdminUsers returns users with usage for super admin', async () => {
  const result = await listAdminUsers(
    { supabase: chainableMock(superAdminHandlers()) },
    'caller-1',
    {},
  );
  assert.equal(result.total, 1);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].email, 'trader@example.com');
  assert.equal(result.items[0].plan, 'free');
  assert.equal(result.items[0].is_banned, false);
  assert.equal(result.items[0].monthly_usage, 3);
});

test('getAdminUser returns null for missing user', async () => {
  let profilesEqCallCount = 0;
  const handlers = {
    profiles: {
      select: () => ({
        eq: () => {
          profilesEqCallCount += 1;
          // First eq is requireSuperAdmin (caller), second eq is target user lookup
          if (profilesEqCallCount === 1) {
            return {
              maybeSingle: async () => ({
                data: profileRow('caller-1', 'admin@arcametra.com', true),
                error: null,
              }),
            };
          }
          // Second eq is for target user 'nonexistent' -> return null
          return {
            maybeSingle: async () => ({ data: null, error: null }),
          };
        },
      }),
    },
    analysis_usage: {
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    },
  };
  const result = await getAdminUser(
    { supabase: chainableMock(handlers) },
    'caller-1',
    'nonexistent',
  );
  assert.equal(result, null);
});

test('updateUserPlan rejects non-super admin', async () => {
  const handlers = {
    profiles: {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: profileRow('caller-1', 'trader@example.com', false),
            error: null,
          }),
        }),
      }),
    },
  };
  await assert.rejects(
    () =>
      updateUserPlan(
        { supabase: chainableMock(handlers) },
        'caller-1',
        'user-1',
        'pro',
        null,
        'reason for testing',
        '127.0.0.1',
      ),
    /permission_denied: users.plan/,
  );
});

test('updateUserPlan rejects modifying own plan', async () => {
  const handlers = {
    profiles: {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: profileRow('caller-1', 'admin@arcametra.com', true),
            error: null,
          }),
        }),
      }),
    },
  };
  await assert.rejects(
    () =>
      updateUserPlan(
        { supabase: chainableMock(handlers) },
        'caller-1',
        'caller-1',
        'pro',
        null,
        'reason for testing',
        '127.0.0.1',
      ),
    /cannot_modify_own_plan/,
  );
});

test('setUserBanStatus rejects non-super admin', async () => {
  const handlers = {
    profiles: {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: profileRow('caller-1', 'trader@example.com', false),
            error: null,
          }),
        }),
      }),
    },
  };
  await assert.rejects(
    () =>
      setUserBanStatus(
        { supabase: chainableMock(handlers) },
        'caller-1',
        'user-1',
        true,
        'spam reason',
        '127.0.0.1',
      ),
    /permission_denied: users.ban/,
  );
});

test('isUserBanned returns false for non-existent user', async () => {
  const handlers = {
    profiles: {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    },
  };
  const result = await isUserBanned({ supabase: chainableMock(handlers) }, 'user-1');
  assert.equal(result.banned, false);
  assert.equal(result.reason, null);
});

test('insertAuditLog inserts entry', async () => {
  let insertCalled = false;
  const mockSupabase = {
    from: () => ({
      insert: () => {
        insertCalled = true;
        return {
          select: () => ({
            single: async () => ({ data: null, error: null }),
          }),
        };
      },
    }),
  } as unknown as SupabaseClient;

  await insertAuditLog(
    { supabase: mockSupabase },
    'admin-1',
    'test_action',
    'target-1',
    { foo: 'bar' },
    '127.0.0.1',
    'test reason',
  );
  assert.equal(insertCalled, true);
});

test('listAuditLog requires super admin', async () => {
  const handlers = {
    profiles: {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: profileRow('caller-1', 'trader@example.com', false),
            error: null,
          }),
        }),
      }),
    },
  };
  await assert.rejects(
    () => listAuditLog({ supabase: chainableMock(handlers) }, 'caller-1', {}),
    /permission_denied: audit.read/,
  );
});