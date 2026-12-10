/**
 * Pure price-to-Y and Y-to-price mapping functions for screenshot calibration.
 *
 * Supports linear and logarithmic scales. Used to convert ICT/SMC price levels
 * (from the engine output) into pixel Y positions on the uploaded screenshot,
 * based on a two-point calibration provided by the user.
 *
 * All functions are pure: no side effects, deterministic output.
 */

/** Two-point calibration provided by the user. */
export interface PriceCalibration {
  /** Y pixel of first calibration point (0 = top of image). */
  y1: number;
  /** Price at first calibration point. */
  price1: number;
  /** Y pixel of second calibration point (0 = top of image). */
  y2: number;
  /** Price at second calibration point. */
  price2: number;
  /** Whether to use logarithmic scale. */
  logScale: boolean;
}

/** Result of priceToY / yToPrice with clamping info. */
export interface PriceMappingResult {
  /** Computed Y pixel (0 = top of image) or price value. */
  value: number;
  /** True if the input was outside the calibration range and was clamped. */
  clamped: boolean;
}

/**
 * Create a calibration object from two points.
 * Returns null if the points are invalid (same Y, same price, or non-finite).
 */
export function createCalibration(
  y1: number,
  price1: number,
  y2: number,
  price2: number,
  logScale = false,
): PriceCalibration | null {
  if (!Number.isFinite(y1) || !Number.isFinite(price1)) return null;
  if (!Number.isFinite(y2) || !Number.isFinite(price2)) return null;
  if (price1 <= 0 || price2 <= 0) return null; // prices must be positive
  if (y1 === y2) return null; // cannot calibrate with same Y position
  if (price1 === price2) return null; // cannot calibrate with same price
  return { y1, price1, y2, price2, logScale };
}

/**
 * Validate a calibration object.
 */
export function isValidCalibration(cal: PriceCalibration | null): boolean {
  if (!cal) return false;
  return (
    Number.isFinite(cal.y1) &&
    Number.isFinite(cal.price1) &&
    Number.isFinite(cal.y2) &&
    Number.isFinite(cal.price2) &&
    cal.price1 > 0 &&
    cal.price2 > 0 &&
    cal.y1 !== cal.y2 &&
    cal.price1 !== cal.price2
  );
}

/**
 * Map a price to a Y pixel position using the calibration.
 * Y=0 is the top of the image; higher Y = lower on the image.
 * For linear scale: price decreases as Y increases (price axis goes down).
 * For log scale: uses logarithmic interpolation between the two points.
 * Values outside the [price1, price2] range are clamped to the nearest point.
 */
export function priceToY(
  price: number,
  cal: PriceCalibration,
): PriceMappingResult {
  if (!isValidCalibration(cal)) {
    return { value: 0, clamped: false };
  }
  if (!Number.isFinite(price) || price <= 0) {
    return { value: 0, clamped: false };
  }

  const { y1, price1, y2, price2, logScale } = cal;

  if (logScale) {
    // Logarithmic interpolation
    const logP1 = Math.log(price1);
    const logP2 = Math.log(price2);
    const logP = Math.log(price);

    const t = (logP - logP1) / (logP2 - logP1);
    let y = y1 + t * (y2 - y1);

    // Clamp to calibration range
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const clamped = y < minY || y > maxY;
    y = Math.min(maxY, Math.max(minY, y));

    return { value: y, clamped };
  }

  // Linear interpolation
  const t = (price - price1) / (price2 - price1);
  let y = y1 + t * (y2 - y1);

  // Clamp to calibration range
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const clamped = y < minY || y > maxY;
  y = Math.min(maxY, Math.max(minY, y));

  return { value: y, clamped };
}

/**
 * Map a Y pixel position to a price using the calibration.
 * Inverse of priceToY. Values outside the [y1, y2] range are clamped.
 */
