import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearLiveSessionQuota,
  consumeLiveSessionQuota,
  getLiveSessionQuota,
  releaseLiveSessionQuota,
  liveSessionCacheSize,
} from './liveSessionQuota.js';

// Track which users we've touched so we can clean up between tests.
const touchedUsers = new Set<string>();

function track(userId: string): void {
  touchedUsers.add(userId);
}

test.beforeEach(() => {
  for (const userId of touchedUsers) {
    clearLiveSessionQuota(userId);
  }
  touchedUsers.clear();
});

test('free tier allows up to 3 analyses per window', () => {
  const u = 'user-free-1';
  track(u);

  const r1 = consumeLiveSessionQuota(u, 'free');
  assert.strictEqual(r1.allowed, true);
  assert.strictEqual(r1.quota.used, 1);
  assert.strictEqual(r1.quota.remaining, 2);

  const r2 = consumeLiveSessionQuota(u, 'free');
  assert.strictEqual(r2.allowed, true);
  assert.strictEqual(r2.quota.used, 2);
  assert.strictEqual(r2.quota.remaining, 1);

  const r3 = consumeLiveSessionQuota(u, 'free');
  assert.strictEqual(r3.allowed, true);
  assert.strictEqual(r3.quota.used, 3);
  assert.strictEqual(r3.quota.remaining, 0);

  // 4th is rejected.
  const r4 = consumeLiveSessionQuota(u, 'free');
  assert.strictEqual(r4.allowed, false);
  assert.strictEqual(r4.quota.used, 3);
  assert.strictEqual(r4.quota.remaining, 0);
});

test('pro tier allows up to 10 analyses per window', () => {
  const u = 'user-pro-1';
  track(u);

  for (let i = 1; i <= 10; i += 1) {
    const r = consumeLiveSessionQuota(u, 'pro');
    assert.strictEqual(r.allowed, true);
    assert.strictEqual(r.quota.used, i);
  }
  const r11 = consumeLiveSessionQuota(u, 'pro');
  assert.strictEqual(r11.allowed, false);
  assert.strictEqual(r11.quota.used, 10);
  assert.strictEqual(r11.quota.remaining, 0);
});

test('max tier is unlimited', () => {
  const u = 'user-max-1';
  track(u);

  for (let i = 1; i <= 50; i += 1) {
    const r = consumeLiveSessionQuota(u, 'max');
    assert.strictEqual(r.allowed, true);
    assert.strictEqual(r.quota.unlimited, true);
    assert.strictEqual(r.quota.limit, null);
    assert.strictEqual(r.quota.remaining, null);
  }
});

test('getLiveSessionQuota does not consume', () => {
  const u = 'user-peek-1';
  track(u);

  const before = getLiveSessionQuota(u, 'free');
  assert.strictEqual(before.used, 0);
  assert.strictEqual(before.remaining, 3);

  const after = getLiveSessionQuota(u, 'free');
  assert.strictEqual(after.used, 0);
  assert.strictEqual(after.remaining, 3);

  const consumed = consumeLiveSessionQuota(u, 'free');
  assert.strictEqual(consumed.allowed, true);

  const now = getLiveSessionQuota(u, 'free');
  assert.strictEqual(now.used, 1);
  assert.strictEqual(now.remaining, 2);
});

test('clearLiveSessionQuota resets the counter', () => {
  const u = 'user-clear-1';
  track(u);

  consumeLiveSessionQuota(u, 'free');
  consumeLiveSessionQuota(u, 'free');
  assert.strictEqual(getLiveSessionQuota(u, 'free').used, 2);

  clearLiveSessionQuota(u);
  assert.strictEqual(getLiveSessionQuota(u, 'free').used, 0);

  const r = consumeLiveSessionQuota(u, 'free');
  assert.strictEqual(r.allowed, true);
  assert.strictEqual(r.quota.used, 1);
});

test('different users have independent counters', () => {
  const a = 'user-a';
  const b = 'user-b';
  track(a);
  track(b);

  consumeLiveSessionQuota(a, 'free');
  consumeLiveSessionQuota(a, 'free');
  assert.strictEqual(getLiveSessionQuota(a, 'free').used, 2);
  assert.strictEqual(getLiveSessionQuota(b, 'free').used, 0);
});

test('liveSessionCacheSize reports tracked users', () => {
  const u1 = 'user-size-1';
  const u2 = 'user-size-2';
  track(u1);
  track(u2);

  assert.strictEqual(liveSessionCacheSize(), 0);
  consumeLiveSessionQuota(u1, 'free');
  consumeLiveSessionQuota(u2, 'pro');
  assert.strictEqual(liveSessionCacheSize(), 2);
  clearLiveSessionQuota(u1);
  assert.strictEqual(liveSessionCacheSize(), 1);
});


test('releaseLiveSessionQuota restores one reservation after a failed save', () => {
  const u = 'user-save-failure';
  track(u);
  consumeLiveSessionQuota(u, 'free');
  consumeLiveSessionQuota(u, 'free');
  assert.equal(getLiveSessionQuota(u, 'free').used, 2);
  releaseLiveSessionQuota(u);
  assert.equal(getLiveSessionQuota(u, 'free').used, 1);
  releaseLiveSessionQuota(u);
  assert.equal(getLiveSessionQuota(u, 'free').used, 0);
});
