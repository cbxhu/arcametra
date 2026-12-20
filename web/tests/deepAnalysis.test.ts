import assert from 'node:assert/strict';
import test from 'node:test';
import { toDeepAnalysisOverview } from '../src/lib/deepAnalysis.ts';
import type { AnalyzeSuccessResponse } from '../src/lib/api.ts';

function response(overrides: Partial<AnalyzeSuccessResponse> = {}): AnalyzeSuccessResponse {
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
          entry: 2000,
          stop: 1990,
          targets: [2020, 2040],
          rr: 2,
          confidence: 82,
          postNews: false,
        }],
      },
      explanation: 'Bullish structure confirmed.',
      created_at: '2026-12-17T00:00:00.000Z',
    },
    plan: 'free',
    quota: { period: '2026-12-17', periodType: 'day', limit: 3, used: 2, remaining: 1, unlimited: false },
    disclaimer: 'Not financial advice.',
    ...overrides,
  } as AnalyzeSuccessResponse;
}

test('maps engine setup into the TradeIdeaCard view model', () => {
  const result = toDeepAnalysisOverview(response(), 'BTCUSD');
  assert.equal(result.market, 'XAUUSD');
  assert.equal(result.direction, 'buy');
  assert.equal(result.entry, 2000);
  assert.equal(result.stop, 1990);
  assert.deepEqual(result.targets, [2020, 2040]);
  assert.equal(result.rr, 2);
  assert.equal(result.confidence, 'high');
  assert.equal(result.bias, 'bullish');
  assert.equal(result.explanation, 'Bullish structure confirmed.');
  assert.equal(result.dataStatus, 'ok');
});

test('returns a safe no-setup view model when engine setups are empty', () => {
  const input = response();
  input.analysis.result_json!.setups = [];
  const result = toDeepAnalysisOverview(input, 'XAUUSD');
  assert.equal(result.direction, null);
  assert.equal(result.entry, null);
  assert.equal(result.stop, null);
  assert.deepEqual(result.targets, []);
  assert.equal(result.rr, null);
  assert.equal(typeof result.explanation, 'string');
});

test('falls back to top-down multi-timeframe setup when timeframe setups are empty', () => {
  const input = response();
  input.analysis.result_json!.setups = [];
  input.multiTf = {
    timeframes: {},
    markers: {},
    meta: { lastCandleTime: {}, cpuTimeMs: 1, lookbackUsed: 500 },
    liquidity: {
      pools: [],
      contexts: {},
      setupFlow: {
        symbol: 'XAUUSD',
        timeframe: '15m',
        direction: 'short',
        entry: 2000,
        stop: 2010,
        target: 1980,
        rr: 2,
        confidence: 70,
        htfAlignment: { '1d': true, '4h': true, '1h': true },
        sweptPool: null,
        entryPOI: null,
      },
    },
  };
  const result = toDeepAnalysisOverview(input, 'XAUUSD');
  assert.equal(result.direction, 'sell');
  assert.deepEqual(result.targets, [1980]);
  assert.equal(result.confidence, 'medium');
});

test('does not reuse the 15m top-down setup flow for a selected 1m analysis', () => {
  const input = response();
  input.analysis.timeframe = '1m';
  input.analysis.result_json!.timeframe = '1m';
  input.analysis.result_json!.setups = [];
  input.multiTf = {
    timeframes: {},
    markers: {},
    meta: { lastCandleTime: {}, cpuTimeMs: 1, lookbackUsed: 500 },
    liquidity: {
      pools: [],
      contexts: {},
      setupFlow: {
        symbol: 'XAUUSD',
        timeframe: '15m',
        direction: 'short',
        entry: 2000,
        stop: 2010,
        target: 1980,
        rr: 2,
        confidence: 70,
        htfAlignment: { '1d': true, '4h': true, '1h': true },
        sweptPool: null,
        entryPOI: null,
      },
    },
  };
  const result = toDeepAnalysisOverview(input, 'XAUUSD');
  assert.equal(result.direction, null);
  assert.equal(result.entry, null);
  assert.deepEqual(result.targets, []);
});

test('rejects malformed engine payloads with a recoverable error', () => {
  const input = response();
  input.analysis.result_json = undefined;
  assert.throws(() => toDeepAnalysisOverview(input, 'XAUUSD'), /incomplete engine result/);
});
