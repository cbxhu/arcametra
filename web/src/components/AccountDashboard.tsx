import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  fetchCandles,
  fetchNews,
  runAnalysis,
  type CandleItem,
  type EngineOutput,
  type MeResponse,
} from '../lib/api';
import { AnalysisChart } from './AnalysisChart';
import { AIChat } from './AIChat';
import { NewsPanel } from './NewsPanel';
import { ScreenshotAnalyzer } from './ScreenshotAnalyzer';
import { UpgradeCheckout } from './UpgradeCheckout';
import { CRYPTO_SYMBOLS, DEFAULT_SYMBOL } from '../config/symbols';

const TIMEFRAMES = ['15m', '1h', '4h', '1d'] as const;

interface AccountDashboardProps {
  accessToken: string;
  me: MeResponse;
  onMeUpdated: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

function formatPlanLabel(plan: MeResponse['plan']): string {
  if (plan.effective === 'max') return 'Max ($50/mo)';
  if (plan.effective === 'pro') return 'Pro ($10/mo)';
  return 'Free';
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

export function AccountDashboard({
  accessToken,
  me,
  onMeUpdated,
  onSignOut,
}: AccountDashboardProps) {
  const [symbol, setSymbol] = useState<string>(DEFAULT_SYMBOL);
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
      await onMeUpdated();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.payload.message || err.message);
        await onMeUpdated();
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
    <section className="card stack">
      <div className="row-between">
        <div>
          <h1>Chart &amp; Account</h1>
          <p className="muted-sm">{me.profile.email}</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={() => void onSignOut()}>
          Sign out
        </button>
      </div>

      <div className="status-box">
        <div className="status-row">
          <span>Active Plan</span>
          <strong>{formatPlanLabel(me.plan)}</strong>
        </div>
        {me.plan.planExpiresAt && (
          <div className="status-row">
            <span>Plan Expires</span>
            <strong>{formatDate(me.plan.planExpiresAt)}</strong>
          </div>
        )}
        <div className="status-row">
          <span>Monthly Quota ({me.quota.month})</span>
          <strong>{quotaText}</strong>
        </div>
        <div className="status-row">
          <span>Live Session ({me.liveSessionQuota.windowMinutes} min)</span>
          <strong>
            {me.liveSessionQuota.unlimited
              ? 'Unlimited'
              : `${me.liveSessionQuota.used} / ${me.liveSessionQuota.limit} used (${
                  me.liveSessionQuota.remaining ?? 0
                } left)`}
          </strong>
        </div>
      </div>

      <div className="status-box">
        <h2 className="section-title">Market &amp; ICT/SMC Analysis</h2>
        <div className="controls-grid">
          <label className="field">
            <span>Market</span>
            <select
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              disabled={running}
            >
              {CRYPTO_SYMBOLS.map((item) => (
                <option key={item.symbol} value={item.symbol}>
                  {item.label} ({item.symbol})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Timeframe</span>
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              disabled={running}
            >
              {TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button
          type="button"
          className="btn"
          disabled={running}
          onClick={() => void handleRunAnalysis()}
        >
          {running ? 'Running...' : 'Save & Run Analysis'}
        </button>
        {resultMsg && <p className="success-text">{resultMsg}</p>}
        {errorMsg && <p className="error-text">{errorMsg}</p>}
      </div>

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

      <ScreenshotAnalyzer accessToken={accessToken} />

      <NewsPanel accessToken={accessToken} />

      <UpgradeCheckout
        accessToken={accessToken}
        currentEffectivePlan={me.plan.effective}
        onPlanActivated={onMeUpdated}
      />

      <AIChat
        context={{
          symbol,
          timeframe,
          trend: engineOutput?.trend ?? 'range',
        }}
      />
    </section>
  );
}
