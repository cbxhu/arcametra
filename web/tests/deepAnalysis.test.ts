import assert from 'node:assert/strict';
import test from 'node:test';
import type { AnalyzeSuccessResponse } from '../src/lib/api.ts';
import { toDeepAnalysisOverview } from '../src/lib/deepAnalysis.ts';

function response(overrides: Record<string, unknown> = {}): AnalyzeSuccessResponse {
  return {
    analysis: {
      id: 'analysis-1',
      symbol: 'XAUUSD',
      timeframe: '15m',
      result_json: {
        symbol: 'XAUUSD',
        timeframe: '15m',
        trend: 'bullish',
        levels: [],
        zones: [],
        liquidity: [],
        structure: [],
        setups: [{
          direction: 'long',
          entry: 2650,
          stop: 2640,
          targets: [2670, 2690],
          rr: 2,
          confidence: 82,
        }],
      },
      explanation: 'Bullish structure with a valid setup.',
      created_at: '2026-12-17T02:00:00.000Z',
    },
    plan: 'free',
    quota: {} as AnalyzeSuccessResponse['quota'],
    disclaimer: 'Not financial advice.',
    ...overrides,
  } as AnalyzeSuccessResponse;
}

test('deep analysis maps EngineOutput setup into the overview card model', () => {
  const overview = toDeepAnalysisOverview(response());
  assert.ok(overview);
  assert.equal(overview.market, 'XAUUSD');
  assert.equal(overview.direction, 'buy');
  assert.equal(overview.entry, 2650);
  assert.equal(overview.stop, 2640);
  assert.deepEqual(overview.targets, [2670, 2690]);
  assert.equal(overview.rr, 2);
  assert.equal(overview.confidence, 'high');
  assert.equal(overview.bias, 'bullish');
  assert.equal(overview.explanation, 'Bullish structure with a valid setup.');
});

test('deep analysis safely handles no setups and always supplies a targets array', () => {
  const payload = response();
  payload.analysis.result_json!.setups = [];
  const overview = toDeepAnalysisOverview(payload);
  assert.ok(overview);
  assert.equal(overview.direction, null);
  assert.deepEqual(overview.targets, []);
});

test('deep analysis filters malformed target values', () => {
  const payload = response();
  payload.analysis.result_json!.setups![0].targets = [2670, Number.NaN, 2690] as number[];
  const overview = toDeepAnalysisOverview(payload);
  assert.deepEqual(overview?.targets, [2670, 2690]);
});

test('deep analysis returns null when the saved engine result is missing', () => {
  const payload = response();
  payload.analysis.result_json = undefined;
  assert.equal(toDeepAnalysisOverview(payload), null);
});
