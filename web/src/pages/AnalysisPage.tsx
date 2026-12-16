import { useCallback, useEffect, useState } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { ExternalLink, Clock, AlertCircle, TrendingUp, BarChart2 } from 'lucide-react';
import { useAuthContext } from '../App';
import { Head } from '../components/Head';
import {
  Button,
  Card,
  Badge,
  Chip,
} from '../components/ui';
import { AdminTab } from '../components/ui/AdminTab';
import { MARKETS, DEFAULT_MARKET, type MarketConfig } from '../config/markets.js';
import { fetchMe, runAnalysis, type MarketOverviewResponse, type MeResponse, type AnalyzeSuccessResponse } from '../lib/api.js';
import { toDeepAnalysisOverview } from '../lib/deepAnalysis.js';
import { MarketChart } from '../components/MarketChart.js';
import { TradeIdeaCard } from '../components/TradeIdeaCard.js';
import { MarketChips } from '../components/MarketChips.js';

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

function formatQuotaLabel(quota: MeResponse['quota']): string {
  if (quota.unlimited) return 'Unlimited';
  const periodLabel = quota.periodType === 'day' ? 'today' : 'this month';
  return `${quota.remaining ?? 0} of ${quota.limit} left ${periodLabel}`;
}

function getQuotaStatusColor(quota: MeResponse['quota']): 'status-active' | 'usage' | 'usage-accent' {
  if (quota.unlimited) return 'status-active';
  const remaining = quota.remaining ?? 0;
  const limit = quota.limit ?? 1;
  const pct = remaining / limit;
  if (pct > 0.5) return 'status-active';
  if (pct > 0.2) return 'usage';
  return 'usage-accent';
}

