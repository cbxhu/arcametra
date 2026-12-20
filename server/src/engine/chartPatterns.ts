import type { Direction, EngineCandle } from './ictSmc.js';

export type ChartPatternName =
  | 'xabcd_harmonic'
  | 'cypher'
  | 'head_and_shoulders'
  | 'inverse_head_and_shoulders'
  | 'abcd'
  | 'ascending_triangle'
  | 'descending_triangle'
  | 'symmetrical_triangle'
  | 'three_drives'
  | 'elliott_impulse'
  | 'elliott_correction'
  | 'elliott_triangle';

export interface ChartPatternDetection {
  pattern: ChartPatternName;
  direction: Direction;
  status: 'developing' | 'confirmed';
  score: number;
  startTs: string;
  endTs: string;
  completionZone: { top: number; bottom: number } | null;
  reasons: string[];
}

export interface TimeCycleAnalysis {
  periodBars: number;
  confidence: number;
  nextWindow: { startTs: string; endTs: string };
  note: string;
}

export interface ChartPatternOutput {
  patterns: ChartPatternDetection[];
  timeCycle: TimeCycleAnalysis | null;
}

type Pivot = { index: number; price: number; kind: 'high' | 'low' };

function pivotsOf(candles: EngineCandle[], width = 2): Pivot[] {
  const pivots: Pivot[] = [];
  for (let i = width; i < candles.length - width; i += 1) {
    const c = candles[i];
    const neighbors = [...candles.slice(i - width, i), ...candles.slice(i + 1, i + width + 1)];
    if (neighbors.every((x) => c.high > x.high)) pivots.push({ index: i, price: c.high, kind: 'high' });
    if (neighbors.every((x) => c.low < x.low)) pivots.push({ index: i, price: c.low, kind: 'low' });
  }
  const ordered = pivots.sort((a, b) => a.index - b.index);
  // An outside candle can qualify as both a high and low pivot. Keeping both
  // would create a zero-duration swing leg and corrupt every ratio calculation.
  const byIndex = ordered.filter((pivot, index, all) =>
    !all.some((other, otherIndex) => otherIndex !== index && other.index === pivot.index));
  // Collapse consecutive same-side pivots to the more extreme one rather than
  // arbitrarily keeping the first; this preserves the actual swing extreme.
  const alternating: Pivot[] = [];
  for (const pivot of byIndex) {
    const previous = alternating.at(-1);
    if (!previous || previous.kind !== pivot.kind) {
      alternating.push(pivot);
      continue;
    }
    const moreExtreme = pivot.kind === 'high' ? pivot.price > previous.price : pivot.price < previous.price;
    if (moreExtreme) alternating[alternating.length - 1] = pivot;
  }
  return alternating;
}

function ratio(a: number, b: number): number {
  return b === 0 ? Number.POSITIVE_INFINITY : Math.abs(a / b);
}

function near(value: number, target: number, tolerance = 0.16): boolean {
  return Math.abs(value - target) <= tolerance;
}

function add(
  patterns: ChartPatternDetection[],
  candles: EngineCandle[],
  points: Pivot[],
  pattern: ChartPatternName,
  direction: Direction,
  status: 'developing' | 'confirmed',
  score: number,
  reasons: string[],
  completionPrice?: number,
): void {
  const start = points[0];
  const end = points.at(-1);
  if (!start || !end) return;
  const price = completionPrice ?? end.price;
  const pad = Math.max(Math.abs(price) * 0.0005, Math.abs(end.price - start.price) * 0.04);
  patterns.push({
    pattern, direction, status, score,
    startTs: candles[start.index].ts.toISOString(),
    endTs: candles[end.index].ts.toISOString(),
    completionZone: { top: Number((price + pad).toFixed(8)), bottom: Number((price - pad).toFixed(8)) },
    reasons,
  });
}

