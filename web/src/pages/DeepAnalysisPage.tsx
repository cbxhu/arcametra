import { useEffect, useState } from 'react';
import { useLocation, useNavigate, Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Clock, AlertCircle } from 'lucide-react';
import { useAuthContext } from '../App';
import { Head } from '../components/Head';
import { Button, Card, Badge, Collapsible, CollapsibleTrigger, CollapsibleContent } from '../components/ui';
import { MARKETS, DEFAULT_MARKET, type MarketConfig } from '../config/markets.js';
import { MarketChart } from '../components/MarketChart.js';
import { TradeIdeaCard } from '../components/TradeIdeaCard.js';
import { ExplanationCard } from '../components/ExplanationCard.js';
import { runAnalysis, type MarketOverviewResponse } from '../lib/api.js';

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export function DeepAnalysisPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const navigate = useNavigate();
  const location = useLocation();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('DeepAnalysisPage requires authenticated user');

  const state = location.state as { overview?: MarketOverviewResponse; market?: string } | undefined;
  const overviewFromState = state?.overview;
  const marketFromState = state?.market;

  const params = useParams<{ market: string }>();
  const [searchParams] = useSearchParams();
  const marketFromUrl = params?.market?.toUpperCase() || searchParams.get('market')?.toUpperCase() || DEFAULT_MARKET;
  const validMarketKey = marketFromState || (MARKETS.some((m) => m.id === marketFromUrl) ? marketFromUrl : DEFAULT_MARKET);

  const [overview, setOverview] = useState<MarketOverviewResponse | null>(overviewFromState ?? null);
  const [loading, setLoading] = useState(!overviewFromState);
  const [error, setError] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    marketStructure: true,
    liquidityAnalysis: true,
    orderFlow: true,
    riskManagement: true,
  });
  const [deepAnalysisResult, setDeepAnalysisResult] = useState<MarketOverviewResponse | null>(null);
  const [deepLoading, setDeepLoading] = useState(false);

  // If no overview from state, redirect back to analysis
  useEffect(() => {
    if (!overviewFromState && !loading) {
      navigate('/analysis', { replace: true });
    }
  }, [overviewFromState, loading, navigate]);

  // Load deep analysis if we have overview but not deep result
  const runDeepAnalysis = async () => {
    if (!accessToken || !validMarketKey) return;
    setDeepLoading(true);
    setError(null);
    try {
      const result = await runAnalysis(accessToken, validMarketKey, '15m');
      setDeepAnalysisResult(result.analysis.result_json as unknown as MarketOverviewResponse);
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Failed to run deep analysis');
      }
    } finally {
      setDeepLoading(false);
    }
  };

  const selectedMarket = MARKETS.find((m) => m.id === validMarketKey);

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  if (loading && !overviewFromState) {
    return (
      <div className="min-h-screen flex flex-col neon-mesh-bg-workspace">
        <Head title="Deep Analysis" description="Deep analysis for market" path="/analysis/deep" noIndex />
        <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
          <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
            <Link to="/analysis" className="flex items-center gap-gutter-sm">
              <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
            </Link>
            <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
              <Link to="/analysis" className="hover:text-dark-primary">Analysis</Link>
              <Link to="/news" className="hover:text-dark-primary">News</Link>
              <Link to="/ai-chat" className="hover:text-dark-primary">AI Chat</Link>
              <Link to="/profile" className="hover:text-dark-primary">Profile</Link>
              <Link to="/plans" className="hover:text-dark-primary">Plans</Link>
              <Link to="/contact" className="hover:text-dark-primary">Contact</Link>
            </nav>
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center">
          <div className="animate-pulse text-dark-on-surface-variant">Loading deep analysis...</div>
        </main>
      </div>
    );
  }

  // Use deep analysis result if available, otherwise fall back to overview from state
  const displayOverview = deepAnalysisResult || overviewFromState;

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-workspace">
      <Head
        title={`Deep Analysis: ${selectedMarket?.label || validMarketKey}`}
        description={`Deep dive into ICT/SMC analysis for ${selectedMarket?.label || validMarketKey}: market structure, liquidity, order flow, and risk management.`}
        path="/analysis/deep"
        noIndex
      />

      {/* Header */}
      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/analysis" className="flex items-center gap-gutter-sm">
            <ArrowLeft className="w-5 h-5 text-dark-on-surface-variant" aria-hidden="true" />
            <span className="font-headline text-title-md text-dark-on-surface">Analysis</span>
          </Link>

          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
            <Link to="/analysis" className="hover:text-dark-primary">Analysis</Link>
            <Link to="/news" className="hover:text-dark-primary">News</Link>
            <Link to="/ai-chat" className="hover:text-dark-primary">AI Chat</Link>
            <Link to="/profile" className="hover:text-dark-primary">Profile</Link>
            <Link to="/plans" className="hover:text-dark-primary">Plans</Link>
            <Link to="/contact" className="hover:text-dark-primary">Contact</Link>
          </nav>

          <div className="flex items-center gap-gutter-md">
            <Button variant="ghost" size="sm" onClick={handleSignOut}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg lg:pb-0 pb-20">
        {/* Market Header */}
        <div className="flex items-center justify-between flex-wrap gap-gutter-md">
          <div className="flex items-center gap-gutter-md">
            <span className="font-headline text-headline-md text-dark-on-surface">
              {selectedMarket?.label || validMarketKey}
            </span>
            <Badge variant="status-active">
              <span className="live-dot inline-block w-2 h-2 rounded-full bg-dark-secondary" aria-hidden="true" />
              Deep Analysis
            </Badge>
          </div>
          <div className="flex items-center gap-gutter-sm">
            <span className="font-mono text-label-sm text-dark-on-surface-variant tabular-nums">
              Updated {displayOverview ? formatTime(displayOverview.updatedAt) : '—'}
            </span>
          </div>
        </div>

        {/* Chart */}
        <section className="flex flex-col gap-gutter-md">
          <div className="w-full">
            <MarketChart
              symbol={selectedMarket?.tradingViewSymbol}
              timeframe="15m"
              height={550}
              tradeSetup={displayOverview && displayOverview.direction && displayOverview.entry !== null && displayOverview.stop !== null ? {
                direction: displayOverview.direction,
                entry: displayOverview.entry!,
                stop: displayOverview.stop!,
                targets: displayOverview.targets,
              } : null}
              showSymbolSelect={false}
            />
          </div>

          {/* Deep Analysis Button */}
          {!deepAnalysisResult && (
            <section className="flex flex-col gap-gutter-sm">
              <Button
                variant="secondary-accent"
                size="lg"
                fullWidth
                onClick={runDeepAnalysis}
                disabled={deepLoading}
                className="w-full sm:w-auto mx-auto"
              >
                {deepLoading ? (
                  <>
                    <span className="animate-spin mr-2">⏳</span>
                    Running deep analysis...
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-title-md mr-gutter-sm" aria-hidden="true">psychology</span>
                    Deep analysis (uses 1 more analysis)
                  </>
                )}
              </Button>
              <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
                This runs a full multi-timeframe analysis and saves it to your history. Uses 1 analysis from your quota.
              </p>
            </section>
          )}
        </section>

        {/* Trade Idea Card */}
        {displayOverview && (
          <section className="flex flex-col gap-gutter-md">
            <TradeIdeaCard
              market={displayOverview.market}
              direction={displayOverview.direction}
              entry={displayOverview.entry}
              stop={displayOverview.stop}
              targets={displayOverview.targets}
              rr={displayOverview.rr}
              confidence={displayOverview.confidence}
              bias={displayOverview.bias}
              explanation={displayOverview.explanation}
              updatedAt={displayOverview.updatedAt}
              dataStatus={displayOverview.dataStatus}
              unavailableReason={displayOverview.unavailableReason}
              news={displayOverview.news}
              onDeepAnalysis={runDeepAnalysis}
            />
          </section>
        )}

        {/* Explanation Card */}
        {displayOverview && displayOverview.direction && (
          <section className="flex flex-col gap-gutter-md">
            <ExplanationCard
              explanation={displayOverview.explanation}
              direction={displayOverview.direction}
              market={displayOverview.market}
            />
          </section>
        )}

        {/* Deep Analysis Sections */}
        <section className="flex flex-col gap-gutter-md">
          <h3 className="font-headline text-title-md text-dark-on-surface">Methodology Deep Dive</h3>

          <Collapsible className="neon-card-glow-sm" open={expandedSections.marketStructure} onOpenChange={() => toggleSection('marketStructure')}>
            <CollapsibleTrigger className="flex items-center justify-between w-full px-6 py-4 font-headline text-title-sm text-dark-on-surface hover:bg-dark-surface-container transition-colors">
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">timeline</span>
                Market Structure & Multi-Timeframe Bias
              </span>
              <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant">
                {expandedSections.marketStructure ? 'expand_less' : 'expand_more'}
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent className="px-6 pb-6 font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              <p className="mb-4"><strong className="text-dark-on-surface">Multi-timeframe aggregation:</strong> The engine ingests 1m candles from market data providers and aggregates them into 15m, 1h, 4h, and 1d timeframes. Each timeframe is analyzed independently.</p>
              <p className="mb-4"><strong className="text-dark-on-surface">HTF bias:</strong> The 1d and 4h timeframes establish the higher-timeframe (HTF) directional bias (bullish, bearish, or range). This bias filters lower-timeframe setups — only setups aligned with HTF bias are considered valid.</p>
              <p className="mb-4"><strong className="text-dark-on-surface">Swing detection:</strong> Fractal-based swing high/low detection identifies market structure pivot points. Swings are validated by subsequent price action.</p>
              <p className="mb-4"><strong className="text-dark-on-surface">BOS/CHoCH detection:</strong> Break of Structure (BOS) confirms trend continuation. Change of Character (CHoCH) signals potential trend reversal. Both require a candle close beyond the swing point.</p>
            </CollapsibleContent>
          </Collapsible>

          <Collapsible className="neon-card-glow-sm" open={expandedSections.liquidityAnalysis} onOpenChange={() => toggleSection('liquidityAnalysis')}>
            <CollapsibleTrigger className="flex items-center justify-between w-full px-6 py-4 font-headline text-title-sm text-dark-on-surface hover:bg-dark-surface-container transition-colors">
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-md text-dark-secondary" aria-hidden="true">water_drop</span>
                Liquidity Mapping & Sweeps
              </span>
              <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant">
                {expandedSections.liquidityAnalysis ? 'expand_less' : 'expand_more'}
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent className="px-6 pb-6 font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              <p className="mb-4"><strong className="text-dark-on-surface">Equal highs/lows & swing liquidity:</strong> The engine identifies equal highs (resistance liquidity) and equal lows (support liquidity) plus swing-point liquidity. These are pooled into a top-down hierarchy: 1D → 4H → 1H → 15m.</p>
              <p className="mb-4"><strong className="text-dark-on-surface">Sweep detection:</strong> A liquidity sweep occurs when price trades beyond a liquidity level and closes back inside. This is a prerequisite for valid entries — the engine only considers setups after a sweep has occurred.</p>
              <p className="mb-4"><strong className="text-dark-on-surface">Pool status tracking:</strong> Each liquidity pool is tagged as untouched, swept, or taken. The setup flow follows: 1) HTF bias, 2) liquidity sweep, 3) structure break (BOS/CHoCH), 4) entry in premium/discount zone.</p>
            </CollapsibleContent>
          </Collapsible>

          <Collapsible className="neon-card-glow-sm" open={expandedSections.orderFlow} onOpenChange={() => toggleSection('orderFlow')}>
            <CollapsibleTrigger className="flex items-center justify-between w-full px-6 py-4 font-headline text-title-sm text-dark-on-surface hover:bg-dark-surface-container transition-colors">
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-md text-dark-tertiary" aria-hidden="true">layers</span>
                Order Flow: OB, FVG & Entry Zones
              </span>
              <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant">
                {expandedSections.orderFlow ? 'expand_less' : 'expand_more'}
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent className="px-6 pb-6 font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              <p className="mb-4"><strong className="text-dark-on-surface">Order Blocks (OB):</strong> The last up-candle before a down-move (bearish OB) or last down-candle before an up-move (bullish OB). These represent institutional order clusters.</p>
              <p className="mb-4"><strong className="text-dark-on-surface">Fair Value Gaps (FVG):</strong> Three-candle patterns where a gap exists between candle 1's high/low and candle 3's low/high. FVGs represent imbalance and often act as entry zones.</p>
              <p className="mb-4"><strong className="text-dark-on-surface">Premium/Discount:</strong> The engine measures price relative to the dealing range (HTF high/low equilibrium). Long entries are sought in discount (below equilibrium); short entries in premium (above equilibrium).</p>
              <p className="mb-4"><strong className="text-dark-on-surface">Entry validation:</strong> A valid entry requires: HTF bias alignment, liquidity sweep, structure break (BOS/CHoCH), and price entering an OB/FVG zone in the correct premium/discount area.</p>
            </CollapsibleContent>
          </Collapsible>

          <Collapsible className="neon-card-glow-sm" open={expandedSections.riskManagement} onOpenChange={() => toggleSection('riskManagement')}>
            <CollapsibleTrigger className="flex items-center justify-between w-full px-6 py-4 font-headline text-title-sm text-dark-on-surface hover:bg-dark-surface-container transition-colors">
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-md text-dark-error" aria-hidden="true">shield</span>
                Risk Management & Targets
              </span>
              <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant">
                {expandedSections.riskManagement ? 'expand_less' : 'expand_more'}
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent className="px-6 pb-6 font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              <p className="mb-4"><strong className="text-dark-on-surface">Stop placement:</strong> Stop loss is placed beyond the invalidation structure — typically the swing point that would invalidate the setup (e.g., below the bullish CHoCH candle for longs).</p>
              <p className="mb-4"><strong className="text-dark-on-surface">Target selection:</strong> Targets are set at opposing liquidity pools (equal highs for longs, equal lows for shorts). The primary target (TP1) is the nearest opposing liquidity; secondary targets (TP2, TP3) extend to higher-timeframe liquidity.</p>
              <p className="mb-4"><strong className="text-dark-on-surface">Risk:Reward filtering:</strong> Only setups with R:R ≥ 1.5 are presented. The engine calculates RR as (target - entry) / (entry - stop) for longs, inverted for shorts.</p>
              <p className="mb-4"><strong className="text-dark-on-surface">News pause:</strong> High-impact USD news (NFP, CPI, FOMC) pauses new entries for a window around the event. Existing setups remain but new ones are blocked until the news state clears.</p>
            </CollapsibleContent>
          </Collapsible>
        </section>

        {/* Footer Disclaimer */}
        <div className="pt-gutter-md border-t border-dark-outline-variant">
          <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
            Not financial advice. Charting by TradingView Lightweight Charts. Trade ideas use market data from third-party providers and can differ slightly from the chart prices.
            This is a scenario outlook, not a prediction or financial advice. Markets can move either way.
          </p>
        </div>

        {/* Last Updated */}
        {displayOverview && (
          <p className="font-mono text-label-sm text-dark-on-surface-variant text-center tabular-nums">
            Updated {formatTime(displayOverview.updatedAt)} (your local time)
          </p>
        )}
      </main>
    </div>
  );
}