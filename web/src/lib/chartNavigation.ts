import type { CandleItem } from './api';

export interface ChartWindow {
  start: number;
  count: number;
}

export const DEFAULT_BAR_COUNT = 80;
export const MIN_BAR_COUNT = 20;
export const MAX_BAR_COUNT = 500;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// Count is the requested zoom; short series show all available bars without empty space.
export function clampChartWindow(window: ChartWindow, total: number): ChartWindow {
  const count = clamp(Math.round(window.count), MIN_BAR_COUNT, MAX_BAR_COUNT);
  return { count, start: clamp(window.start, 0, Math.max(0, total - Math.min(count, total))) };
}

export function latestChartWindow(total: number, count = DEFAULT_BAR_COUNT): ChartWindow {
  return clampChartWindow({ start: total, count }, total);
}

export function panChartWindow(window: ChartWindow, total: number, deltaPixels: number, plotWidth: number): ChartWindow {
  const current = clampChartWindow(window, total);
  return clampChartWindow({ ...current, start: current.start - deltaPixels * Math.min(current.count, total) / Math.max(1, plotWidth) }, total);
}

// Keep the bar at anchor (0 = left edge, 1 = right edge) stationary while zooming.
export function zoomChartWindow(window: ChartWindow, total: number, count: number, anchor: number): ChartWindow {
  const current = clampChartWindow(window, total);
  const next = clampChartWindow({ ...current, count }, total);
  const fraction = clamp(anchor, 0, 1);
  return clampChartWindow({
    count: next.count,
    start: current.start + fraction * (Math.min(current.count, total) - Math.min(next.count, total)),
  }, total);
}

export function sliceChartWindow<T>(items: T[], window: ChartWindow): T[] {
  const bounded = clampChartWindow(window, items.length);
  const start = Math.floor(bounded.start);
  return items.slice(start, start + bounded.count);
}

// Crosshair types
export interface CrosshairData {
  index: number;
  x: number;
  y: number;
  ohlc: { open: number; high: number; low: number; close: number; ts: string };
}

export function findCrosshairCandle(
  candles: CandleItem[],
  x: number,
  plotLeft: number,
  plotWidth: number,
  window: ChartWindow,
): CrosshairData | null {
  const total = candles.length;
  if (total === 0) return null;
  const bounded = clampChartWindow(window, total);
  const visibleCount = Math.min(bounded.count, total);
  const startIdx = Math.floor(bounded.start);
  const candleSlot = plotWidth / visibleCount;
  const localIndex = Math.round((x - plotLeft) / candleSlot);
  const candleIndex = clamp(startIdx + localIndex, 0, total - 1);
  const candle = candles[candleIndex];
  const candleX = plotLeft + (localIndex + 0.5) * candleSlot;
  return { index: candleIndex, x: candleX, y: 0, ohlc: { open: candle.open, high: candle.high, low: candle.low, close: candle.close, ts: candle.ts } };
}

export function getDistance(p1: { x: number; y: number }, p2: { x: number; y: number }): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.hypot(dx, dy);
}

export function getMidpoint(p1: { x: number; y: number }, p2: { x: number; y: number }): { x: number; y: number } {
  return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
}
