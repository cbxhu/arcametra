import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampLabelBox,
  computeChartViewport,
  formatPrice,
  indexToX,
  priceToY,
  renderChartCanvas,
} from '../src/lib/chartRenderer.ts';
import type { CandleItem, EngineOutput } from '../src/lib/api.ts';

function createMockCanvasContext() {
  const texts: { text: string; x: number; y: number }[] = [];
  const rects: { x: number; y: number; w: number; h: number }[] = [];

  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    globalAlpha: 1,
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    stroke() {},
    fill() {},
    setLineDash() {},
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h });
    },
    strokeRect() {},
    measureText(text: string) {
      return { width: text.length * 6.5 };
    },
    fillText(text: string, x: number, y: number) {
      texts.push({ text, x, y });
    },
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    texts,
    rects,
  };
}

const sampleCandles: CandleItem[] = [
  {
    symbol: 'XAUUSD',
    timeframe: '15m',
    ts: '2026-01-01T00:00:00.000Z',
    open: 2600,
    high: 2610,
    low: 2595,
    close: 2608,
    volume: 100,
  },
  {
    symbol: 'XAUUSD',
    timeframe: '15m',
    ts: '2026-01-01T00:15:00.000Z',
    open: 2608,
    high: 2620,
    low: 2605,
    close: 2618,
    volume: 120,
  },
  {
    symbol: 'XAUUSD',
    timeframe: '15m',
    ts: '2026-01-01T00:30:00.000Z',
    open: 2618,
    high: 2624,
    low: 2612,
    close: 2615,
    volume: 110,
  },
];

const sampleEngine: EngineOutput = {
  symbol: 'XAUUSD',
  timeframe: '15m',
  trend: 'bullish',
  levels: [
    { type: 'support', price: 2595 },
    { type: 'equilibrium', price: 2609.5 },
  ],
  zones: [
    {
      type: 'fvg',
      top: 2612,
      bottom: 2610,
      direction: 'long',
      mitigated: false,
      startTs: '2026-01-01T00:00:00.000Z',
    },
  ],
  liquidity: [{ price: 2624, swept: false }],
  structure: [{ type: 'CHoCH', price: 2610, ts: '2026-01-01T00:15:00.000Z' }],
  setups: [{ direction: 'long', entry: 2611, stop: 2595, targets: [2645], rr: 2.125 }],
};

test('clampLabelBox keeps overlay labels inside plot bounds away from edges', () => {
  const bounds = { plotLeft: 12, plotTop: 12, plotRight: 308, plotBottom: 294 };
  const topLeft = clampLabelBox(-50, -10, 80, 18, bounds, 6);
  assert.equal(topLeft.x, 18);
  assert.equal(topLeft.y, 18);

  const bottomRight = clampLabelBox(400, 350, 80, 18, bounds, 6);
  assert.equal(bottomRight.x, 222);
  assert.equal(bottomRight.y, 270);
});

test('computeChartViewport includes setup targets and maps prices monotonically', () => {
  const bounds = computeChartViewport(sampleCandles, sampleEngine, 360, 320);
  assert.ok(bounds.maxPrice >= 2645);
  assert.ok(bounds.minPrice <= 2595);
  assert.ok(priceToY(2645, bounds) < priceToY(2595, bounds));
  assert.ok(indexToX(0, 3, bounds) < indexToX(2, 3, bounds));
  assert.equal(formatPrice(2610), '2610.00');
});

test('renderChartCanvas draws overlays, Arcametra watermark, and Not financial advice footer in exportMode', () => {
  const { ctx, texts, rects } = createMockCanvasContext();
  const bounds = renderChartCanvas(ctx, 1200, 760, {
    candles: sampleCandles,
    engineOutput: sampleEngine,
    symbol: 'XAUUSD',
    timeframe: '15m',
    exportMode: true,
  });

  const renderedStrings = texts.map((t) => t.text);
  assert.ok(renderedStrings.some((s) => s === 'Arcametra'));
  assert.ok(renderedStrings.some((s) => /not financial advice/i.test(s)));
  assert.ok(renderedStrings.some((s) => s.includes('FVG')));
  assert.ok(renderedStrings.some((s) => s.includes('SUP')));
  assert.ok(renderedStrings.some((s) => s.includes('EQ 50%')));
  assert.ok(renderedStrings.some((s) => s.includes('LIQ')));
  assert.ok(renderedStrings.some((s) => s === 'CHoCH'));
  assert.ok(renderedStrings.some((s) => s.includes('LONG ENTRY')));
  assert.ok(renderedStrings.some((s) => s.includes('SL')));
  assert.ok(renderedStrings.some((s) => s.includes('TP')));
  assert.ok(rects.length >= sampleCandles.length);

  // Verify overlay labels inside the plot area stay within plotLeft..plotRight
  const plotLabels = texts.filter(
    (t) =>
      t.text.includes('FVG') ||
      t.text.includes('LIQ') ||
      t.text === 'CHoCH' ||
      t.text.includes('LONG ENTRY'),
  );
  for (const label of plotLabels) {
    assert.ok(label.x >= bounds.plotLeft, `label "${label.text}" x=${label.x} < plotLeft`);
    assert.ok(label.x <= bounds.plotRight, `label "${label.text}" x=${label.x} > plotRight`);
    assert.ok(label.y >= bounds.plotTop, `label "${label.text}" y=${label.y} < plotTop`);
    assert.ok(label.y <= bounds.plotBottom, `label "${label.text}" y=${label.y} > plotBottom`);
  }
});
