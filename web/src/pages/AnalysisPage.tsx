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
import { MARKETS, DEFAULT_MARKET, type MarketConfig } from '../config/markets.js';
import { fetchMe, runAnalysis, refreshLiveSetups, type MarketOverviewResponse, type MeResponse, type AnalyzeSuccessResponse, type LiveSetupRefreshResponse } from '../lib/api.js';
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
  const [liveSetups, setLiveSetups] = useState<LiveSetupRefreshResponse['setups'] | null>(null);
  const [liveCandidates, setLiveCandidates] = useState<LiveSetupRefreshResponse['entryModelCandidates'] | null>(null);
  const [liveConfluence, setLiveConfluence] = useState<LiveSetupRefreshResponse['confluence'] | null>(null);
  const [liveChartPatterns, setLiveChartPatterns] = useState<LiveSetupRefreshResponse['chartPatterns'] | null>(null);
  const [liveLifecycle, setLiveLifecycle] = useState<LiveSetupRefreshResponse['setupLifecycle'] | null>(null);
  const [liveScanStatus, setLiveScanStatus] = useState<'idle' | 'monitoring' | 'closed' | 'unavailable' | 'paused'>('idle');
  const [liveScannedAt, setLiveScannedAt] = useState<string | null>(null);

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
      setLiveSetups(data.multiTf?.timeframes?.[timeframe]?.setups ?? null);
      setLiveCandidates(data.multiTf?.timeframes?.[timeframe]?.entryModelCandidates ?? null);
      setLiveConfluence(data.multiTf?.timeframes?.[timeframe]?.confluence ?? null);
      setLiveChartPatterns(data.multiTf?.timeframes?.[timeframe]?.chartPatterns ?? null);
      setLiveLifecycle(null);
      setLiveScanStatus('monitoring');
      setLiveScannedAt(new Date().toISOString());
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
      setLiveSetups(null);
      setLiveCandidates(null);
      setLiveConfluence(null);
      setLiveChartPatterns(null);
      setLiveLifecycle(null);
      setLiveScanStatus('idle');
      setLiveScannedAt(null);
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  // Refresh setup discovery only while this analysis screen is mounted and visible.
  // Refresh requests are quota-free and never save a second analysis.
  useEffect(() => {
    if (!analysisResponse || loading) return;
    let active = true;
    let inFlight = false;
    const poll = async () => {
      if (!active || document.visibilityState !== 'visible' || inFlight) return;
      inFlight = true;
      try {
        const fresh = await refreshLiveSetups(accessToken, selectedMarketKey, selectedTimeframe);
        if (!active) return;
        setLiveSetups(fresh.setups);
        setLiveCandidates(fresh.entryModelCandidates);
        setLiveConfluence(fresh.confluence ?? null);
        setLiveChartPatterns(fresh.chartPatterns ?? null);
        setLiveLifecycle(fresh.setupLifecycle);
        setLiveScannedAt(fresh.scannedAt);
        setLiveScanStatus(fresh.marketQuote?.status === 'closed' ? 'closed' :
          fresh.marketQuote?.status === 'normal' || fresh.marketQuote?.status === 'wide' ? 'monitoring' : 'unavailable');
      } catch {
        if (!active) return;
        setLiveSetups([]);
        setLiveCandidates([]);
        setLiveConfluence(null);
        setLiveChartPatterns(null);
        setLiveLifecycle(null);
        setLiveScanStatus('unavailable');
      } finally {
        inFlight = false;
      }
    };
    void poll();
    const interval = window.setInterval(() => { void poll(); }, 12000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void poll();
      else setLiveScanStatus('paused');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [accessToken, analysisResponse?.analysis.id, selectedMarketKey, selectedTimeframe, loading]);

  const handleMarketChange = (marketKey: string) => {
    // Clear overview when switching markets
    setOverview(null);
    setAnalysisResponse(null);
    setLiveSetups(null);
    setLiveCandidates(null);
    setLiveConfluence(null);
    setLiveChartPatterns(null);
    setLiveScanStatus('idle');
    setLiveScannedAt(null);
    setError(null);
    setSelectedMarketKey(marketKey);
  };

  const handleTimeframeChange = (timeframe: string) => {
    setSelectedTimeframe(timeframe);
    setOverview(null);
    setAnalysisResponse(null);
    setLiveSetups(null);
    setLiveCandidates(null);
    setLiveScanStatus('idle');
    setLiveScannedAt(null);
    setError(null);
  };

  const handleAnalyze = async () => {
    await loadOverview(selectedMarketKey, selectedTimeframe);
  };

  const selectedMarket = MARKETS.find((m) => m.id === selectedMarketKey);
  const fractalContexts = analysisResponse?.multiTf?.fractal?.contexts;
  const selectedContext = fractalContexts?.[selectedTimeframe];
  const parentContext = selectedContext?.parentTimeframe ? fractalContexts?.[selectedContext.parentTimeframe] : undefined;
  const parentLiquidityConcepts = (parentContext?.concepts ?? [])
    .filter((concept) => concept.kind === 'liquidity' || concept.kind === 'equal_level')
    .slice(0, 6);
  const timeframeOrder = ['1m', '5m', '15m', '1h', '4h', '1d'];
  const selectedRank = timeframeOrder.indexOf(selectedTimeframe);
  const selectedOutput = analysisResponse?.multiTf?.timeframes?.[selectedTimeframe];
  const higherLiquidityPools = (analysisResponse?.multiTf?.liquidity?.pools ?? [])
    .filter((pool) => timeframeOrder.indexOf(pool.timeframe) > selectedRank && pool.status !== 'taken')
    .sort((left, right) => timeframeOrder.indexOf(left.timeframe) - timeframeOrder.indexOf(right.timeframe) || right.weight - left.weight)
    .slice(0, 6);
  const executionMarkers = (analysisResponse?.multiTf?.markers?.[selectedTimeframe] ?? [])
    .filter((marker) => ['mss', 'cisd', 'bos', 'choch', 'ob', 'fvg', 'breaker'].includes(marker.kind))
    .sort((left, right) => left.confirmedAt.localeCompare(right.confirmedAt));
  const selectedSetups = liveSetups ?? selectedOutput?.setups ?? [];
  const entryModelCandidates = liveCandidates ?? selectedOutput?.entryModelCandidates ?? [];
  const projectedEntries = analysisResponse?.multiTf?.projectedEntries ?? [];
  const developingSetups = entryModelCandidates.filter((candidate) => candidate.status === 'developing' && candidate.entryZone !== null).sort((a, b) => b.score - a.score);
  const formatPrice = (price: number) => price.toLocaleString(undefined, { maximumFractionDigits: 5 });
  const markerLabel = (kind: string) => ({
    mss: 'Market Structure Shift (MSS)', cisd: 'Change in State of Delivery (CISD)',
    bos: 'Break of Structure (BOS)', choch: 'Change of Character (CHoCH)',
    ob: 'Order Block', fvg: 'Fair Value Gap', breaker: 'Breaker Block',
  } as Record<string, string>)[kind] ?? kind.toUpperCase();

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
              potentialSetups={developingSetups}
              showSymbolSelect={false}
            />
            {developingSetups.length > 0 && (
              <section className="mt-3 rounded-xl border border-dark-outline-variant bg-dark-surface-container/60 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="font-label text-label-md text-dark-on-surface">Most probable developing setups</h3>
                  <span className="text-xs text-dark-on-surface-variant">Unconfirmed · dashed chart levels</span>
                </div>
                <div className="grid gap-2">
                  {developingSetups.slice(0, 3).map((candidate) => (
                    <div key={`${candidate.model}-${candidate.direction}`} className="rounded-lg border border-dark-outline-variant/70 p-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-sm text-dark-on-surface">{candidate.direction === 'long' ? 'Potential LONG' : 'Potential SHORT'} · {candidate.label}</strong>
                        <span className="text-xs text-dark-on-surface-variant">{selectedTimeframe.toUpperCase()} · Confluence score {candidate.score}/100</span>
                      </div>
                      {candidate.entryZone && (
                        <p className="mt-1 text-xs text-dark-on-surface-variant">
                          Entry zone {formatPrice(candidate.entryZone.bottom)}–{formatPrice(candidate.entryZone.top)}
                          {candidate.invalidation !== null ? ` · Invalidation ${formatPrice(candidate.invalidation)}` : ''}
                          {candidate.target !== null ? ` · Liquidity target ${formatPrice(candidate.target)}` : ''}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-dark-on-surface-variant">{candidate.reasons.join(' ')}</p>
                      <p className="mt-1 text-xs text-dark-on-surface-variant">Waiting for confirmation on the selected timeframe. This is not an active trade.</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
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


        {fractalContexts && selectedContext && (
          <section className="rounded-xl border border-dark-outline-variant bg-dark-surface-container p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-gutter-sm flex-wrap">
              <div>
                <h3 className="font-headline text-title-md text-dark-on-surface">Fractal context &amp; entry model</h3>
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Higher-timeframe liquidity objectives connected to {selectedTimeframe} execution evidence.
                </p>
              </div>
              <Badge variant="status-active">{selectedTimeframe} execution</Badge>
            </div>

            <div className="rounded-lg bg-dark-surface p-gutter-sm border border-dark-outline-variant/60">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-label text-label-sm text-dark-on-surface">1 · Higher-timeframe liquidity objectives</span>
                <span className="font-body text-body-xs text-dark-on-surface-variant">
                  {selectedContext.parentTimeframe ? `Nearest context: ${selectedContext.parentTimeframe}` : 'Highest available timeframe'}
                </span>
              </div>
              {parentLiquidityConcepts.length > 0 && (
                <div className="mt-2 rounded-md border border-dark-outline-variant/50 p-2">
                  <p className="font-label text-label-sm text-dark-on-surface">
                    {selectedContext.parentTimeframe} liquidity map
                  </p>
                  <div className="flex flex-col gap-2 mt-1">
                    {parentLiquidityConcepts.map((concept) => (
                      <div key={concept.id} className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-body text-body-xs text-dark-on-surface">{concept.label}</p>
                          <p className="font-body text-body-xs text-dark-on-surface-variant">
                            {concept.status} · {concept.scope} · {concept.alignment}
                          </p>
                        </div>
                        <p className="font-label text-label-sm text-dark-on-surface tabular-nums shrink-0">
                          {formatPrice((concept.priceHigh + concept.priceLow) / 2)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {higherLiquidityPools.length > 0 ? (
                <div className="flex flex-col gap-2 mt-2">
                  {higherLiquidityPools.map((pool) => {
                    const buySide = /high|pdh|pwh/i.test(pool.source);
                    return (
                      <div key={pool.id} className="flex items-start justify-between gap-3 border-t border-dark-outline-variant/40 pt-2">
                        <div className="min-w-0">
                          <p className="font-label text-label-sm text-dark-on-surface">
                            {buySide ? 'Buy-side liquidity' : 'Sell-side liquidity'} · {pool.timeframe}
                          </p>
                          <p className="font-body text-body-xs text-dark-on-surface-variant">{pool.reason} · {pool.source.replace(/_/g, ' ')}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-label text-label-sm text-dark-on-surface tabular-nums">{formatPrice(pool.price)}</p>
                          <Badge variant={pool.status === 'swept' ? 'status-active' : 'usage'}>{pool.status}</Badge>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">
                  No higher-timeframe liquidity pool was detected in the available data. No target is being inferred.
                </p>
              )}
            </div>

            <div className="rounded-lg bg-dark-surface p-gutter-sm border border-dark-outline-variant/60">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-label text-label-sm text-dark-on-surface">2 · Dealing range &amp; structure</span>
                <span className="font-body text-body-xs text-dark-on-surface-variant">
                  {selectedContext.rangeTimeframe ? `Range source: ${selectedContext.rangeTimeframe}` : 'Range unavailable'}
                </span>
              </div>
              {selectedContext.scopeRange ? (
                <div className="grid grid-cols-3 gap-2 mt-2">
                  <div><p className="font-body text-body-xs text-dark-on-surface-variant">High</p><p className="font-label text-label-sm text-dark-on-surface tabular-nums">{formatPrice(selectedContext.scopeRange.high)}</p></div>
                  <div><p className="font-body text-body-xs text-dark-on-surface-variant">Equilibrium</p><p className="font-label text-label-sm text-dark-on-surface tabular-nums">{formatPrice(selectedContext.scopeRange.equilibrium)}</p></div>
                  <div><p className="font-body text-body-xs text-dark-on-surface-variant">Low</p><p className="font-label text-label-sm text-dark-on-surface tabular-nums">{formatPrice(selectedContext.scopeRange.low)}</p></div>
                </div>
              ) : (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">No valid swing-high/swing-low dealing range is available yet.</p>
              )}
              <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">
                {selectedContext.trend} structure · {selectedContext.concepts.length} detected concepts
              </p>
            </div>

            <div className="rounded-lg bg-dark-surface p-gutter-sm border border-dark-outline-variant/60">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-label text-label-sm text-dark-on-surface">3 · {selectedTimeframe} entry confirmations</span>
                <span className="font-body text-body-xs text-dark-on-surface-variant">MSS → CISD → OB/FVG, when detected</span>
              </div>
              {executionMarkers.length > 0 ? (
                <div className="flex flex-col gap-2 mt-2">
                  {executionMarkers.map((marker) => (
                    <div key={marker.id} className="flex items-start justify-between gap-3 border-t border-dark-outline-variant/40 pt-2">
                      <div className="min-w-0">
                        <p className="font-label text-label-sm text-dark-on-surface">{markerLabel(marker.kind)}</p>
                        <p className="font-body text-body-xs text-dark-on-surface-variant">{marker.reason} · {marker.direction === 'long' ? 'Bullish' : marker.direction === 'short' ? 'Bearish' : 'Neutral'} · {formatTime(marker.confirmedAt)}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-label text-label-sm text-dark-on-surface tabular-nums">{formatPrice(marker.priceRange.mid)}</p>
                        <Badge variant={marker.status === 'invalidated' ? 'usage' : 'status-active'}>{marker.status}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">
                  No MSS, CISD, structure break, OB or FVG confirmation detected on {selectedTimeframe}. Wait for a confirmed entry model.
                </p>
              )}
            </div>

            <div className="rounded-lg bg-dark-surface p-gutter-sm border border-dark-outline-variant/60">
              <span className="font-label text-label-sm text-dark-on-surface">4 · {selectedTimeframe} trade plan</span>
              {liveLifecycle && liveLifecycle.length > 0 && (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-1">
                  Lifecycle · {liveLifecycle.filter((item) => item.status === 'pending').length} pending · {liveLifecycle.filter((item) => item.status === 'poi_touched').length} POI touched · {liveLifecycle.filter((item) => item.status === 'expired').length} expired · {liveLifecycle.filter((item) => item.status === 'invalidated' || item.status === 'stop_hit' || item.status === 'target_hit' || item.status === 'ambiguous').length} invalidated / completed / ambiguous
                </p>
              )}
              {selectedSetups.length > 0 ? (
                <div className="flex flex-col gap-2 mt-2">
                  {selectedSetups.slice(0, 3).map((setup, index) => (
                    <div key={`${selectedTimeframe}-setup-${index}`} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div><p className="font-body text-body-xs text-dark-on-surface-variant">Direction</p><p className="font-label text-label-sm text-dark-on-surface">{setup.direction}</p></div>
                      <div><p className="font-body text-body-xs text-dark-on-surface-variant">Entry</p><p className="font-label text-label-sm text-dark-on-surface tabular-nums">{formatPrice(setup.entry)}</p></div>
                      <div><p className="font-body text-body-xs text-dark-on-surface-variant">Stop</p><p className="font-label text-label-sm text-dark-on-surface tabular-nums">{formatPrice(setup.stop)}</p></div>
                      <div><p className="font-body text-body-xs text-dark-on-surface-variant">Targets</p><p className="font-label text-label-sm text-dark-on-surface tabular-nums">{setup.targets.map(formatPrice).join(', ')}</p></div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">
                   No live {selectedTimeframe} entry is valid at this snapshot. The engine keeps scanning for the next setup while this screen stays open.
                </p>
              )}
            </div>

            <div className="rounded-lg bg-dark-surface p-gutter-sm border border-dark-outline-variant/60">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-label text-label-sm text-dark-on-surface">5 · Higher-timeframe POI context</span>
                <span className="font-body text-body-xs text-dark-on-surface-variant">Live quote anchored · not trade signals</span>
              </div>
              {projectedEntries.length > 0 ? (
                <div className="flex flex-col gap-2 mt-2">
                  {projectedEntries.map((candidate) => (
                    <div key={candidate.id} className="border-t border-dark-outline-variant/40 pt-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-label text-label-sm text-dark-on-surface">
                            {candidate.label} · {candidate.timeframe}
                            {candidate.priority === 'major' ? ' · MAJOR HTF POI' : ' · CONTEXT POI'}
                          </p>
                          <p className="font-body text-body-xs text-dark-on-surface-variant">
                            {candidate.direction === 'long' ? 'Bullish' : 'Bearish'} · Context only · {candidate.timeframe} POI / {candidate.executionTimeframe} execution · {candidate.snapshotSource === 'live_quote' ? 'Live quote' : 'Last closed candle'} {formatPrice(candidate.snapshotPrice)} · {formatTime(candidate.snapshotAt)}
                          </p>
                        </div>
                        <Badge variant={candidate.status === 'at_price' ? 'status-active' : 'usage'}>
                          {candidate.status === 'at_price' ? 'At current price' : 'Pending'}
                        </Badge>
                      </div>
                      <p className="font-body text-body-xs text-dark-on-surface-variant mt-1 tabular-nums">
                        POI zone {formatPrice(candidate.entryZone.bottom)} – {formatPrice(candidate.entryZone.top)}
                        {' · Invalidation '}{formatPrice(candidate.invalidation)}
                        {candidate.target !== null ? ` · Target ${formatPrice(candidate.target)}` : ''}
                      </p>
                      <ul className="mt-1 list-disc pl-4">
                        {candidate.reasons.map((reason, index) => (
                          <li key={index} className="font-body text-body-xs text-dark-on-surface-variant">{reason}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">
                  No unmitigated higher-timeframe POIs are currently positioned at or ahead of price. The selected timeframe still requires its own independent entry trigger.
                </p>
              )}
            </div>

            <div className="rounded-lg bg-dark-surface p-gutter-sm border border-dark-outline-variant/60">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-label text-label-sm text-dark-on-surface">6 · ICT confluence confirmation</span>
                <span className="font-body text-body-xs text-dark-on-surface-variant">Selected {selectedTimeframe} candles</span>
              </div>
              {liveConfluence?.fibonacci ? (
                <div className="mt-2">
                  <p className="font-body text-body-xs text-dark-on-surface-variant">
                    Fibonacci {liveConfluence.fibonacci.direction === 'long' ? 'bullish impulse' : 'bearish impulse'} · OTE {formatPrice(liveConfluence.fibonacci.oteZone.bottom)} – {formatPrice(liveConfluence.fibonacci.oteZone.top)}
                    {liveConfluence.fibonacci.inOte ? ' · Price interacting with OTE' : ''}
                  </p>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {liveConfluence.fibonacci.levels.map((level) => (
                      <span key={level.ratio} className="rounded-md border border-dark-outline-variant px-2 py-1 font-body text-body-xs tabular-nums">
                        {level.label} · {formatPrice(level.price)}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">Waiting for two confirmed opposing swing points to anchor Fibonacci.</p>
              )}
              {liveConfluence?.candlestickPatterns.length ? (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">
                  Closed-candle patterns: {liveConfluence.candlestickPatterns.map((item) => item.pattern.replaceAll('_', ' ')).join(', ')}.
                </p>
              ) : (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">No qualifying reversal pattern on the latest closed candle.</p>
              )}
              {liveConfluence?.confirmations.some((item) => item.chartPatternSupport.length) && (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">
                  Supporting formations: {Array.from(new Set(liveConfluence.confirmations.flatMap((item) => item.chartPatternSupport))).map((name) => name.replaceAll('_', ' ')).join(', ')}. Context only; not standalone entry triggers.
                </p>
              )}
              {liveChartPatterns?.patterns?.length ? (
                <div className="mt-2 border-t border-dark-outline-variant/40 pt-2">
                  <p className="font-label text-label-sm text-dark-on-surface">Chart formations · {selectedTimeframe}</p>
                  {liveChartPatterns!.patterns.map((pattern, index) => (
                    <div key={`${pattern.pattern}-${pattern.endTs}-${index}`} className="mt-2">
                      <p className="font-body text-body-xs text-dark-on-surface-variant">
                        {pattern.pattern.replaceAll('_', ' ')} · {pattern.direction} · {pattern.status} · score {pattern.score}/100
                      </p>
                      {pattern.completionZone && <p className="font-body text-body-xs text-dark-on-surface-variant tabular-nums">Completion zone {formatPrice(pattern.completionZone.bottom)} – {formatPrice(pattern.completionZone.top)}</p>}
                    </div>
                  ))}
                </div>
              ) : null}
              {liveChartPatterns?.timeCycle && (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">
                  Time-cycle window · every {liveChartPatterns!.timeCycle!.periodBars} bars · confidence {liveChartPatterns!.timeCycle!.confidence}% · timing context only, no directional prediction.
                </p>
              )}
              <div className="flex flex-col gap-2 mt-2">
                {(liveConfluence?.confirmations ?? []).map((confirmation) => (
                  <div key={confirmation.direction} className="border-t border-dark-outline-variant/40 pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-sm text-dark-on-surface">{confirmation.direction === 'long' ? 'Bullish' : 'Bearish'} confluence · {confirmation.score}/100</span>
                      <Badge variant={confirmation.status === 'confirmed' ? 'status-active' : 'usage'}>
                        {confirmation.status === 'confirmed' ? 'Confirmed' : 'Developing'}
                      </Badge>
                    </div>
                    <p className="font-body text-body-xs text-dark-on-surface-variant mt-1">
                      Sweep {confirmation.liquiditySweep ? '✓' : '—'} · Structure {confirmation.structureShift ? '✓' : '—'} · Fibonacci {confirmation.fibonacci ? '✓' : '—'} · FVG {confirmation.fvg ? '✓' : '—'} · Candle {confirmation.candlestickPatterns.length ? '✓' : '—'}
                    </p>
                    {confirmation.reasons.length > 0 && (
                      <ul className="mt-1 list-disc pl-4">
                        {confirmation.reasons.map((reason, index) => (
                          <li key={index} className="font-body text-body-xs text-dark-on-surface-variant">{reason}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg bg-dark-surface p-gutter-sm border border-dark-outline-variant/60">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-label text-label-sm text-dark-on-surface">7 · Independent entry-model scan</span>
                <span className="font-body text-body-xs text-dark-on-surface-variant">
                  {liveScanStatus === 'monitoring' ? 'LIVE · rescans every 12s' : liveScanStatus === 'closed' ? 'Market closed' : liveScanStatus === 'paused' ? 'Screen hidden · paused' : liveScanStatus === 'unavailable' ? 'Live quote unavailable' : 'Waiting for scan'}
                  {liveScannedAt ? ` · ${formatTime(liveScannedAt)}` : ''}
                </span>
              </div>
              {entryModelCandidates.length > 0 ? (
                <div className="flex flex-col gap-2 mt-2">
                  {entryModelCandidates.map((candidate) => (
                    <div key={`${candidate.model}-${candidate.direction}-${candidate.entryZone?.bottom ?? 'none'}-${candidate.entryZone?.top ?? 'none'}`} className="border-t border-dark-outline-variant/40 pt-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-label text-label-sm text-dark-on-surface">{candidate.label}</p>
                          <p className="font-body text-body-xs text-dark-on-surface-variant">
                            {candidate.direction === 'long' ? 'Bullish' : 'Bearish'} · Rank {candidate.score}
                          </p>
                        </div>
                        <Badge variant={candidate.status === 'confirmed' ? 'status-active' : 'usage'}>
                          {candidate.status === 'confirmed' ? 'Confirmed' : 'Developing'}
                        </Badge>
                      </div>
                      {candidate.entryZone && (
                        <p className="font-body text-body-xs text-dark-on-surface-variant mt-1 tabular-nums">
                          Zone {formatPrice(candidate.entryZone.bottom)} – {formatPrice(candidate.entryZone.top)}
                          {candidate.target !== null ? ` · Target ${formatPrice(candidate.target)}` : ''}
                        </p>
                      )}
                      <ul className="mt-1 list-disc pl-4">
                        {candidate.reasons.slice(0, 2).map((reason, index) => (
                          <li key={index} className="font-body text-body-xs text-dark-on-surface-variant">{reason}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="font-body text-body-xs text-dark-on-surface-variant mt-2">
                   No valid trigger at this moment. Live discovery is {liveScanStatus === 'monitoring' ? 'running every 12 seconds' : liveScanStatus === 'closed' ? 'paused because the market is closed' : liveScanStatus === 'paused' ? 'paused while this screen is hidden' : 'temporarily unavailable'}; it will replace missed or invalidated setups when a new one appears.
                </p>
              )}
            </div>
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