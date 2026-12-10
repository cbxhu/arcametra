/**
 * Pure helpers for rendering screenshot analysis results.
 * No JSX, no OCR, no calibration — just data formatting.
 */

export interface ZoneLike {
  type: string;
  top: number;
  bottom: number;
}

export interface LevelLike {
  type: string;
  price: number;
}

export interface SetupLike {
  direction: 'long' | 'short' | 'neutral';
  entry: number;
  stop: number;
  targets: number[];
  rr: number;
}

export interface EngineOutputLike {
  zones?: ZoneLike[];
  levels?: LevelLike[];
  setups?: SetupLike[];
}

export interface ScreenshotResultLike {
  analysis: {
    symbol: string;
    timeframe: string;
    result_json?: EngineOutputLike;
    explanation: string | null;
  };
  extractedLevels: {
    recentHigh: number | null;
    recentLow: number | null;
    currentPrice: number | null;
    trend: 'bullish' | 'bearish' | 'range';
  };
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

/** Detect max decimal places across an array of prices. */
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

/** Short label for a zone/level type. */
export function shortLabel(type: string): string {
  const k = (type ?? '').toLowerCase();
  if (k.includes('fvg') || k.includes('fair')) return 'FVG';
  if (k.includes('ob') || k.includes('order')) return 'Order Block';
  if (k.includes('breaker')) return 'Breaker';
  if (k.includes('eqh') || k.includes('equal high')) return 'Equal Highs';
  if (k.includes('eql') || k.includes('equal low')) return 'Equal Lows';
  if (k.includes('sweep')) return 'Liquidity Sweep';
  if (k.includes('bos') || k.includes('break of')) return 'BOS';
  if (k.includes('choch') || k.includes('change of')) return 'CHoCH';
  if (k.includes('eq') || k.includes('equilibrium')) return 'Equilibrium';
  if (k.includes('premium')) return 'Premium';
  if (k.includes('discount')) return 'Discount';
  if (k.includes('resistance')) return 'Resistance';
  if (k.includes('support')) return 'Support';
  if (k.includes('swing_high')) return 'Swing High';
  if (k.includes('swing_low')) return 'Swing Low';
  if (k.includes('session') || k.includes('pdh') || k.includes('pdl')) return 'Session Level';
  return 'Level';
}

/** One-line meaning for a zone/level type. */
export function levelMeaning(type: string): string {
  const k = (type ?? '').toLowerCase();
  if (k.includes('fvg') || k.includes('fair'))
    return 'Fair Value Gap — price may return to fill it.';
  if (k.includes('ob') || k.includes('order'))
    return 'Order Block — last opposing candle before an impulsive move.';
  if (k.includes('breaker'))
    return 'Breaker — failed order block that flipped roles.';
  if (k.includes('eqh'))
    return 'Equal Highs — liquidity at prior swing high.';
  if (k.includes('eql'))
    return 'Equal Lows — liquidity at prior swing low.';
  if (k.includes('sweep'))
    return 'Liquidity Sweep — wick beyond level, close back inside.';
  if (k.includes('bos'))
    return 'Break of Structure — trend continuation.';
  if (k.includes('choch'))
    return 'Change of Character — potential trend reversal.';
  if (k.includes('eq') || k.includes('equilibrium'))
    return 'Equilibrium — midpoint of the dealing range.';
  if (k.includes('premium'))
    return 'Premium — upper half of dealing range (look to sell).';
  if (k.includes('discount'))
    return 'Discount — lower half of dealing range (look to buy).';
  if (k.includes('resistance'))
    return 'Resistance — price has struggled to break above.';
  if (k.includes('support'))
    return 'Support — price has struggled to break below.';
  if (k.includes('swing_high'))
    return 'Swing High — prior peak where selling emerged.';
  if (k.includes('swing_low'))
    return 'Swing Low — prior trough where buying emerged.';
  if (k.includes('session') || k.includes('pdh') || k.includes('pdl'))
    return 'Session Level — prior day/week high or low.';
  return 'Technical level from the chart.';
}

/** Color for a zone/level type (same palette as the chart page). */
export function levelColor(type: string): string {
  const k = (type ?? '').toLowerCase();
  if (k.includes('fvg') || k.includes('fair')) return '#22c55e';
  if (k.includes('ob') || k.includes('order')) return '#f97316';
  if (k.includes('breaker')) return '#3b82f6';
  return '#94a3b8';
}

/** Build key levels list: zones + levels, sorted high to low, max 8. */
export function buildKeyLevels(
  result: ScreenshotResultLike,
  decimals?: number,
): {
  label: string;
  price: string;
  color: string;
  meaning: string;
  sortPrice: number;
}[] {
  const eng = result.analysis.result_json;
  const currentPrice = result.extractedLevels.currentPrice ?? 0;
  const items: {
    label: string;
    price: string;
    color: string;
    meaning: string;
    sortPrice: number;
  }[] = [];

  if (eng?.zones) {
    for (const z of eng.zones) {
      if (!Number.isFinite(z.top) || !Number.isFinite(z.bottom) || z.top <= z.bottom) continue;
      items.push({
        label: shortLabel(z.type),
        price: `${formatPrice(z.bottom, decimals)} – ${formatPrice(z.top, decimals)}`,
        color: levelColor(z.type),
        meaning: levelMeaning(z.type),
        sortPrice: (z.top + z.bottom) / 2,
      });
    }
  }

  if (eng?.levels) {
    for (const l of eng.levels) {
      if (!Number.isFinite(l.price)) continue;
      items.push({
        label: shortLabel(l.type),
        price: formatPrice(l.price, decimals),
        color: levelColor(l.type),
        meaning: levelMeaning(l.type),
        sortPrice: l.price,
      });
    }
  }

  items.sort((a, b) => b.sortPrice - a.sortPrice);
  return items.slice(0, 8);
}

/** Best valid setup with RR >= 2. */
export function findValidSetup(
  result: ScreenshotResultLike,
  minRr = 2,
): SetupLike | null {
  const eng = result.analysis.result_json;
  return (
    eng?.setups?.find(
      (s) =>
        Number.isFinite(s.rr) && s.rr >= minRr && Number.isFinite(s.entry) && Number.isFinite(s.stop) && s.targets.length > 0,
    ) ?? null
  );
}

/** Bias sentence from trend. */
export function biasSentence(trend: string): string {
  if (trend === 'bullish') return 'Price is trending upward with higher highs and higher lows.';
  if (trend === 'bearish') return 'Price is trending downward with lower highs and lower lows.';
  return 'Price is moving sideways in a range.';
}

/** Truncate explanation to max 5 sentences. */
export function shortExplanation(text: string | null): string {
  if (!text) return '';
  return text
    .split(/(?<=[.!?])\s+/)
    .slice(0, 5)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');
}
