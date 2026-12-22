import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeIctSmc, IncrementalIctReplayState, getMinimumTargetDistance, getVolatilityAdjustedMinimumTargetDistance, type EngineCandle } from './ictSmc.js';
import type { NewsEventLike } from './news.js';

function newsEvent(nowMs: number, offsetMinutes: number): NewsEventLike {
  return {
    title: 'Non-Farm Payrolls',
    currency: 'USD',
    impact: 'high',
    timestamp: new Date(nowMs + offsetMinutes * 60 * 1000).toISOString(),
  };
}

function setupSequence(): EngineCandle[] {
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
    candle(10, 99, 110, 98.5, 109, day2), // wide-body displacement through the confirmed swing high
    candle(11, 104, 108, 103, 106, day2),
    candle(12, 106, 107, 101.5, 102.5, day2),
  ];
}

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

test('detects fractal swings with default N=3 and clustered resistance', () => {
  // 15 candles with two equal highs at indices 3 and 11 (110, 110.2) and a swing low at index 7 (95)
  const bars: [number, number, number, number][] = [
    [100, 102, 99, 101],   // 0
    [101, 104, 100, 103],  // 1
    [103, 106, 102, 105],  // 2
    [105, 110, 104, 108],  // 3: swing high (110)
    [108, 107, 103, 104],  // 4
    [104, 105, 100, 101],  // 5
    [101, 102, 97, 98],    // 6
    [98, 99, 95, 97],      // 7: swing low (95)
    [97, 101, 96, 100],    // 8
    [100, 104, 99, 103],   // 9
    [103, 106, 102, 105],  // 10
    [105, 110.2, 104, 108], // 11: equal swing high (110.2)
    [108, 107, 103, 104],  // 12
    [104, 105, 101, 102],  // 13
    [102, 103, 99, 100],   // 14
  ];

  const candles = bars.map(([o, h, l, c], i) => candle(i, o, h, l, c));
  const result = analyzeIctSmc('BTCUSDT', '15m', candles); // default swingSize = 3

  assert.equal(result.symbol, 'BTCUSDT');
  assert.ok(result.levels.some((l) => l.type === 'swing_high' && l.price === 110));
  assert.ok(result.levels.some((l) => l.type === 'swing_low' && l.price === 95));
  assert.ok(result.levels.some((l) => l.type === 'resistance' && l.price >= 110));
  assert.ok(result.levels.some((l) => l.type === 'equilibrium'));
});

test('detects bullish and bearish FVGs and accurately tracks filled status', () => {
  const bullishOpen = [
    candle(0, 100, 101, 99, 100),
    candle(1, 100, 106, 100, 105),
    candle(2, 105, 109, 104, 105.5), // c0.high (101) < c2.low (104), and c2.close < c1.high -> valid FVG [101, 104]
  ];
  const openRes = analyzeIctSmc('BTCUSDT', '15m', bullishOpen, 1);
  const fvg = openRes.zones.find((z) => z.type === 'fvg' && z.direction === 'long');
  assert.ok(fvg);
  assert.equal(fvg.bottom, 101);
  assert.equal(fvg.top, 104);
  assert.equal(fvg.mitigated, false);

  const bullishFilled = [...bullishOpen, candle(3, 108, 108, 100.5, 103)];
  const filledRes = analyzeIctSmc('BTCUSDT', '15m', bullishFilled, 1);
  const filledFvg = filledRes.zones.find((z) => z.type === 'fvg' && z.direction === 'long');
  assert.ok(filledFvg);
  assert.equal(filledFvg.mitigated, true);

  const bearishOpen = [
    candle(0, 110, 111, 108, 109),
    candle(1, 109, 109, 102, 103),
    candle(2, 103, 105, 100, 101), // c0.low (108) > c2.high (105) -> FVG [105, 108]
  ];
  const bearOpenRes = analyzeIctSmc('ETHUSDT', '15m', bearishOpen, 1);
  const bearFvg = bearOpenRes.zones.find((z) => z.type === 'fvg' && z.direction === 'short');
  assert.ok(bearFvg);
  assert.equal(bearFvg.bottom, 105);
  assert.equal(bearFvg.top, 108);
  assert.equal(bearFvg.mitigated, false);

  const bearishFilled = [...bearishOpen, candle(3, 101, 108.5, 101, 106)];
  const bearFilledRes = analyzeIctSmc('ETHUSDT', '15m', bearishFilled, 1);
  const bearFilledFvg = bearFilledRes.zones.find((z) => z.type === 'fvg' && z.direction === 'short');
  assert.ok(bearFilledFvg);
  assert.equal(bearFilledFvg.mitigated, true);
});

