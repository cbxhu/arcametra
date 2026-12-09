import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  isSanePrice,
  validateExtractedLevels,
  validateEngineOutput,
  validateScreenshotResponse,
  hasRenderableData,
  summarizeScreenshotResult,
} from '../src/lib/screenshotValidation.ts';
import type { ScreenshotAnalysisResponse } from '../src/lib/api.ts';

// ---------------------------------------------------------------------------
// isSanePrice
// ---------------------------------------------------------------------------

test('isSanePrice accepts finite numbers in range', () => {
  assert.ok(isSanePrice(1));
  assert.ok(isSanePrice(0.01));
  assert.ok(isSanePrice(100000));
  assert.ok(isSanePrice(3790.83));
});

test('isSanePrice rejects non-numbers', () => {
  assert.ok(!isSanePrice(null));
  assert.ok(!isSanePrice(undefined));
  assert.ok(!isSanePrice('3790'));
  assert.ok(!isSanePrice({}));
  assert.ok(!isSanePrice([]));
});

test('isSanePrice rejects NaN and Infinity', () => {
  assert.ok(!isSanePrice(NaN));
  assert.ok(!isSanePrice(Infinity));
  assert.ok(!isSanePrice(-Infinity));
});

test('isSanePrice rejects out-of-range prices', () => {
  assert.ok(!isSanePrice(0));
  assert.ok(!isSanePrice(-1));
  assert.ok(!isSanePrice(1_000_001));
});

// ---------------------------------------------------------------------------
// validateExtractedLevels
// ---------------------------------------------------------------------------

test('validateExtractedLevels accepts valid levels', () => {
  const res = validateExtractedLevels({
    recentHigh: 3800.5,
    recentLow: 3750.25,
    currentPrice: 3775.0,
  });
  assert.ok(res.ok);
  assert.deepStrictEqual(res.errors, []);
});

test('validateExtractedLevels accepts null levels (vision not configured)', () => {
  const res = validateExtractedLevels({
    recentHigh: null,
    recentLow: null,
    currentPrice: null,
  });
  assert.ok(res.ok);
  assert.deepStrictEqual(res.errors, []);
});

test('validateExtractedLevels rejects bad recentHigh', () => {
  const res = validateExtractedLevels({
    recentHigh: 'not a number',
    recentLow: 3750,
    currentPrice: 3775,
  });
  assert.ok(!res.ok);
  assert.ok(res.errors.some((e) => e.includes('recentHigh')));
});

test('validateExtractedLevels rejects high <= low', () => {
  const res = validateExtractedLevels({
    recentHigh: 3750,
    recentLow: 3800,
    currentPrice: 3775,
  });
  assert.ok(!res.ok);
  assert.ok(res.errors.some((e) => e.includes('must be > recentLow')));
});

// ---------------------------------------------------------------------------
// validateEngineOutput
// ---------------------------------------------------------------------------

test('validateEngineOutput accepts valid engine output', () => {
  const engine = {
    symbol: 'BTCUSDT',
    timeframe: '15m',
    trend: 'bullish',
    levels: [{ price: 3750.0, type: 'support' }],
    zones: [{ top: 3800.0, bottom: 3780.0, type: 'supply' }],
    liquidity: [{ price: 3790.0 }],
    structure: [{ price: 3760.0 }],
    setups: [{ entry: 3770.0, stop: 3760.0, targets: [3780.0] }],
  };
  const res = validateEngineOutput(engine);
  assert.ok(res.ok);
  assert.deepStrictEqual(res.errors, []);
});

test('validateEngineOutput rejects zone with top <= bottom', () => {
  const engine = {
    symbol: 'BTCUSDT',
    timeframe: '15m',
    trend: 'bullish',
    zones: [{ top: 3750.0, bottom: 3800.0, type: 'supply' }],
  };
  const res = validateEngineOutput(engine);
  assert.ok(!res.ok);
  assert.ok(res.errors.some((e) => e.includes('top (3750) must be > bottom (3800)')));
});

