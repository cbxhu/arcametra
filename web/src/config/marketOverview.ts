/**
 * Market Overview Configuration (Web mirror)
 *
 * Single source of truth for the 7 markets displayed on the Analysis page.
 * This mirrors the server config for client-side rendering.
 */

export interface MarketConfig {
  /** Internal market key (used in URLs, caching, API params). */
  key: string;
  /** Human-readable display name. */
  label: string;
  /** TradingView symbol for the free Advanced Chart widget. */
  tvSymbol: string;
  /** Data provider symbol for fetching candles (if applicable). */
  providerSymbol?: string;
  /** Exchange symbol for crypto markets. */
  exchangeSymbol?: string;
  /** Whether this market uses external data provider (true) or exchange (false). */
  usesProvider: boolean;
  /** Market category for grouping/display. */
  category: 'metal' | 'energy' | 'crypto' | 'forex';
  /** Trading hours note for UI (optional). */
  tradingHours?: string;
}

export const MARKET_CONFIGS: MarketConfig[] = [
  {
    key: 'XAUUSD',
    label: 'Gold',
    tvSymbol: 'OANDA:XAUUSD',
    providerSymbol: 'XAU/USD',
    usesProvider: true,
    category: 'metal',
    tradingHours: 'Sun 22:00 – Fri 22:00 UTC',
  },
  {
    key: 'USOIL',
    label: 'Crude Oil',
    tvSymbol: 'TVC:USOIL',
    providerSymbol: 'WTI',
    usesProvider: true,
    category: 'energy',
    tradingHours: 'Sun 22:00 – Fri 22:00 UTC',
  },
  {
    key: 'BTCUSD',
    label: 'Bitcoin',
    tvSymbol: 'BINANCE:BTCUSDT',
    exchangeSymbol: 'BTCUSDT',
    usesProvider: false,
    category: 'crypto',
    tradingHours: '24/7',
  },
  {
    key: 'ETHUSD',
    label: 'Ethereum',
    tvSymbol: 'BINANCE:ETHUSDT',
    exchangeSymbol: 'ETHUSDT',
    usesProvider: false,
    category: 'crypto',
    tradingHours: '24/7',
  },
  {
    key: 'EURUSD',
    label: 'EUR/USD',
    tvSymbol: 'FX:EURUSD',
    providerSymbol: 'EUR/USD',
    usesProvider: true,
    category: 'forex',
    tradingHours: 'Sun 22:00 – Fri 22:00 UTC',
  },
  {
    key: 'USDJPY',
    label: 'USD/JPY',
    tvSymbol: 'FX:USDJPY',
    providerSymbol: 'USD/JPY',
    usesProvider: true,
    category: 'forex',
    tradingHours: 'Sun 22:00 – Fri 22:00 UTC',
  },
  {
    key: 'GBPUSD',
    label: 'GBP/USD',
    tvSymbol: 'FX:GBPUSD',
    providerSymbol: 'GBP/USD',
    usesProvider: true,
    category: 'forex',
    tradingHours: 'Sun 22:00 – Fri 22:00 UTC',
  },
];

export const DEFAULT_MARKET_KEY = 'XAUUSD';

export function getMarketConfig(key: string): MarketConfig | undefined {
  return MARKET_CONFIGS.find((m) => m.key === key);
}

export function getMarketConfigByTvSymbol(tvSymbol: string): MarketConfig | undefined {
  return MARKET_CONFIGS.find((m) => m.tvSymbol === tvSymbol);
}

export function getAllMarketKeys(): string[] {
  return MARKET_CONFIGS.map((m) => m.key);
}

export function isValidMarketKey(key: string): boolean {
  return MARKET_CONFIGS.some((m) => m.key === key);
}