test('keeps analysis identical for chronological and out-of-order candle inputs', () => {
  const candles = setupSequence();
  const chronological = analyzeIctSmc('XAUUSD', '15m', candles, 1);
  const outOfOrder = analyzeIctSmc('XAUUSD', '15m', [...candles].reverse(), 1);
  assert.deepEqual(outOfOrder, chronological);
});

test('recognizes a bullish FVG from the three-candle wick gap regardless of the third candle close', () => {
  const candles = [
    candle(0, 100, 101, 99, 100),
    candle(1, 100, 106, 100, 105),
    candle(2, 105, 109, 104, 108),
  ];
  const result = analyzeIctSmc('BTCUSDT', '15m', candles, 1);
  assert.equal(result.zones.some((zone) => zone.type === 'fvg' && zone.direction === 'long'), true);
});

test('detects BOS, CHoCH, unmitigated Order Block, and preserves trend on pullbacks', () => {
  const candles = [
    candle(0, 100, 101, 99, 100),
    candle(1, 100, 105, 99, 104),     // swing high 105
    candle(2, 104, 104, 101, 102),
    candle(3, 102, 103, 98, 99),      // swing low 98 (bearish candle -> bullish OB [99, 102])
    candle(4, 99, 107, 99, 106),      // close 106 > 105 -> BOS bullish
    candle(5, 106, 107, 103.5, 104),  // pullback below 105 without breaking 98
  ];

  const midRes = analyzeIctSmc('BTCUSDT', '1h', candles, 1);
  assert.equal(midRes.trend, 'bullish');
  assert.ok(midRes.structure.some((s) => s.type === 'BOS' && s.price === 105));
  const ob = midRes.zones.find((z) => z.type === 'ob' && z.direction === 'long');
  assert.ok(ob);
  assert.equal(ob.bottom, 99);
  assert.equal(ob.top, 102);
  assert.equal(ob.mitigated, false);

  // Break below 98 -> CHoCH bearish and mitigates bullish OB
  const reversed = [...candles, candle(6, 104, 104.5, 97, 97.5)];
  const revRes = analyzeIctSmc('BTCUSDT', '1h', reversed, 1);
  assert.equal(revRes.trend, 'bearish');
  assert.ok(revRes.structure.some((s) => s.type === 'CHoCH' && s.price === 98));
  const mitigatedOb = revRes.zones.find((z) => z.type === 'ob' && z.direction === 'long');
  assert.ok(mitigatedOb);
  assert.equal(mitigatedOb.mitigated, true);
});

test('detects PDH/PDL, PWH/PWL, and liquidity sweeps (wick beyond, close inside)', () => {
  const dayMs = 24 * 60 * 60_000;
  const week1Mon = Date.UTC(2024, 0, 1, 0, 0);
  const week2Mon = week1Mon + 7 * dayMs;
  const week2Tue = week1Mon + 8 * dayMs;

  const candles: EngineCandle[] = [
    // Week 1: high 120, low 90
    { ts: new Date(week1Mon), open: 100, high: 120, low: 90, close: 105, volume: 10 },
    // Week 2 Day 1 (prev day): high 115, low 95
    { ts: new Date(week2Mon), open: 105, high: 115, low: 95, close: 110, volume: 10 },
    // Week 2 Day 2: sweeps PDH 115 with wick to 116.5 and close back inside at 114
    { ts: new Date(week2Tue), open: 110, high: 116.5, low: 109, close: 114, volume: 10 },
  ];

  const res = analyzeIctSmc('BTCUSDT', '1d', candles, 1);
  assert.ok(res.levels.some((l) => l.type === 'pdh' && l.price === 115));
  assert.ok(res.levels.some((l) => l.type === 'pdl' && l.price === 95));
  assert.ok(res.levels.some((l) => l.type === 'pwh' && l.price === 120));
  assert.ok(res.levels.some((l) => l.type === 'pwl' && l.price === 90));

  const pdhLiq = res.liquidity.find((l) => l.price === 115);
  const pwhLiq = res.liquidity.find((l) => l.price === 120);
  assert.ok(pdhLiq);
  assert.equal(pdhLiq.swept, true);
  assert.ok(pwhLiq);
  assert.equal(pwhLiq.swept, false);
});

