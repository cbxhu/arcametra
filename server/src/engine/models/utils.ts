/**
 * Shared utilities for entry models
 * Contains common helper functions to avoid duplication across model files.
 */

import type {
  CoreCandle,
  CoreMarker,
  LiquidityPool,
  EngineConfig,
  CoreDirection,
} from '../core.js';
import { averageTrueRange } from '../core.js';

/** Find unmitigated FVG/OB in correct half (discount/premium). */
export function findEntryZone(
  markers: CoreMarker[],
  direction: CoreDirection,
  equilibrium: number | null,
): { type: 'fvg' | 'ob'; priceRange: { top: number; bottom: number; mid: number }; startTs: number } | null {
  if (!equilibrium) return null;
  for (const m of markers) {
    if (m.kind !== 'fvg' && m.kind !== 'ob') continue;
    if (m.direction !== direction) continue;
    if (m.status === 'mitigated' || m.status === 'invalidated') continue;
    const mid = m.priceRange.mid;
    const inHalf = direction === 'long' ? mid <= equilibrium : mid >= equilibrium;
    if (!inHalf) continue;
    return { type: m.kind, priceRange: m.priceRange, startTs: m.timeRange.start };
  }
  return null;
}

/** Get nearest opposing HTF pool for target. */
export function getOpposingPool(
  pools: LiquidityPool[],
  direction: CoreDirection,
  entry: number,
): LiquidityPool | null {
  const opposingSide = direction === 'long' ? 'high' : 'low';
  const candidates = pools
    .filter((p) => p.source.includes(opposingSide) && p.weight > 0)
    .filter((p) => direction === 'long' ? p.price > entry : p.price < entry)
    .sort((a, b) => direction === 'long' ? a.price - b.price : b.price - a.price);
  return candidates[0] ?? null;
}

/** Get sweep extreme (low for long, high for short) from sweep pool. */
export function getSweepExtreme(
  candles: CoreCandle[],
  pool: LiquidityPool,
  direction: CoreDirection,
): number | null {
  const sweepIdx = candles.findIndex((c) => c.ts === pool.sweptAt);
  if (sweepIdx < 0) return null;
  const slice = candles.slice(sweepIdx);
  return direction === 'long'
    ? Math.min(...slice.map((c) => c.low))
    : Math.max(...slice.map((c) => c.high));
}

/** Check if a candle shows displacement (MSS criteria). */
export function hasDisplacement(candle: CoreCandle, prevCandle: CoreCandle, atr: number, avgVolume: number): boolean {
  const bodySize = Math.abs(candle.close - candle.open);
  const range = candle.high - candle.low;
  if (range === 0) return false;

  const bodyRatio = bodySize / range;
  const volumeRatio = avgVolume > 0 ? candle.volume / avgVolume : 0;
  const isBullish = candle.close > candle.open;
  const closePosition = isBullish
    ? (candle.close - candle.low) / range
    : (candle.high - candle.close) / range;

  return bodySize > 1.5 * atr && bodyRatio > 0.5 && closePosition > 0.7 && volumeRatio > 1.2;
}

/** Compute 20-period average volume. */
export function avgVolume(candles: CoreCandle[], period = 20): number {
  const recent = candles.slice(-period);
  if (recent.length === 0) return 0;
  return recent.reduce((sum, c) => sum + c.volume, 0) / recent.length;
}