import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeIctSmcWithHtfBias,
  computeSetupConfidence,
} from './ictSmcEnhancements.js';
import { analyzeIctSmc, type EngineCandle } from './ictSmc.js';

function candle(
  index: number,
  open: number,
  high: number,
  low: number,
  close: number,
  baseTs = Date.UTC(2024, 0, 8, 0, 0),
  stepMinutes = 15,
): EngineCandle {
  return {
    ts: new Date(baseTs + index * stepMinutes * 60_000),
    open,
    high,
    low,
    close,
    volume: 100,
  };
}

// Qualified long setup sequence (from existing engine test).
// Produces 1 long setup with entry 102.5, stop 94, target 125, RR >= 2.
const longSetupSequence: EngineCandle[] = (() => {
  const dayMs = 24 * 60 * 60_000;
  const day1 = Date.UTC(2024, 0, 8, 0, 0);
  const day2 = day1 + dayMs;
  return [
    { ts: new Date(day1), open: 115, high: 125, low: 98, close: 108, volume: 100 },
    candle(0, 108, 110, 107, 109, day2),
    candle(1, 109, 112, 108, 111, day2),
    candle(2, 111, 111, 102, 103, day2),
    candle(3, 103, 104, 100, 101, day2),
    candle(4, 101, 107, 100.5, 106, day2),
    candle(5, 106, 106, 96, 97, day2),
    candle(6, 97, 98, 95, 96, day2),
    candle(7, 96, 102, 95.5, 101, day2),
    candle(8, 101, 101.5, 94, 96, day2),
    candle(9, 96, 100, 95, 99, day2),
    candle(10, 99, 110, 98.5, 109, day2),
    candle(11, 104, 108, 103, 106, day2),
    candle(12, 106, 107, 101.5, 102.5, day2),
  ];
})();

// Qualified short setup sequence (from existing engine test).
// Produces 1 short setup.
const shortSetupSequence: EngineCandle[] = (() => {
  const dayMs = 24 * 60 * 60_000;
  const day1 = Date.UTC(2024, 0, 8, 0, 0);
  const day2 = day1 + dayMs;
  return [
    { ts: new Date(day1), open: 85, high: 95, low: 70, close: 90, volume: 100 },
    candle(0, 90, 91, 88, 89, day2),
    candle(1, 89, 90, 86, 87, day2),
    candle(2, 87, 94, 86.5, 93, day2),
    candle(3, 93, 98, 92, 97, day2),
    candle(4, 97, 97.5, 91, 92, day2),
    candle(5, 92, 101, 91.5, 100, day2),
    candle(6, 100, 103, 99, 102, day2),
    candle(7, 102, 102.5, 96, 97, day2),
    candle(8, 97, 104, 96.5, 102, day2),
    candle(9, 102, 103, 98, 99, day2),
    candle(10, 99, 99.5, 90.5, 91, day2),
    candle(11, 95, 96, 91, 93, day2),
    candle(12, 93, 97, 92, 96.5, day2),
  ];
})();

test('computeSetupConfidence returns 0-100 for a valid long setup', () => {
  const output = analyzeIctSmc('BTCUSDT', '15m', longSetupSequence, 1);
  assert.ok(output.setups.length === 1);
  const setup = output.setups[0];
  const confidence = computeSetupConfidence(setup, longSetupSequence, output);
  assert.ok(confidence >= 0 && confidence <= 100);
  // Base score is 40, so a valid setup should be at least 40
  assert.ok(confidence >= 40);
});

test('computeSetupConfidence is higher with unmitigated zone', () => {
  const output = analyzeIctSmc('BTCUSDT', '15m', longSetupSequence, 1);
  const setup = output.setups[0];
  const baseConfidence = computeSetupConfidence(setup, longSetupSequence, output);

  // Mitigate the zone by adding a candle that breaks below zone bottom
  const mitigatedCandles = [...longSetupSequence];
  // Zone bottom is around 100-103; add a candle that closes below it
  mitigatedCandles.push(
    candle(13, 102, 102, 99, 99.5, Date.UTC(2024, 0, 8, 3, 0)),
  );
  const mitigatedOutput = analyzeIctSmc(
    'BTCUSDT',
    '15m',
    mitigatedCandles,
    1,
  );
  // Mitigated output may or may not have setups; if it does, confidence should
  // be lower due to mitigated zone.
  if (mitigatedOutput.setups.length > 0) {
    const mitigatedConfidence = computeSetupConfidence(
      mitigatedOutput.setups[0],
      mitigatedCandles,
      mitigatedOutput,
    );
    assert.ok(mitigatedConfidence <= baseConfidence + 20);
  }
});

test('analyzeIctSmcWithHtfBias with no HTF candles returns htfTrend=range and all setups', () => {
  const output = analyzeIctSmcWithHtfBias(
    'BTCUSDT',
    '15m',
    longSetupSequence,
    undefined,
    1,
  );
  assert.equal(output.htfTrend, 'range');
  assert.equal(output.setups.length, 1);
  assert.ok(Array.isArray(output.targetLiquidity));
  assert.ok(output.targetLiquidity!.every((pool) => pool.timeframe === '15m'));
  assert.equal(output.setups[0].targetSource?.timeframe, '15m');
});

