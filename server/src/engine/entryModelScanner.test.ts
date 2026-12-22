import assert from 'node:assert/strict';
import test from 'node:test';
import { scanEntryModels } from './entryModelScanner.js';
import type { EngineCandle, EngineOutput } from './ictSmc.js';

const candle = (minute: number, open: number, high: number, low: number, close: number): EngineCandle => ({
  ts: new Date(Date.UTC(2026, 0, 1, 0, minute)),
  open, high, low, close, volume: 10,
});

const emptyOutput: EngineOutput = {
  symbol: 'BTCUSDT',
  timeframe: '5m',
  trend: 'range',
  levels: [],
  zones: [],
  liquidity: [],
  structure: [],
  setups: [],
  news: { state: 'none', eventTitle: null, eventTimeUtc: null, minutesUntil: null, blocked: false },
};

test('independent scanner detects a Turtle Soup failed breakout as developing, not confirmed', () => {
  const candles = [
    candle(0, 8, 10, 7, 9),
    candle(1, 9, 9.5, 7.5, 8),
    candle(2, 8, 11, 7.8, 9), // runs above prior range high 10 and closes back below
  ];
  const candidates = scanEntryModels(candles, emptyOutput);
  const turtleSoup = candidates.find((candidate) => candidate.model === 'turtle_soup');
  assert.ok(turtleSoup);
  assert.equal(turtleSoup.direction, 'short');
  assert.equal(turtleSoup.status, 'developing');
  assert.ok(turtleSoup.reasons.some((reason) => reason.includes('Waiting for bearish MSS')));
});


test('invalidation is strictly beyond the full entry zone', () => {
  const candles = [
    candle(0, 10.2, 10.4, 9.8, 10.0),
    candle(1, 10.0, 10.2, 9.4, 9.6),
    candle(2, 9.5, 10.4, 9.3, 10.3),
  ];
  const output: EngineOutput = {
    ...emptyOutput,
    liquidity: [{ price: 9.5, swept: true }],
  };
  const engulf = scanEntryModels(candles, output)
    .find((candidate) => candidate.model === 'sweep_rejection_engulf' && candidate.direction === 'long');
  assert.ok(engulf?.entryZone);
  assert.notEqual(engulf.invalidation, engulf.entryZone.bottom);
  assert.ok(engulf.invalidation! < engulf.entryZone.bottom);
});

test('scanner is stable on insufficient candle history', () => {
  assert.deepEqual(scanEntryModels([], emptyOutput), []);
  assert.deepEqual(scanEntryModels([candle(0, 1, 2, 0, 1)], emptyOutput), []);
});

test('candidate ranking is descending and contains only the supplied timeframe context', () => {
  const candles = [
    candle(0, 8, 10, 7, 9),
    candle(1, 9, 9.5, 7.5, 8),
    candle(2, 8, 11, 7.8, 9),
  ];
  const candidates = scanEntryModels(candles, { ...emptyOutput, timeframe: '1m' });
  assert.deepEqual(candidates.map((candidate) => candidate.score), [...candidates.map((candidate) => candidate.score)].sort((a, b) => b - a));
});

test('sweep-MSS-FVG requires a recent directional CHoCH and an unmitigated FVG', () => {
  const candles = [
    candle(0, 10, 10.5, 9.7, 10.1),
    candle(1, 10.1, 10.4, 9.8, 10.0),
    candle(2, 9.9, 10.6, 9.3, 10.3),
  ];
  const output: EngineOutput = {
    ...emptyOutput,
    liquidity: [{ price: 9.5, swept: true }],
    structure: [{ type: 'CHoCH', direction: 'long', price: 9.8, ts: candles[2].ts.toISOString() }],
    zones: [{ type: 'fvg', direction: 'long', top: 10.1, bottom: 9.9, mitigated: false, startTs: candles[0].ts.toISOString() }],
  };
  const candidates = scanEntryModels(candles, output);
  const model = candidates.find((candidate) => candidate.model === 'sweep_mss_fvg');
  assert.ok(model);
  assert.equal(model.direction, 'long');
  assert.equal(model.status, 'confirmed');
});

test('stale sweeps and directionless CHoCH do not confirm the sweep-MSS-FVG model', () => {
  const candles = [
    candle(0, 10, 10.5, 9.7, 10.1),
    candle(1, 10.1, 10.4, 9.8, 10.0),
    candle(2, 9.9, 10.6, 9.3, 10.3),
  ];
  const output: EngineOutput = {
    ...emptyOutput,
    liquidity: [{ price: 8.5, swept: true }],
    structure: [{ type: 'CHoCH', price: 9.8, ts: candles[2].ts.toISOString() }],
    zones: [{ type: 'fvg', direction: 'long', top: 10.1, bottom: 9.9, mitigated: false, startTs: candles[0].ts.toISOString() }],
  };
  const candidates = scanEntryModels(candles, output);
  assert.equal(candidates.some((candidate) => candidate.model === 'sweep_mss_fvg' && candidate.status === 'confirmed'), false);
});


