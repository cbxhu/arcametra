import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { defaultVerifyToken } from './auth.js';

function makeSupabase(
  user: { id: string; email: string } | null,
  error: Error | null = null,
): SupabaseClient {
  return {
    auth: {
      getUser: async () => ({ data: { user }, error }),
    },
  } as unknown as SupabaseClient;
}

test('defaultVerifyToken returns user for valid token', async () => {
  const supabase = makeSupabase({ id: 'user-1', email: 'trader@example.com' });
  const user = await defaultVerifyToken('valid-token', supabase);
  assert.equal(user?.id, 'user-1');
  assert.equal(user?.email, 'trader@example.com');
});

test('defaultVerifyToken returns null when getUser errors', async () => {
  const supabase = makeSupabase(null, new Error('Invalid token'));
  const user = await defaultVerifyToken('bad-token', supabase);
  assert.equal(user, null);
});

test('defaultVerifyToken returns null when no user', async () => {
  const supabase = makeSupabase(null);
  const user = await defaultVerifyToken('token', supabase);
  assert.equal(user, null);
});

test('defaultVerifyToken returns null when no supabase client configured', async () => {
  const user = await defaultVerifyToken('token', null);
  assert.equal(user, null);
});
