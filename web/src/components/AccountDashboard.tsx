import { useState } from 'react';
import { ApiError, runAnalysis, type MeResponse } from '../lib/api';

const SYMBOLS = ['XAUUSD', 'BTCUSDT', 'ETHUSDT'] as const;
const TIMEFRAMES = ['15m', '1h', '4h', '1d'] as const;

interface AccountDashboardProps {
  accessToken: string;
  me: MeResponse;
  onMeUpdated: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

function formatPlanLabel(plan: MeResponse['plan']): string {
  if (plan.onTrial) return 'Pro (30-Day Trial)';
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
  const [symbol, setSymbol] = useState<string>('XAUUSD');
  const [timeframe, setTimeframe] = useState<string>('15m');
  const [running, setRunning] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRunAnalysis = async () => {
    setRunning(true);
    setResultMsg(null);
    setErrorMsg(null);
    try {
      const res = await runAnalysis(accessToken, symbol, timeframe);
      setResultMsg(
        `Saved ${res.analysis.symbol} (${res.analysis.timeframe}) analysis. Remaining this month: ${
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
          <h1>Account &amp; Quota</h1>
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
        {me.plan.onTrial && (
          <div className="status-row">
            <span>Trial Ends</span>
            <strong>{formatDate(me.plan.trialEndsAt)}</strong>
          </div>
        )}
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
      </div>

      <div className="status-box">
        <h2 className="section-title">Chart Analysis Quota Check</h2>
        <p className="muted-sm">
          Tests server-side quota enforcement. Full ICT/SMC chart overlays arrive in Steps 4–5.
        </p>
        <div className="controls-grid">
          <label className="field">
            <span>Market</span>
            <select value={symbol} onChange={(e) => setSymbol(e.target.value)} disabled={running}>
              {SYMBOLS.map((item) => (
                <option key={item} value={item}>
                  {item}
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
          {running ? 'Running...' : 'Run Analysis'}
        </button>
        {resultMsg && <p className="success-text">{resultMsg}</p>}
        {errorMsg && <p className="error-text">{errorMsg}</p>}
      </div>
    </section>
  );
}