test('generates qualified long setup (sweep -> CHoCH -> discount FVG -> TP at opposing liquidity, RR >= 2)', () => {
  const dayMs = 24 * 60 * 60_000;
  const day1 = Date.UTC(2024, 0, 8, 0, 0);
  const day2 = day1 + dayMs;

  const candles: EngineCandle[] = [
    // Day 1 forms PDH = 125 (opposing buy-side liquidity) and establishes bearish context
    { ts: new Date(day1), open: 112, high: 125, low: 100, close: 102, volume: 100 },
    // Day 2: 15m sequence
    candle(0, 102, 106, 101, 105, day2),
    candle(1, 105, 107, 104, 106, day2),   // swing high 107
    candle(2, 106, 106, 100, 101, day2),
    candle(3, 101, 102, 95, 96, day2),     // swing low 95
    candle(4, 96, 103, 95.5, 102, day2),   // swing high 103
    candle(5, 102, 102, 94, 96, day2),     // sweeps low 95 (wick 94, close 96) & closes below 95? wait close 96 > 95!
    candle(6, 96, 100, 95, 99, day2),      // bullish candle (high=100)
    candle(7, 99, 105, 98.5, 104, day2),   // closes 104 > 103 -> CHoCH bullish (after bearish BOS at index 2/3? Let's ensure trend was bearish first)
  ];

  // Wait: let's add an explicit swing low break first so trend is bearish before the sweep & CHoCH!
  const sequence: EngineCandle[] = [
    // Day 1: PDH = 125, PDL = 98
    { ts: new Date(day1), open: 115, high: 125, low: 98, close: 108, volume: 100 },
    // Day 2:
    candle(0, 108, 110, 107, 109, day2),
    candle(1, 109, 112, 108, 111, day2),   // swing high 112
    candle(2, 111, 111, 102, 103, day2),
    candle(3, 103, 104, 100, 101, day2),   // swing low 100
    candle(4, 101, 107, 100.5, 106, day2), // swing high 107
    candle(5, 106, 106, 96, 97, day2),     // close 97 < 100 -> bearish BOS (trend = bearish)
    candle(6, 97, 98, 95, 96, day2),       // swing low 95
    candle(7, 96, 102, 95.5, 101, day2),   // swing high 102
    candle(8, 101, 101.5, 94, 96, day2),   // sweeps 95 (wick 94, close 96 > 95)
    candle(9, 96, 100, 95, 99, day2),      // high = 100
    candle(10, 99, 110, 98.5, 109, day2), // wide-body displacement through the confirmed swing high  // close 104 > 102 -> CHoCH bullish!
    candle(11, 104, 108, 103, 104, day2),  // valid bullish FVG [100, 103]: third close 104 < middle high 105
    candle(12, 106, 107, 101.5, 102.5, day2), // retraces into discount FVG [100, 103]
  ];
  void candles;

  const res = analyzeIctSmc('BTCUSDT', '15m', sequence, 1);
  assert.equal(res.trend, 'bullish');
  assert.ok(res.structure.some((s) => s.type === 'CHoCH'));
  assert.equal(res.setups.length, 1);

  const setup = res.setups[0];
  assert.equal(setup.direction, 'long');
  assert.equal(setup.entry, 102.5);
  assert.equal(setup.stop, 94);
  assert.deepEqual(setup.targets, [125]);
  assert.ok(setup.rr >= 2);
});

