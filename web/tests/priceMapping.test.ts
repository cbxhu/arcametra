import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createCalibration,
  detectDecimals,
  fitAxis,
  isValidCalibration,
  parsePriceFromText,
  priceToY,
  yToPrice,
  formatPrice,
  type PriceCalibration,
  type AxisFit,
  type OcrAxisLabel,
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

// ---------------------------------------------------------------------------
// detectDecimals
// ---------------------------------------------------------------------------

test('detectDecimals: gold prices (2 decimals)', () => {
  // Gold is typically quoted to 2 decimal places
  assert.equal(detectDecimals([2648.75, 2640.5, 2645.3]), 2);
  assert.equal(detectDecimals([3790.83, 3785.2]), 2);
  assert.equal(detectDecimals([2650.05]), 2);
});

test('detectDecimals: forex prices (4-5 decimals)', () => {
  // Forex pairs like EURUSD are quoted to 4-5 decimal places
  assert.equal(detectDecimals([1.085, 1.084, 1.0845]), 4);
  assert.equal(detectDecimals([0.8523, 0.8519]), 4);
});

test('detectDecimals: stock prices (variable decimals)', () => {
  // Stocks can be quoted to 2 decimals
  assert.equal(detectDecimals([150.25, 149.8, 150.1]), 2);
});

test('detectDecimals: mixed precision returns max', () => {
  assert.equal(detectDecimals([100, 100.5, 100.55]), 2);
  assert.equal(detectDecimals([100.1234, 100.5]), 4);
});

test('detectDecimals: whole numbers return 0', () => {
  assert.equal(detectDecimals([100, 200, 300]), 0);
  assert.equal(detectDecimals([100.0, 200.0]), 0);
});

test('detectDecimals: empty array returns 0', () => {
  assert.equal(detectDecimals([]), 0);
});

test('detectDecimals: ignores non-finite values', () => {
  assert.equal(detectDecimals([NaN, Infinity, 100.5]), 1);
  assert.equal(detectDecimals([NaN, Infinity]), 0);
});

// ---------------------------------------------------------------------------
// formatPrice with explicit decimals
// ---------------------------------------------------------------------------

test('formatPrice: explicit decimals for gold (2dp)', () => {
  assert.equal(formatPrice(2648.75, 2), '2648.75');
  assert.equal(formatPrice(2648.7, 2), '2648.70');
  assert.equal(formatPrice(2648, 2), '2648.00');
});

test('formatPrice: explicit decimals for forex (5dp)', () => {
  assert.equal(formatPrice(1.08500, 5), '1.08500');
  assert.equal(formatPrice(1.085, 5), '1.08500');
  assert.equal(formatPrice(0.8523, 4), '0.8523');
});

test('formatPrice: explicit decimals for crypto (variable)', () => {
  assert.equal(formatPrice(64321.50, 2), '64321.50');
  assert.equal(formatPrice(0.00123456, 8), '0.00123456');
});

test('formatPrice: undefined decimals uses auto-detect', () => {
  assert.equal(formatPrice(2648.75), '2649');    // >= 1000, auto = 0 decimals
  assert.equal(formatPrice(123.45), '123.5');     // >= 100, auto = 1 decimal
  assert.equal(formatPrice(12.345), '12.35');     // >= 10, auto = 2 decimals
  assert.equal(formatPrice(1.2345), '1.234');     // < 10, auto = 3 decimals
});

test('formatPrice: null decimals uses auto-detect', () => {
  assert.equal(formatPrice(2648.75, undefined), '2649');
  assert.equal(formatPrice(123.45, null as unknown as number | undefined), '123.5');
});

// ---------------------------------------------------------------------------
// parsePriceFromText
// ---------------------------------------------------------------------------

test('parsePriceFromText: plain number', () => {
  assert.equal(parsePriceFromText('2648.75'), 2648.75);
});

test('parsePriceFromText: with comma thousands separator', () => {
  assert.equal(parsePriceFromText('3,520.50'), 3520.5);
  assert.equal(parsePriceFromText('1,234'), 1234);
});

test('parsePriceFromText: forex with 5 decimals', () => {
  assert.equal(parsePriceFromText('1.08500'), 1.085);
});

test('parsePriceFromText: strips non-numeric text', () => {
  assert.equal(parsePriceFromText('Price: 2648.75'), 2648.75);
  assert.equal(parsePriceFromText('$1,234.56'), 1234.56);
});

test('parsePriceFromText: invalid returns null', () => {
  assert.equal(parsePriceFromText('abc'), null);
  assert.equal(parsePriceFromText(''), null);
  assert.equal(parsePriceFromText('-5'), null);
  assert.equal(parsePriceFromText('0'), null);
});

// ---------------------------------------------------------------------------
// fitAxis
// ---------------------------------------------------------------------------

function makeLabels(pairs: [number, number][]): OcrAxisLabel[] {
  return pairs.map(([price, y]) => ({ price, y, text: String(price) }));
}

test('fitAxis: clean linear fit with 4 labels returns calibration', () => {
  // Price 5000 at Y=100, price 4000 at Y=400 (linear, price decreases as Y increases)
  const labels = makeLabels([
    [5000, 100],
    [4750, 175],
    [4500, 250],
    [4000, 400],
  ]);
  const fit = fitAxis(labels);
  assert.ok(fit, 'should return a fit');
  assert.equal(fit!.method, 'linear');
  assert.equal(fit!.labelCount, 4);
  assert.ok(fit!.rSquared > 0.999, `R² should be > 0.999, got ${fit!.rSquared}`);
  assert.ok(isValidCalibration(fit!.calibration));
});

test('fitAxis: rejects fewer than 4 labels', () => {
  const labels = makeLabels([
    [5000, 100],
    [4500, 250],
    [4000, 400],
  ]);
  assert.equal(fitAxis(labels), null);
});

test('fitAxis: drops outliers and still fits', () => {
  const labels = makeLabels([
    [5000, 100],
    [4750, 175],
    [4500, 250],
    [4000, 400],
    [50000, 150], // extreme outlier: price 50000 at Y=150
  ]);
  const fit = fitAxis(labels);
  assert.ok(fit, 'should fit after dropping outlier');
  assert.ok(fit!.labelCount >= 4, `should keep at least 4 labels, got ${fit!.labelCount}`);
  assert.ok(fit!.rSquared > 0.999, `R² should be > 0.999, got ${fit!.rSquared}`);
});

test('fitAxis: poor fit (R² <= 0.999) returns null', () => {
  // Random scatter that doesn't follow a line
  const labels = makeLabels([
    [5000, 100],
    [4000, 200],
    [3000, 150],
    [2000, 300],
  ]);
  assert.equal(fitAxis(labels), null);
});

test('fitAxis: log scale fit', () => {
  // Perfectly log-linear: price drops by 10x for every 100 Y pixels
  const labels = makeLabels([
    [10000, 100],
    [1000, 200],
    [100, 300],
    [10, 400],
  ]);
  const fit = fitAxis(labels);
  assert.ok(fit, 'should return log fit');
  assert.equal(fit!.method, 'log');
  assert.ok(fit!.rSquared > 0.999, `R² should be > 0.999, got ${fit!.rSquared}`);
  assert.ok(fit!.calibration.logScale);
});

test('fitAxis: minPrice and maxPrice reported', () => {
  const labels = makeLabels([
    [5000, 100],
    [4750, 175],
    [4500, 250],
    [4000, 400],
  ]);
  const fit = fitAxis(labels);
  assert.ok(fit);
  assert.equal(fit!.minPrice, 4000);
  assert.equal(fit!.maxPrice, 5000);
});

