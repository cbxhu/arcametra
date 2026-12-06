export const SUPPORTED_SYMBOLS = ['XAUUSD', 'BTCUSDT', 'ETHUSDT'] as const;
export type SupportedSymbol = (typeof SUPPORTED_SYMBOLS)[number];

export const SUPPORTED_TIMEFRAMES = ['15m', '1h', '4h', '1d'] as const;
export type SupportedTimeframe = (typeof SUPPORTED_TIMEFRAMES)[number];

export function isSupportedSymbol(value: unknown): value is SupportedSymbol {
  return typeof value === 'string' && (SUPPORTED_SYMBOLS as readonly string[]).includes(value);
}

export function isSupportedTimeframe(value: unknown): value is SupportedTimeframe {
  return typeof value === 'string' && (SUPPORTED_TIMEFRAMES as readonly string[]).includes(value);
}