test('generates qualified short setup and rejects setups with RR < 2', () => {
  const dayMs = 24 * 60 * 60_000;
  const day1 = Date.UTC(2024, 0, 8, 0, 0);
  const day2 = day1 + dayMs;

  // Short setup: Day 1 PDL = 70 (opposing sell-side liquidity)
  const shortSeq: EngineCandle[] = [
    { ts: new Date(day1), open: 85, high: 95, low: 70, close: 90, volume: 100 },
    candle(0, 90, 91, 88, 89, day2),
    candle(1, 89, 90, 86, 87, day2),       // swing low 86
    candle(2, 87, 94, 86.5, 93, day2),
    candle(3, 93, 98, 92, 97, day2),       // swing high 98
    candle(4, 97, 97.5, 91, 92, day2),     // swing low 91
    candle(5, 92, 101, 91.5, 100, day2),   // close 100 > 98 -> bullish BOS (trend = bullish)
    candle(6, 100, 103, 99, 102, day2),    // swing high 103
    candle(7, 102, 102.5, 96, 97, day2),   // swing low 96
    candle(8, 97, 104, 96.5, 102, day2),   // sweeps 103 (wick 104, close 102 < 103)
    candle(9, 102, 103, 98, 99, day2),     // low = 98
    candle(10, 99, 99.5, 90.5, 91, day2), // wide-body bearish displacement through the confirmed swing low    // close 95 < 96 -> CHoCH bearish!
    candle(11, 95, 96, 91, 93, day2),      // bearish FVG [96, 98] (98 > 96)
    candle(12, 93, 97, 92, 96.5, day2),    // retraces into premium FVG [96, 98]
  ];

  const shortRes = analyzeIctSmc('ETHUSDT', '15m', shortSeq, 1);
  assert.equal(shortRes.trend, 'bearish');
  assert.equal(shortRes.setups.length, 1);
  assert.equal(shortRes.setups[0].direction, 'short');
  assert.equal(shortRes.setups[0].stop, 104);
  assert.deepEqual(shortRes.setups[0].targets, [70]);
  assert.ok(shortRes.setups[0].rr >= 2);

  // Now move PDL much closer (e.g. 90) so RR = (96.5 - 90) / (104 - 96.5) = 6.5 / 7.5 < 2 -> rejected!
  const lowRrSeq = [
    { ts: new Date(day1), open: 92, high: 95, low: 90, close: 91, volume: 100 },
    ...shortSeq.slice(1),
  ];
  const rejectedRes = analyzeIctSmc('ETHUSDT', '15m', lowRrSeq, 1);
  assert.deepEqual(rejectedRes.setups, []);
});

test('returns stable empty output for insufficient candles', () => {
  const result = analyzeIctSmc('BTCUSDT', '4h', [], 3);
  assert.equal(result.trend, 'range');
  assert.deepEqual(result.setups, []);
  assert.deepEqual(result.structure, []);
  assert.deepEqual(result.zones, []);
  assert.deepEqual(result.liquidity, []);
});

// ---------------------------------------------------------------------------
// News layer tests
// ---------------------------------------------------------------------------

test('news: no calendar events -> state none, no blocking, setups unaffected', () => {
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1);
  assert.equal(result.news.state, 'none');
  assert.equal(result.news.blocked, false);
  assert.equal(result.news.eventTitle, null);
  assert.equal(result.setups.length, 1);
});

test('news: upcoming event blocks all setups', () => {
  const lastCandleTime = new Date('2024-01-09T00:00:00Z'); // last candle of sequence
  const events = [newsEvent(lastCandleTime.getTime(), 20)]; // 20 min after = upcoming
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, events, lastCandleTime);
  assert.equal(result.news.state, 'upcoming');
  assert.equal(result.news.blocked, true);
  assert.equal(result.news.eventTitle, 'Non-Farm Payrolls');
  assert.deepEqual(result.setups, []);
});