function detectAbcd(c: EngineCandle[], p: Pivot[], out: ChartPatternDetection[]): void {
  const q = p.slice(-4);
  if (q.length !== 4 || q[0].kind !== q[2].kind || q[1].kind !== q[3].kind) return;
  const ab = Math.abs(q[1].price - q[0].price);
  const cd = Math.abs(q[3].price - q[2].price);
  const bc = Math.abs(q[2].price - q[1].price);
  const retrace = ratio(bc, ab);
  if (near(ratio(cd, ab), 1, 0.2) && retrace >= 0.35 && retrace <= 0.9) {
    const direction: Direction = q[3].kind === 'low' ? 'long' : 'short';
    const confirmed = direction === 'long' ? c.at(-1)!.close > q[2].price : c.at(-1)!.close < q[2].price;
    add(out, c, q, 'abcd', direction, confirmed ? 'confirmed' : 'developing', confirmed ? 78 : 60,
      ['AB and CD legs are approximately equal.', 'BC retracement is within a broad corrective range.', 'Pattern confirmation requires a close beyond the C swing; entry still requires ICT confirmation.']);
  }
}

function detectHarmonics(c: EngineCandle[], p: Pivot[], out: ChartPatternDetection[]): void {
  const q = p.slice(-5);
  if (q.length !== 5) return;
  const [x, a, b, cc, d] = q;
  if (x.kind !== b.kind || a.kind !== cc.kind || b.kind !== d.kind) return;
  const xa = Math.abs(a.price - x.price);
  const ab = Math.abs(b.price - a.price);
  const bc = Math.abs(cc.price - b.price);
  const cd = Math.abs(d.price - cc.price);
  const retraceB = ratio(ab, xa);
  const retraceC = ratio(bc, ab);
  const extensionD = ratio(cd, bc);
  const gartley = near(retraceB, 0.618, 0.12) && retraceC >= 0.382 && retraceC <= 0.886 && near(ratio(Math.abs(d.price - a.price), xa), 0.786, 0.14);
  const cypher = retraceB >= 0.35 && retraceB <= 0.75 && retraceC >= 1.1 && retraceC <= 1.5 && near(ratio(Math.abs(d.price - x.price), Math.abs(cc.price - x.price)), 0.786, 0.14);
  const butterflyCrab = retraceB >= 0.72 && retraceB <= 0.92 && extensionD >= 1.2 && extensionD <= 2.2;
  const direction: Direction = d.kind === 'low' ? 'long' : 'short';
  if (gartley || butterflyCrab) add(out, c, q, 'xabcd_harmonic', direction, 'developing', 68,
    [gartley ? 'XABCD ratios resemble a Gartley structure.' : 'XABCD extension ratios resemble a Butterfly/Crab family structure.', 'Await a reversal trigger at the D completion area.']);
  if (cypher) add(out, c, q, 'cypher', direction, 'developing', 70,
    ['The B, C and D relationships fall within broad Cypher ratio bands.', 'Await a reversal trigger at the D completion area.']);
}

function detectHeadShoulders(c: EngineCandle[], p: Pivot[], out: ChartPatternDetection[]): void {
  const q = p.slice(-5);
  if (q.length !== 5 || q[0].kind !== q[2].kind || q[2].kind !== q[4].kind || q[1].kind !== q[3].kind) return;
  const [left, neck1, head, neck2, right] = q;
  const neckline = (neck1.price + neck2.price) / 2;
  const shouldersClose = Math.abs(left.price - right.price) <= Math.abs(head.price - neckline) * 0.35;
  if (q[0].kind === 'high' && head.price > left.price && head.price > right.price && shouldersClose) {
    const confirmed = c.at(-1)!.close < neckline;
    add(out, c, q, 'head_and_shoulders', 'short', confirmed ? 'confirmed' : 'developing', confirmed ? 82 : 65,
      ['Three-peak structure with a higher central head.', 'Neckline break is required; a shape alone is not confirmation.'], neckline);
  }
  if (q[0].kind === 'low' && head.price < left.price && head.price < right.price && shouldersClose) {
    const confirmed = c.at(-1)!.close > neckline;
    add(out, c, q, 'inverse_head_and_shoulders', 'long', confirmed ? 'confirmed' : 'developing', confirmed ? 82 : 65,
      ['Three-trough structure with a lower central head.', 'Neckline break is required; a shape alone is not confirmation.'], neckline);
  }
}

