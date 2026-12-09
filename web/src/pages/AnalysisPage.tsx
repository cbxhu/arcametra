import { useCallback, useEffect, useRef, useState } from 'react';
import { CreditCard, BarChart3, RefreshCw, Play, LogOut } from 'lucide-react';
import {
  ApiError,
  clearClientCandlesCache,
  clearClientLivePriceCache,
  fetchCandles,
  fetchLivePrice,
  runAnalysis,
  type CandleItem,
  type EngineOutput,
  type LivePriceEntry,
  type MultiTfResult,
} from '../lib/api';
import { getCandles, getLiveFeed, isValidCandle, type Candle as CryptoCandle, type LiveCandle, type FeedStatus } from '../lib/cryptoFeed';
import { useAuthContext } from '../App';
import { AnalysisChart } from '../components/AnalysisChart';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui';

const SYMBOLS = ['XAUUSD', 'BTCUSDT', 'ETHUSDT'] as const;

function formatPlanLabel(plan: { effective: 'free' | 'pro' | 'max'; isSuperAdmin: boolean }): string {
  if (plan.effective === 'max') return 'Max ($50/mo)';
  if (plan.effective === 'pro') return 'Pro ($10/mo)';
  return 'Free';
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

/**
 * Gold (XAU/USD) market hours: open Sunday 22:00 UTC → closed Friday 22:00 UTC.
 * Crypto is always open.
 */
function isGoldMarketOpenNow(now: Date = new Date()): boolean {
  const day = now.getUTCDay(); // 0=Sun … 6=Sat
  const hour = now.getUTCHours();
  const mins = now.getUTCMinutes();
  const t = hour * 60 + mins;
  // Friday after 22:00 UTC → closed
  if (day === 5 && t >= 22 * 60) return false;
  // Saturday → closed
  if (day === 6) return false;
  // Sunday before 22:00 UTC → closed
  if (day === 0 && t < 22 * 60) return false;
  return true;
}

export function AnalysisPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('AnalysisPage requires authenticated user');

  const [symbol, setSymbol] = useState<string>('XAUUSD');
  const [timeframe, setTimeframe] = useState<string>('15m');

  const [candles, setCandles] = useState<CandleItem[]>([]);
  const [engineOutput, setEngineOutput] = useState<EngineOutput | null>(null);
  const [multiTf, setMultiTf] = useState<MultiTfResult | null>(null);
  const [serverExplanation, setServerExplanation] = useState<string | null>(null);
  const [chartCached, setChartCached] = useState(false);
  const [chartDelayed, setChartDelayed] = useState(false);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [chartSource, setChartSource] = useState<string | null>(null);
  const [lastCandleTime, setLastCandleTime] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [analysisReady, setAnalysisReady] = useState(false);
  const [feedStatus, setFeedStatus] = useState<FeedStatus>('connecting');
  const [livePrice, setLivePrice] = useState<LivePriceEntry | null>(null);
  const [livePriceError, setLivePriceError] = useState<string | null>(null);

  const liveFeed = getLiveFeed();

  const [running, setRunning] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [viewResetKey, setViewResetKey] = useState(0);

  // AbortController for the in-flight candles request so stale responses
  // (e.g. old symbol resolving after a switch) never overwrite the chart.
  const abortCtrlRef = useRef<AbortController | null>(null);

  const abortCurrentRequest = useCallback(() => {
    if (abortCtrlRef.current) {
      abortCtrlRef.current.abort();
      abortCtrlRef.current = null;
    }
  }, []);

  const loadCandles = useCallback(
    async (targetSymbol: string, targetTimeframe: string, options?: { forceFresh?: boolean }) => {
      // Cancel any previous request so only the latest can update the chart.
      abortCurrentRequest();
      const ctrl = new AbortController();
      abortCtrlRef.current = ctrl;

      setChartLoading(true);
      setChartError(null);
      setResultMsg(null); // clear stale "Saved ..." message on switch
      setChartSource(null);
      setCandles([]); // clear old candles when switching timeframe/symbol
      setEngineOutput(null);
      setMultiTf(null);
      setServerExplanation(null);
      setAnalysisReady(false);
      setViewResetKey((k) => k + 1); // tell the chart to reset autoscale + range
      try {
        const isCrypto = targetSymbol === 'BTCUSDT' || targetSymbol === 'ETHUSDT';

        if (isCrypto) {
          // Crypto: fetch directly from the exchange (zero Render/Supabase load).
          const { candles } = await getCandles(
            targetSymbol,
            targetTimeframe,
            options?.forceFresh ? 500 : 300,
          );
          if (ctrl.signal.aborted) return;
          const valid = candles.filter(isValidCandle);
          const mapped: CandleItem[] = valid.map((c) => ({
            symbol: targetSymbol,
            timeframe: targetTimeframe,
            ts: new Date(c.ts).toISOString(),
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            volume: c.volume,
          }));
          setCandles(mapped);
          setChartCached(false);
          setChartDelayed(false);
          setChartSource('exchange');
          // Crypto: last candle time from the newest valid candle
          const lastC = mapped.length > 0 ? mapped[mapped.length - 1] : null;
          setLastCandleTime(lastC ? lastC.ts : null);
          setFetchedAt(new Date().toISOString());
        } else {
          // Gold: server-backed /api/candles (Twelve Data, stored in Supabase).
          const data = await fetchCandles(accessToken, targetSymbol, targetTimeframe, options);
          if (ctrl.signal.aborted) return;
          const valid = data.candles.filter(isValidCandle);
          setCandles(valid);
          setChartCached(data.cached);
          setChartDelayed(Boolean(data.delayed));
          setChartSource(data.cached ? 'server-cache' : 'twelve-data');
          setLastCandleTime(data.lastCandleTime ?? (valid.length > 0 ? valid[valid.length - 1].ts : null));
          setFetchedAt(data.fetchedAt ?? new Date().toISOString());
        }
      } catch (err) {
        if (ctrl.signal.aborted) return;
        if (err instanceof ApiError) {
          setChartError(err.payload.message || err.message);
        } else {
          setChartError(err instanceof Error ? err.message : 'Unable to load chart candles');
        }
      } finally {
        if (!ctrl.signal.aborted) {
          abortCtrlRef.current = null;
          setChartLoading(false);
        }
      }
    },
    [accessToken, abortCurrentRequest],
  );

  useEffect(() => {
    void loadCandles(symbol, timeframe);
  }, [symbol, timeframe, loadCandles]);

  // ---- Live crypto feed (zero server/Supabase load) ----
  useEffect(() => {
    const isCrypto = symbol === 'BTCUSDT' || symbol === 'ETHUSDT';
    if (!isCrypto) {
      liveFeed.unsubscribe();
      setFeedStatus('connecting');
      return;
    }

    liveFeed.subscribe(symbol, timeframe, (candle, status) => {
      setFeedStatus(status);
      // Ignore status-only notifications (empty candle) and invalid candles.
      if (!isValidCandle(candle)) return;
      const item: CandleItem = {
        symbol,
        timeframe,
        ts: new Date(candle.ts).toISOString(),
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        volume: candle.volume,
      };
      setCandles((prev) => {
        const last = prev[prev.length - 1];
        const sameTs = last && last.ts === item.ts;

        if (candle.closed) {
          // Closed candle: append if not already present (by ts).
          if (sameTs && last.close !== item.close) {
            return [...prev.slice(0, -1), { ...last, ...item }];
          }
          if (!sameTs) {
            return [...prev, item];
          }
          return prev;
        }

        // Forming candle (closed=false): replace last candle with same ts, or append.
        if (sameTs) {
          return [...prev.slice(0, -1), item];
        }
        return [...prev, item];
      });
    });

    return () => {
      liveFeed.unsubscribe();
    };
  }, [symbol, timeframe, liveFeed]);

  // ---- Gold live price polling (~30s, zero extra server load due to client cache) ----
  const LIVE_POLL_MS = 30 * 1000;
  useEffect(() => {
    const isGold = symbol === 'XAUUSD';
    if (!isGold || !accessToken) return;

    let timer: ReturnType<typeof setTimeout>;
    let mounted = true;

    const poll = async () => {
      if (!mounted) return;
      try {
        const price = await fetchLivePrice(accessToken, symbol);
        setLivePrice(price);
        setLivePriceError(null);
      } catch (err) {
        setLivePriceError(err instanceof Error ? err.message : 'Live price unavailable');
      } finally {
        if (mounted) {
          timer = setTimeout(poll, LIVE_POLL_MS);
        }
      }
    };

    void poll();
    return () => {
      mounted = false;
      if (timer) clearTimeout(timer);
    };
  }, [symbol, accessToken]);

  // Clear live price cache when symbol changes (avoid stale cross-symbol prices).
  useEffect(() => {
    return () => {
      clearClientLivePriceCache();
    };
  }, [symbol]);

  const handleRunAnalysis = async () => {
    setRunning(true);
    setResultMsg(null);
    setErrorMsg(null);
    try {
      const res = await runAnalysis(accessToken, symbol, timeframe);
      if (res.analysis.result_json) {
        setEngineOutput(res.analysis.result_json as EngineOutput);
        setAnalysisReady(true);
      }
      if (res.multiTf) {
        setMultiTf(res.multiTf);
      }
      setServerExplanation(res.analysis.explanation ?? null);
      const explanation = res.analysis.explanation ? ` ${res.analysis.explanation}` : '';
      setResultMsg(
        `Saved ${res.analysis.symbol} (${res.analysis.timeframe}) analysis.${explanation} Remaining this month: ${
          res.quota.unlimited ? 'Unlimited' : `${res.quota.remaining ?? 0} of ${res.quota.limit}`
        }. ${res.disclaimer}`,
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.payload.message || err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Analysis request failed');
      }
    } finally {
      setRunning(false);
    }
  };

  const quotaText = me.quota.unlimited
    ? `${me.quota.used} used (Unlimited)`
    : `${me.quota.used} / ${me.quota.limit} used (${me.quota.remaining ?? 0} left)`;

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-accent via-purple-500 to-blue-500 -z-10" />

      <Card variant="glass" className="flex flex-col gap-4">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
                <BarChart3 className="w-4 h-4 text-slate-900" />
              </div>
              <div>
                <CardTitle className="text-xl text-gradient">Chart Analysis</CardTitle>
                <CardDescription>{me.profile.email}</CardDescription>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => void handleSignOut()}>
              <LogOut className="w-3 h-3 mr-1.5" /> Sign out
            </Button>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-3 space-y-4">
            {/* Plan card */}
            <Card variant="elevated" className="p-4">
              <CardHeader className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-purple-500 via-purple-600 to-purple-700 flex items-center justify-center text-white">
                  <CreditCard className="w-4 h-4" />
                </div>
                <CardTitle className="text-sm">Active Plan</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-semibold">{formatPlanLabel(me.plan)}</div>
                {me.plan.planExpiresAt && (
                  <div className="text-xs text-muted mt-1">
                    Expires {formatDate(me.plan.planExpiresAt)}
                  </div>
                )}
              </CardContent>
            </Card>
            {/* Quota card */}
            <Card variant="elevated" className="p-4">
              <CardHeader className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-muted shrink-0" />
                <CardTitle className="text-sm">Monthly Quota ({me.quota.month})</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-semibold">{quotaText}</div>
              </CardContent>
            </Card>
          </div>
          <div className="md:col-span-9 space-y-4">
            {/* Controls card */}
            <Card variant="elevated" className="p-4">
              <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-2">
                <CardTitle className="text-sm">Market &amp; ICT/SMC Analysis</CardTitle>
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 w-full sm:w-auto">
                  <Select
                    value={symbol}
                    onValueChange={(v: string) => setSymbol(v)}
                    disabled={running}
                  >
                    <SelectTrigger className="w-full sm:w-32">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SYMBOLS.map((item) => (
                        <SelectItem key={item} value={item}>{item}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    disabled={running}
                    onClick={() => void handleRunAnalysis()}
                    className="btn-primary w-full sm:w-auto"
                  >
                    {running ? (
                      <><Play className="w-3 h-3 mr-1.5 animate-spin" /> Running...</>
                    ) : (
                      <><Play className="w-3 h-3 mr-1.5" /> Save & Run Analysis</>
                    )}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {resultMsg && <p className="success-text mb-2">{resultMsg}</p>}
                {errorMsg && <p className="error-text mb-2">{errorMsg}</p>}
              </CardContent>
            </Card>

            {/* Chart */}
            <AnalysisChart
              symbol={symbol}
              timeframe={timeframe}
              candles={candles}
              engineOutput={analysisReady ? engineOutput : null}
              multiTf={multiTf}
              serverExplanation={serverExplanation}
              loading={chartLoading}
              cached={chartCached}
              delayed={chartDelayed}
              feedStatus={feedStatus}
              error={chartError}
              source={chartSource}
              lastError={chartError}
              livePrice={livePrice}
              livePriceError={livePriceError}
              forceResetView={viewResetKey}
              lastCandleTime={lastCandleTime}
              fetchedAt={fetchedAt}
              marketOpen={symbol === 'XAUUSD' ? isGoldMarketOpenNow() : true}
              onRefresh={() => {
                clearClientCandlesCache();
                void loadCandles(symbol, timeframe, { forceFresh: true });
              }}
              onTimeframeChange={setTimeframe}
            />
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
