import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, Clock, AlertCircle } from 'lucide-react';
import { useAuthContext } from '../App';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  Separator,
} from '../components/ui';
import { MARKETS, DEFAULT_MARKET, type MarketConfig } from '../config/markets.js';
import { fetchMarketOverview, type MarketOverviewResponse } from '../lib/api';
import { TradingViewChart } from '../components/TradingViewChart';
import { TradeIdeaCard } from '../components/TradeIdeaCard';
import { ExplanationCard } from '../components/ExplanationCard';
import { MarketChips } from '../components/MarketChips';

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

export function AnalysisPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('AnalysisPage requires authenticated user');

  const [searchParams, setSearchParams] = useSearchParams();
  const initialMarket = searchParams.get('market')?.toUpperCase() || DEFAULT_MARKET;
  const validInitialMarket = MARKETS.some((m) => m.id === initialMarket) ? initialMarket : DEFAULT_MARKET;

  const [selectedMarketKey, setSelectedMarketKey] = useState<string>(validInitialMarket);
  const [overview, setOverview] = useState<MarketOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep URL in sync with selected market
  useEffect(() => {
    setSearchParams({ market: selectedMarketKey }, { replace: true });
  }, [selectedMarketKey, setSearchParams]);

  // Load market overview when market changes
  const loadOverview = useCallback(async (marketKey: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchMarketOverview(accessToken, marketKey);
      setOverview(data);
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Failed to load market overview');
      }
      setOverview(null);
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadOverview(selectedMarketKey);
  }, [selectedMarketKey, loadOverview]);

  // Refetch overview every 60 seconds while page is visible
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadOverview(selectedMarketKey);
      }
    }, 60_000);
    return () => clearInterval(interval);
  }, [selectedMarketKey, loadOverview]);

  const handleMarketChange = (marketKey: string) => {
    setSelectedMarketKey(marketKey);
  };

  const selectedMarket = MARKETS.find((m) => m.id === selectedMarketKey);

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-accent via-purple-500 to-blue-500 -z-10" />

      <Card variant="glass" className="flex flex-col gap-6">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
                <svg className="w-4 h-4 text-slate-900" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
              </div>
              <div>
                <CardTitle className="text-xl text-gradient">Market Analysis</CardTitle>
                <CardDescription>7-market overview with ICT/SMC trade ideas</CardDescription>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => void handleSignOut()}>
              Sign out
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          {/* Market Selector */}
          <div>
            <label className="block text-xs font-medium text-muted mb-2">Select Market</label>
            <MarketChips
              currentMarket={selectedMarketKey}
              onMarketChange={handleMarketChange}
            />
          </div>

          {/* Chart + TradingView Widget */}
          <div className="relative">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-medium text-sm">{selectedMarket?.label ?? selectedMarketKey} • 15m</h3>
              <div className="flex items-center gap-2">
                {overview && renderDataStatus(overview.dataStatus, overview.candleAgeMinutes)}
                {selectedMarket && (
                  <a
                    href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(selectedMarket.tradingViewSymbol)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-xs text-muted hover:text-accent transition-colors"
                    title="Open in TradingView"
                  >
                    <ExternalLink className="w-3 h-3" />
                    TradingView
                  </a>
                )}
              </div>
            </div>
            <TradingViewChart
              symbol={selectedMarket?.tradingViewSymbol ?? 'OANDA:XAUUSD'}
              height={420}
              theme="dark"
            />
            {loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 z-10 rounded-xl">
                <div className="flex flex-col items-center gap-2 text-slate-400">
                  <svg className="w-6 h-6 animate-spin text-accent" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  <span>Loading chart...</span>
                </div>
              </div>
            )}
          </div>

          {/* Bias/News Badge */}
          {overview && renderBiasBadge(overview)}

          {/* Trade Idea Card */}
          <Separator />
          {overview && (
            <TradeIdeaCard
              market={overview.market}
              direction={overview.direction}
              entry={overview.entry}
              stop={overview.stop}
              targets={overview.targets}
              rr={overview.rr}
              confidence={overview.confidence?.toLowerCase() as 'low' | 'medium' | 'high' | null}
              bias={overview.bias}
              explanation={overview.explanation}
              updatedAt={overview.updatedAt}
              dataStatus={overview.dataStatus}
              unavailableReason={overview.unavailableReason}
              news={overview.news}
              onDeepAnalysis={() => {}}
            />
          )}

          {/* Explanation Card */}
          {overview && overview.direction && (
            <>
              <Separator />
              <ExplanationCard
                explanation={overview.explanation}
                direction={overview.direction}
              />
            </>
          )}

          {/* Deep Analysis Button */}
          <Separator />
          <Button variant="outline" className="w-full justify-center" disabled>
            Deep analysis is coming soon
          </Button>

          {/* Footer Disclaimer */}
          <div className="pt-2 border-t border-slate-800">
            <p className="text-xs text-muted text-center">
              Not financial advice. Chart by TradingView. Trade ideas use separate market data and can differ slightly from the chart prices.
              This is a scenario outlook, not a prediction or financial advice. Markets can move either way.
            </p>
          </div>

          {/* Last Updated */}
          {overview && (
            <p className="text-xs text-muted text-center">
              Updated {formatTime(overview.updatedAt)} (your local time)
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

function renderDataStatus(dataStatus: MarketOverviewResponse['dataStatus'], candleAge: number | null) {
  if (dataStatus === 'unavailable') {
    return (
      <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-red-500/10 text-red-400 border border-red-500/20">
        <AlertCircle className="w-3 h-3" />
        Unavailable
      </span>
    );
  }
  if (dataStatus === 'stale') {
    return (
      <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
        <Clock className="w-3 h-3" />
        Stale ({candleAge?.toFixed(0)} min old)
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-green-500/10 text-green-400 border border-green-500/20">
      <span className="w-2 h-2 rounded-full bg-green-500" />
      Live
    </span>
  );
}

function renderBiasBadge(overview: MarketOverviewResponse) {
  const biasColor = overview.bias === 'bullish' ? 'bg-green-500/10 text-green-400 border-green-500/20' :
                    overview.bias === 'bearish' ? 'bg-red-500/10 text-red-400 border-red-500/20' :
                    'bg-amber-500/10 text-amber-400 border-amber-500/20';

  const biasLabel = overview.bias === 'bullish' ? 'Bullish' :
                    overview.bias === 'bearish' ? 'Bearish' :
                    'Neutral';

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className={`px-3 py-1 rounded-full text-xs font-medium ${biasColor}`}>
        {biasLabel}
      </span>
      {overview.dataStatus !== 'unavailable' && overview.direction && (
        <span className="px-3 py-1 rounded-full text-xs font-medium bg-green-500/10 text-green-400 border border-green-500/20">
          Setup: {overview.direction.toUpperCase()} | RR 1:{overview.rr?.toFixed(1) ?? '—'}
        </span>
      )}
      {overview.news?.blocked && overview.news.eventTitle && (
        <span className="px-3 py-1 rounded-full text-xs font-medium bg-red-500/10 text-red-400 border border-red-500/20 flex items-center gap-1">
          <AlertCircle className="w-3 h-3" />
          Paused for news: {overview.news.eventTitle}
        </span>
      )}
    </div>
  );
}