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
  const maxStart = Math.max(0, total - Math.min(count, total));
  return { count, start: clamp(Math.floor(window.start), 0, maxStart) };
}

export function latestChartWindow(total: number, count = DEFAULT_BAR_COUNT): ChartWindow {
  return clampChartWindow({ start: Math.max(0, total - count), count }, total);
}

/**
 * Pan the window by a pixel delta.
 * deltaPixels > 0 means dragging right (finger moves right, chart shifts left → show earlier candles),
 * so start decreases. deltaPixels < 0 means dragging left → start increases.
 * plotWidth is the canvas plot width in pixels; pixels-per-bar is derived from it.
 */
export function panChartWindow(
  window: ChartWindow,
  total: number,
  deltaPixels: number,
  plotWidth: number,
): ChartWindow {
  const current = clampChartWindow(window, total);
  const visibleCount = Math.min(current.count, total);
  const pixelsPerBar = plotWidth / Math.max(1, visibleCount);
  const barsToMove = deltaPixels / Math.max(1, pixelsPerBar);
  return clampChartWindow({ ...current, start: current.start - barsToMove }, total);
}

/**
 * Zoom to a new bar count, keeping the bar at `anchor` (0 = left edge, 1 = right edge)
 * stationary relative to the plot area.
 */
export function zoomChartWindow(window: ChartWindow, total: number, count: number, anchor: number): ChartWindow {
  const current = clampChartWindow(window, total);
  const fraction = clamp(anchor, 0, 1);
  const visibleCount = Math.min(current.count, total);
  const newCount = clamp(count, MIN_BAR_COUNT, MAX_BAR_COUNT);

  // Position of the anchor bar within the current window (0..1)
  const anchorBarIndex = current.start + fraction * visibleCount;

  // New start so that anchorBarIndex stays at the same relative position
  const newStart = anchorBarIndex - fraction * newCount;
  return clampChartWindow({ count: newCount, start: newStart }, total);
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
  return {
    index: candleIndex,
    x: candleX,
    y: 0, // Y is set by the caller from priceToY
    ohlc: { open: candle.open, high: candle.high, low: candle.low, close: candle.close, ts: candle.ts },
  };
}

export function getDistance(p1: { x: number; y: number }, p2: { x: number; y: number }): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.hypot(dx, dy);
}

export function getMidpoint(p1: { x: number; y: number }, p2: { x: number; y: number }): { x: number; y: number } {
  return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
}

/**
 * Convert a price to its Y coordinate within the plot bounds.
 */
export function priceToY(price: number, minPrice: number, maxPrice: number, plotTop: number, plotHeight: number): number {
  const span = maxPrice - minPrice;
  if (span <= 0) return plotTop + plotHeight / 2;
  const ratio = (price - minPrice) / span;
  return plotTop + plotHeight * (1 - ratio);
}

/**
 * Convert an index to its X coordinate within the plot bounds.
 */
export function indexToX(index: number, total: number, plotLeft: number, plotWidth: number): number {
  if (total <= 1) return plotLeft + plotWidth / 2;
  const step = plotWidth / total;
  return plotLeft + index * step + step / 2;
}
