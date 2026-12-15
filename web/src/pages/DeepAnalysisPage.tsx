import { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Clock, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';
import { useAuthContext } from '../App';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  Separator,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../components/ui';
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
      <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-accent via-purple-500 to-blue-500 -z-10" />
        <Card variant="glass">
          <CardContent className="flex items-center justify-center min-h-[500px]">
            <div className="flex flex-col items-center gap-4 text-slate-400">
              <svg className="w-10 h-10 animate-spin text-accent" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              <span className="text-lg">Loading deep analysis for {selectedMarket?.label ?? validMarketKey}...</span>
            </div>
          </CardContent>
        </Card>
      </section>
    );
  }

  if (error) {
    return (
      <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-accent via-purple-500 to-blue-500 -z-10" />
        <Card variant="glass">
          <CardContent className="flex flex-col items-center justify-center min-h-[500px] text-center p-8">
            <AlertCircle className="w-12 h-12 text-red-400 mb-4" />
            <h2 className="text-xl font-semibold text-red-400 mb-2">Failed to Load Analysis</h2>
            <p className="text-slate-400 mb-6 max-w-md">{error}</p>
            <Link to="/analysis">
              <Button variant="outline">← Back to Analysis</Button>
            </Link>
          </CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-accent via-purple-500 to-blue-500 -z-10" />

      <Card variant="glass" className="flex flex-col gap-6">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-3">
              <Link to="/analysis" className="p-2 rounded-lg hover:bg-slate-800 transition-colors" title="Back to Analysis">
                <ArrowLeft className="w-5 h-5 text-slate-300 hover:text-white" />
              </Link>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
                  <svg className="w-5 h-5 text-slate-900" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                  </svg>
                </div>
                <div>
                  <CardTitle className="text-2xl text-gradient">Deep Analysis: {selectedMarket?.label ?? validMarketKey}</CardTitle>
                  <CardDescription>Comprehensive ICT/SMC market structure breakdown</CardDescription>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {overview && renderDataStatus(overview.dataStatus, overview.candleAgeMinutes)}
              {selectedMarket && (
                <a
                  href={`https://www.tradingview.com/chart/?symbol=${encodeURIComponent(selectedMarket.tradingViewSymbol)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-sm text-muted hover:text-accent transition-colors"
                  title="Open in TradingView"
                >
                  <ExternalLink className="w-4 h-4" />
                  TradingView
                </a>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          {/* Chart Section - Full Width */}
          <div className="relative">
            <MarketChart
              symbol={validMarketKey}
              timeframe="15m"
              height={550}
              tradeSetup={overview && overview.direction ? {
                direction: overview.direction,
                entry: overview.entry!,
                stop: overview.stop!,
                targets: overview.targets,
              } : null}
            />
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

          {/* Deep Analysis Sections */}
          {overview && overview.direction && (
            <>
              <Separator />
              <div className="space-y-4">
                <Collapsible>
                  <CollapsibleTrigger
                    open={expandedSections.marketStructure}
                    onOpenChange={() => toggleSection('marketStructure')}
                    className="w-full px-4 py-3 bg-slate-800/50 rounded-lg flex items-center justify-between text-left"
                  >
                    <h3 className="font-semibold text-slate-100 flex items-center gap-2">
                      <svg className="w-5 h-5 text-accent" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                      </svg>
                      Market Structure Analysis
                    </h3>
                    {expandedSections.marketStructure ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
                  </CollapsibleTrigger>
                  <CollapsibleContent open={expandedSections.marketStructure} className="p-4 space-y-3 text-slate-300 text-sm">
                    <p><strong>Trend Bias:</strong> {overview.bias.charAt(0).toUpperCase() + overview.bias.slice(1)}</p>
                    <p><strong>Timeframe:</strong> 15m (Primary) | 1h, 4h, 1d (HTF Confirmation)</p>
                    <p><strong>Structure:</strong> The engine analyzes swing highs/lows, BOS (Break of Structure), CHoCH (Change of Character), and MSS (Market Structure Shift) across multiple timeframes.</p>
                    <p className="text-xs text-slate-500">Higher timeframe trend acts as a filter — only setups aligned with HTF bias are considered valid.</p>
                  </CollapsibleContent>
                </Collapsible>

                <Collapsible>
                  <CollapsibleTrigger
                    open={expandedSections.liquidityAnalysis}
                    onOpenChange={() => toggleSection('liquidityAnalysis')}
                    className="w-full px-4 py-3 bg-slate-800/50 rounded-lg flex items-center justify-between text-left"
                  >
                    <h3 className="font-semibold text-slate-100 flex items-center gap-2">
                      <svg className="w-5 h-5 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v3m0 0v3m0-3h3m-3 0H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      Liquidity Analysis
                    </h3>
                    {expandedSections.liquidityAnalysis ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
                  </CollapsibleTrigger>
                  <CollapsibleContent open={expandedSections.liquidityAnalysis} className="p-4 space-y-3 text-slate-300 text-sm">
                    <p><strong>Liquidity Pools:</strong> Identified from swing highs/lows, equal highs/lows, previous day/week highs & lows, and session highs/lows.</p>
                    <p><strong>Status Tracking:</strong> Each pool is tracked as <span className="text-green-400">untouched</span>, <span className="text-amber-400">swept</span>, or <span className="text-slate-400">taken</span>.</p>
                    <p><strong>Trade Flow:</strong> The engine maps the path from entry zone → target liquidity, requiring a sweep of opposing liquidity before targeting the next pool.</p>
                    <p className="text-xs text-slate-500">Valid setups require liquidity sweep + CHoCH in the trade direction.</p>
                  </CollapsibleContent>
                </Collapsible>

                <Collapsible>
                  <CollapsibleTrigger
                    open={expandedSections.orderFlow}
                    onOpenChange={() => toggleSection('orderFlow')}
                    className="w-full px-4 py-3 bg-slate-800/50 rounded-lg flex items-center justify-between text-left"
                  >
                    <h3 className="font-semibold text-slate-100 flex items-center gap-2">
                      <svg className="w-5 h-5 text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                      </svg>
                      Order Flow & Zones
                    </h3>
                    {expandedSections.orderFlow ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
                  </CollapsibleTrigger>
                  <CollapsibleContent open={expandedSections.orderFlow} className="p-4 space-y-3 text-slate-300 text-sm">
                    <p><strong>Order Blocks (OB):</strong> Last up/down candle before a strong move — institutional footprint.</p>
                    <p><strong>Fair Value Gaps (FVG):</strong> 3-candle imbalance where price moved too fast — magnet for retracement.</p>
                    <p><strong>Equilibrium:</strong> 50% level of OB/FVG — high-probability entry zone.</p>
                    <p className="text-xs text-slate-500">Entry zones are prioritized: Equilibrium → OB → FVG (mitigated FVGs are invalidated).</p>
                  </CollapsibleContent>
                </Collapsible>

                <Collapsible>
                  <CollapsibleTrigger
                    open={expandedSections.riskManagement}
                    onOpenChange={() => toggleSection('riskManagement')}
                    className="w-full px-4 py-3 bg-slate-800/50 rounded-lg flex items-center justify-between text-left"
                  >
                    <h3 className="font-semibold text-slate-100 flex items-center gap-2">
                      <svg className="w-5 h-5 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                      </svg>
                      Risk Management
                    </h3>
                    {expandedSections.riskManagement ? <ChevronUp className="w-5 h-5 text-slate-400" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
                  </CollapsibleTrigger>
                  <CollapsibleContent open={expandedSections.riskManagement} className="p-4 space-y-3 text-slate-300 text-sm">
                    <p><strong>Stop Loss:</strong> Placed beyond the invalidation level (swing point or OB/FVG extreme).</p>
                    <p><strong>Risk/Reward:</strong> Minimum 2:1 required. Targets set at opposing liquidity pools.</p>
                    <p><strong>Confidence Scoring:</strong> Based on trend alignment, price position relative to structure, and recent CHoCH/BOS confirmation.</p>
                    <p><strong>News Filter:</strong> High-impact USD events block new entries 30 min before and 15 min after release.</p>
                    <p className="text-xs text-slate-500">Post-news setups require sweep + CHoCH after release candle with recalculated stop beyond news wick.</p>
                  </CollapsibleContent>
                </Collapsible>
              </div>
            </>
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

          {/* Footer Disclaimer */}
          <div className="pt-2 border-t border-slate-800">
            <p className="text-xs text-muted text-center">
              Not financial advice. Chart powered by biquote.io data. Trade ideas use separate market data and can differ slightly from the chart prices.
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