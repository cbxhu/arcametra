import { useCallback, useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { ExternalLink, Clock, AlertCircle } from 'lucide-react';
import { useAuthContext } from '../App';
import { Head } from '../components/Head';
import {
  Button,
  Card,
  Badge,
  Chip,
  AdminTab,
} from '../components/ui';
import { MARKETS, DEFAULT_MARKET, type MarketConfig } from '../config/markets.js';
import { fetchMarketOverview, type MarketOverviewResponse } from '../lib/api.js';
import { MarketChart } from '../components/MarketChart.js';
import { TradeIdeaCard } from '../components/TradeIdeaCard.js';
import { ExplanationCard } from '../components/ExplanationCard.js';
import { MarketChips } from '../components/MarketChips.js';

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
    <div className="min-h-screen flex flex-col neon-mesh-bg-workspace">
      <Head
        title="Market Analysis"
        description="7-market overview with ICT/SMC trade ideas: entry, stop, targets, R:R. XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY."
        path="/analysis"
        noIndex
      />

      {/* Header */}
      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/analysis" className="flex items-center gap-gutter-sm">
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>

          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
            <Link to="/analysis" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Analysis</Link>
            <Link to="/news" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">News</Link>
            <Link to="/ai-chat" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">AI Chat</Link>
            <Link to="/profile" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Profile</Link>
            <Link to="/plans" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Plans</Link>
            {me?.plan?.isSuperAdmin && (
              <Link to="/admin" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Admin</Link>
            )}
            <Link to="/contact" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Contact</Link>
          </nav>

          <div className="flex items-center gap-gutter-md">
            <span className="font-mono text-label-sm text-dark-on-surface-variant hidden sm:block">
              {me?.profile?.email ?? 'trader@arcametra.app'}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void handleSignOut()}>
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">logout</span>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">analytics</span>
              </span>
            </span>
            <div>
              <h1 className="font-headline text-headline-lg text-dark-on-surface">Market Analysis</h1>
              <p className="font-body text-body-sm text-dark-on-surface-variant">7-market overview with ICT/SMC trade ideas</p>
            </div>
          </div>
        </div>

        {/* Market Selector */}
        <div className="flex flex-col gap-gutter-sm">
          <label className="font-label text-label-sm text-dark-on-surface-variant">Select Market</label>
          <MarketChips
            currentMarket={selectedMarketKey}
            onMarketChange={handleMarketChange}
          />
        </div>

        {/* Chart Section */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-dark-on-surface">
              {selectedMarket?.label ?? selectedMarketKey}
            </h2>
            <div className="flex items-center gap-gutter-sm">
              {overview && renderDataStatus(overview.dataStatus, overview.candleAgeMinutes)}
              {selectedMarket && (
                <a
                  href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(selectedMarket.tradingViewSymbol)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-gutter-xs text-label-sm text-dark-primary hover:underline transition-colors duration-state-change ease-state-change"
                  title="Open in TradingView"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">open_in_new</span>
                  TradingView
                </a>
              )}
            </div>
          </div>

          <div className="relative">
            <MarketChart
              key={selectedMarketKey}
              symbol={selectedMarketKey}
              showSymbolSelect={false}
              timeframe="15m"
              height={480}
              tradeSetup={overview && overview.direction && overview.entry != null && overview.stop != null ? {
                direction: overview.direction,
                entry: overview.entry,
                stop: overview.stop,
                targets: overview.targets,
              } : null}
              markers={overview ? [] : []}
              levels={overview ? [] : []}
              zones={overview ? [] : []}
              liquidityPools={overview ? [] : []}
            />
          </div>
        </section>

        {/* Bias/News Badges */}
        {overview && (
          <div className="flex flex-wrap gap-gutter-sm">
            <Badge variant={overview.bias === 'bullish' ? 'success' : overview.bias === 'bearish' ? 'usage' : 'usage-accent'}>
              {overview.bias === 'bullish' ? 'Bullish' : overview.bias === 'bearish' ? 'Bearish' : 'Neutral'}
            </Badge>
            {overview.dataStatus !== 'unavailable' && overview.direction && (
              <Badge variant="status">
                Setup: {overview.direction.toUpperCase()} | RR 1:{overview.rr?.toFixed(1) ?? '—'}
              </Badge>
            )}
            {overview.news?.blocked && overview.news.eventTitle && (
              <Badge variant="usage" className="border-dark-error/40 text-dark-error bg-dark-error/10">
                <span className="material-symbols-outlined text-title-sm" aria-hidden="true">gavel</span>
                Paused for news: {overview.news.eventTitle}
              </Badge>
            )}
          </div>
        )}

        {/* Trade Idea Card */}
        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6">
            {overview ? (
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
            ) : (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant mb-gutter-sm" aria-hidden="true">analytics</span>
                <p className="font-body text-body-md text-dark-on-surface-variant">Loading market analysis...</p>
              </div>
            )}
          </div>
        </Card>

        {/* Explanation Card */}
        {overview && overview.direction && (
          <Card variant="elevated" className="neon-card-glow-sm">
            <div className="p-6">
              <ExplanationCard
                explanation={overview.explanation}
                direction={overview.direction}
              />
            </div>
          </Card>
        )}

        {/* Deep Analysis Button */}
        <Link to={`/analysis/deep?market=${selectedMarketKey}`}>
          <Button variant="secondary-accent" fullWidth className="neon-border-wrap rounded-full">
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">psychology</span>
            Deep Analysis
          </Button>
        </Link>

        {/* Footer Disclaimer */}
        <div className="pt-gutter-md border-t border-dark-outline-variant">
          <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
            Not financial advice. Chart powered by biquote.io data. Trade ideas use separate market data and can differ slightly from the chart prices.
            This is a scenario outlook, not a prediction or financial advice. Markets can move either way.
          </p>
        </div>

        {/* Last Updated */}
        {overview && (
          <p className="font-mono text-label-sm text-dark-on-surface-variant text-center tabular-nums">
            Updated {formatTime(overview.updatedAt)} (your local time)
          </p>
        )}
      </main>
    </div>
  );
}

function renderDataStatus(dataStatus: MarketOverviewResponse['dataStatus'], candleAge: number | null) {
  if (dataStatus === 'unavailable') {
    return (
      <Badge variant="usage" className="border-dark-error/40 text-dark-error bg-dark-error/10">
        <span className="material-symbols-outlined text-title-sm" aria-hidden="true">error</span>
        Unavailable
      </Badge>
    );
  }
  if (dataStatus === 'stale') {
    return (
      <Badge variant="usage" className="border-dark-tertiary/40 text-dark-tertiary bg-dark-tertiary/10">
        <span className="material-symbols-outlined text-title-sm" aria-hidden="true">schedule</span>
        Stale ({candleAge?.toFixed(0)} min old)
      </Badge>
    );
  }
  return (
    <Badge variant="status-active">
      <span className="live-dot inline-block w-2 h-2 rounded-full bg-dark-secondary" aria-hidden="true" />
      Live
    </Badge>
  );
}