import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acquireTwelveDataSlot,
  getTwelveDataRateLimitStatus,
} from './twelveDataRateLimiter.js';

test('acquireTwelveDataSlot reserves slots and tracks usage', async () => {
  // Acquire a few slots
  await acquireTwelveDataSlot();
  await acquireTwelveDataSlot();

  const status = getTwelveDataRateLimitStatus();
  assert.equal(status.minuteUsed, 2);
  assert.equal(status.minuteLimit, 8);
  assert.equal(status.dailyUsed, 2);
  assert.equal(status.dailyLimit, 800);
});

test('getTwelveDataRateLimitStatus returns correct limits', () => {
  const status = getTwelveDataRateLimitStatus();
  assert.equal(status.minuteLimit, 8);
  assert.equal(status.dailyLimit, 800);
});
