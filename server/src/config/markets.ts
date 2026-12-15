import {
  CRYPTO_SYMBOLS,
  DEFAULT_SYMBOL,
  SUPPORTED_SYMBOLS,
  getSymbolLabel,
  getSymbolCategory,
  getSymbolSource,
  isSupportedSymbol as isCryptoSymbol,
} from './symbols.js';

export const SUPPORTED_TIMEFRAMES = ['1m', '15m', '1h', '4h', '1d'] as const;
export type SupportedTimeframe = (typeof SUPPORTED_TIMEFRAMES)[number];

export type SupportedSymbol = (typeof SUPPORTED_SYMBOLS)[number];
export const DEFAULT_SUPPORTED_SYMBOL = DEFAULT_SYMBOL;

export function isSupportedSymbol(value: unknown): value is SupportedSymbol {
  return typeof value === 'string' && (SUPPORTED_SYMBOLS as readonly string[]).includes(value);
}

export function isSupportedTimeframe(value: unknown): value is SupportedTimeframe {
  return typeof value === 'string' && (SUPPORTED_TIMEFRAMES as readonly string[]).includes(value);
}

export { CRYPTO_SYMBOLS, SUPPORTED_SYMBOLS, getSymbolLabel, getSymbolCategory, getSymbolSource };

/**
 * Market-to-symbol configuration for the 7-market overview.
 * Single source of truth for both server and web.
 * Uses TradingView free feeds only (no paid keys required).
 */

export interface MarketConfig {
  id: string;
  label: string;
  tradingViewSymbol: string;
  category: 'metal' | 'energy' | 'crypto' | 'forex';
  engineEnabled: boolean;
  twelveDataSymbol?: string;
  binanceSymbol?: string;
  coinbaseSymbol?: string;
  marketHours?: {
    open: string; // UTC HH:MM
    close: string; // UTC HH:MM
    days: number[]; // 0=Sun, 6=Sat
  };
}

export const MARKETS: MarketConfig[] = [
  {
    id: 'XAUUSD',
    label: 'Gold',
    tradingViewSymbol: 'OANDA:XAUUSD',
    category: 'metal',
    engineEnabled: true,
    twelveDataSymbol: 'XAU/USD',
    marketHours: { open: '22:00', close: '21:00', days: [1, 2, 3, 4, 5] }, // Mon-Fri 22:00-21:00 UTC
  },
  {
    id: 'USOIL',
    label: 'Crude Oil',
    tradingViewSymbol: 'TVC:USOIL',
    category: 'energy',
    engineEnabled: true,
    twelveDataSymbol: 'WTI',
    marketHours: { open: '22:00', close: '21:00', days: [1, 2, 3, 4, 5] }, // Mon-Fri 22:00-21:00 UTC
  },
  {
    id: 'BTCUSD',
    label: 'Bitcoin',
    tradingViewSymbol: 'BINANCE:BTCUSDT',
    category: 'crypto',
    engineEnabled: true,
    binanceSymbol: 'BTCUSDT',
    coinbaseSymbol: 'BTC-USD',
  },
  {
    id: 'ETHUSD',
    label: 'Ethereum',
    tradingViewSymbol: 'BINANCE:ETHUSDT',
    category: 'crypto',
    engineEnabled: true,
    binanceSymbol: 'ETHUSDT',
    coinbaseSymbol: 'ETH-USD',
  },
  {
    id: 'EURUSD',
    label: 'EUR/USD',
    tradingViewSymbol: 'FX:EURUSD',
    category: 'forex',
    engineEnabled: true,
    twelveDataSymbol: 'EUR/USD',
    marketHours: { open: '22:00', close: '21:00', days: [1, 2, 3, 4, 5] }, // Mon-Fri 22:00-21:00 UTC
  },
  {
    id: 'USDJPY',
    label: 'USD/JPY',
    tradingViewSymbol: 'FX:USDJPY',
    category: 'forex',
    engineEnabled: true,
    twelveDataSymbol: 'USD/JPY',
    marketHours: { open: '22:00', close: '21:00', days: [1, 2, 3, 4, 5] }, // Mon-Fri 22:00-21:00 UTC
  },
  {
    id: 'GBPUSD',
    label: 'GBP/USD',
    tradingViewSymbol: 'FX:GBPUSD',
    category: 'forex',
    engineEnabled: true,
    twelveDataSymbol: 'GBP/USD',
    marketHours: { open: '22:00', close: '21:00', days: [1, 2, 3, 4, 5] }, // Mon-Fri 22:00-21:00 UTC
  },
];

export const MARKETS_BY_ID = new Map(MARKETS.map(m => [m.id, m]));

export function getMarketConfig(id: string): MarketConfig | undefined {
  return MARKETS_BY_ID.get(id);
}

export const DEFAULT_MARKET = 'XAUUSD';

export function isMarketOpen(config: MarketConfig, now = new Date()): boolean {
  if (!config.marketHours) return true; // 24/7 markets (crypto)
  const day = now.getUTCDay();
  if (!config.marketHours.days.includes(day)) return false;
  const [openH, openM] = config.marketHours.open.split(':').map(Number);
  const [closeH, closeM] = config.marketHours.close.split(':').map(Number);
  const openMinutes = openH * 60 + openM;
  const closeMinutes = closeH * 60 + closeM;
  const nowMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (openMinutes < closeMinutes) {
    return nowMinutes >= openMinutes && nowMinutes < closeMinutes;
  }
  // Overnight session (e.g., 22:00-21:00)
  return nowMinutes >= openMinutes || nowMinutes < closeMinutes;
}

export function getEngineMarkets(): MarketConfig[] {
  return MARKETS.filter(m => m.engineEnabled);
}