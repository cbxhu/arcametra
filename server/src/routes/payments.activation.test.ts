import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { activateCryptoPayment } from './payments.js';

test('calls the atomic activation RPC and returns the committed expiry', async () => {
  let called = false;
  const supabase = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      called = true;
      assert.equal(name, 'activate_crypto_subscription');
      assert.deepEqual(args, { p_payment_id: 'payment-123' });
      return { data: { status: 'activated', expires_at: '2027-01-22T00:00:00.000Z' }, error: null };
    },
  } as unknown as SupabaseClient;

  const result = await activateCryptoPayment(supabase, 'payment-123');
  assert.equal(called, true);
  assert.deepEqual(result, { status: 'activated', expires_at: '2027-01-22T00:00:00.000Z' });
});

test('keeps activation pending when the database RPC fails', async () => {
  const supabase = {
    rpc: async () => ({ data: null, error: { message: 'temporary database outage' } }),
  } as unknown as SupabaseClient;

  await assert.rejects(
    activateCryptoPayment(supabase, 'payment-456'),
    /temporary database outage/,
  );
});

test('rejects an invalid activation RPC response', async () => {
  const supabase = {
    rpc: async () => ({ data: { status: 'pending' }, error: null }),
  } as unknown as SupabaseClient;

  await assert.rejects(
    activateCryptoPayment(supabase, 'payment-789'),
    /invalid result/,
  );
});