test('validateEngineOutput rejects null zone entry', () => {
  const engine = {
    symbol: 'BTCUSDT',
    timeframe: '15m',
    trend: 'bullish',
    zones: [null as unknown],
  };
  const res = validateEngineOutput(engine);
  assert.ok(!res.ok);
  assert.ok(res.errors.some((e) => e.includes('zones[0] is null/invalid')));
});

test('validateEngineOutput rejects setup with missing targets array', () => {
  const engine = {
    symbol: 'BTCUSDT',
    timeframe: '15m',
    trend: 'bullish',
    setups: [{ entry: 3770, stop: 3760, targets: 'not an array' } as unknown],
  };
  const res = validateEngineOutput(engine);
  assert.ok(!res.ok);
  assert.ok(res.errors.some((e) => e.includes('targets is not an array')));
});

// ---------------------------------------------------------------------------
// hasRenderableData
// ---------------------------------------------------------------------------

test('hasRenderableData returns true when extracted levels present', () => {
  assert.ok(hasRenderableData(null, { recentHigh: 3800, recentLow: 3750, currentPrice: null }));
});

test('hasRenderableData returns true when engine has zones', () => {
  assert.ok(
    hasRenderableData({ zones: [{ top: 1, bottom: 0 }] } as never, null),
  );
});

test('hasRenderableData returns false when nothing renderable', () => {
  assert.ok(!hasRenderableData(null, { recentHigh: null, recentLow: null, currentPrice: null }));
  assert.ok(!hasRenderableData({} as never, null));
});

// ---------------------------------------------------------------------------
// validateScreenshotResponse
// ---------------------------------------------------------------------------

function makeResponse(overrides: Partial<ScreenshotAnalysisResponse> = {}): ScreenshotAnalysisResponse {
  return {
    analysis: {
      id: 'test-1',
      symbol: 'BTCUSDT',
      timeframe: '15m',
      result_json: {
        symbol: 'BTCUSDT',
        timeframe: '15m',
        trend: 'bullish',
        levels: [{ price: 3750, type: 'support' }],
        zones: [{ top: 3800, bottom: 3780, type: 'supply' }],
      },
    },
    extractedLevels: { recentHigh: 3800, recentLow: 3750, currentPrice: 3775 },
    source: 'vision',
    disclaimer: 'test',
    ...overrides,
  } as unknown as ScreenshotAnalysisResponse;
}

test('validateScreenshotResponse accepts valid response', () => {
  const res = validateScreenshotResponse(makeResponse());
  assert.ok(res.ok);
});

test('validateScreenshotResponse rejects response with no renderable data', () => {
  const res = validateScreenshotResponse(makeResponse({
    extractedLevels: { recentHigh: null, recentLow: null, currentPrice: null },
    analysis: { ...makeResponse().analysis, result_json: {} },
  }));
  assert.ok(!res.ok);
  assert.ok(res.errors.some((e) => e.includes('no renderable data')));
});

test('validateScreenshotResponse rejects null extracted levels with no engine output', () => {
  const res = validateScreenshotResponse(makeResponse({
    extractedLevels: null,
    analysis: { ...makeResponse().analysis, result_json: null },
  }));
  assert.ok(!res.ok);
});

// ---------------------------------------------------------------------------
// summarizeScreenshotResult
// ---------------------------------------------------------------------------

test('summarizeScreenshotResult reports shape without raw prices', () => {
  const res = makeResponse();
  const summary = summarizeScreenshotResult(res as unknown);
  assert.ok(summary.includes('symbol='));
  assert.ok(summary.includes('zones=1'));
  assert.ok(summary.includes('levelsArr=1'));
  // Must not contain raw price values
  assert.ok(!summary.includes('3800'));
  assert.ok(!summary.includes('3750'));
});