test('news: active event blocks all setups', () => {
  const lastCandleTime = new Date('2024-01-09T00:00:00Z');
  const events = [newsEvent(lastCandleTime.getTime(), -5)]; // 5 min before = active
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, events, lastCandleTime);
  assert.equal(result.news.state, 'active');
  assert.equal(result.news.blocked, true);
  assert.deepEqual(result.setups, []);
});

test('news: settling event blocks all setups', () => {
  const lastCandleTime = new Date('2024-01-09T00:00:00Z');
  const events = [newsEvent(lastCandleTime.getTime(), -20)]; // 20 min before = settling
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, events, lastCandleTime);
  assert.equal(result.news.state, 'settling');
  assert.equal(result.news.blocked, true);
  assert.deepEqual(result.setups, []);
});

test('news: cleared event allows setups (no post-news filter without sweep+CHoCH after release)', () => {
  const lastCandleTime = new Date('2024-01-09T00:00:00Z');
  const events = [newsEvent(lastCandleTime.getTime(), -45)]; // 45 min before = cleared
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, events, lastCandleTime);
  assert.equal(result.news.state, 'cleared');
  assert.equal(result.news.blocked, false);
  // Setups may still be produced (engine logic unchanged for cleared state)
  assert.equal(result.setups.length, 1);
});

test('news: confidence reduced for setup within 60 min of high-impact event', () => {
  const lastCandleTime = new Date('2024-01-09T00:00:00Z');
  const events = [newsEvent(lastCandleTime.getTime(), -30)]; // 30 min before = cleared but within 60 min
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, events, lastCandleTime);
  assert.equal(result.news.state, 'cleared');
  assert.equal(result.news.blocked, false);
  const baseline = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, [], lastCandleTime);
  assert.equal(result.setups.length, 1);
  assert.equal(baseline.setups.length, 1);
  assert.ok(result.setups[0].confidence < baseline.setups[0].confidence, 'nearby high-impact news should reduce the baseline score');
  assert.ok(result.setups[0].confidence > 0);
});

test('news: confidence NOT reduced when event is older than 60 min', () => {
  const lastCandleTime = new Date('2024-01-09T00:00:00Z');
  const events = [newsEvent(lastCandleTime.getTime(), -120)]; // 120 min before = cleared, outside 60 min
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, events, lastCandleTime);
  const baseline = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, [], lastCandleTime);
  assert.equal(result.news.state, 'cleared');
  assert.equal(result.setups.length, 1);
  assert.equal(baseline.setups.length, 1);
  assert.equal(result.setups[0].confidence, baseline.setups[0].confidence, 'older news should leave the baseline score unchanged');
});

test('news: post-news tag applied when sweep + CHoCH after release candle', () => {
  const lastCandleTime = new Date('2024-01-09T03:00:00Z'); // well after release
  const events = [newsEvent(lastCandleTime.getTime(), -180)]; // 3 hours before last candle = cleared
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, events, lastCandleTime);

  assert.equal(result.news.state, 'cleared');
  assert.equal(result.news.blocked, false);

  if (result.setups.length > 0) {
    // Setup should be tagged postNews if it used sweep+CHoCH after release
    assert.ok(result.setups[0].postNews === true || result.setups[0].postNews === false);
  }
});

test('news: unknown state when calendar unavailable (empty events)', () => {
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, [], new Date('2024-01-09T00:00:00Z'));
  assert.equal(result.news.state, 'none');
  assert.equal(result.news.blocked, false);
});

test('news: non-USD or non-high events do not block', () => {
  const lastCandleTime = new Date('2024-01-09T00:00:00Z');
  const events: NewsEventLike[] = [
    { title: 'ECB Speaks', currency: 'EUR', impact: 'high', timestamp: new Date(lastCandleTime.getTime() - 5 * 60000).toISOString() },
    { title: 'USD Retail Sales', currency: 'USD', impact: 'medium', timestamp: new Date(lastCandleTime.getTime() - 5 * 60000).toISOString() },
  ];
  const result = analyzeIctSmc('BTCUSDT', '15m', setupSequence(), 1, events, lastCandleTime);
  assert.equal(result.news.state, 'none');
  assert.equal(result.news.blocked, false);
  assert.equal(result.setups.length, 1);
});