export function AnalysisPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const navigate = useNavigate();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('AnalysisPage requires authenticated user');

  const [searchParams, setSearchParams] = useSearchParams();
  const initialMarket = searchParams.get('market')?.toUpperCase() || DEFAULT_MARKET;
  const validInitialMarket = MARKETS.some((m) => m.id === initialMarket) ? initialMarket : DEFAULT_MARKET;

  const [selectedMarketKey, setSelectedMarketKey] = useState<string>(validInitialMarket);
  const [overview, setOverview] = useState<MarketOverviewResponse | null>(null);
  const [analysisResponse, setAnalysisResponse] = useState<AnalyzeSuccessResponse | null>(null);
  const [selectedTimeframe, setSelectedTimeframe] = useState('15m');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meData, setMeData] = useState<MeResponse | null>(me);

  // Keep URL in sync with selected market
  useEffect(() => {
    setSearchParams({ market: selectedMarketKey }, { replace: true });
  }, [selectedMarketKey, setSearchParams]);

  // Fetch user quota on mount and when market changes (for display)
  const loadMe = useCallback(async () => {
    if (!accessToken) return;
    try {
      const data = await fetchMe(accessToken);
      setMeData(data);
    } catch (err) {
      console.error('[AnalysisPage] Failed to load quota:', err);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadMe();
  }, [loadMe]);

  const loadOverview = useCallback(async (marketKey: string, timeframe: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await runAnalysis(accessToken, marketKey, timeframe);
      setAnalysisResponse(data);
      setOverview(toDeepAnalysisOverview(data, marketKey));
      // Update quota display from response
      setMeData((prev) => prev ? { ...prev, quota: data.quota, liveSessionQuota: data.liveSessionQuota ?? prev.liveSessionQuota } : null);
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Failed to analyze chart');
      }
      setOverview(null);
      setAnalysisResponse(null);
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  const handleMarketChange = (marketKey: string) => {
    // Clear overview when switching markets
    setOverview(null);
    setAnalysisResponse(null);
    setError(null);
    setSelectedMarketKey(marketKey);
  };

  const handleTimeframeChange = (timeframe: string) => {
    setSelectedTimeframe(timeframe);
    setOverview(null);
    setAnalysisResponse(null);
    setError(null);
  };

  const handleAnalyze = async () => {
    await loadOverview(selectedMarketKey, selectedTimeframe);
  };

  const selectedMarket = MARKETS.find((m) => m.id === selectedMarketKey);
  const fractalContexts = analysisResponse?.multiTf?.fractal?.contexts;
  const fractalTimeframes = ['1m', '15m', '1h', '4h', '1d'].filter(
    (timeframe) => Boolean(fractalContexts?.[timeframe]),
  );

  const quota = meData?.quota;
  const liveSessionQuota = meData?.liveSessionQuota;
  const isFreeTier = meData?.plan.effective === 'free';
  const isProTier = meData?.plan.effective === 'pro';
  const isMaxTier = meData?.plan.effective === 'max';
  const isSuperAdmin = meData?.plan.isSuperAdmin;
  const isAdmin = meData?.plan.isAdmin ?? isSuperAdmin;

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
            <span className="font-headline text-title-lg text-dark-on-surface">Arcametra</span>
          </Link>

          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
            <Link to="/analysis" className="hover:text-dark-primary">Analysis</Link>
            <Link to="/news" className="hover:text-dark-primary">News</Link>
            <Link to="/ai-chat" className="hover:text-dark-primary">AI Chat</Link>
            <Link to="/profile" className="hover:text-dark-primary">Profile</Link>
            <Link to="/plans" className="hover:text-dark-primary">Plans</Link>
            {isSuperAdmin && (
              <AdminTab onClick={() => navigate('/admin')}>Admin</AdminTab>
            )}
            <Link to="/contact" className="hover:text-dark-primary">Contact</Link>
          </nav>

          <div className="flex items-center gap-gutter-md">
            <div className="flex items-center gap-gutter-sm px-gutter-sm py-gutter-xs bg-dark-surface-container rounded-lg border border-dark-outline-variant">
              <span className="font-body text-body-sm text-dark-on-surface-variant">
                {quota ? formatQuotaLabel(quota) : 'Loading...'}
              </span>
            </div>
            <Button variant="ghost" size="sm" onClick={handleSignOut}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg lg:pb-0 pb-20">
        {/* Market Selector */}
        <section className="flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-title-md text-dark-on-surface">Select Market</h2>
          <MarketChips
            currentMarket={selectedMarketKey}
            onMarketChange={handleMarketChange}
          />
        </section>

        {/* Chart Area */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-title-md text-dark-on-surface">
              {selectedMarket?.label} ({selectedMarket?.id})
            </h3>
            <div className="flex items-center gap-gutter-sm">
              {overview && (
                <Badge
                  variant={overview.dataStatus === 'unavailable' ? 'usage' : overview.dataStatus === 'stale' || overview.dataStatus === 'market_closed' ? 'usage-accent' : 'status-active'}
                  className={overview.dataStatus === 'unavailable' ? 'border-dark-error/40 text-dark-error bg-dark-error/10' :
                    overview.dataStatus === 'stale' || overview.dataStatus === 'market_closed' ? 'border-dark-tertiary/40 text-dark-tertiary bg-dark-tertiary/10' : ''}
                >
                  {overview.dataStatus === 'unavailable' && (
                    <>
                      <span className="material-symbols-outlined text-title-sm" aria-hidden="true">error</span>
                      Unavailable
                    </>
                  )}
                  {overview.dataStatus === 'stale' && (
                    <>
                      <span className="material-symbols-outlined text-title-sm" aria-hidden="true">schedule</span>
                      Stale ({overview.candleAgeMinutes?.toFixed(0)} min old)
                    </>
                  )}
                  {overview.dataStatus === 'market_closed' && (
                    <>
                      <span className="material-symbols-outlined text-title-sm" aria-hidden="true">schedule</span>
                      Market Closed
                    </>
                  )}
                  {overview.dataStatus === 'ok' && (
                    <>
                      <span className="live-dot inline-block w-2 h-2 rounded-full bg-dark-secondary" aria-hidden="true" />
                      Live
                    </>
                  )}
                </Badge>
              )}
            </div>
          </div>

          <div className="w-full">
            <MarketChart
              symbol={selectedMarket?.id}
              timeframe={selectedTimeframe}
              onTimeframeChange={handleTimeframeChange}
              height={500}
              tradeSetup={overview && overview.direction && overview.entry !== null && overview.stop !== null ? {
                direction: overview.direction,
                entry: overview.entry!,
                stop: overview.stop!,
                targets: overview.targets,
              } : null}
              showSymbolSelect={false}
            />
          </div>

          {/* Analyze Button */}
          <section className="flex flex-col gap-gutter-sm">
            <Button
              variant="primary"
              size="lg"
              fullWidth
              onClick={handleAnalyze}
              disabled={loading}
              className="w-full sm:w-auto mx-auto"
            >
              {loading ? (
                <>
                  <span className="animate-spin mr-2">⏳</span>
                  Analyzing...
                </>
              ) : isAdmin ? (
                <>
                  <BarChart2 className="w-5 h-5 mr-gutter-sm" aria-hidden="true" />
                  Analyze chart (admin, not charged)
                </>
              ) : (
                <>
                  <BarChart2 className="w-5 h-5 mr-gutter-sm" aria-hidden="true" />
                  Analyze chart (uses 1 analysis)
                </>
              )}
            </Button>

            {error && (
              <div className="flex items-center gap-gutter-sm text-center text-dark-error bg-dark-error/10 border border-dark-error/30 rounded-lg p-4">
                <AlertCircle className="w-5 h-5 flex-shrink-0" aria-hidden="true" />
                <p className="font-body text-body-sm">{error}</p>
                {quota && !quota.unlimited && quota.remaining === 0 && (
                  <Link to="/plans" className="ml-auto text-dark-primary hover:underline font-label text-label-sm">
                    Upgrade options coming soon
                  </Link>
                )}
              </div>
            )}

            {quota && (
              <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
                {isAdmin ? (
                  'Admin: unlimited analyses, not charged'
                ) : (
                  <>
                    {isFreeTier && `Free: 3 analyses/day • ${quota.remaining ?? 0} of ${quota.limit} left today`}
                    {isProTier && `Pro: 350 analyses/month • ${quota.remaining ?? 0} of ${quota.limit} left this month`}
                    {isMaxTier && 'Max: Unlimited analyses'}
                    {liveSessionQuota && !liveSessionQuota.unlimited && (
                      <> • Live session: {liveSessionQuota.remaining ?? 0} of {liveSessionQuota.limit} left this hour</>
                    )}
                  </>
                )}
              </p>
            )}
          </section>
        </section>

        {fractalContexts && fractalTimeframes.length > 0 && (
          <section className="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-sm flex-wrap">
              <h3 className="font-headline text-title-md text-dark-on-surface">Fractal context</h3>
              <Badge variant="status-active">{selectedTimeframe} primary</Badge>
            </div>
            <p className="font-body text-body-sm text-dark-on-surface-variant">
              Each concept is classified against its nearest higher-timeframe dealing range.
            </p>
            <div className="flex flex-col gap-gutter-sm">
              {fractalTimeframes.map((timeframe) => {
                const context = fractalContexts[timeframe];
                const parent = context.parentTimeframe ? fractalContexts[context.parentTimeframe] : undefined;
                const internal = context.concepts.filter((concept) => concept.scope === 'internal').length;
                const external = context.concepts.filter((concept) => concept.scope === 'external').length;
                const examples = context.concepts.slice(0, 4);
                return (
                  <div key={timeframe} className="rounded-lg bg-dark-surface p-gutter-sm border border-dark-outline-variant/60">
                    <div className="flex items-center gap-gutter-sm flex-wrap">
                      <Badge variant={timeframe === selectedTimeframe ? 'status-active' : 'usage'}>{timeframe}</Badge>
                      <span className="font-label text-label-sm text-dark-on-surface">{context.trend}</span>
                      <span className="font-body text-body-xs text-dark-on-surface-variant">
                        {context.parentTimeframe
                          ? `Parent: ${context.parentTimeframe} (${parent?.trend ?? 'unknown'})`
                          : 'Highest timeframe'}
                      </span>
                    </div>
                    <p className="font-body text-body-xs text-dark-on-surface-variant mt-1">
                      {context.concepts.length} concepts · internal {internal} · external {external}
                    </p>
                    {examples.length > 0 && (
                      <p className="font-body text-body-xs text-dark-on-surface-variant mt-1">
                        {examples.map((concept) => `${concept.label} [${concept.scope}]`).join(' · ')}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Trade Idea Card */}
        {overview && (
          <section className="flex flex-col gap-gutter-md">
            <TradeIdeaCard
              market={overview.market}
              direction={overview.direction}
              entry={overview.entry}
              stop={overview.stop}
              targets={overview.targets}
              rr={overview.rr}
              confidence={overview.confidence}
              bias={overview.bias}
              explanation={overview.explanation}
              updatedAt={overview.updatedAt}
              dataStatus={overview.dataStatus}
              unavailableReason={overview.unavailableReason}
              news={overview.news}
              onDeepAnalysis={() => {
                // Navigate to deep analysis with the overview in state
                navigate('/analysis/deep', { state: { overview, market: selectedMarketKey, timeframe: selectedTimeframe, analysisResponse } });
              }}
            />
          </section>
        )}

        {/* Empty State */}
        {!overview && !loading && !error && (
          <section className="flex flex-col gap-gutter-md">
            <Card variant="elevated" className="neon-card-glow-sm text-center py-12 px-6">
              <TrendingUp className="w-12 h-12 mx-auto text-dark-on-surface-variant/50 mb-4" aria-hidden="true" />
              <h3 className="font-headline text-title-md text-dark-on-surface">No analysis yet</h3>
              <p className="font-body text-body-md text-dark-on-surface-variant mt-2">
                Select a market and click <strong>"Analyze chart"</strong> to generate a trade idea.
              </p>
              <p className="font-body text-body-sm text-dark-on-surface-variant mt-4">
                Each analysis uses 1 from your daily/monthly quota. Free: 3/day • Pro: 350/month • Max: Unlimited
              </p>
            </Card>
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
        {overview && (
          <p className="font-mono text-label-sm text-dark-on-surface-variant text-center tabular-nums">
            Updated {formatTime(overview.updatedAt)} (your local time)
          </p>
        )}
      </main>
    </div>
  );
}