/**
 * Market Overview Configuration
 *
 * Single source of truth for the 7 markets displayed on the Analysis page.
 * Each entry maps a market key to its TradingView symbol, Twelve Data symbol,
 * and display metadata.
 */

export interface MarketConfig {
  /** Internal market key (used in URLs, caching, API params). */
  key: string;
  /** Human-readable display name. */
  label: string;
  /** TradingView symbol for the free Advanced Chart widget. */
  tvSymbol: string;
  /** Twelve Data symbol for fetching candles (if applicable). */
  twelveDataSymbol?: string;
  /** Binance/Exchange symbol for crypto markets. */
  binanceSymbol?: string;
  /** Whether this market uses Twelve Data (true) or Binance (false). */
  usesTwelveData: boolean;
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
    twelveDataSymbol: 'XAU/USD',
    usesTwelveData: true,
    category: 'metal',
    tradingHours: 'Sun 22:00 – Fri 22:00 UTC',
  },
  {
    key: 'USOIL',
    label: 'Crude Oil',
    tvSymbol: 'TVC:USOIL',
    twelveDataSymbol: 'WTI',
    usesTwelveData: true,
    category: 'energy',
    tradingHours: 'Sun 22:00 – Fri 22:00 UTC',
  },
  {
    key: 'BTCUSD',
    label: 'Bitcoin',
    tvSymbol: 'BINANCE:BTCUSDT',
    binanceSymbol: 'BTCUSDT',
    usesTwelveData: false,
    category: 'crypto',
    tradingHours: '24/7',
  },
  {
    key: 'ETHUSD',
    label: 'Ethereum',
    tvSymbol: 'BINANCE:ETHUSDT',
    binanceSymbol: 'ETHUSDT',
    usesTwelveData: false,
    category: 'crypto',
    tradingHours: '24/7',
  },
  {
    key: 'EURUSD',
    label: 'EUR/USD',
    tvSymbol: 'FX:EURUSD',
    twelveDataSymbol: 'EUR/USD',
    usesTwelveData: true,
    category: 'forex',
    tradingHours: 'Sun 22:00 – Fri 22:00 UTC',
  },
  {
    key: 'USDJPY',
    label: 'USD/JPY',
    tvSymbol: 'FX:USDJPY',
    twelveDataSymbol: 'USD/JPY',
    usesTwelveData: true,
    category: 'forex',
    tradingHours: 'Sun 22:00 – Fri 22:00 UTC',
  },
  {
    key: 'GBPUSD',
    label: 'GBP/USD',
    tvSymbol: 'FX:GBPUSD',
    twelveDataSymbol: 'GBP/USD',
    usesTwelveData: true,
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