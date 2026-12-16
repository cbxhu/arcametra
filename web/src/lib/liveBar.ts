export interface Bar { time: number; open: number; high: number; low: number; close: number }

export const TF_SECONDS: Record<string, number> = { '1m': 60, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };

/** Apply a tick (epoch seconds) to the last bar. Returns null for out-of-order ticks. */
export function applyTick(last: Bar, price: number, timeSec: number, tfSec: number): Bar | null {
  // Offsets from the last bar keep data source's own bar alignment
  const time = last.time + Math.floor((timeSec - last.time) / tfSec) * tfSec;
  if (time < last.time) return null;
  if (time === last.time) {
    return { time, open: last.open, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price };
  }
  return { time, open: price, high: price, low: price, close: price };
}
