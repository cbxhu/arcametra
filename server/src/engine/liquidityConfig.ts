/**
 * Liquidity Pool Configuration
 *
 * Centralized constants for the top-down liquidity model.
 * No magic numbers in the engine logic — all weights and thresholds here.
 */

export interface LiquidityConfig {
  /** Liquidity pool weights by timeframe (higher = more liquidity) */
  poolWeights: Record<string, number>;

  /** 15m internal trigger weight (not a true pool) */
  internalTriggerWeight: number;

  /** Equal highs/lows cluster tolerance as fraction of ATR */
  equalClusterToleranceAtrFraction: number;

  /** Minimum ATR multiplier for equal cluster tolerance */
  equalClusterMinAtrMultiplier: number;

  /** Bonus weight per additional touch on an equal high/low cluster */
  touchBonusWeight: number;

  /** Minimum number of touches for equal highs/lows to form a cluster */
  minEqualTouches: number;

  /** Minimum 1D candles required for valid bias */
  min1dBarsForBias: number;

  /** Lookback caps per timeframe */
  lookbackCaps: Record<string, number>;

  /** Session definitions for session high/low liquidity pools */
  sessions: {
    asia: { start: string; end: string };
    london: { start: string; end: string };
    newYork: { start: string; end: string };
  };
}

/** Default configuration — single source of truth for all liquidity logic */
export const DEFAULT_LIQUIDITY_CONFIG: LiquidityConfig = {
  poolWeights: {
    '1d': 4,
    '4h': 3,
    '1h': 2,
  },
  internalTriggerWeight: 0.5,
  equalClusterToleranceAtrFraction: 0.25,
  equalClusterMinAtrMultiplier: 0.0005,
  touchBonusWeight: 0.5,
  minEqualTouches: 2,
  min1dBarsForBias: 60,
  lookbackCaps: {
    '15m': 500,
    '1h': 500,
    '4h': 500,
    '1d': 500,
  },
  sessions: {
    asia: { start: '00:00', end: '08:00' },
    london: { start: '08:00', end: '16:00' },
    newYork: { start: '13:00', end: '21:00' },
  },
};

/** Get weight for a timeframe, defaulting to 0 for unknown */
export function getPoolWeight(tf: string, config = DEFAULT_LIQUIDITY_CONFIG): number {
  return config.poolWeights[tf] ?? 0;
}

/** Get lookback cap for a timeframe */
export function getLookbackCap(tf: string, config = DEFAULT_LIQUIDITY_CONFIG): number {
  return config.lookbackCaps[tf] ?? 500;
}