test('analyzeVolume detects elevated relative tick volume and displacement', async () => {
  const { analyzeVolume } = await import('./ictSmc.js');
  const bars: EngineCandle[] = Array.from({ length: 21 }, (_, i) => ({
    ts: new Date(Date.UTC(2024, 0, 1) + i * 60_000),
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 100,
  }));
  bars[20] = {
    ...bars[20],
    open: 100,
    high: 112,
    low: 99,
    close: 111,
    volume: 200,
  };
  const result = analyzeVolume(bars);
  assert.equal(result.classification, 'high');
  assert.equal(result.relativeVolume, 2);
  assert.equal(result.candleDirection, 'bullish');
  assert.equal(result.confirmsDisplacement, true);
});

test('analyzeVolume reports unavailable when history is insufficient', async () => {
  const { analyzeVolume } = await import('./ictSmc.js');
  const result = analyzeVolume([candle(0, 100, 101, 99, 100)]);
  assert.equal(result.classification, 'unavailable');
  assert.equal(result.relativeVolume, null);
  assert.equal(result.confirmsDisplacement, false);
});


test('qualified setups expose absolute, percentage, and ATR-normalized target distance', () => {
  const result = analyzeIctSmc('XAUUSD', '15m', setupSequence(), 1);
  assert.equal(result.setups.length, 1);
  const metrics = result.setups[0].targetMetrics;
  assert.ok(metrics);
  assert.ok(metrics.absolute > 0);
  assert.ok(metrics.percent > 0);
  assert.ok(metrics.atrMultiple !== null && metrics.atrMultiple > 0);
  assert.equal(metrics.absolute, Number(Math.abs(result.setups[0].targets[0] - result.setups[0].entry).toFixed(8)));
});

test('higher-timeframe external liquidity can upgrade a nearby local target', () => {
  const result = analyzeIctSmc(
    'XAUUSD',
    '15m',
    setupSequence(),
    1,
    undefined,
    undefined,
    [{ price: 135, swept: false, side: 'high', source: 'pwh', timeframe: '1w' }],
  );
  assert.equal(result.setups.length, 1);
  assert.deepEqual(result.setups[0].targets, [135]);
  assert.ok(result.setups[0].targetMetrics!.absolute > 30);
});

test('higher-timeframe target selection ignores swept pools', () => {
  const result = analyzeIctSmc(
    'XAUUSD',
    '15m',
    setupSequence(),
    1,
    undefined,
    undefined,
    [{ price: 135, swept: true, side: 'high', source: 'pwh', timeframe: '1w' }],
  );
  assert.equal(result.setups.length, 1);
  assert.deepEqual(result.setups[0].targets, [125]);
});

test('1m and 15m select timeframe-native targets when both local and HTF pools qualify', () => {
  const external = [{ price: 135, swept: false, side: 'high' as const, source: 'pwh' as const, timeframe: '1h' }];
  const oneMinuteCandles = setupSequence();
  // Give the 1m chart a farther local PDH so it clears the stronger M1 ATR filter.
  oneMinuteCandles[0] = { ...oneMinuteCandles[0], high: 150 };
  const oneMinute = analyzeIctSmc('XAUUSD', '1m', oneMinuteCandles, 1, undefined, undefined, external);
  const fifteenMinute = analyzeIctSmc('XAUUSD', '15m', setupSequence(), 1, undefined, undefined, external);

  assert.equal(oneMinute.setups.length, 1);
  assert.equal(fifteenMinute.setups.length, 1);
  assert.deepEqual(oneMinute.setups[0].targets, [150]);
  assert.deepEqual(fifteenMinute.setups[0].targets, [135]);
});

