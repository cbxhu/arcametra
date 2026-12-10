/**
 * Pure helpers for rendering screenshot analysis results.
 * No JSX, no OCR, no calibration — just data formatting.
 */

export interface VisionSwingPoint {
  price: number;
  confidence: 'low' | 'medium' | 'high';
}

export interface VisionResult {
  symbol: string;
  timeframe: string | null;
  lastPrice: number | null;
  axisMin: number | null;
  axisMax: number | null;
  swingHighs: VisionSwingPoint[];
  swingLows: VisionSwingPoint[];
  trend: 'up' | 'down' | 'range';
}

/** Format a price with auto-detected decimals from magnitude. */
export function formatPrice(price: number, decimals?: number): string {
  if (!Number.isFinite(price)) return '-';
  if (decimals == null) {
    const abs = Math.abs(price);
    if (abs >= 1000) decimals = 0;
    else if (abs >= 100) decimals = 1;
    else if (abs >= 10) decimals = 2;
    else decimals = 3;
  }
  return price.toFixed(decimals);
}

/** Build key prices list from vision data: swing highs (resistance), swing lows (support), last price. Max 6. */
export function buildKeyPrices(vision: VisionResult): {
  label: string;
  price: string;
  color: string;
  sortPrice: number;
  isCurrent: boolean;
}[] {
  const items: {
    label: string;
    price: string;
    color: string;
    sortPrice: number;
    isCurrent: boolean;
  }[] = [];

  const currentPrice = vision.lastPrice;
  const axisMin = vision.axisMin;
  const axisMax = vision.axisMax;

  // Swing highs -> "Possible resistance"
  for (const h of vision.swingHighs) {
    if (h.confidence === 'low') continue;
    // Validate against axis range (defense in depth - server already validates)
    if (axisMin != null && axisMax != null && (h.price < axisMin || h.price > axisMax)) continue;
    items.push({
      label: 'Possible resistance',
      price: formatPrice(h.price),
      color: '#ef4444',
      sortPrice: h.price,
      isCurrent: false,
    });
  }

  // Swing lows -> "Possible support"
  for (const l of vision.swingLows) {
    if (l.confidence === 'low') continue;
    // Validate against axis range (defense in depth - server already validates)
    if (axisMin != null && axisMax != null && (l.price < axisMin || l.price > axisMax)) continue;
    items.push({
      label: 'Possible support',
      price: formatPrice(l.price),
      color: '#22c55e',
      sortPrice: l.price,
      isCurrent: false,
    });
  }

  // Current price
  if (currentPrice != null && Number.isFinite(currentPrice)) {
    items.push({
      label: 'Last price',
      price: formatPrice(currentPrice),
      color: '#3b82f6',
      sortPrice: currentPrice,
      isCurrent: true,
    });
  }

  // Sort high to low
  items.sort((a, b) => b.sortPrice - a.sortPrice);

  return items.slice(0, 6);
}

/** Bias label from trend. */
export function biasLabel(trend: string): string {
  const k = (trend ?? '').toLowerCase();
  if (k === 'up' || k === 'bullish') return 'Bullish';
  if (k === 'down' || k === 'bearish') return 'Bearish';
  return 'Range';
}

/** Bias sentence from trend. */
export function biasSentence(trend: string): string {
  const k = (trend ?? '').toLowerCase();
  if (k === 'up' || k === 'bullish') return 'The visible candles form an uptrend with higher highs and higher lows.';
  if (k === 'down' || k === 'bearish') return 'The visible candles form a downtrend with lower highs and lower lows.';
  return 'The visible candles are moving sideways in a range.';
}

/** Bias color from trend. */
export function biasColor(trend: string): string {
  const k = (trend ?? '').toLowerCase();
  if (k === 'up' || k === 'bullish') return '#22c55e';
  if (k === 'down' || k === 'bearish') return '#ef4444';
  return '#f59e0b';
}