export function yToPrice(y: number, cal: PriceCalibration): PriceMappingResult {
  if (!isValidCalibration(cal)) {
    return { value: 0, clamped: false };
  }
  if (!Number.isFinite(y)) {
    return { value: 0, clamped: false };
  }

  const { y1, price1, y2, price2, logScale } = cal;

  // Clamp Y to calibration range
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const clampedY = Math.min(maxY, Math.max(minY, y));
  const clamped = clampedY !== y;

  if (logScale) {
    const logP1 = Math.log(price1);
    const logP2 = Math.log(price2);
    const t = (clampedY - y1) / (y2 - y1);
    const logP = logP1 + t * (logP2 - logP1);
    return { value: Math.exp(logP), clamped };
  }

  const t = (clampedY - y1) / (y2 - y1);
  const price = price1 + t * (price2 - price1);
  return { value: price, clamped };
}

/**
 * Format a price for display with appropriate precision.
 * If `decimals` is provided, uses that exact number of decimal places.
 * Otherwise auto-detects from price magnitude:
 *   >= 1000: 0 decimals
 *   >= 100:  1 decimal
 *   >= 10:   2 decimals
 *   < 10:    3 decimals
 */
export function formatPrice(price: number, decimals?: number): string {
  if (!Number.isFinite(price)) return '-';
  const d = decimals != null ? decimals : autoDecimals(price);
  return price.toFixed(d);
}

/** Auto-detect decimal places from price magnitude (fallback when axis decimals unknown). */
function autoDecimals(price: number): number {
  const abs = Math.abs(price);
  if (abs >= 1000) return 0;
  if (abs >= 100) return 1;
  if (abs >= 10) return 2;
  return 3;
}

/**
 * Detect the number of decimal places used on a price axis from a set of observed prices.
 * Returns the maximum decimal places found across all prices (e.g. gold=2, forex=4-5, crypto=varies).
 * Returns 0 if no prices have decimals.
 */
export function detectDecimals(prices: number[]): number {
  let maxDecimals = 0;
  for (const p of prices) {
    if (!Number.isFinite(p)) continue;
    const str = p.toString();
    const dotIdx = str.indexOf('.');
    if (dotIdx === -1) continue;
    const decimals = str.length - dotIdx - 1;
    if (decimals > maxDecimals) maxDecimals = decimals;
  }
  return maxDecimals;
}

/** One OCR-detected axis label: price value + vertical pixel center. */
export interface OcrAxisLabel {
  price: number;
  y: number; // 0 = top of image
  text: string; // raw OCR text
}

/** Result of fitting price vs y. */
export interface AxisFit {
  calibration: PriceCalibration;
  rSquared: number;
  labelCount: number;
  method: 'linear' | 'log';
  minPrice: number;
  maxPrice: number;
}

/** Strip non-numeric characters and parse a price from OCR text. */
export function parsePriceFromText(text: string): number | null {
  // Keep digits, dots, commas, minus.
  const cleaned = text.replace(/[^0-9.,-]/g, '');
  // Remove thousands separators (commas between digits).
  const noCommas = cleaned.replace(/,/g, '');
  const n = Number(noCommas);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * Least-squares linear regression of price (x) on y (y).
 * Returns slope, intercept, and R².
 */
function linearRegression(
  xs: number[],
  ys: number[],
): { slope: number; intercept: number; rSquared: number } | null {
  const n = xs.length;
  if (n < 2) return null;

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;
  let sumY2 = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
    sumXY += xs[i] * ys[i];
    sumX2 += xs[i] * xs[i];
    sumY2 += ys[i] * ys[i];
  }

  const denom = n * sumX2 - sumX * sumX;
  if (Math.abs(denom) < 1e-12) return null;

  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;

  // R²
  const meanY = sumY / n;
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    const pred = slope * xs[i] + intercept;
    ssRes += (ys[i] - pred) ** 2;
    ssTot += (ys[i] - meanY) ** 2;
  }
  const rSquared = ssTot === 0 ? 1 : 1 - ssRes / ssTot;

  return { slope, intercept, rSquared };
}

/**
 * Robust linear fit: try all points first, then try dropping each point
 * individually (up to `maxDrops` total) and keep the subset with the best
 * R² above 0.999. This avoids the problem where one outlier pulls the
 * regression line toward itself and makes good points look like outliers.
 */