function detectTriangle(c: EngineCandle[], p: Pivot[], out: ChartPatternDetection[]): void {
  const q = p.slice(-6);
  if (q.length < 6) return;
  const highs = q.filter((x) => x.kind === 'high');
  const lows = q.filter((x) => x.kind === 'low');
  if (highs.length < 3 || lows.length < 3) return;
  const h0 = highs[0].price, h1 = highs.at(-1)!.price;
  const l0 = lows[0].price, l1 = lows.at(-1)!.price;
  const contracting = h1 < h0 && l1 > l0;
  const flatHigh = Math.abs(h1 - h0) <= (h0 - l0) * 0.12;
  const flatLow = Math.abs(l1 - l0) <= (h0 - l0) * 0.12;
  const last = c.at(-1)!;
  if (contracting) add(out, c, q, 'symmetrical_triangle', last.close >= (h1 + l1) / 2 ? 'long' : 'short', 'developing', 58,
    ['Successive swing highs and lows are converging.', 'Wait for a candle close outside the boundary and a retest.']);
  else if (flatHigh && l1 > l0) add(out, c, q, 'ascending_triangle', 'long', last.close > h0 ? 'confirmed' : 'developing', last.close > h0 ? 76 : 60,
    ['Repeated resistance with rising swing lows.', 'Breakout confirmation requires a close above resistance.'], h0);
  else if (flatLow && h1 < h0) add(out, c, q, 'descending_triangle', 'short', last.close < l0 ? 'confirmed' : 'developing', last.close < l0 ? 76 : 60,
    ['Repeated support with falling swing highs.', 'Breakout confirmation requires a close below support.'], l0);
}

function detectThreeDrives(c: EngineCandle[], p: Pivot[], out: ChartPatternDetection[]): void {
  const q = p.slice(-6);
  if (q.length !== 6 || q[0].kind !== q[2].kind || q[2].kind !== q[4].kind) return;
  const drives = [Math.abs(q[1].price - q[0].price), Math.abs(q[3].price - q[2].price), Math.abs(q[5].price - q[4].price)];
  // Three bearish drives form successively higher highs and higher reaction lows;
  // three bullish drives form successively lower lows and lower reaction highs.
  const sameDirection = q[0].kind === 'low'
    ? q[2].price > q[0].price && q[4].price > q[2].price && q[3].price > q[1].price && q[5].price > q[3].price
    : q[2].price < q[0].price && q[4].price < q[2].price && q[3].price < q[1].price && q[5].price < q[3].price;
  if (sameDirection && drives.every((v, i) => i === 0 || near(ratio(v, drives[i - 1]), 1, 0.35))) {
    add(out, c, q, 'three_drives', q[5].kind === 'low' ? 'long' : 'short', 'developing', 65,
      ['Three progressively extended drives have comparable leg sizes.', 'Reversal needs an independent structure shift and entry trigger.']);
  }
}

function detectElliott(c: EngineCandle[], p: Pivot[], out: ChartPatternDetection[]): void {
  const q = p.slice(-6);
  if (q.length === 6) {
    const direction: Direction = q[0].kind === 'low' ? 'long' : 'short';
    const signed = q.map((point) => direction === 'long' ? point.price : -point.price);
    const wave1 = Math.abs(signed[1] - signed[0]);
    const wave3 = Math.abs(signed[3] - signed[2]);
    const wave5 = Math.abs(signed[5] - signed[4]);
    const wave3NotShortest = wave3 >= Math.min(wave1, wave5);
    const impulse = signed[1] > signed[0] && signed[2] > signed[0] && signed[2] < signed[1] &&
      signed[3] > signed[1] && signed[4] < signed[3] && signed[4] > signed[1] &&
      signed[5] > signed[3] && wave3NotShortest;
    if (impulse) add(out, c, q, 'elliott_impulse', direction, 'developing', 62,
      ['Five alternating swing legs resemble an impulse sequence.', 'Wave labels are provisional until the structure and invalidation rules are validated.']);
  }
  if (q.length === 4 && q[0].kind === q[2].kind) {
    const a = Math.abs(q[1].price - q[0].price);
    const b = Math.abs(q[2].price - q[1].price);
    const cc = Math.abs(q[3].price - q[2].price);
    if (b < a && cc > a * 0.2 && cc < a * 1.5) add(out, c, q, 'elliott_correction', q[3].kind === 'low' ? 'long' : 'short', 'developing', 55,
      ['Three-leg swing sequence resembles an A-B-C correction.', 'Corrective counts remain provisional without broader wave context.']);
  }
  if (q.length >= 6) {
    const highs = q.filter((x) => x.kind === 'high').map((x) => x.price);
    const lows = q.filter((x) => x.kind === 'low').map((x) => x.price);
    if (highs.length >= 3 && lows.length >= 3 && highs.at(-1)! < highs[0] && lows.at(-1)! > lows[0]) {
      add(out, c, q, 'elliott_triangle', 'long', 'developing', 52,
        ['Alternating swings are contracting into a possible Elliott triangle.', 'This is a structural candidate, not a directional breakout signal.']);
    }
  }
}

