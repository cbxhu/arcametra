export interface SymbolEntry {
  symbol: string;
  label: string;
  category: 'crypto-major' | 'crypto-large-cap' | 'tokenized-commodity' | 'fx-proxy';
  source: 'binance' | 'coinbase';
}

/**
 * Supported watchlist symbols — 20 crypto + optional free-data symbols.
 *
 * XAUUSD (gold) has been removed. All symbols are crypto pairs traded on
 * Binance (primary) with Coinbase as fallback.
 *
 * Free-data symbols (PAXGUSDT, EURUSDT, GBPUSDT) are only added when the
 * corresponding free data feed is available; they are NOT in the default list.
 */
export const CRYPTO_SYMBOLS: SymbolEntry[] = [
  // Crypto Majors
  { symbol: 'BTCUSDT', label: 'Bitcoin', category: 'crypto-major', source: 'binance' },
  { symbol: 'ETHUSDT', label: 'Ethereum', category: 'crypto-major', source: 'binance' },

  // Crypto Large Caps
  { symbol: 'BNBUSDT', label: 'BNB', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'XRPUSDT', label: 'XRP', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'SOLUSDT', label: 'Solana', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'DOGEUSDT', label: 'Dogecoin', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'ADAUSDT', label: 'Cardano', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'TRXUSDT', label: 'TRON', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'AVAXUSDT', label: 'Avalanche', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'LINKUSDT', label: 'Chainlink', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'TONUSDT', label: 'Toncoin', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'SHIBUSDT', label: 'Shiba Inu', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'DOTUSDT', label: 'Polkadot', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'LTCUSDT', label: 'Litecoin', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'BCHUSDT', label: 'Bitcoin Cash', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'NEARUSDT', label: 'NEAR', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'UNIUSDT', label: 'Uniswap', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'ATOMUSDT', label: 'Cosmos', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'APTUSDT', label: 'Aptos', category: 'crypto-large-cap', source: 'binance' },
  { symbol: 'ARBUSDT', label: 'Arbitrum', category: 'crypto-large-cap', source: 'binance' },
];

export const DEFAULT_SYMBOL = 'BTCUSDT';

export const SUPPORTED_SYMBOLS = CRYPTO_SYMBOLS.map((s) => s.symbol);

export function getSymbolLabel(symbol: string): string {
  const entry = CRYPTO_SYMBOLS.find((s) => s.symbol === symbol);
  return entry?.label ?? symbol;
}

export function getSymbolCategory(symbol: string): SymbolEntry['category'] | undefined {
  return CRYPTO_SYMBOLS.find((s) => s.symbol === symbol)?.category;
}

export function getSymbolSource(symbol: string): SymbolEntry['source'] | undefined {
  return CRYPTO_SYMBOLS.find((s) => s.symbol === symbol)?.source;
}

export function isSupportedSymbol(symbol: string): boolean {
  return SUPPORTED_SYMBOLS.includes(symbol as any);
}
