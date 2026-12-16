import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Clock, AlertCircle } from 'lucide-react';
import { useAuthContext } from '../App';
import { Head } from '../components/Head';
import { Button, Badge } from '../components/ui';
import { MARKETS, DEFAULT_MARKET, type MarketConfig } from '../config/markets.js';
import { MarketChart } from '../components/MarketChart.js';
import { TradeIdeaCard } from '../components/TradeIdeaCard.js';
import { runAnalysis, type MarketOverviewResponse } from '../lib/api.js';
import { toDeepAnalysisOverview } from '../lib/deepAnalysis.js';

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '—';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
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

  const [error, setError] = useState<string | null>(null);
  const [deepAnalysisResult, setDeepAnalysisResult] = useState<MarketOverviewResponse | null>(null);
  const [deepLoading, setDeepLoading] = useState(false);
  const deepRequestInFlight = useRef(false);

  // Deep analysis requires the originating overview. A direct visit or refresh
  // has no router state, so return to the analysis page instead of hanging.
  useEffect(() => {
    if (!overviewFromState) navigate('/analysis', { replace: true });
  }, [overviewFromState, navigate]);

  // Load deep analysis if we have overview but not deep result
  const runDeepAnalysis = async () => {
    if (!accessToken || !validMarketKey || deepLoading || deepAnalysisResult || deepRequestInFlight.current) return;
    deepRequestInFlight.current = true;
    setDeepLoading(true);
    setError(null);
    try {
      const result = await runAnalysis(accessToken, validMarketKey, '15m');
      const normalized = toDeepAnalysisOverview(result);
      if (!normalized) throw new Error('Deep analysis returned incomplete data. Please try again.');
      setDeepAnalysisResult(normalized);
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Failed to run deep analysis');
      }
    } finally {
      deepRequestInFlight.current = false;
      setDeepLoading(false);
    }
  };

  const selectedMarket = MARKETS.find((m) => m.id === validMarketKey);

  if (!overviewFromState) return null;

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
              symbol={selectedMarket?.id}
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

          {error && (
            <p role="alert" className="text-center text-dark-error font-body text-body-sm">{error}</p>
          )}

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
              showDeepAnalysisButton={false}
              unavailableReason={displayOverview.unavailableReason}
              news={displayOverview.news}
            />
          </section>
        )}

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