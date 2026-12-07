import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  fetchCandles,
  runAnalysis,
  type CandleItem,
  type EngineOutput,
} from '../lib/api';
import { useAuthContext } from '../App';
import { AnalysisChart } from '../components/AnalysisChart';
import { ScreenshotAnalyzer } from '../components/ScreenshotAnalyzer';
import { NewsPanel } from '../components/NewsPanel';
import { AIChat } from '../components/AIChat';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
} from '../components/ui';

const SYMBOLS = ['XAUUSD', 'BTCUSDT', 'ETHUSDT'] as const;
const TIMEFRAMES = ['15m', '1h', '4h', '1d'] as const;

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

export function AnalysisPage() {
  const { session, me, handleSignOut } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  if (!me) throw new Error('AnalysisPage requires authenticated user');

  const [symbol, setSymbol] = useState<string>('XAUUSD');
  const [timeframe, setTimeframe] = useState<string>('15m');

  const [candles, setCandles] = useState<CandleItem[]>([]);
  const [engineOutput, setEngineOutput] = useState<EngineOutput | null>(null);
  const [serverExplanation, setServerExplanation] = useState<string | null>(null);
  const [chartCached, setChartCached] = useState(false);
  const [chartDelayed, setChartDelayed] = useState(false);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [analysisReady, setAnalysisReady] = useState(false);

  const [running, setRunning] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadCandles = useCallback(
    async (targetSymbol: string, targetTimeframe: string) => {
      setChartLoading(true);
      setChartError(null);
      try {
        const data = await fetchCandles(accessToken, targetSymbol, targetTimeframe);
        setCandles(data.candles);
        setChartCached(data.cached);
        setChartDelayed(Boolean(data.delayed));
        setEngineOutput(null);
        setServerExplanation(null);
        setAnalysisReady(false);
      } catch (err) {
        if (err instanceof ApiError) {
          setChartError(err.payload.message || err.message);
        } else {
          setChartError(err instanceof Error ? err.message : 'Unable to load chart candles');
        }
      } finally {
        setChartLoading(false);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    void loadCandles(symbol, timeframe);
  }, [symbol, timeframe, loadCandles]);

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
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24">
      <Card className="flex flex-col gap-4">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-xl">Analysis</CardTitle>
              <CardDescription>{me.profile.email}</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => void handleSignOut()}>
              Sign out
            </Button>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-3 space-y-4">
            <Card className="p-4">
              <CardHeader>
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
            <Card className="p-4">
              <CardHeader>
                <CardTitle className="text-sm">Monthly Quota ({me.quota.month})</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-lg font-semibold">{quotaText}</div>
              </CardContent>
            </Card>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => void handleSignOut()}>
                Sign out
              </Button>
            </div>
          </div>
          <div className="md:col-span-9 space-y-4">
            <Card className="p-4">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-sm">Market &amp; ICT/SMC Analysis</CardTitle>
                <div className="flex gap-2">
                  <Select
                    value={symbol}
                    onValueChange={(v: string) => setSymbol(v)}
                    disabled={running}
                  >
                    <SelectTrigger className="w-24">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SYMBOLS.map((item) => (
                        <SelectItem key={item} value={item}>
                          {item}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={timeframe}
                    onValueChange={(v: string) => setTimeframe(v)}
                    disabled={running}
                  >
                    <SelectTrigger className="w-24">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEFRAMES.map((tf) => (
                        <SelectItem key={tf} value={tf}>
                          {tf}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    disabled={running}
                    onClick={() => void handleRunAnalysis()}
                  >
                    {running ? 'Running...' : 'Save & Run Analysis'}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {resultMsg && <p className="success-text mb-2">{resultMsg}</p>}
                {errorMsg && <p className="error-text mb-2">{errorMsg}</p>}
              </CardContent>
            </Card>

            <AnalysisChart
              symbol={symbol}
              timeframe={timeframe}
              candles={candles}
              engineOutput={analysisReady ? engineOutput : null}
              serverExplanation={serverExplanation}
              loading={chartLoading}
              cached={chartCached}
              delayed={chartDelayed}
              error={chartError}
              onRefresh={() => void loadCandles(symbol, timeframe)}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Screenshot Chart Analysis</CardTitle>
        </CardHeader>
        <CardContent>
          <ScreenshotAnalyzer accessToken={accessToken} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Market News &amp; Economic Calendar</CardTitle>
        </CardHeader>
        <CardContent>
          <NewsPanel accessToken={accessToken} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">AI Chat (WebLLM)</CardTitle>
        </CardHeader>
        <CardContent>
          <AIChat
            context={{
              symbol,
              timeframe,
              trend: engineOutput?.trend ?? 'range',
            }}
          />
        </CardContent>
      </Card>
    </section>
  );
}