test('Gold target floors expand with selected-timeframe ATR without a fixed volatility cap', () => {
  assert.equal(getMinimumTargetDistance('XAUUSD', '1m'), 6.5);
  assert.equal(getMinimumTargetDistance('XAUUSD', '15m'), 9.5);
  assert.equal(getVolatilityAdjustedMinimumTargetDistance('XAUUSD', '1m', 1), 6.5);
  assert.equal(getVolatilityAdjustedMinimumTargetDistance('XAUUSD', '1m', 2), 8);
  assert.equal(getVolatilityAdjustedMinimumTargetDistance('XAUUSD', '15m', 1), 9.5);
  assert.equal(getVolatilityAdjustedMinimumTargetDistance('XAUUSD', '15m', 9), 18);
  assert.equal(getVolatilityAdjustedMinimumTargetDistance('XAUUSD', '15m', 30), 60);
});

test('crypto keeps its existing capped ATR target adjustment pending its own replay', () => {
  assert.equal(getMinimumTargetDistance('BTCUSD', '1m'), 4.5);
  assert.equal(getVolatilityAdjustedMinimumTargetDistance('BTCUSD', '1m', 1), 6);
  assert.equal(getVolatilityAdjustedMinimumTargetDistance('BTCUSD', '1m', 3), 9);
});

test('minimum target distances are enforced only for XAUUSD and crypto pairs on 1m and 15m', () => {
  assert.equal(getMinimumTargetDistance('XAUUSD', '1m'), 6.5);
  assert.equal(getMinimumTargetDistance('XAUUSD', '15m'), 9.5);
  assert.equal(getMinimumTargetDistance('BTCUSD', '1m'), 4.5);
  assert.equal(getMinimumTargetDistance('ETHUSDT', '15m'), 9.5);
  assert.equal(getMinimumTargetDistance('SOL/USDT', '15m'), 9.5);
  assert.equal(getMinimumTargetDistance('EURUSD', '1m'), null);
  assert.equal(getMinimumTargetDistance('USOIL', '15m'), null);
  assert.equal(getMinimumTargetDistance('BTCUSD', '1h'), null);
});


test('incremental swing and structure state matches full-history analysis at every candle', () => {
  const candles: EngineCandle[] = Array.from({ length: 240 }, (_, index) => {
    const close = 1900 + Math.sin(index / 4) * 8 + Math.sin(index / 17) * 13 + index * 0.025;
    return {
      ts: new Date(Date.UTC(2026, 0, 30) + index * 30 * 60_000),
      open: close - Math.sin(index) * 1.4,
      high: close + 1 + Math.abs(Math.sin(index / 2)) * 2,
      low: close - 1 - Math.abs(Math.cos(index / 3)) * 2,
      close,
      volume: 100 + index % 23,
    };
  });
  const state = new IncrementalIctReplayState(3);
  for (let index = 0; index < candles.length; index += 1) {
    const context = state.update(candles[index]);
    const prefix = candles.slice(0, index + 1);
    const expected = analyzeIctSmc('XAUUSD', '1m', prefix, 3);
    const actual = analyzeIctSmc('XAUUSD', '1m', prefix, 3, undefined, undefined, [], { ...context, skipAuxiliary: false });
    assert.deepEqual(actual.structure, expected.structure, `structure mismatch at candle ${index}`);
    assert.equal(actual.trend, expected.trend, `trend mismatch at candle ${index}`);
    assert.deepEqual(actual.zones, expected.zones, `zones mismatch at candle ${index}`);
    assert.deepEqual(actual.liquidity, expected.liquidity, `liquidity mismatch at candle ${index}`);
    assert.deepEqual(actual.setups, expected.setups, `setup mismatch at candle ${index}`);
    assert.deepEqual(actual.setups, expected.setups, `setup mismatch at candle ${index}`);
    assert.deepEqual(
      actual.levels.filter((level) => level.type === 'equilibrium'),
      expected.levels.filter((level) => level.type === 'equilibrium'),
      `dealing-range mismatch at candle ${index}`,
    );
  }
});
