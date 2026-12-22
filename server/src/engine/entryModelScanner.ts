import type { EngineCandle, EngineOutput, EngineLiquidity, Direction } from './ictSmc.js';

export type EntryModelId =
  | 'sweep_mss_fvg'
  | 'sweep_rejection_engulf'
  | 'fvg_mitigation'
  | 'deep_fvg_ob'
  | 'ob_retest'
  | 'breaker_retest'
  | 'unicorn'
  | 'turtle_soup'
  | 'silver_bullet'
  | 'ote_displacement';

export interface EntryModelCandidate {
  model: EntryModelId;
  label: string;
  direction: Direction;
  status: 'confirmed' | 'developing';
  score: number;
  entryZone: { top: number; bottom: number } | null;
  invalidation: number | null;
  target: number | null;
  targetSource?: { timeframe: string; classification: 'internal' | 'external'; source?: string };
  reasons: string[];
}

const MODEL_LABELS: Record<EntryModelId, string> = {
  sweep_mss_fvg: 'Liquidity sweep → MSS → FVG',
  sweep_rejection_engulf: 'Sweep → rejection → engulfing',
  fvg_mitigation: 'FVG mitigation → continuation',
  deep_fvg_ob: 'Deep FVG mitigation → OB reaction',
  ob_retest: 'Order-block retest',
  breaker_retest: 'Breaker-block retest',
  unicorn: 'Unicorn (FVG + OB)',
  turtle_soup: 'Turtle Soup',
  silver_bullet: 'Silver Bullet',
  ote_displacement: 'OTE + displacement',
};

function candleDirection(c: EngineCandle): Direction | null {
  return c.close > c.open ? 'long' : c.close < c.open ? 'short' : null;
}

function isBullishEngulfing(a: EngineCandle, b: EngineCandle): boolean {
  return a.close < a.open && b.close > b.open && b.open <= a.close && b.close >= a.open;
}

function isBearishEngulfing(a: EngineCandle, b: EngineCandle): boolean {
  return a.close > a.open && b.close < b.open && b.open >= a.close && b.close <= a.open;
}

function isHammer(c: EngineCandle, direction: Direction): boolean {
  const body = Math.abs(c.close - c.open);
  const range = c.high - c.low;
  if (range <= 0) return false;
  const lower = Math.min(c.open, c.close) - c.low;
  const upper = c.high - Math.max(c.open, c.close);
  return direction === 'long'
    ? lower >= Math.max(body * 2, range * 0.45) && upper <= range * 0.25
    : upper >= Math.max(body * 2, range * 0.45) && lower <= range * 0.25;
}

function nearestTarget(output: EngineOutput, direction: Direction, entry: number): EngineLiquidity | null {
  const pools = output.targetLiquidity ?? output.liquidity;
  const opposingSide = direction === 'long' ? 'high' : 'low';
  const candidates = pools.filter((pool) =>
    !pool.swept && Number.isFinite(pool.price) &&
    (pool.side === undefined || pool.side === opposingSide) &&
    (direction === 'long' ? pool.price > entry : pool.price < entry),
  );
  if (!candidates.length) return null;
  return [...candidates].sort((a, b) =>
    Math.abs(a.price - entry) - Math.abs(b.price - entry),
  )[0];
}

function isSilverBulletWindow(ts: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(ts);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  if (values.weekday === 'Sat' || values.weekday === 'Sun') return false;
  const minuteOfDay = Number(values.hour) * 60 + Number(values.minute);
  // Common New York Silver Bullet windows: 03:00–04:00,
  // 10:00–11:00, and 14:00–15:00. Intl handles DST transitions.
  return [180, 600, 840].some((start) => minuteOfDay >= start && minuteOfDay < start + 60);
}