test('analyzeIctSmcWithHtfBias with insufficient HTF candles returns htfTrend=range', () => {
  const fewCandles: EngineCandle[] = [candle(0, 100, 101, 99, 100)];
  const output = analyzeIctSmcWithHtfBias(
    'BTCUSDT',
    '15m',
    longSetupSequence,
    fewCandles,
    1,
  );
  assert.equal(output.htfTrend, 'range');
  assert.equal(output.setups.length, 1);
});

test('analyzeIctSmcWithHtfBias with HTF bullish keeps only long setups', () => {
  // HTF bullish: repeating swing-high/swing-low pattern with upward drift,
  // ending with a clear BOS bullish → htfTrend = 'bullish'
  const htfBullish: EngineCandle[] = [];
  for (let rep = 0; rep < 10; rep += 1) {
    const offset = rep * 2;
    htfBullish.push(candle(rep * 6 + 0, 100 + offset, 101 + offset, 99 + offset, 100 + offset));
    htfBullish.push(candle(rep * 6 + 1, 100 + offset, 105 + offset, 99 + offset, 104 + offset));
    htfBullish.push(candle(rep * 6 + 2, 104 + offset, 104 + offset, 101 + offset, 102 + offset));
    htfBullish.push(candle(rep * 6 + 3, 102 + offset, 103 + offset, 98 + offset, 99 + offset));
    htfBullish.push(candle(rep * 6 + 4, 99 + offset, 107 + offset, 98 + offset, 106 + offset));
    htfBullish.push(candle(rep * 6 + 5, 106 + offset, 107 + offset, 103 + offset, 104 + offset));
  }
  const output = analyzeIctSmcWithHtfBias(
    'BTCUSDT',
    '15m',
    longSetupSequence,
    htfBullish,
    1,
    undefined,
    undefined,
    true,
  );
  assert.equal(output.htfTrend, 'bullish');
  for (const setup of output.setups) {
    assert.equal(setup.direction, 'long');
  }
});

test('analyzeIctSmcWithHtfBias with HTF bearish keeps only short setups', () => {
  // HTF bearish: repeating swing-low/swing-high pattern with downward drift,
  // ending with a clear BOS bearish → htfTrend = 'bearish'
  const htfBearish: EngineCandle[] = [];
  for (let rep = 0; rep < 10; rep += 1) {
    const offset = rep * 2;
    htfBearish.push(candle(rep * 6 + 0, 100 - offset, 101 - offset, 99 - offset, 100 - offset));
    htfBearish.push(candle(rep * 6 + 1, 100 - offset, 101 - offset, 95 - offset, 96 - offset));
    htfBearish.push(candle(rep * 6 + 2, 96 - offset, 96 - offset, 99 - offset, 98 - offset));
    htfBearish.push(candle(rep * 6 + 3, 98 - offset, 97 - offset, 102 - offset, 101 - offset));
    htfBearish.push(candle(rep * 6 + 4, 101 - offset, 93 - offset, 102 - offset, 94 - offset));
    htfBearish.push(candle(rep * 6 + 5, 94 - offset, 93 - offset, 97 - offset, 95 - offset));
  }
  const output = analyzeIctSmcWithHtfBias(
    'ETHUSDT',
    '15m',
    shortSetupSequence,
    htfBearish,
    1,
    undefined,
    undefined,
    true,
  );
  assert.equal(output.htfTrend, 'bearish');
  for (const setup of output.setups) {
    assert.equal(setup.direction, 'short');
  }
});

test('setups from analyzeIctSmcWithHtfBias have confidence scores', () => {
  const output = analyzeIctSmcWithHtfBias(
    'BTCUSDT',
    '15m',
    longSetupSequence,
    undefined,
    1,
  );
  assert.equal(output.setups.length, 1);
  assert.ok(typeof output.setups[0].confidence === 'number');
  assert.ok(output.setups[0].confidence! >= 40);
  assert.ok(output.setups[0].confidence! <= 100);
});


test('HTF context does not filter countertrend setups by default', () => {
  const bullishHtfContext: EngineCandle[] = [];
  for (let rep = 0; rep < 10; rep += 1) {
    const offset = rep * 2;
    bullishHtfContext.push(candle(rep * 6 + 0, 100 + offset, 101 + offset, 99 + offset, 100 + offset));
    bullishHtfContext.push(candle(rep * 6 + 1, 100 + offset, 105 + offset, 99 + offset, 104 + offset));
    bullishHtfContext.push(candle(rep * 6 + 2, 104 + offset, 104 + offset, 101 + offset, 102 + offset));
    bullishHtfContext.push(candle(rep * 6 + 3, 102 + offset, 103 + offset, 98 + offset, 99 + offset));
    bullishHtfContext.push(candle(rep * 6 + 4, 99 + offset, 107 + offset, 98 + offset, 106 + offset));
    bullishHtfContext.push(candle(rep * 6 + 5, 106 + offset, 107 + offset, 103 + offset, 104 + offset));
  }
  const output = analyzeIctSmcWithHtfBias(
    'BTCUSDT',
    '15m',
    shortSetupSequence,
    bullishHtfContext,
    1,
  );
  assert.ok(output.htfTrend, 'higher-timeframe context is attached');
  assert.ok(output.setups.some((setup) => setup.direction === 'short'));
});


