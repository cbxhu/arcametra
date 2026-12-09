import type { CandleItem } from '../lib/api';

/** Normalize candles: sort by time ascending, de-duplicate, validate OHLC (high>=low, high>=open/close, low<=open/close). */
export function normalizeCandles(candles: CandleItem[]): CandleItem[] {
  const seen = new Set<string>();
  const out: CandleItem[] = [];
  for (const c of candles) {
    if (!c || !Number.isFinite(c.open) || !Number.isFinite(c.high) || !Number.isFinite(c.low) || !Number.isFinite(c.close)) continue;
    const tsKey = c.ts;
    if (seen.has(tsKey)) continue;
    seen.add(tsKey);
    // Enforce valid OHLC
    const o = c.open;
    const cl = c.close;
    const h = Math.max(c.high, o, cl);
    const l = Math.min(c.low, o, cl);
    out.push({ ...c, open: o, high: h, low: l, close: cl });
  }
  out.sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  return out;
}
