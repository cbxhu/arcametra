import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateOteZone,
  classifyLiquidityInteraction,
  classifyPremiumDiscount,
  computeBpr,
  detectCisd,
  detectIfvgRetest,
  detectOrderBlock,
  detectTurtleSoup,
  isWithinSilverBulletWindow,
} from './index.js';
import type { IctV2Candle, IctV2Fvg, IctV2Swing } from './types.js';

const candle = (ts: number, open: number, high: number, low: number, close: number): IctV2Candle =>
  ({ ts: new Date(ts), open, high, low, close, volume: 1 });

test('liquidity classification distinguishes rejection sweeps from accepted breaks', () => {
  assert.equal(classifyLiquidityInteraction('high', 100, candle(0, 99, 102, 98, 99.5)), 'sweep_rejection');
  assert.equal(classifyLiquidityInteraction('high', 100, candle(1, 100, 103, 99, 102)), 'accepted_break');
  assert.equal(classifyLiquidityInteraction('low', 100, candle(2, 101, 102, 98, 101)), 'sweep_rejection');
});

test('CISD stays a distinct close-through-opposing-run event', () => {
  const candles = [
    candle(0, 105, 106, 102, 103),
    candle(1, 103, 104, 100, 101),
    candle(2, 101, 107, 100, 106),
  ];
  const cisd = detectCisd(candles, 2, 'long');
  assert.ok(cisd);
  assert.equal(cisd.referenceOpen, 105);
  assert.equal(cisd.runStartIndex, 0);
  assert.equal(cisd.confirmedIndex, 2);
});

test('OB uses the last opposing candle and body boundaries', () => {
  const candles = [
    candle(0, 10, 12, 9, 11),
    candle(1, 11, 12, 8, 9),
    candle(2, 9, 13, 8, 12),
  ];
  const ob = detectOrderBlock(candles, 2, 'long');
  assert.ok(ob);
  assert.deepEqual([ob.bottom, ob.top, ob.meanThreshold], [9, 11, 10]);
});

test('OTE and BPR are geometric zones, not standalone signals', () => {
  const ote = calculateOteZone('long', 100, 200);
  assert.ok(ote);
  assert.ok(ote.bottom < ote.top);
  assert.equal(classifyPremiumDiscount(160, { high: 200, low: 100, equilibrium: 150 }), 'premium');
  const bullish: IctV2Fvg = { direction: 'long', bottom: 100, top: 110, formedIndex: 1, formedAt: new Date(1).toISOString() };
  const bearish: IctV2Fvg = { direction: 'short', bottom: 105, top: 115, formedIndex: 2, formedAt: new Date(2).toISOString() };
  assert.deepEqual(computeBpr(bullish, bearish), { bottom: 105, top: 110 });
});

test('IFVG requires a close through the zone and a later retest rejection', () => {
  const fvg: IctV2Fvg = { direction: 'long', bottom: 100, top: 105, formedIndex: 0, formedAt: new Date(0).toISOString() };
  const candles = [candle(0, 106, 108, 105, 107), candle(1, 101, 102, 98, 99), candle(2, 102, 104, 99, 99.5)];
  assert.ok(detectIfvgRetest(fvg, candles, 1, 2));
});

test('Turtle Soup records a failed swing breakout separately', () => {
  const swing: IctV2Swing = { kind: 'high', index: 1, confirmedIndex: 3, price: 100 };
  const candles = [
    candle(0, 98, 99, 97, 98),
    candle(1, 98, 100, 97, 99),
    candle(2, 99, 102, 98, 101),
    candle(3, 101, 101, 99, 100.5),
    candle(4, 100, 103, 99, 99.5),
    candle(5, 99.5, 100, 98, 98.5),
  ];
  const soup = detectTurtleSoup(candles, swing, 5);
  assert.ok(soup);
  assert.equal(soup.direction, 'short');
  assert.equal(soup.level, 100);
});

test('Silver Bullet windows use New York local time across DST', () => {
  assert.equal(isWithinSilverBulletWindow(new Date('2026-12-21T15:30:00Z')), true);
  assert.equal(isWithinSilverBulletWindow(new Date('2026-07-21T14:30:00Z')), true);
  assert.equal(isWithinSilverBulletWindow(new Date('2026-07-21T15:30:00Z')), false);
});