function add(
  results: EntryModelCandidate[],
  model: EntryModelId,
  direction: Direction,
  status: EntryModelCandidate['status'],
  score: number,
  zone: { top: number; bottom: number } | null,
  invalidation: number | null,
  output: EngineOutput,
  reasons: string[],
): void {
  const entry = zone ? (zone.top + zone.bottom) / 2 : undefined;
  const targetPool = entry === undefined ? null : nearestTarget(output, direction, entry);
  // Invalidation must sit strictly beyond the complete entry zone. Several
  // candle-rejection models originally used the candle wick as both the zone
  // edge and the invalidation, producing identical displayed prices.
  let safeInvalidation = invalidation;
  if (zone && safeInvalidation !== null && Number.isFinite(zone.top) && Number.isFinite(zone.bottom)) {
    const zoneWidth = Math.max(0, zone.top - zone.bottom);
    const buffer = Math.max(zoneWidth * 0.05, Math.abs(entry ?? zone.bottom) * 1e-7);
    safeInvalidation = direction === 'long'
      ? Math.min(safeInvalidation, zone.bottom) - buffer
      : Math.max(safeInvalidation, zone.top) + buffer;
  }
  results.push({
    model,
    label: MODEL_LABELS[model],
    direction,
    status,
    score: Math.max(0, Math.min(100, score)),
    entryZone: zone,
    invalidation: safeInvalidation,
    target: targetPool?.price ?? null,
    ...(targetPool ? { targetSource: {
      timeframe: targetPool.timeframe ?? output.timeframe,
      classification: targetPool.classification ?? 'internal',
      ...(targetPool.source ? { source: targetPool.source } : {}),
    } } : {}),
    reasons,
  });
}

/**
 * Runs ten independent, deterministic entry-model scans on the supplied
 * timeframe's closed candles. A developing candidate is never an executable
 * entry. This module deliberately does not claim statistical profitability.
 */
