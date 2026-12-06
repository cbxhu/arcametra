import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildQuotaSummary,
  getCurrentMonthUtc,
  resolveEffectivePlan,
} from './plans.js';

const NOW = new Date('2026-12-06T20:00:00.000Z');
const FUTURE = '2026-12-20T00:00:00.000Z';
const PAST = '2026-11-01T00:00:00.000Z';

test('getCurrentMonthUtc formats YYYY-MM in UTC', () => {
  assert.equal(getCurrentMonthUtc(new Date('2026-01-15T23:59:59Z')), '2026-01');
  assert.equal(getCurrentMonthUtc(new Date('2026-12-06T00:00:00Z')), '2026-12');
});

test('new free user within 30-day trial gets Pro features (15/month)', () => {
  const info = resolveEffectivePlan(
    { plan: 'free', plan_expires_at: null, trial_ends_at: FUTURE },
    NOW,
  );
  assert.equal(info.storedPlan, 'free');
  assert.equal(info.effectivePlan, 'pro');
  assert.equal(info.onTrial, true);
  assert.equal(info.monthlyLimit, 15);
});

test('user with expired trial falls back to Free (5/month)', () => {
  const info = resolveEffectivePlan(
    { plan: 'free', plan_expires_at: null, trial_ends_at: PAST },
    NOW,
  );
  assert.equal(info.effectivePlan, 'free');
  assert.equal(info.onTrial, false);
  assert.equal(info.monthlyLimit, 5);
});

test('expired paid plan falls back to Free when trial is also expired', () => {
  const info = resolveEffectivePlan(
    { plan: 'pro', plan_expires_at: PAST, trial_ends_at: PAST },
    NOW,
  );
  assert.equal(info.storedPlan, 'pro');
  assert.equal(info.effectivePlan, 'free');
  assert.equal(info.onTrial, false);
  assert.equal(info.monthlyLimit, 5);
});

test('active Max plan grants unlimited analyses', () => {
  const info = resolveEffectivePlan(
    { plan: 'max', plan_expires_at: FUTURE, trial_ends_at: PAST },
    NOW,
  );
  assert.equal(info.effectivePlan, 'max');
  assert.equal(info.onTrial, false);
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
