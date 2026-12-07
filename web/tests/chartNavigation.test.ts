import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampChartWindow,
  latestChartWindow,
  panChartWindow,
  zoomChartWindow,
  sliceChartWindow,
  findCrosshairCandle,
  getDistance,
  getMidpoint,
  type ChartWindow,
  type CandleItem,
} from '../src/lib/chartNavigation.ts';

describe('chartNavigation', () => {
  const sampleCandles: CandleItem[] = Array.from({ length: 500 }, (_, i) => ({
    ts: new Date(Date.now() - (500 - i) * 15 * 60 * 1000).toISOString(),
    open: 100 + i * 0.1,
    high: 101 + i * 0.1,
    low: 99 + i * 0.1,
    close: 100.5 + i * 0.1,
    volume: 1000,
  }));

  describe('clampChartWindow', () => {
    test('clamps count to MIN_BAR_COUNT and MAX_BAR_COUNT', () => {
      const w1 = clampChartWindow({ start: 0, count: 5 }, 100);
      assert.strictEqual(w1.count, 20);
      const w2 = clampChartWindow({ start: 0, count: 600 }, 100);
      assert.strictEqual(w2.count, 500);
    });

    test('clamps start to valid range', () => {
      const w1 = clampChartWindow({ start: -10, count: 80 }, 100);
      assert.strictEqual(w1.start, 0);
      const w2 = clampChartWindow({ start: 100, count: 80 }, 100);
      assert.strictEqual(w2.start, 20); // 100 - 80 = 20
      const w3 = clampChartWindow({ start: 50, count: 80 }, 100);
      assert.strictEqual(w3.start, 20); // max(0, 100 - 80) = 20
    });
  });

  describe('latestChartWindow', () => {
    test('returns window ending at latest candles', () => {
      const w = latestChartWindow(500, 80);
      assert.strictEqual(w.count, 80);
      assert.strictEqual(w.start, 420); // 500 - 80 = 420
    });

    test('handles short series - count stays as requested, clamped to MIN/MAX', () => {
      // count=80 is within MIN/MAX, so it stays 80. start becomes 0 for short series.
      const w = latestChartWindow(30, 80);
      assert.strictEqual(w.count, 80);
      assert.strictEqual(w.start, 0);
    });

    test('respects MIN_BAR_COUNT for very small requested count', () => {
      const w = latestChartWindow(500, 10);
      assert.strictEqual(w.count, 20); // clamped to MIN_BAR_COUNT
    });
  });

  describe('panChartWindow', () => {
    test('pans left (positive deltaPixels) decreases start', () => {
      const w = panChartWindow({ start: 200, count: 80 }, 500, 50, 400);
      assert(w.start < 200);
    });

    test('pans right (negative deltaPixels) increases start', () => {
      const w = panChartWindow({ start: 200, count: 80 }, 500, -50, 400);
      assert(w.start > 200);
    });

    test('clamps pan at start boundary (0)', () => {
      // Large positive delta = pan left a lot, should hit start=0
      const w = panChartWindow({ start: 10, count: 80 }, 500, 10000, 400);
      assert.strictEqual(w.start, 0);
    });

    test('clamps pan at end boundary (total - count)', () => {
      // Large negative delta = pan right a lot, should hit max start
      const w = panChartWindow({ start: 410, count: 80 }, 500, -10000, 400);
      assert.strictEqual(w.start, 420); // 500 - 80 = 420
    });

    test('small pan left moves start by expected amount', () => {
      const w = panChartWindow({ start: 200, count: 80 }, 500, 40, 400);
      // 40 pixels * 80 bars / 400 width = 8 bars
      assert.strictEqual(w.start, 192);
    });
  });

  describe('zoomChartWindow', () => {
    test('zooms in (decreases count) around anchor', () => {
      const w = zoomChartWindow({ start: 200, count: 150 }, 500, 80, 0.5);
      assert.strictEqual(w.count, 80);
      // anchor 0.5 should keep center roughly same
      const oldCenter = 200 + 150 / 2;
      const newCenter = w.start + 80 / 2;
      assert(Math.abs(newCenter - oldCenter) <= 1);
    });

    test('zooms out (increases count) around anchor', () => {
      const w = zoomChartWindow({ start: 200, count: 80 }, 500, 150, 0.5);
      assert.strictEqual(w.count, 150);
      const oldCenter = 200 + 80 / 2;
      const newCenter = w.start + 150 / 2;
      assert(Math.abs(newCenter - oldCenter) <= 1);
    });

    test('clamps zoom to MIN_BAR_COUNT', () => {
      const w = zoomChartWindow({ start: 100, count: 80 }, 500, 10, 0.5);
      assert.strictEqual(w.count, 20);
    });

    test('clamps zoom to MAX_BAR_COUNT', () => {
      const w = zoomChartWindow({ start: 100, count: 80 }, 500, 600, 0.5);
      assert.strictEqual(w.count, 500);
    });

    test('anchor 0 (left) keeps left edge stationary', () => {
      const w = zoomChartWindow({ start: 100, count: 100 }, 500, 50, 0);
      assert.strictEqual(w.start, 100);
    });

    test('anchor 1 (right) keeps right edge stationary', () => {
      const w = zoomChartWindow({ start: 100, count: 100 }, 500, 50, 1);
      assert.strictEqual(w.start + w.count, 200);
    });
  });

  describe('sliceChartWindow', () => {
    test('returns correct slice of candles', () => {
      const window = { start: 100, count: 50 };
      const sliced = sliceChartWindow(sampleCandles, window);
      assert.strictEqual(sliced.length, 50);
      assert.strictEqual(sliced[0].close, sampleCandles[100].close);
    });

    test('clamps window before slicing', () => {
      const window = { start: -10, count: 600 };
      const sliced = sliceChartWindow(sampleCandles, window);
      assert.strictEqual(sliced.length, 500); // clamped to total
      assert.strictEqual(sliced[0].close, sampleCandles[0].close);
    });
  });

  describe('findCrosshairCandle', () => {
    test('returns crosshair data for candle under cursor', () => {
      const bounds = { plotLeft: 100, plotWidth: 400 };
      const window = { start: 100, count: 80 };
      const x = bounds.plotLeft + bounds.plotWidth / 2; // middle of plot
      const result = findCrosshairCandle(sampleCandles, x, bounds.plotLeft, bounds.plotWidth, window);
      assert(result !== null);
      assert(result!.index >= 100);
      assert(result!.index <= 180);
    });

    test('returns null for empty candles', () => {
      const result = findCrosshairCandle([], 100, 0, 100, { start: 0, count: 80 });
      assert.strictEqual(result, null);
    });
  });

  describe('getDistance', () => {
    test('calculates Euclidean distance', () => {
      const d = getDistance({ x: 0, y: 0 }, { x: 3, y: 4 });
      assert.strictEqual(d, 5);
    });
  });

  describe('getMidpoint', () => {
    test('calculates midpoint', () => {
      const m = getMidpoint({ x: 0, y: 0 }, { x: 10, y: 10 });
      assert.deepStrictEqual(m, { x: 5, y: 5 });
    });
  });
});