export function scanEntryModels(
  candles: EngineCandle[],
  output: EngineOutput,
): EntryModelCandidate[] {
  const bars = [...candles].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  if (bars.length < 3) return [];
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const prior = bars.slice(0, -1);
  const results: EntryModelCandidate[] = [];
  // A pool being marked swept somewhere in the full history is not a
  // current sweep. Require an actual wick-through/reclaim in the last
  // three supplied candles to avoid stale historical sweeps activating models.
  const recentBars = bars.slice(-3);
  const recentLongSweep = output.liquidity.some((pool) =>
    pool.swept && recentBars.some((c) => c.low < pool.price && c.close > pool.price));
  const recentShortSweep = output.liquidity.some((pool) =>
    pool.swept && recentBars.some((c) => c.high > pool.price && c.close < pool.price));
  // A later BOS must not erase the most recent directional CHoCH. Keep
  // structure shifts time-bounded so old reversals cannot trigger fresh entries.
  const latestLongChoch = [...output.structure].reverse().find((event) => event.type === 'CHoCH' && event.direction === 'long' && event.ts <= last.ts.toISOString());
  const latestShortChoch = [...output.structure].reverse().find((event) => event.type === 'CHoCH' && event.direction === 'short' && event.ts <= last.ts.toISOString());
  const structureIsRecent = (event: typeof latestLongChoch) => {
    if (!event) return false;
    const index = bars.findIndex((bar) => bar.ts.toISOString() >= event.ts);
    return index >= 0 && bars.length - 1 - index <= 12;
  };
  const longMss = !!latestLongChoch && structureIsRecent(latestLongChoch) && last.close > latestLongChoch.price;
  const shortMss = !!latestShortChoch && structureIsRecent(latestShortChoch) && last.close < latestShortChoch.price;
  const longFvgs = output.zones.filter((z) => z.type === 'fvg' && z.direction === 'long' && !z.mitigated);
  const shortFvgs = output.zones.filter((z) => z.type === 'fvg' && z.direction === 'short' && !z.mitigated);
  const allLongObs = output.zones.filter((z) => z.type === 'ob' && z.direction === 'long');
  const allShortObs = output.zones.filter((z) => z.type === 'ob' && z.direction === 'short');
  const longObs = allLongObs.filter((z) => !z.mitigated);
  const shortObs = allShortObs.filter((z) => !z.mitigated);
  const recentLongSweepCandle = [...recentBars].reverse().find((c) =>
    output.liquidity.some((pool) => pool.swept && c.low < pool.price && c.close > pool.price));
  const recentShortSweepCandle = [...recentBars].reverse().find((c) =>
    output.liquidity.some((pool) => pool.swept && c.high > pool.price && c.close < pool.price));
  const longMssAfterSweep = longMss && !!recentLongSweepCandle &&
    !!latestLongChoch && latestLongChoch.ts >= recentLongSweepCandle.ts.toISOString();
  const shortMssAfterSweep = shortMss && !!recentShortSweepCandle &&
    !!latestShortChoch && latestShortChoch.ts >= recentShortSweepCandle.ts.toISOString();
  const touched = (z: { top: number; bottom: number }) => last.low <= z.top && last.high >= z.bottom;
  const overlap = (a: { top: number; bottom: number }, b: { top: number; bottom: number }) =>
    Math.max(a.bottom, b.bottom) <= Math.min(a.top, b.top);
  const longFvg = [...longFvgs].reverse().find(touched);
  const shortFvg = [...shortFvgs].reverse().find(touched);
  const longOb = [...longObs].reverse().find(touched);
  const shortOb = [...shortObs].reverse().find(touched);

  // 1. Liquidity sweep → MSS → FVG retracement.
  if (recentLongSweep && longMssAfterSweep && longFvg) add(results, 'sweep_mss_fvg', 'long', 'confirmed', 82, longFvg, Math.min(...bars.slice(-5).map(c => c.low)), output, ['A liquidity pool has been swept.', 'Bullish CHoCH/MSS is present.', 'Price has revisited a bullish FVG.']);
  else if ((recentLongSweep && longMssAfterSweep) || (recentShortSweep && shortMssAfterSweep)) {
    const direction = recentLongSweep && longMssAfterSweep ? 'long' : 'short';
    const zone = direction === 'long' ? longFvg : shortFvg;
    add(results, 'sweep_mss_fvg', direction, 'developing', 58, zone ?? null, null, output, ['Sweep and structure shift detected.', 'Waiting for a same-direction FVG retracement.']);
  } else if (recentLongSweep || recentShortSweep) {
    // A sweep-only scenario is conditional, not entry-ready. Still provide a
    // defensible retest area from the sweep candle body and invalidate beyond
    // its wick; never invent a fixed entry at the current market price.
    const useLongSweep = recentLongSweep && (
      !recentShortSweep ||
      (recentLongSweepCandle?.ts.getTime() ?? -Infinity) >= (recentShortSweepCandle?.ts.getTime() ?? -Infinity)
    );
    const direction: Direction = useLongSweep ? 'long' : 'short';
    const sweepCandle = useLongSweep ? recentLongSweepCandle : recentShortSweepCandle;
    const bodyZone = sweepCandle ? {
      top: Math.max(sweepCandle.open, sweepCandle.close),
      bottom: Math.min(sweepCandle.open, sweepCandle.close),
    } : null;
    const zone = bodyZone && bodyZone.top > bodyZone.bottom ? bodyZone : null;
    const invalidation = sweepCandle
      ? (direction === 'long' ? sweepCandle.low : sweepCandle.high)
      : null;
    add(results, 'sweep_mss_fvg', direction, 'developing', 42, zone, invalidation, output, [
      'A recent liquidity sweep/reclaim is detected.',
      zone
        ? 'Conditional entry area is the sweep candle body; wait for a retest and same-direction MSS before entry.'
        : 'Waiting for a same-direction MSS before defining an entry area.',
      'Invalidation is beyond the sweep wick; the nearest unswept liquidity pool is used as the target when available.',
    ]);
  }

  // 2. Sweep followed by rejection and engulfing confirmation.
  const bullishEngulf = isBullishEngulfing(prev, last);
  const bearishEngulf = isBearishEngulfing(prev, last);
  if ((recentLongSweep && bullishEngulf) || (recentShortSweep && bearishEngulf)) {
    const direction = bullishEngulf ? 'long' : 'short';
    add(results, 'sweep_rejection_engulf', direction, 'confirmed', 76, { top: last.high, bottom: last.low }, direction === 'long' ? last.low : last.high, output, ['Recent liquidity sweep is present.', 'The latest closed candle engulfs the prior candle in the reversal direction.']);
  } else if ((recentLongSweep && isHammer(last, 'long')) || (recentShortSweep && isHammer(last, 'short'))) {
    const direction = recentLongSweep && isHammer(last, 'long') ? 'long' : 'short';
    add(results, 'sweep_rejection_engulf', direction, 'developing', 54, { top: last.high, bottom: last.low }, direction === 'long' ? last.low : last.high, output, ['Rejection candle after a sweep.', 'Waiting for directional follow-through or engulfing confirmation.']);
  }

  // 3. FVG mitigation and directional rejection.
  if (longFvg && candleDirection(last) === 'long' && last.close > (longFvg.top + longFvg.bottom) / 2)
    add(results, 'fvg_mitigation', 'long', 'confirmed', 70, longFvg, longFvg.bottom, output, ['Bullish FVG was revisited.', 'Latest candle closed bullish above the zone midpoint.']);
  if (shortFvg && candleDirection(last) === 'short' && last.close < (shortFvg.top + shortFvg.bottom) / 2)
    add(results, 'fvg_mitigation', 'short', 'confirmed', 70, shortFvg, shortFvg.top, output, ['Bearish FVG was revisited.', 'Latest candle closed bearish below the zone midpoint.']);
  if (!longFvg && longFvgs.length > 0 && !results.some(r => r.model === 'fvg_mitigation' && r.direction === 'long'))
    add(results, 'fvg_mitigation', 'long', 'developing', 40, [...longFvgs].reverse()[0], [...longFvgs].reverse()[0].bottom, output, ['An unmitigated bullish FVG is present on this timeframe.', 'Waiting for price to return to the zone and show rejection.']);
  if (!shortFvg && shortFvgs.length > 0 && !results.some(r => r.model === 'fvg_mitigation' && r.direction === 'short'))
    add(results, 'fvg_mitigation', 'short', 'developing', 40, [...shortFvgs].reverse()[0], [...shortFvgs].reverse()[0].top, output, ['An unmitigated bearish FVG is present on this timeframe.', 'Waiting for price to return to the zone and show rejection.']);

  // 4. Deep FVG mitigation into a separately detected OB.
  if (longFvg && longOb && overlap(longFvg, longOb) && last.low <= longOb.top && last.close > longOb.bottom)
    add(results, 'deep_fvg_ob', 'long', 'confirmed', 78, longOb, longOb.bottom, output, ['Price reached overlapping bullish FVG/OB pricing.', 'Close recovered above the OB lower boundary.']);
  if (shortFvg && shortOb && overlap(shortFvg, shortOb) && last.high >= shortOb.bottom && last.close < shortOb.top)
    add(results, 'deep_fvg_ob', 'short', 'confirmed', 78, shortOb, shortOb.top, output, ['Price reached overlapping bearish FVG/OB pricing.', 'Close recovered below the OB upper boundary.']);

  // 5. OB retest and rejection.
  if (longOb && candleDirection(last) === 'long' && last.close > longOb.bottom)
    add(results, 'ob_retest', 'long', 'confirmed', 68, longOb, longOb.bottom, output, ['Bullish OB retested.', 'Latest candle closed bullish.']);
  if (shortOb && candleDirection(last) === 'short' && last.close < shortOb.top)
    add(results, 'ob_retest', 'short', 'confirmed', 68, shortOb, shortOb.top, output, ['Bearish OB retested.', 'Latest candle closed bearish.']);
  if (!longOb && longObs.length > 0 && !results.some(r => r.model === 'ob_retest' && r.direction === 'long'))
    add(results, 'ob_retest', 'long', 'developing', 38, [...longObs].reverse()[0], [...longObs].reverse()[0].bottom, output, ['An unmitigated bullish order block is present.', 'Waiting for a retest and bullish rejection.']);
  if (!shortOb && shortObs.length > 0 && !results.some(r => r.model === 'ob_retest' && r.direction === 'short'))
    add(results, 'ob_retest', 'short', 'developing', 38, [...shortObs].reverse()[0], [...shortObs].reverse()[0].top, output, ['An unmitigated bearish order block is present.', 'Waiting for a retest and bearish rejection.']);

  // 6. Breaker retest: a failed bearish OB flips to support, and
  // a failed bullish OB flips to resistance.
  const brokenBullOb = allShortObs.find(z => prev.close > z.top && last.low <= z.top && last.close > z.top);
  const brokenBearOb = allLongObs.find(z => prev.close < z.bottom && last.high >= z.bottom && last.close < z.bottom);
  if (brokenBullOb) add(results, 'breaker_retest', 'long', 'developing', 61, brokenBullOb, brokenBullOb.bottom, output, ['Price reclaimed a former bearish boundary.', 'A follow-up retest is still required.']);
  if (brokenBearOb) add(results, 'breaker_retest', 'short', 'developing', 61, brokenBearOb, brokenBearOb.top, output, ['Price lost a former bullish boundary.', 'A follow-up retest is still required.']);

  // 7. Unicorn: independently detected FVG and OB overlap in same direction.
  const unicornLong = longFvgs.find(f => longObs.some(o => overlap(f, o)));
  const unicornShort = shortFvgs.find(f => shortObs.some(o => overlap(f, o)));
  if (unicornLong) add(results, 'unicorn', 'long', 'developing', touched(unicornLong) ? 72 : 46, unicornLong, unicornLong.bottom, output, ['Bullish FVG overlaps a separately detected bullish OB.', touched(unicornLong) ? 'Zone interaction observed; trigger confirmation remains necessary.' : 'Confluence zone is mapped; waiting for price to return.']);
  if (unicornShort) add(results, 'unicorn', 'short', 'developing', touched(unicornShort) ? 72 : 46, unicornShort, unicornShort.top, output, ['Bearish FVG overlaps a separately detected bearish OB.', touched(unicornShort) ? 'Zone interaction observed; trigger confirmation remains necessary.' : 'Confluence zone is mapped; waiting for price to return.']);

  // 8. Turtle Soup: sweep/reclaim of recent range extreme plus opposite close.
  const range = prior.slice(-20);
  const rangeHigh = Math.max(...range.map(c => c.high));
  const rangeLow = Math.min(...range.map(c => c.low));
  if (last.high > rangeHigh && last.close < rangeHigh)
    add(results, 'turtle_soup', 'short', shortMssAfterSweep ? 'confirmed' : 'developing', shortMssAfterSweep ? 75 : 52, { top: last.high, bottom: rangeHigh }, last.high, output, ['Price ran above the recent range high and closed back below it.', shortMssAfterSweep ? 'Bearish structure shift followed the sweep.' : 'Waiting for bearish MSS after the sweep.']);
  if (last.low < rangeLow && last.close > rangeLow)
    add(results, 'turtle_soup', 'long', longMssAfterSweep ? 'confirmed' : 'developing', longMssAfterSweep ? 75 : 52, { top: rangeLow, bottom: last.low }, last.low, output, ['Price ran below the recent range low and closed back above it.', longMssAfterSweep ? 'Bullish structure shift followed the sweep.' : 'Waiting for bullish MSS after the sweep.']);

  // 9. Silver Bullet session windows in New York local time (DST-aware). 
  const inSilverBulletWindow = isSilverBulletWindow(last.ts);
  if (inSilverBulletWindow && (longMss && longFvg || shortMss && shortFvg)) {
    const direction = longMss && longFvg ? 'long' : 'short';
    const zone = direction === 'long' ? longFvg! : shortFvg!;
    add(results, 'silver_bullet', direction, 'developing', 64, zone, direction === 'long' ? zone.bottom : zone.top, output, ['Candle falls inside a New York Silver Bullet session window (DST-aware).', 'MSS and FVG context detected; session timing is valid.']);
  }

  // 10. OTE: 62%-79% retracement of recent impulse with same-direction displacement.
  const impulse = bars.slice(-8);
  const impulseHigh = Math.max(...impulse.map(c => c.high));
  const impulseLow = Math.min(...impulse.map(c => c.low));
  const impulseRange = impulseHigh - impulseLow;
  if (impulseRange > 0 && longMss && last.close > last.open) {
    const oteTop = impulseHigh - impulseRange * 0.62;
    const oteBottom = impulseHigh - impulseRange * 0.79;
    if (last.low <= oteTop && last.high >= oteBottom)
      add(results, 'ote_displacement', 'long', 'developing', 66, { top: oteTop, bottom: oteBottom }, impulseLow, output, ['Bullish MSS and displacement candle detected.', 'Price is interacting with the 62%-79% retracement band.']);
  }
  if (impulseRange > 0 && shortMss && last.close < last.open) {
    const oteBottom = impulseLow + impulseRange * 0.62;
    const oteTop = impulseLow + impulseRange * 0.79;
    if (last.high >= oteBottom && last.low <= oteTop)
      add(results, 'ote_displacement', 'short', 'developing', 66, { top: oteTop, bottom: oteBottom }, impulseHigh, output, ['Bearish MSS and displacement candle detected.', 'Price is interacting with the 62%-79% retracement band.']);
  }

  // Model pattern strength is only one input. Rank candidates against
  // the selected timeframe's current structural direction and independent
  // ICT confluence so a locally valid retest does not automatically outrank
  // a better-aligned scenario. This remains a ranking score, not probability.
  const latestStructure = [...output.structure]
    .filter((event) => event.direction === 'long' || event.direction === 'short')
    .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))[0];
  const confirmations = output.confluence?.confirmations ?? [];
  const ranked = results.map((candidate) => {
    let adjustment = 0;
    const reasons = [...candidate.reasons];
    // No model becomes execution-confirmed from a local candle pattern alone.
    // Require a recent liquidity sweep followed by a same-direction MSS; this
    // prevents a naked FVG/OB retest or engulfing candle being promoted as a
    // confirmed ICT trade trigger.
    const hasConfirmedSequence = candidate.direction === 'long' ? longMssAfterSweep : shortMssAfterSweep;
    const status = candidate.status === 'confirmed' && !hasConfirmedSequence ? 'developing' : candidate.status;
    if (candidate.status === 'confirmed' && !hasConfirmedSequence) {
      adjustment -= 18;
      reasons.push('Pattern detected, but no recent same-direction liquidity sweep → MSS sequence confirms it.');
    }
    if (output.trend === (candidate.direction === 'long' ? 'bullish' : 'bearish')) {
      adjustment += 4;
      reasons.push('Selected-timeframe structural trend supports this direction.');
    } else if (output.trend !== 'range') {
      adjustment -= 6;
      reasons.push('Countertrend scenario: selected-timeframe structure points the other way.');
    }
    if (latestStructure) {
      if (latestStructure.direction === candidate.direction) {
        adjustment += 6;
        reasons.push(`Latest ${latestStructure.type} supports this direction.`);
      } else {
        adjustment -= 8;
        reasons.push(`Latest ${latestStructure.type} points against this direction.`);
      }
    }
    const confirmation = confirmations.find((item) => item.direction === candidate.direction);
    if (confirmation) {
      const confluencePoints = Math.round(Math.max(0, Math.min(100, confirmation.score)) * 0.12);
      adjustment += confluencePoints;
      if (confirmation.score > 0) {
        reasons.push(`Directional ICT confluence contributes ${confirmation.score}/100 supporting evidence.`);
      }
      const opposing = confirmations.find((item) => item.direction !== candidate.direction);
      if (opposing && opposing.score >= confirmation.score + 25) {
        adjustment -= 5;
        reasons.push('Opposite-direction ICT evidence is materially stronger.');
      }
    }
    if (output.volumeAnalysis?.confirmsDisplacement) {
      const volumeDirection = output.volumeAnalysis.candleDirection;
      if ((volumeDirection === 'bullish' && candidate.direction === 'long') ||
          (volumeDirection === 'bearish' && candidate.direction === 'short')) {
        adjustment += 3;
        reasons.push('Latest displacement has aligned relative-volume support.');
      } else if (volumeDirection !== 'neutral') {
        adjustment -= 2;
        reasons.push('Latest displacement direction conflicts with this scenario.');
      }
    }
    return { ...candidate, status, score: Math.max(0, Math.min(100, candidate.score + adjustment)), reasons };
  });
  // Entry-model candidates use a separate target selector from the primary ICT
  // setup builder. Apply the same XAUUSD timeframe-native target floor here so
  // a pattern candidate cannot advertise a sub-dollar M1 objective.
  const trueRanges = bars.slice(1).map((bar, index) => Math.max(
    bar.high - bar.low,
    Math.abs(bar.high - bars[index].close),
    Math.abs(bar.low - bars[index].close),
  ));
  const recentRanges = trueRanges.slice(-14);
  const atr = recentRanges.length
    ? recentRanges.reduce((sum, value) => sum + value, 0) / recentRanges.length
    : 0;
  const normalizedSymbol = output.symbol.toUpperCase().split(':').at(-1)!.replace(/[^A-Z0-9]/g, '');
  const baseMinimumTarget = normalizedSymbol === 'XAUUSD'
    ? output.timeframe === '1m' ? 6.5 : output.timeframe === '15m' ? 9.5 : 0
    : 0;
  const atrMultiple = output.timeframe === '1m' ? 4 : output.timeframe === '15m' ? 2 : 0;
  const minimumTargetDistance = baseMinimumTarget > 0
    ? Math.max(baseMinimumTarget, atr > 0 ? atr * atrMultiple : 0)
    : 0;
  const guarded = ranked.map((candidate) => {
    if (!candidate.entryZone || candidate.invalidation === null || minimumTargetDistance < 0) return candidate;
    const entry = (candidate.entryZone.top + candidate.entryZone.bottom) / 2;
    const recentStructuralBars = bars.slice(-13);
    const structuralLow = Math.min(...recentStructuralBars.map((bar) => bar.low));
    const structuralHigh = Math.max(...recentStructuralBars.map((bar) => bar.high));
    const minimumRisk = Math.max(atr * 0.35, Math.abs(entry) * 0.00005);
    const stopBuffer = Math.max(atr * 0.1, Math.abs(entry) * 1e-7);
    const invalidation = candidate.direction === 'long'
      ? Math.min(candidate.invalidation, candidate.entryZone.bottom, structuralLow, entry - minimumRisk) - stopBuffer
      : Math.max(candidate.invalidation, candidate.entryZone.top, structuralHigh, entry + minimumRisk) + stopBuffer;
    const risk = candidate.direction === 'long'
      ? entry - invalidation
      : invalidation - entry;
    const opposingSide = candidate.direction === 'long' ? 'high' : 'low';
    const pools = (output.targetLiquidity ?? output.liquidity)
      .filter((pool) => !pool.swept && Number.isFinite(pool.price) &&
        (pool.side === undefined || pool.side === opposingSide) &&
        (candidate.direction === 'long' ? pool.price > entry : pool.price < entry))
      .sort((a, b) => Math.abs(a.price - entry) - Math.abs(b.price - entry));
    // Do not let the nearest pool suppress a farther genuine pool that meets
    // the timeframe distance floor and structural 2R requirement.
    const selected = pools.find((pool) => {
      const reward = Math.abs(pool.price - entry);
      return reward >= minimumTargetDistance && (risk <= 0 || reward / risk >= 2);
    });
    if (selected) return {
      ...candidate,
      invalidation,
      target: selected.price,
      targetSource: {
        timeframe: selected.timeframe ?? output.timeframe,
        classification: selected.classification ?? 'internal',
        ...(selected.source ? { source: selected.source } : {}),
      },
    };
    return {
      ...candidate,
      invalidation,
      target: null,
      targetSource: undefined,
      reasons: [
        ...candidate.reasons,
        `No genuine opposing-liquidity pool meets the ${minimumTargetDistance.toFixed(2)} ${normalizedSymbol} ${output.timeframe} minimum-distance and 2R requirements; this candidate is not an executable trade plan.`,
      ],
    };
  });
  return guarded.sort((a, b) => b.score - a.score);
}
