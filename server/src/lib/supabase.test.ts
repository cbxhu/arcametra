import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectServiceRoleKey } from './supabase.js';

function fakeJwt(role: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString('base64url');
  return `${header}.${payload}.sig`;
}

test('inspectServiceRoleKey rejects anon JWT and sb_publishable keys', () => {
  const anonResult = inspectServiceRoleKey(fakeJwt('anon'));
  assert.equal(anonResult.valid, false);
  assert.match(String(anonResult.reason), /anon/i);

  const pubResult = inspectServiceRoleKey('sb_publishable_abc123');
  assert.equal(pubResult.valid, false);
  assert.match(String(pubResult.reason), /publishable/i);
});

test('inspectServiceRoleKey accepts service_role JWT and sb_secret keys', () => {
  assert.equal(inspectServiceRoleKey(fakeJwt('service_role')).valid, true);
  assert.equal(inspectServiceRoleKey('sb_secret_xyz789').valid, true);
});
