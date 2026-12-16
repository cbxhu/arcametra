import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MARKETS, DEFAULT_MARKET, type MarketConfig } from '../config/markets.js';
import { Chip } from '../components/ui';

interface MarketChipsProps {
  onMarketChange: (market: string) => void;
  currentMarket: string;
}

/**
 * Horizontally scrollable market chips.
 * Selection persisted in URL (?market=XAUUSD) for sharing/refresh.
 */
export function MarketChips({ onMarketChange, currentMarket }: MarketChipsProps) {
  const [searchParams, setSearchParams] = useSearchParams();

  // Sync URL on mount
  useEffect(() => {
    const urlMarket = searchParams.get('market')?.toUpperCase();
    if (urlMarket && MARKETS.some((m) => m.id === urlMarket)) {
      onMarketChange(urlMarket);
    }
  }, []);

  const handleMarketClick = (market: MarketConfig) => {
    onMarketChange(market.id);
    setSearchParams({ market: market.id }, { replace: true });
  };

  return (
    <div className="flex gap-gutter-sm overflow-x-auto no-scrollbar pb-gutter-xs" role="tablist" aria-label="Select market">
      {MARKETS.map((market) => (
        <Chip
          key={market.id}
          variant={currentMarket === market.id ? 'market-active' : 'market'}
          active={currentMarket === market.id}
          onClick={() => handleMarketClick(market)}
          role="tab"
          aria-selected={currentMarket === market.id}
        >
          {market.label}
        </Chip>
      ))}
    </div>
  );
}