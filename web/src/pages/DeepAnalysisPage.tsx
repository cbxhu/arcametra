import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, AlertCircle, LoaderCircle, BrainCircuit } from 'lucide-react';
import { useAuthContext } from '../App';
import { Head } from '../components/Head';
import { Button, Badge } from '../components/ui';
import { MARKETS, DEFAULT_MARKET } from '../config/markets.js';
import { MarketChart } from '../components/MarketChart.js';
import { TradeIdeaCard } from '../components/TradeIdeaCard.js';
import { MarkdownContent } from '../components/MarkdownContent.js';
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

  const state = location.state as { overview?: MarketOverviewResponse; market?: string; timeframe?: string } | undefined;
  const overviewFromState = state?.overview;
  const marketFromState = state?.market;
  const selectedTimeframe = state?.timeframe ?? '15m';
  const [activeTimeframe, setActiveTimeframe] = useState(selectedTimeframe);

  const params = useParams<{ market: string }>();
  const [searchParams] = useSearchParams();
  const marketFromUrl = params?.market?.toUpperCase() || searchParams.get('market')?.toUpperCase() || DEFAULT_MARKET;
  const validMarketKey = marketFromState || (MARKETS.some((m) => m.id === marketFromUrl) ? marketFromUrl : DEFAULT_MARKET);

  const [error, setError] = useState<string | null>(null);
  const [deepAnalysisResult, setDeepAnalysisResult] = useState<MarketOverviewResponse | null>(null);
  const [deepLoading, setDeepLoading] = useState(false);
  const deepRequestInFlight = useRef(false);
  const deepStartedForPage = useRef(false);

  // Run once per user confirmation and map the real engine response to the UI contract.
  const runDeepAnalysis = useCallback(async () => {
    if (!accessToken || !validMarketKey || deepRequestInFlight.current || deepAnalysisResult) return;
    deepRequestInFlight.current = true;
    setDeepLoading(true);
    setError(null);
    try {
      const result = await runAnalysis(accessToken, validMarketKey, activeTimeframe, 'deep');
      setDeepAnalysisResult(toDeepAnalysisOverview(result, validMarketKey));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run deep analysis. Please try again.');
    } finally {
      deepRequestInFlight.current = false;
      setDeepLoading(false);
    }
  }, [accessToken, validMarketKey, deepAnalysisResult, activeTimeframe]);

  // The first Deep Analysis click navigates here; start the AI analysis automatically.
  useEffect(() => {
    if (!overviewFromState) {
      navigate('/analysis', { replace: true });
      return;
    }
    if (!accessToken || deepStartedForPage.current) return;
    deepStartedForPage.current = true;
    void runDeepAnalysis();
  }, [overviewFromState, navigate, accessToken, runDeepAnalysis]);

  const selectedMarket = MARKETS.find((m) => m.id === validMarketKey);

  if (!overviewFromState) return null;

  // Use deep analysis result if available, otherwise fall back to overview from state
  const displayOverview: MarketOverviewResponse = deepAnalysisResult || overviewFromState;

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

      {deepLoading && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="deep-analysis-progress-title"
          aria-describedby="deep-analysis-progress-description"
        >
          <div className="w-full max-w-md rounded-2xl border border-dark-primary/40 bg-dark-surface-container p-7 text-center shadow-2xl">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-dark-primary/10">
              <BrainCircuit className="h-8 w-8 text-dark-primary" aria-hidden="true" />
            </div>
            <h2 id="deep-analysis-progress-title" className="font-headline text-title-lg text-dark-on-surface">
              Analysing market deeply...
            </h2>
            <p id="deep-analysis-progress-description" className="mt-3 font-body text-body-sm text-dark-on-surface-variant">
              Nemotron is examining market structure, liquidity, timeframe relationships, MSS/CISD, order blocks and fair value gaps.
            </p>
            <div className="mt-6 flex items-center justify-center gap-2 text-dark-primary" aria-hidden="true">
              <LoaderCircle className="h-5 w-5 animate-spin" />
              <span className="font-label text-label-md">Building your explanation</span>
            </div>
            <p className="mt-5 font-body text-body-xs text-dark-on-surface-variant">
              This can take up to 2 minutes. Keep this window open.
            </p>
          </div>
        </div>
      )}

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
              timeframe={activeTimeframe}
              onTimeframeChange={setActiveTimeframe}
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
              showDeepAnalysisAction={!deepAnalysisResult}
              deepAnalysisLoading={deepLoading}
            />
          </section>
        )}



        {deepLoading && (
          <section role="status" aria-live="polite" className="rounded-xl border border-dark-primary/30 bg-dark-primary/5 p-4">
            <p className="font-body text-body-md text-dark-on-surface">
              Generating the full AI explanation from engine evidence across timeframes…
            </p>
            <p className="mt-1 font-body text-body-sm text-dark-on-surface-variant">
              Checking structure, liquidity, MSS/CISD, order blocks, fair value gaps, and risk levels.
            </p>
          </section>
        )}

        {deepAnalysisResult && (
          <section aria-labelledby="deep-analysis-explanation" className="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-5 md:p-6">
            <h2 id="deep-analysis-explanation" className="font-headline text-title-lg text-dark-on-surface">
              Why the engine selected this setup
            </h2>
            <p className="mt-1 font-body text-body-sm text-dark-on-surface-variant">
              Full AI explanation grounded in detected evidence across timeframes.
            </p>
            <div className="mt-5 font-body text-body-md">
              <MarkdownContent content={deepAnalysisResult.explanation} />
            </div>
          </section>
        )}

        {error && (
          <div role="alert" className="flex items-center gap-gutter-sm rounded-lg border border-dark-error/30 bg-dark-error/10 p-4 text-dark-error">
            <AlertCircle className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
            <p className="font-body text-body-sm">{error}</p>
          </div>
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