function detectTimeCycle(c: EngineCandle[], p: Pivot[]): TimeCycleAnalysis | null {
  // Measure like-to-like turning points (high-to-high or low-to-low),
  // not alternating highs/lows whose spacing is not a cycle period.
  const recent = p.slice(-24);
  const highs = recent.filter((point) => point.kind === 'high').map((point) => point.index);
  const lows = recent.filter((point) => point.kind === 'low').map((point) => point.index);
  const intervals = (indexes: number[]) => indexes.slice(1).map((x, i) => x - indexes[i]);
  const candidates = [intervals(highs), intervals(lows)]
    .filter((gaps) => gaps.length >= 4)
    .map((gaps) => {
      const sorted = [...gaps].sort((a, b) => a - b);
      const period = sorted[Math.floor(sorted.length / 2)];
      const deviations = gaps.map((gap) => Math.abs(gap - period) / period);
      const confidence = Math.max(0, Math.round((1 - deviations.reduce((a, b) => a + b, 0) / deviations.length) * 100));
      return { period, confidence };
    })
    .sort((a, b) => b.confidence - a.confidence);
  const best = candidates[0];
  if (!best || best.period < 2 || best.confidence < 65) return null;
  const { period, confidence } = best;
  // Use the median adjacent candle interval. A simple first-to-last average
  // is distorted by weekends, session breaks and missing provider bars.
  const intervalsMs = c.slice(1).map((candle, index) =>
    candle.ts.getTime() - c[index].ts.getTime()).filter((value) => Number.isFinite(value) && value > 0);
  if (intervalsMs.length < 2) return null;
  const sortedIntervals = [...intervalsMs].sort((a, b) => a - b);
  const middle = Math.floor(sortedIntervals.length / 2);
  const intervalMs = sortedIntervals.length % 2
    ? sortedIntervals[middle]
    : (sortedIntervals[middle - 1] + sortedIntervals[middle]) / 2;
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return null;
  const next = c.at(-1)!.ts.getTime() + period * intervalMs;
  return {
    periodBars: period,
    confidence,
    nextWindow: {
      startTs: new Date(next - intervalMs).toISOString(),
      endTs: new Date(next + intervalMs).toISOString(),
    },
    note: 'Time-cycle window only; it does not predict direction or authorize an entry.',
  };
}

export function detectChartPatterns(input: EngineCandle[]): ChartPatternOutput {
  // Reject malformed bars and collapse duplicate timestamps before swing
  // detection; duplicated or inverted OHLC rows can manufacture false pivots.
  const byTimestamp = new Map<number, EngineCandle>();
  for (const candle of input) {
    const timestamp = candle.ts instanceof Date ? candle.ts.getTime() : Number.NaN;
    const values = [candle.open, candle.high, candle.low, candle.close];
    if (!Number.isFinite(timestamp) || values.some((value) => !Number.isFinite(value))) continue;
    if (candle.high < candle.low || candle.high < Math.max(candle.open, candle.close) ||
        candle.low > Math.min(candle.open, candle.close)) continue;
    byTimestamp.set(timestamp, candle);
  }
  const candles = [...byTimestamp.values()].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  if (candles.length < 12) return { patterns: [], timeCycle: null };
  const pivots = pivotsOf(candles);
  const patterns: ChartPatternDetection[] = [];
  detectAbcd(candles, pivots, patterns);
  detectHarmonics(candles, pivots, patterns);
  detectHeadShoulders(candles, pivots, patterns);
  detectTriangle(candles, pivots, patterns);
  detectThreeDrives(candles, pivots, patterns);
  detectElliott(candles, pivots, patterns);
  const unique = patterns.filter((item, index, all) =>
    all.findIndex((other) => other.pattern === item.pattern && other.direction === item.direction && other.endTs === item.endTs) === index);
  return { patterns: unique.slice(-12), timeCycle: detectTimeCycle(candles, pivots) };
}
