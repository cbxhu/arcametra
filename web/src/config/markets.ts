/**
 * Market-to-symbol configuration for the 7-market overview (web copy).
 * Mirrors server/src/config/markets.ts - keep in sync.
 * Uses TradingView free feeds only (no paid keys required).
 */

export interface MarketConfig {
  id: string;
  label: string;
  tradingViewSymbol: string;
  category: 'metal' | 'energy' | 'crypto' | 'forex';
  engineEnabled: boolean;
}

export const MARKETS: MarketConfig[] = [
  {
    id: 'XAUUSD',
    label: 'Gold',
    tradingViewSymbol: 'OANDA:XAUUSD',
    category: 'metal',
    engineEnabled: true,
  },
  {
    id: 'USOIL',
    label: 'Crude Oil',
    tradingViewSymbol: 'TVC:USOIL',
    category: 'energy',
    engineEnabled: true,
  },
  {
    id: 'BTCUSD',
    label: 'Bitcoin',
    tradingViewSymbol: 'BINANCE:BTCUSDT',
    category: 'crypto',
    engineEnabled: true,
  },
  {
    id: 'ETHUSD',
    label: 'Ethereum',
    tradingViewSymbol: 'BINANCE:ETHUSDT',
    category: 'crypto',
    engineEnabled: true,
  },
  {
    id: 'EURUSD',
    label: 'EUR/USD',
    tradingViewSymbol: 'FX:EURUSD',
    category: 'forex',
    engineEnabled: true,
  },
  {
    id: 'USDJPY',
    label: 'USD/JPY',
    tradingViewSymbol: 'FX:USDJPY',
    category: 'forex',
    engineEnabled: true,
  },
  {
    id: 'GBPUSD',
    label: 'GBP/USD',
    tradingViewSymbol: 'FX:GBPUSD',
    category: 'forex',
    engineEnabled: true,
  },
];

export const MARKETS_BY_ID = new Map(MARKETS.map(m => [m.id, m]));

export function getMarketConfig(id: string): MarketConfig | undefined {
  return MARKETS_BY_ID.get(id);
}

export const DEFAULT_MARKET = 'XAUUSD';

export function getEngineMarkets(): MarketConfig[] {
  return MARKETS.filter(m => m.engineEnabled);
}