test('unmitigated FVG and OB zones surface as developing candidates before a retest', () => {
  const candles = [
    candle(0, 10.3, 10.5, 10.2, 10.4),
    candle(1, 10.4, 10.6, 10.3, 10.5),
    candle(2, 10.5, 10.7, 10.4, 10.6),
  ];
  const output: EngineOutput = {
    ...emptyOutput,
    zones: [
      { type: 'fvg', direction: 'long', top: 10.0, bottom: 9.8, mitigated: false, startTs: candles[0].ts.toISOString() },
      { type: 'ob', direction: 'long', top: 9.9, bottom: 9.7, mitigated: false, startTs: candles[0].ts.toISOString() },
    ],
  };
  const candidates = scanEntryModels(candles, output);
  assert.equal(candidates.find(c => c.model === 'fvg_mitigation')?.status, 'developing');
  assert.equal(candidates.find(c => c.model === 'ob_retest')?.status, 'developing');
});

test('a recent sweep without MSS is surfaced as developing, never confirmed', () => {
  const candles = [
    candle(0, 10, 10.5, 9.8, 10.1),
    candle(1, 10.1, 10.3, 9.7, 9.9),
    candle(2, 9.9, 10.0, 9.4, 9.8),
  ];
  const output: EngineOutput = {
    ...emptyOutput,
    liquidity: [{ price: 9.5, swept: true }],
  };
  const candidate = scanEntryModels(candles, output).find(c => c.model === 'sweep_mss_fvg');
  assert.ok(candidate);
  assert.equal(candidate.status, 'developing');
  assert.deepEqual(candidate.entryZone, { top: 9.9, bottom: 9.8 });
  assert.ok(candidate.invalidation! < 9.395, 'invalidation includes a volatility-aware buffer beyond the POI');
  assert.match(candidate.reasons.join(' '), /same-direction MSS/);
  assert.match(candidate.reasons.join(' '), /sweep candle body/);
});


test('an FVG retest without a recent sweep and same-direction MSS stays developing', () => {
  const candles = [
    candle(0, 10.3, 10.5, 10.2, 10.4),
    candle(1, 10.4, 10.6, 10.3, 10.5),
    candle(2, 10.0, 10.2, 9.8, 10.1),
  ];
  const output: EngineOutput = {
    ...emptyOutput,
    zones: [{ type: 'fvg', direction: 'long', top: 10.15, bottom: 9.95, mitigated: false, startTs: candles[0].ts.toISOString() }],
  };
  const candidate = scanEntryModels(candles, output).find((item) => item.model === 'fvg_mitigation');
  assert.ok(candidate);
  assert.equal(candidate.status, 'developing');
  assert.match(candidate.reasons.join(' '), /no recent same-direction liquidity sweep/);
});

test('XAUUSD M1 entry-model candidates cannot advertise sub-floor profit targets', () => {
  const candles = [
    candle(0, 10.0, 10.3, 9.8, 10.1),
    candle(1, 10.1, 10.2, 9.7, 9.9),
    candle(2, 9.9, 10.0, 9.4, 9.8),
  ];
  const output: EngineOutput = {
    ...emptyOutput,
    symbol: 'XAUUSD',
    timeframe: '1m',
    liquidity: [{ price: 9.5, swept: true }],
    levels: [{ type: 'swing_high', price: 10.6 }],
  };
  const candidate = scanEntryModels(candles, output).find((item) => item.model === 'sweep_mss_fvg');
  assert.ok(candidate);
  assert.equal(candidate.target, null);
  assert.match(candidate.reasons.join(' '), /minimum-distance and 2R requirements/);
});


test('model targets use the nearest unswept annotated HTF liquidity pool and expose its provenance', () => {
  const candles = [
    candle(0, 8, 10, 7, 9),
    candle(1, 9, 9.5, 7.5, 8),
    candle(2, 8, 11, 7.8, 9.5),
  ];
  const output: EngineOutput = {
    ...emptyOutput,
    targetLiquidity: [
      { price: 9.8, swept: false, side: 'low', timeframe: '1h', classification: 'internal', source: 'swing' },
      { price: 9.3, swept: false, side: 'high', timeframe: '4h', classification: 'internal', source: 'swing' },
      { price: 9.2, swept: false, side: 'low', timeframe: '4h', classification: 'external', source: 'pdl' },
    ],
  };
  const candidate = scanEntryModels(candles, output)
    .find((item) => item.model === 'turtle_soup' && item.direction === 'short');
  assert.ok(candidate);
  // The nearest 1h pool is less than 2R, and the 4h high-side pool is not a
  // valid target for a short. The farther opposing 4h low-side pool is selected.
  assert.equal(candidate.target, 9.2);
  assert.deepEqual(candidate.targetSource, {
    timeframe: '4h',
    classification: 'external',
    source: 'pdl',
  });
});
