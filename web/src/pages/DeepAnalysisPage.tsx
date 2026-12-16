import { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Clock, AlertCircle } from 'lucide-react';
import { useAuthContext } from '../App';
import { Button, Card, Badge, Collapsible, CollapsibleTrigger, CollapsibleContent } from '../components/ui';
import { MARKETS, DEFAULT_MARKET, type MarketConfig } from '../config/markets.js';
import { fetchMarketOverview, type MarketOverviewResponse } from '../lib/api.js';
import { MarketChart } from '../components/MarketChart.js';
import { TradeIdeaCard } from '../components/TradeIdeaCard.js';
import { ExplanationCard } from '../components/ExplanationCard.js';

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export function DeepAnalysisPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('DeepAnalysisPage requires authenticated user');

  const params = useParams<{ market: string }>();
  const [searchParams] = useSearchParams();
  const marketFromUrl = params?.market?.toUpperCase() || searchParams.get('market')?.toUpperCase() || DEFAULT_MARKET;
  const validMarketKey = MARKETS.some((m) => m.id === marketFromUrl) ? marketFromUrl : DEFAULT_MARKET;

  const [overview, setOverview] = useState<MarketOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    marketStructure: true,
    liquidityAnalysis: true,
    orderFlow: true,
    riskManagement: true,
  });

  // Load market overview
  useEffect(() => {
    const loadOverview = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchMarketOverview(accessToken, validMarketKey);
        setOverview(data);
      } catch (err) {
        if (err instanceof Error) {
          setError(err.message);
        } else {
          setError('Failed to load deep analysis');
        }
        setOverview(null);
      } finally {
        setLoading(false);
      }
    };

    void loadOverview();
  }, [accessToken, validMarketKey]);

  const selectedMarket = MARKETS.find((m) => m.id === validMarketKey);

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col neon-mesh-bg-workspace">
        <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
          <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
            <Link to="/workspace" className="flex items-center gap-gutter-sm">
              <span className="neon-border-wrap rounded-DEFAULT">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
                </span>
              </span>
              <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
            </Link>
            <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
              <Link to="/workspace" className="hover:text-dark-primary">Workspace</Link>
              <Link to="/plans" className="hover:text-dark-primary">Plans</Link>
              <Link to="/profile" className="hover:text-dark-primary">Profile</Link>
              <Link to="/admin" className="hover:text-dark-primary">Admin</Link>
              <Link to="/contact" className="hover:text-dark-primary">Contact</Link>
            </nav>
            <div className="flex items-center gap-gutter-md">
              <Button variant="secondary" size="sm" onClick={() => void handleSignOut()}>
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">logout</span>
                Sign out
              </Button>
            </div>
          </div>
        </header>
        <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex items-center justify-center">
          <div className="flex flex-col items-center gap-gutter-md text-dark-on-surface-variant">
            <svg className="w-10 h-10 animate-spin text-dark-primary" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
            </svg>
            <span className="font-body text-body-lg">Loading deep analysis for {selectedMarket?.label ?? validMarketKey}…</span>
          </div>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex flex-col neon-mesh-bg-workspace">
        <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
          <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
            <Link to="/workspace" className="flex items-center gap-gutter-sm">
              <span className="neon-border-wrap rounded-DEFAULT">
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
                </span>
              </span>
              <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
            </Link>
            <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
              <Link to="/workspace" className="hover:text-dark-primary">Workspace</Link>
              <Link to="/plans" className="hover:text-dark-primary">Plans</Link>
              <Link to="/profile" className="hover:text-dark-primary">Profile</Link>
              <Link to="/admin" className="hover:text-dark-primary">Admin</Link>
              <Link to="/contact" className="hover:text-dark-primary">Contact</Link>
            </nav>
            <div className="flex items-center gap-gutter-md">
              <Button variant="secondary" size="sm" onClick={() => void handleSignOut()}>
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">logout</span>
                Sign out
              </Button>
            </div>
          </div>
        </header>
        <main className="flex-1 max-w-2xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
          <div className="flex items-center justify-between gap-gutter-md">
            <Link to="/workspace" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline">
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">arrow_back</span>
              Workspace
            </Link>
          </div>
          <Card variant="elevated" className="neon-card-glow-sm">
            <div className="p-6 text-center text-dark-error">
              <p className="font-body text-body-md">Failed to load deep analysis</p>
              <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-sm">{error}</p>
              <Link to="/workspace" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline mt-gutter-md inline-block">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">arrow_back</span>
                Back to Workspace
              </Link>
            </div>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-workspace">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/workspace" className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
              </span>
            </span>
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>

          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
            <Link to="/workspace" className="hover:text-dark-primary">Workspace</Link>
            <Link to="/plans" className="hover:text-dark-primary">Plans</Link>
            <Link to="/profile" className="hover:text-dark-primary">Profile</Link>
            <Link to="/admin" className="hover:text-dark-primary">Admin</Link>
            <Link to="/contact" className="hover:text-dark-primary">Contact</Link>
          </nav>

          <div className="flex items-center gap-gutter-md">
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
          <Link to="/workspace" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline transition-colors duration-state-change ease-state-change">
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">arrow_back</span>
            Workspace
          </Link>
          <div className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">psychology</span>
              </span>
            </span>
            <div>
              <h1 className="font-headline text-headline-lg text-dark-on-surface">Deep Analysis</h1>
              <p className="font-body text-body-sm text-dark-on-surface-variant">{selectedMarket?.label ?? validMarketKey}</p>
            </div>
          </div>
        </div>

        {/* Chart Section */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-md text-dark-on-surface">
              {selectedMarket?.label ?? validMarketKey}
            </h2>
            <div className="flex items-center gap-gutter-sm">
              {overview && (
                <>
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
                </>
              )}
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
              key={validMarketKey}
              symbol={validMarketKey}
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

        {/* Deep Dive Sections */}
        {overview && (
          <div className="space-y-gutter-md">
            <Collapsible open={expandedSections.marketStructure} onOpenChange={() => toggleSection('marketStructure')}>
              <CollapsibleTrigger className="flex items-center justify-between p-5 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant hover:border-dark-primary/60 transition-colors duration-state-change ease-state-change cursor-pointer group">
                <div className="flex items-center gap-gutter-sm">
                  <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">psychology</span>
                  <h3 className="font-headline text-title-md text-dark-on-surface">Market Structure</h3>
                </div>
                <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant group-open:rotate-180 transition-transform duration-state-change ease-state-change">
                  expand_more
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent className="p-5 pt-0 space-y-gutter-md text-dark-on-surface-variant">
                <p className="font-body text-body-md leading-relaxed">
                  The engine identifies the trend using multi-timeframe aggregation (15m, 1h, 4h, 1d).
                  Higher timeframe bias filters setups: only longs in a bullish HTF, only shorts in a bearish HTF.
                  Structure breaks (BOS/CHoCH) are detected on each timeframe and must align for a valid setup.
                  Swings are algorithmically marked (confirmed high/low) and used to draw the market structure map.
                </p>
                <p className="font-body text-body-md leading-relaxed">
                  <strong className="text-dark-on-surface">Current bias:</strong> {overview.bias === 'bullish' ? 'Bullish' : overview.bias === 'bearish' ? 'Bearish' : 'Neutral'}.
                  <strong className="text-dark-on-surface">Setup direction:</strong> {overview.direction ? overview.direction.toUpperCase() : 'None'}.
                  <strong className="text-dark-on-surface">Confidence:</strong> {overview.confidence ? overview.confidence.charAt(0).toUpperCase() + overview.confidence.slice(1) : '—'}.
                </p>
              </CollapsibleContent>
            </Collapsible>

            <Collapsible open={expandedSections.liquidityAnalysis} onOpenChange={() => toggleSection('liquidityAnalysis')}>
              <CollapsibleTrigger className="flex items-center justify-between p-5 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant hover:border-dark-primary/60 transition-colors duration-state-change ease-state-change cursor-pointer group">
                <div className="flex items-center gap-gutter-sm">
                  <span className="material-symbols-outlined text-title-md text-dark-tertiary" aria-hidden="true">water_drop</span>
                  <h3 className="font-headline text-title-md text-dark-on-surface">Liquidity Analysis</h3>
                </div>
                <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant group-open:rotate-180 transition-transform duration-state-change ease-state-change">
                  expand_more
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent className="p-5 pt-0 space-y-gutter-md text-dark-on-surface-variant">
                <p className="font-body text-body-md leading-relaxed">
                  Liquidity pools are identified on 1D, 4H, and 1H timeframes using equal highs/lows and session extremes.
                  Pools track status: untouched, swept, or taken. The engine requires a liquidity sweep before a CHoCH
                  for a valid setup, ensuring entries are aligned with institutional order flow.
                  After a sweep, the opposing liquidity pool becomes the primary target for the trade.
                </p>
                <p className="font-body text-body-md leading-relaxed">
                  <strong className="text-dark-on-surface">Buy-side liquidity:</strong> Equal highs, session high, 1D/4H/1H highs.
                  <strong className="text-dark-on-surface">Sell-side liquidity:</strong> Equal lows, session low, 1D/4H/1H lows.
                  The nearest untouched pool on the setup direction side is used as the primary target.
                </p>
              </CollapsibleContent>
            </Collapsible>

            <Collapsible open={expandedSections.orderFlow} onOpenChange={() => toggleSection('orderFlow')}>
              <CollapsibleTrigger className="flex items-center justify-between p-5 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant hover:border-dark-primary/60 transition-colors duration-state-change ease-state-change cursor-pointer group">
                <div className="flex items-center gap-gutter-sm">
                  <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">swap_horiz</span>
                  <h3 className="font-headline text-title-md text-dark-on-surface">Order Flow &amp; Zones</h3>
                </div>
                <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant group-open:rotate-180 transition-transform duration-state-change ease-state-change">
                  expand_more
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent className="p-5 pt-0 space-y-gutter-md text-dark-on-surface-variant">
                <p className="font-body text-body-md leading-relaxed">
                  Order Blocks (OB) and Fair Value Gaps (FVG) are marked on the chart as zones.
                  OBs represent institutional order flow where price is likely to react. FVGs represent imbalance
                  that price tends to fill. Both are validated by price action (rejection, displacement) before
                  being used as entry zones.
                  The entry is placed in the discount/premium area relative to the nearest OB or FVG.
                  Stop loss is placed beyond the invalidation structure (wick of the OB/FVG or structure point).
                </p>
                <p className="font-body text-body-md leading-relaxed">
                  <strong className="text-dark-on-surface">Order Blocks:</strong> Institutional candles with strong displacement.
                  <strong className="text-dark-on-surface">Fair Value Gaps:</strong> 3-candle patterns with non-overlapping bodies.
                  <strong className="text-dark-on-surface">Entry zone:</strong> Mid-point of the OB/FVG to the edge.
                </p>
              </CollapsibleContent>
            </Collapsible>

            <Collapsible open={expandedSections.riskManagement} onOpenChange={() => toggleSection('riskManagement')}>
              <CollapsibleTrigger className="flex items-center justify-between p-5 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant hover:border-dark-primary/60 transition-colors duration-state-change ease-state-change cursor-pointer group">
                <div className="flex items-center gap-gutter-sm">
                  <span className="material-symbols-outlined text-title-md text-dark-secondary" aria-hidden="true">shield</span>
                  <h3 className="font-headline text-title-md text-dark-on-surface">Risk Management</h3>
                </div>
                <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant group-open:rotate-180 transition-transform duration-state-change ease-state-change">
                  expand_more
                </span>
              </CollapsibleTrigger>
              <CollapsibleContent className="p-5 pt-0 space-y-gutter-md text-dark-on-surface-variant">
                <p className="font-body text-body-md leading-relaxed">
                  The engine only outputs setups with Risk:Reward ≥ 1.5 (configurable).
                  Stop loss is placed beyond the news wick (if applicable) or the invalidation structure.
                  Targets are set at opposing liquidity pools: the nearest untouched pool in the trade direction.
                  Position sizing is left to the user — never risk more than you can afford to lose.
                </p>
                <p className="font-body text-body-md leading-relaxed">
                  <strong className="text-dark-on-surface">R:R threshold:</strong> 1.5 minimum.
                  <strong className="text-dark-on-surface">Stop placement:</strong> Beyond invalidation structure (OB/FVG wick or structure point).
                  <strong className="text-dark-on-surface">Targets:</strong> Nearest untouched liquidity pool in trade direction.
                  <strong className="text-dark-on-surface">News handling:</strong> Setups paused during high-impact events; post-news requires sweep + CHoCH after release candle.
                </p>
              </CollapsibleContent>
            </Collapsible>
          </div>
        )}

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