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

export interface OutlookScenario {
  label: string;
  level: string;
  distancePoints: string;
  distancePercent: string;
}

export interface OutlookResult {
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  biasConfidence: 'Low' | 'Medium' | 'High';
  scenarios: [OutlookScenario, OutlookScenario] | null; // null if not enough levels
  invalidation: string | null; // null if not enough levels
  missingLevels: boolean;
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

/** Calculate distance in points and percent. */
function calcDistance(lastPrice: number, level: number): { points: string; percent: string } {
  const diff = level - lastPrice;
  const points = diff >= 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2);
  const percent = ((diff / lastPrice) * 100).toFixed(2);
  return { points, percent };
}

/** Build outlook from validated vision data only. No AI, no guessing. */
export function buildOutlook(vision: VisionResult): OutlookResult {
  const { trend, lastPrice, swingHighs, swingLows, axisMin, axisMax } = vision;

  // Filter validated levels (confidence !== 'low' and within axis range)
  const resistances = swingHighs
    .filter(h => h.confidence !== 'low')
    .filter(h => axisMin == null || axisMax == null || (h.price >= axisMin && h.price <= axisMax))
    .map(h => h.price)
    .sort((a, b) => a - b); // ascending: nearest resistance first

  const supports = swingLows
    .filter(l => l.confidence !== 'low')
    .filter(l => axisMin == null || axisMax == null || (l.price >= axisMin && l.price <= axisMax))
    .map(l => l.price)
    .sort((a, b) => b - a); // descending: nearest support first

  const last = lastPrice ?? null;

  // Need at least 1 resistance AND 1 support for an outlook
  if (resistances.length === 0 || supports.length === 0 || last == null) {
    return {
      bias: 'Neutral',
      biasConfidence: 'Low',
      scenarios: null,
      invalidation: null,
      missingLevels: true,
    };
  }

  const nearestResistance = resistances[0];
  const nearestSupport = supports[0];

  // Next levels (or axis bounds)
  const nextResistance = resistances[1] ?? axisMax ?? nearestResistance;
  const nextSupport = supports[1] ?? axisMin ?? nearestSupport;

  // Bias from trend + last price position relative to nearest levels
  let bias: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';
  let biasConfidence: 'Low' | 'Medium' | 'High' = 'Low';

  const hasTrend = trend !== 'range';
  const priceAboveMid = last > (nearestSupport + nearestResistance) / 2;
  const priceBelowMid = last < (nearestSupport + nearestResistance) / 2;

  // Check if trend, price position, and swing structure agree
  const trendAgreesWithPrice = (trend === 'up' && priceAboveMid) || (trend === 'down' && priceBelowMid);
  const structureAgrees = resistances.length >= 2 && supports.length >= 2;

  if (hasTrend && trendAgreesWithPrice && structureAgrees) {
    biasConfidence = 'High';
  } else if (hasTrend || (resistances.length > 0 && supports.length > 0)) {
    biasConfidence = 'Medium';
  } else {
    biasConfidence = 'Low';
  }

  if (trend === 'up') bias = 'Bullish';
  else if (trend === 'down') bias = 'Bearish';
  else bias = 'Neutral';

  // Build scenarios
  const resDist = calcDistance(last, nearestResistance);
  const nextResDist = calcDistance(last, nextResistance);
  const supDist = calcDistance(last, nearestSupport);
  const nextSupDist = calcDistance(last, nextSupport);

  const scenarios: [OutlookScenario, OutlookScenario] = [
    {
      label: `If price closes above ${formatPrice(nearestResistance)}`,
      level: `next area is ${formatPrice(nextResistance)}`,
      distancePoints: resDist.points,
      distancePercent: resDist.percent,
    },
    {
      label: `If price closes below ${formatPrice(nearestSupport)}`,
      level: `next area is ${formatPrice(nextSupport)}`,
      distancePoints: supDist.points,
      distancePercent: supDist.percent,
    },
  ];

  // Invalidation sentence
  const midLow = Math.min(nearestSupport, nearestResistance);
  const midHigh = Math.max(nearestSupport, nearestResistance);
  const invalidation = `A close back inside ${formatPrice(midLow)}-${formatPrice(midHigh)} means the range is intact.`;

  return {
    bias,
    biasConfidence,
    scenarios,
    invalidation,
    missingLevels: false,
  };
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