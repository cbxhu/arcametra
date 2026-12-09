import type { EngineOutput, ScreenshotAnalysisResponse } from './api';

export const MIN_PRICE = 0.01;
export const MAX_PRICE = 1_000_000;

/** A price is renderable only if it is a finite number inside a sane range. */
export function isSanePrice(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= MIN_PRICE && n <= MAX_PRICE;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

function makeResult(errors: string[]): ValidationResult {
  return { ok: errors.length === 0, errors };
}

/** Validate the vision-extracted level fields (recentHigh/recentLow/currentPrice). */
export function validateExtractedLevels(levels: unknown): ValidationResult {
  const errors: string[] = [];
  if (!levels || typeof levels !== 'object') {
    return makeResult(['extractedLevels is missing or not an object']);
  }
  const l = levels as Record<string, unknown>;
  for (const key of ['recentHigh', 'recentLow', 'currentPrice'] as const) {
    const v = l[key];
    if (v === null || v === undefined) continue; // null is allowed ("-")
    if (!isSanePrice(v)) errors.push(`${key} is not a sane price: ${String(v)}`);
  }
  const high = l.recentHigh;
  const low = l.recentLow;
  if (isSanePrice(high) && isSanePrice(low) && high <= low) {
    errors.push(`recentHigh (${high}) must be > recentLow (${low})`);
  }
  return makeResult(errors);
}

/**
 * Validate an engine output object before it is rendered.
 * Checks: required arrays exist, every entry is a non-null object,
 * prices are sane, zones have bottom < top, setups have a targets array.
 */
export function validateEngineOutput(engine: unknown): ValidationResult {
  const errors: string[] = [];
  if (!engine || typeof engine !== 'object') {
    return makeResult(['engine output is missing or not an object']);
  }
  const e = engine as Record<string, unknown>;

  if (typeof e.symbol !== 'string') errors.push('symbol is not a string');
  if (typeof e.timeframe !== 'string') errors.push('timeframe is not a string');
  if (typeof e.trend !== 'string') errors.push('trend is not a string');

  for (const key of ['levels', 'zones', 'liquidity', 'structure', 'setups'] as const) {
    if (e[key] !== undefined && !Array.isArray(e[key])) {
      errors.push(`${key} is not an array`);
    }
  }

  const levels = Array.isArray(e.levels) ? (e.levels as unknown[]) : [];
  levels.forEach((item, i) => {
    if (!item || typeof item !== 'object') { errors.push(`levels[${i}] is null/invalid`); return; }
    const p = (item as Record<string, unknown>).price;
    if (!isSanePrice(p)) errors.push(`levels[${i}].price is not a sane price: ${String(p)}`);
  });

  const zones = Array.isArray(e.zones) ? (e.zones as unknown[]) : [];
  zones.forEach((item, i) => {
    if (!item || typeof item !== 'object') { errors.push(`zones[${i}] is null/invalid`); return; }
    const z = item as Record<string, unknown>;
    const top = z.top;
    const bottom = z.bottom;
    if (!isSanePrice(top)) errors.push(`zones[${i}].top is not a sane price: ${String(top)}`);
    if (!isSanePrice(bottom)) errors.push(`zones[${i}].bottom is not a sane price: ${String(bottom)}`);
    if (isSanePrice(top) && isSanePrice(bottom) && top <= bottom) {
      errors.push(`zones[${i}]: top (${top}) must be > bottom (${bottom})`);
    }
  });

  const liquidity = Array.isArray(e.liquidity) ? (e.liquidity as unknown[]) : [];
  liquidity.forEach((item, i) => {
    if (!item || typeof item !== 'object') { errors.push(`liquidity[${i}] is null/invalid`); return; }
    const p = (item as Record<string, unknown>).price;
    if (!isSanePrice(p)) errors.push(`liquidity[${i}].price is not a sane price: ${String(p)}`);
  });

  const structure = Array.isArray(e.structure) ? (e.structure as unknown[]) : [];
  structure.forEach((item, i) => {
    if (!item || typeof item !== 'object') { errors.push(`structure[${i}] is null/invalid`); return; }
    const p = (item as Record<string, unknown>).price;
    if (!isSanePrice(p)) errors.push(`structure[${i}].price is not a sane price: ${String(p)}`);
  });

  const setups = Array.isArray(e.setups) ? (e.setups as unknown[]) : [];
  setups.forEach((item, i) => {
    if (!item || typeof item !== 'object') { errors.push(`setups[${i}] is null/invalid`); return; }
    const s = item as Record<string, unknown>;
    if (!isSanePrice(s.entry)) errors.push(`setups[${i}].entry is not a sane price: ${String(s.entry)}`);
    if (!isSanePrice(s.stop)) errors.push(`setups[${i}].stop is not a sane price: ${String(s.stop)}`);
    if (s.targets !== undefined && !Array.isArray(s.targets)) {
      errors.push(`setups[${i}].targets is not an array`);
    } else if (Array.isArray(s.targets)) {
      (s.targets as unknown[]).forEach((t, ti) => {
        if (!isSanePrice(t)) errors.push(`setups[${i}].targets[${ti}] is not a sane price: ${String(t)}`);
      });
    }
  });

  return makeResult(errors);
}

/**
 * True when the result contains at least one renderable item
 * (a valid extracted level or any engine zone/level/liquidity/structure/setup).
 */
export function hasRenderableData(
  engine: EngineOutput | null,
  levels: { recentHigh: number | null; recentLow: number | null; currentPrice: number | null } | null,
): boolean {
  if (levels) {
    if (isSanePrice(levels.recentHigh) || isSanePrice(levels.recentLow) || isSanePrice(levels.currentPrice)) {
      return true;
    }
  }
  if (!engine) return false;
  const count =
    (Array.isArray(engine.zones) ? engine.zones.length : 0) +
    (Array.isArray(engine.levels) ? engine.levels.length : 0) +
    (Array.isArray(engine.liquidity) ? engine.liquidity.length : 0) +
    (Array.isArray(engine.structure) ? engine.structure.length : 0) +
    (Array.isArray(engine.setups) ? engine.setups.length : 0);
  return count > 0;
}

/**
 * One-line shape summary of a screenshot-analysis response for debug logging.
 * Reports types and counts only — never image data or raw prices.
 */
export function summarizeScreenshotResult(res: unknown): string {
  if (!res || typeof res !== 'object') return 'response: null/non-object';
  const r = res as Record<string, unknown>;
  const analysis = r.analysis as Record<string, unknown> | undefined;
  const rj = analysis?.result_json as Record<string, unknown> | undefined;
  const levels = r.extractedLevels as Record<string, unknown> | undefined;
  const nullLevel = (k: string) => (levels && levels[k] == null ? 'null' : typeof levels?.[k]);
  const arrLen = (k: string) => (rj && Array.isArray(rj[k]) ? rj[k].length : typeof rj?.[k]);
  return [
    `symbol=${typeof analysis?.symbol}:${String(analysis?.symbol ?? '?')}`,
    `tf=${String(analysis?.timeframe ?? '?')}`,
    `trend=${rj ? String(rj.trend) : 'n/a'}`,
    `levels=[high:${nullLevel('recentHigh')},low:${nullLevel('recentLow')},cur:${nullLevel('currentPrice')}]`,
    `zones=${arrLen('zones')}`,
    `levelsArr=${arrLen('levels')}`,
    `liquidity=${arrLen('liquidity')}`,
    `structure=${arrLen('structure')}`,
    `setups=${arrLen('setups')}`,
  ].join(' ');
}

/** Full pre-render validation of a screenshot analysis response. */
export function validateScreenshotResponse(res: ScreenshotAnalysisResponse): ValidationResult {
  const errors: string[] = [];
  const lv = validateExtractedLevels(res?.extractedLevels);
  errors.push(...lv.errors);
  const engine = res?.analysis?.result_json;
  if (engine !== undefined && engine !== null) {
    const ev = validateEngineOutput(engine);
    errors.push(...ev.errors);
  }
  const renderable = hasRenderableData(
    engine ?? null,
    res?.extractedLevels ?? null,
  );
  if (!renderable) {
    errors.push('no renderable data: all extracted levels are null and engine output has no zones/levels/liquidity/structure/setups');
  }
  return makeResult(errors);
}
