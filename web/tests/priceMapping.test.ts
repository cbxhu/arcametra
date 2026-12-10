import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCalibration,
  isValidCalibration,
  priceToY,
  yToPrice,
  formatPrice,
  type PriceCalibration,
} from '../src/lib/priceMapping.ts';

const cal: PriceCalibration = {
  y1: 100,
  price1: 5000,
  y2: 400,
  price2: 4000,
  logScale: false,
};

test('createCalibration: valid points produce a calibration object', () => {
  const c = createCalibration(100, 5000, 400, 4000);
  assert.ok(c, 'should return calibration');
  assert.equal(c?.y1, 100);
  assert.equal(c?.price1, 5000);
  assert.equal(c?.y2, 400);
  assert.equal(c?.price2, 4000);
  assert.equal(c?.logScale, false);
});

test('createCalibration: same Y returns null', () => {
  assert.equal(createCalibration(100, 5000, 100, 4000), null);
});

test('createCalibration: same price returns null', () => {
  assert.equal(createCalibration(100, 5000, 400, 5000), null);
});

test('createCalibration: non-finite values return null', () => {
  assert.equal(createCalibration(NaN, 5000, 400, 4000), null);
  assert.equal(createCalibration(100, 5000, 400, NaN), null);
  assert.equal(createCalibration(100, 0, 400, 4000), null);
  assert.equal(createCalibration(100, -1, 400, 4000), null);
});

test('isValidCalibration: null returns false', () => {
  assert.equal(isValidCalibration(null), false);
});

test('isValidCalibration: invalid calibration returns false', () => {
  assert.equal(isValidCalibration({ y1: 100, price1: 5000, y2: 100, price2: 4000, logScale: false }), false);
  assert.equal(isValidCalibration({ y1: 100, price1: 5000, y2: 400, price2: 5000, logScale: false }), false);
});

test('priceToY: linear interpolation', () => {
  // Price 5000 is at Y=100, price 4000 is at Y=400
  // Price 4500 (midpoint) should be at Y=250
  const r = priceToY(4500, cal);
  assert.equal(r.value, 250);
  assert.equal(r.clamped, false);
});

test('priceToY: linear at price1 returns y1', () => {
  const r = priceToY(5000, cal);
  assert.equal(r.value, 100);
  assert.equal(r.clamped, false);
});

test('priceToY: linear at price2 returns y2', () => {
  const r = priceToY(4000, cal);
  assert.equal(r.value, 400);
  assert.equal(r.clamped, false);
});

test('priceToY: linear clamps above range', () => {
  const r = priceToY(6000, cal);
  assert.equal(r.value, 100); // clamped to y1
  assert.equal(r.clamped, true);
});

test('priceToY: linear clamps below range', () => {
  const r = priceToY(3000, cal);
  assert.equal(r.value, 400); // clamped to y2
  assert.equal(r.clamped, true);
});

test('priceToY: invalid calibration returns 0', () => {
  const r = priceToY(4500, null);
  assert.equal(r.value, 0);
  assert.equal(r.clamped, false);
});

test('yToPrice: linear interpolation', () => {
  // Y=250 (midpoint between 100 and 400) should be price 4500
  const r = yToPrice(250, cal);
  assert.equal(r.value, 4500);
  assert.equal(r.clamped, false);
});

test('yToPrice: linear at y1 returns price1', () => {
  const r = yToPrice(100, cal);
  assert.equal(r.value, 5000);
});

test('yToPrice: linear clamps Y above range', () => {
  const r = yToPrice(50, cal); // above y1
  assert.equal(r.value, 5000); // clamped to price1
  assert.equal(r.clamped, true);
});

test('yToPrice: linear clamps Y below range', () => {
  const r = yToPrice(500, cal); // below y2
  assert.equal(r.value, 4000); // clamped to price2
  assert.equal(r.clamped, true);
});

test('priceToY: log scale interpolation', () => {
  const logCal: PriceCalibration = { y1: 100, price1: 1000, y2: 400, price2: 100, logScale: true };
  // Price 100 at Y=100, price 1000 at Y=400
  // Price ~316 (geometric mean of 100 and 1000) at Y=250
  const r = priceToY(Math.sqrt(100 * 1000), logCal);
  assert.equal(r.value, 250);
  assert.equal(r.clamped, false);
});

test('priceToY: log scale clamps', () => {
  const logCal: PriceCalibration = { y1: 100, price1: 1000, y2: 400, price2: 100, logScale: true };
  const r = priceToY(10000, logCal); // above price range
  assert.equal(r.value, 100); // clamped to y1 (higher price = higher on image = lower Y)
  assert.equal(r.clamped, true);
});

test('yToPrice: log scale', () => {
  const logCal: PriceCalibration = { y1: 100, price1: 1000, y2: 400, price2: 100, logScale: true };
  const r = yToPrice(250, logCal);
  assert.equal(r.value, Math.sqrt(100 * 1000));
  assert.equal(r.clamped, false);
});

test('formatPrice: various magnitudes', () => {
  assert.equal(formatPrice(12345), '12345');
  assert.equal(formatPrice(123.45), '123.5');
  assert.equal(formatPrice(12.345), '12.35');
  assert.equal(formatPrice(1.2345), '1.234');
  assert.equal(formatPrice(-1), '-1.000');
});
