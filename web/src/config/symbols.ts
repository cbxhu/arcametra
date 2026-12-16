export interface SymbolEntry {
  symbol: string;
  label: string;
  category: 'commodity' | 'crypto-major' | 'forex';
  source: 'provider';
}

/**
 * 7-market overview symbols — all powered by market data providers
 *
 * Covers: Gold, Crude Oil, BTC, ETH, EURUSD, GBPUSD, USDJPY
 * All symbols use market data providers (free, no API key, CORS open)
 */
export const MARKET_OVERVIEW_SYMBOLS: SymbolEntry[] = [
  // Commodities
  { symbol: 'XAUUSD', label: 'Gold', category: 'commodity', source: 'provider' },
  { symbol: 'USOIL', label: 'Crude Oil', category: 'commodity', source: 'provider' },

  // Crypto
  { symbol: 'BTCUSD', label: 'Bitcoin', category: 'crypto-major', source: 'provider' },
  { symbol: 'ETHUSD', label: 'Ethereum', category: 'crypto-major', source: 'provider' },

  // Forex
  { symbol: 'EURUSD', label: 'EUR/USD', category: 'forex', source: 'provider' },
  { symbol: 'GBPUSD', label: 'GBP/USD', category: 'forex', source: 'provider' },
  { symbol: 'USDJPY', label: 'USD/JPY', category: 'forex', source: 'provider' },
];

export const DEFAULT_SYMBOL = 'XAUUSD';

export const SUPPORTED_SYMBOLS = MARKET_OVERVIEW_SYMBOLS.map((s) => s.symbol);

export function getSymbolLabel(symbol: string): string {
  const entry = MARKET_OVERVIEW_SYMBOLS.find((s) => s.symbol === symbol);
  return entry?.label ?? symbol;
}

export function getSymbolCategory(symbol: string): SymbolEntry['category'] | undefined {
  return MARKET_OVERVIEW_SYMBOLS.find((s) => s.symbol === symbol)?.category;
}

export function getSymbolSource(symbol: string): SymbolEntry['source'] | undefined {
  return MARKET_OVERVIEW_SYMBOLS.find((s) => s.symbol === symbol)?.source;
}

export function isSupportedSymbol(symbol: string): boolean {
  return SUPPORTED_SYMBOLS.includes(symbol as any);
}