function robustLinearFit(
  xs: number[],
  ys: number[],
  maxDrops = 2,
): { fit: { slope: number; intercept: number; rSquared: number }; keptIdx: number[] } | null {
  const n = xs.length;

  // Helper: fit on a subset of indices, return fit + indices.
  const fitOn = (idx: number[]): { fit: { slope: number; intercept: number; rSquared: number } } | null => {
    if (idx.length < 2) return null;
    const subX = idx.map((i) => xs[i]);
    const subY = idx.map((i) => ys[i]);
    const fit = linearRegression(subX, subY);
    if (!fit) return null;
    return { fit };
  };

  // Try all points first.
  let best: { fit: { slope: number; intercept: number; rSquared: number }; keptIdx: number[] } | null = null;
  const allFit = fitOn(xs.map((_, i) => i));
  if (allFit && allFit.fit.rSquared > 0.999) {
    return { fit: allFit.fit, keptIdx: xs.map((_, i) => i) };
  }

  // Try dropping 1 point at a time, then 2 points (up to maxDrops).
  for (let drops = 1; drops <= maxDrops && n - drops >= 4; drops++) {
    const indices = xs.map((_, i) => i);
    const combos = drops === 1
      ? indices.map((i) => [i])
      : drops === 2
        ? indices.flatMap((i, ai) => indices.slice(ai + 1).map((j) => [i, j] as [number, number]))
        : [];

    let bestForThisDrop: { fit: { slope: number; intercept: number; rSquared: number }; keptIdx: number[] } | null = null;

    for (const dropIdx of combos) {
      const dropSet = new Set(dropIdx);
      const kept = indices.filter((i) => !dropSet.has(i));
      const res = fitOn(kept);
      if (!res) continue;
      if (res.fit.rSquared > 0.999) {
        if (!bestForThisDrop || res.fit.rSquared > bestForThisDrop.fit.rSquared) {
          bestForThisDrop = { fit: res.fit, keptIdx: kept };
        }
      }
    }

    if (bestForThisDrop) return bestForThisDrop;
  }

  return null;
}

/**
 * Fit price vs y from OCR axis labels.
 * Tries linear fit first (with robust outlier removal), then log fit.
 * Requires at least 4 labels and R² > 0.999.
 * Returns null if neither fit is good enough.
 */
export function fitAxis(labels: OcrAxisLabel[]): AxisFit | null {
  if (labels.length < 4) return null;

  const xs = labels.map((l) => l.price);
  const ys = labels.map((l) => l.y);

  // --- Linear fit with robust outlier removal ---
  const linearResult = robustLinearFit(xs, ys);
  if (linearResult) {
    const { fit, keptIdx } = linearResult;
    // Build calibration: map price -> y using two extreme points
    const sorted = keptIdx
      .map((i) => ({ price: xs[i], y: ys[i] }))
      .sort((a, b) => a.price - b.price);
    const low = sorted[0];
    const high = sorted[sorted.length - 1];
    const cal: PriceCalibration = {
      y1: low.y,
      price1: low.price,
      y2: high.y,
      price2: high.price,
      logScale: false,
    };
    return {
      calibration: cal,
      rSquared: fit.rSquared,
      labelCount: keptIdx.length,
      method: 'linear',
      minPrice: low.price,
      maxPrice: high.price,
    };
  }

  // --- Log fit: regress log(price) vs y ---
  const logXs = xs.map((p) => Math.log(p));
  const logResult = robustLinearFit(logXs, ys);
  if (logResult) {
    const { fit, keptIdx } = logResult;
    const sorted = keptIdx
      .map((i) => ({ price: Math.exp(logXs[i]), y: ys[i] }))
      .sort((a, b) => a.price - b.price);
    const low = sorted[0];
    const high = sorted[sorted.length - 1];
    const cal: PriceCalibration = {
      y1: low.y,
      price1: low.price,
      y2: high.y,
      price2: high.price,
      logScale: true,
    };
    return {
      calibration: cal,
      rSquared: fit.rSquared,
      labelCount: keptIdx.length,
      method: 'log',
      minPrice: low.price,
      maxPrice: high.price,
    };
  }

  return null;
}