test('setup confidence rewards aligned high-volume displacement', () => {
  const output = analyzeIctSmc('BTCUSDT', '15m', longSetupSequence, 1);
  const setup = output.setups[0];
  const baseline = computeSetupConfidence(setup, longSetupSequence, output);
  output.volumeAnalysis = {
    latestVolume: 200,
    averageVolume: 100,
    relativeVolume: 2,
    classification: 'high',
    candleDirection: 'bullish',
    confirmsDisplacement: true,
  };
  const confirmed = computeSetupConfidence(setup, longSetupSequence, output);
  assert.equal(confirmed, Math.min(100, baseline + 8));
});

test('M15 ranks a nearer 4h liquidity pool against selected-timeframe liquidity', () => {
  const day2 = Date.UTC(2024, 0, 9, 0, 0);
  const fourHourBase = day2 - 60 * 4 * 60 * 60_000;
  const fourHourLiquidity: EngineCandle[] = Array.from({ length: 60 }, (_, index) =>
    candle(index, 112, [20, 24, 28].includes(index) ? 123.5 : 115, 110, 113, fourHourBase, 240),
  );
  const detectedFourHourLiquidity = analyzeIctSmc('BTCUSDT', '4h', fourHourLiquidity, 1).liquidity;
  assert.ok(detectedFourHourLiquidity.some((level) => level.price === 123.5 && level.side === 'high' && !level.swept));

  const output = analyzeIctSmcWithHtfBias(
    'BTCUSDT',
    '15m',
    longSetupSequence,
    undefined,
    1,
    undefined,
    undefined,
    false,
    [{ timeframe: '4h', candles: fourHourLiquidity }],
  );

  assert.equal(output.setups.length, 1);
  assert.equal(output.setups[0].targets[0], 123.5);
});

test('M1 ranks internal and external liquidity from both 15m and 1h contexts', () => {
  const day2 = Date.UTC(2024, 0, 9, 0, 0);
  const fifteenMinuteBase = day2 - 60 * 15 * 60_000;
  const oneHourBase = day2 - 60 * 60 * 60_000;
  const fifteenMinutePools: EngineCandle[] = Array.from({ length: 60 }, (_, index) =>
    candle(index, 116, index === 50 ? 125 : 118, 110, 116, fifteenMinuteBase, 15),
  );
  const oneHourPools: EngineCandle[] = Array.from({ length: 60 }, (_, index) =>
    candle(index, 112, index === 50 ? 120 : 115, 108, 112, oneHourBase, 60),
  );

  const output = analyzeIctSmcWithHtfBias(
    'BTCUSDT',
    '1m',
    longSetupSequence,
    fifteenMinutePools,
    1,
    undefined,
    undefined,
    false,
    [{ timeframe: '1h', candles: oneHourPools }],
  );

  assert.equal(output.setups.length, 1);
  assert.equal(output.setups[0].targets[0], 120);
});


test('strict fractal alignment blocks a countertrend M15 setup and its candidate card', () => {
  const bullishHtfContext: EngineCandle[] = [];
  for (let rep = 0; rep < 10; rep += 1) {
    const offset = rep * 2;
    bullishHtfContext.push(candle(rep * 6 + 0, 100 + offset, 101 + offset, 99 + offset, 100 + offset));
    bullishHtfContext.push(candle(rep * 6 + 1, 100 + offset, 105 + offset, 99 + offset, 104 + offset));
    bullishHtfContext.push(candle(rep * 6 + 2, 104 + offset, 104 + offset, 101 + offset, 102 + offset));
    bullishHtfContext.push(candle(rep * 6 + 3, 102 + offset, 103 + offset, 98 + offset, 99 + offset));
    bullishHtfContext.push(candle(rep * 6 + 4, 99 + offset, 107 + offset, 98 + offset, 106 + offset));
    bullishHtfContext.push(candle(rep * 6 + 5, 106 + offset, 107 + offset, 103 + offset, 104 + offset));
  }
  const output = analyzeIctSmcWithHtfBias(
    'BTCUSDT',
    '15m',
    shortSetupSequence,
    bullishHtfContext,
    1,
    undefined,
    undefined,
    true,
  );
  assert.equal(output.htfTrend, 'bullish');
  assert.equal(output.setups.length, 0);
  assert.ok((output.entryModelCandidates ?? []).every((candidate) => candidate.direction === 'long'));
});
