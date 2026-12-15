import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTick } from '../src/lib/liveBar.ts';

const bar = { time: 900, open: 10, high: 12, low: 9, close: 11 };

test('tick inside the bar extends it', () => {
  assert.deepEqual(applyTick(bar, 13, 1000, 900), { ...bar, high: 13, close: 13 });
});
test('tick after the bar opens a new one', () => {
  assert.deepEqual(applyTick(bar, 8, 1801, 900), { time: 1800, open: 8, high: 8, low: 8, close: 8 });
});
test('late tick is ignored', () => {
  assert.equal(applyTick(bar, 8, 100, 900), null);
});
