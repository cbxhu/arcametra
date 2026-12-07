import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { verifySupabaseJwt } from './jwt.js';

function makeToken(
  payload: Record<string, unknown>,
  secret: string,
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  ).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signingInput = `${header}.${payloadB64}`;
  const sig = createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  return `${header}.${payloadB64}.${sig}`;
}

test('verifySupabaseJwt accepts valid HS256 token with correct iss/aud', async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = makeToken(
    {
      sub: 'user-1',
      email: 'trader@example.com',
      role: 'authenticated',
      aal: 'aal1',
      iss: 'supabase',
      aud: 'authenticated',
      exp: now + 3600,
    },
    'test-secret',
  );

  const result = await verifySupabaseJwt(token, 'test-secret');
  assert.equal(result?.sub, 'user-1');
  assert.equal(result?.email, 'trader@example.com');
  assert.equal(result?.role, 'authenticated');
  assert.equal(result?.aal, 'aal1');
});

test('verifySupabaseJwt rejects expired token', async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = makeToken(
    {
      sub: 'user-1',
      email: 'trader@example.com',
      role: 'authenticated',
      aal: 'aal1',
      iss: 'supabase',
      aud: 'authenticated',
      exp: now - 3600, // 1 hour ago
    },
    'test-secret',
  );

  const result = await verifySupabaseJwt(token, 'test-secret');
  assert.equal(result, null);
});

test('verifySupabaseJwt rejects wrong secret', async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = makeToken(
    {
      sub: 'user-1',
      email: 'trader@example.com',
      role: 'authenticated',
      aal: 'aal1',
      iss: 'supabase',
      aud: 'authenticated',
      exp: now + 3600,
    },
    'wrong-secret',
  );

  const result = await verifySupabaseJwt(token, 'test-secret');
  assert.equal(result, null);
});

test('verifySupabaseJwt rejects wrong audience', async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = makeToken(
    {
      sub: 'user-1',
      email: 'trader@example.com',
      role: 'authenticated',
      aal: 'aal1',
      iss: 'supabase',
      aud: 'other-audience',
      exp: now + 3600,
    },
    'test-secret',
  );

  const result = await verifySupabaseJwt(token, 'test-secret');
  assert.equal(result, null);
});

test('verifySupabaseJwt rejects wrong issuer', async () => {
  const now = Math.floor(Date.now() / 1000);
  const token = makeToken(
    {
      sub: 'user-1',
      email: 'trader@example.com',
      role: 'authenticated',
      aal: 'aal1',
      iss: 'other-issuer',
      aud: 'authenticated',
      exp: now + 3600,
    },
    'test-secret',
  );

  const result = await verifySupabaseJwt(token, 'test-secret');
  assert.equal(result, null);
});

test('verifySupabaseJwt rejects malformed token', async () => {
  assert.equal(await verifySupabaseJwt('not-a-jwt', 'test-secret'), null);
  assert.equal(await verifySupabaseJwt('a.b', 'test-secret'), null);
  assert.equal(await verifySupabaseJwt('', 'test-secret'), null);
});
