import { useEffect, useState } from 'react';
import { webEnv } from './config/env';

interface HealthStatus {
  ok: boolean;
  service?: string;
  supabase?: string;
  error?: string;
  timestamp?: string;
}

export function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const checkHealth = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${webEnv.apiUrl}/health`);
      const data = (await res.json()) as HealthStatus;
      setHealth(data);
    } catch (err) {
      setHealth({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach API server',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void checkHealth();
  }, []);

  return (
    <div className="page">
      <header className="header">
        <div className="brand">Arcametra</div>
        <span className="badge">Step 1 · Foundation</span>
      </header>

      <main className="main">
        <section className="card">
          <h1>ICT/SMC Signals, Chart Analysis &amp; Macro News</h1>
          <p className="subtitle">
            Deterministic market-structure analysis for XAUUSD, BTCUSDT, and ETHUSDT, paired with
            high-impact macro news tracking.
          </p>

          <div className="status-box">
            <div className="status-row">
              <span>Server API ({webEnv.apiUrl})</span>
              <strong>
                {loading
                  ? 'Checking...'
                  : health?.ok
                    ? 'Online'
                    : 'Offline / Not Configured'}
              </strong>
            </div>
            <div className="status-row">
              <span>Supabase DB</span>
              <strong>{loading ? '...' : health?.supabase ?? 'unknown'}</strong>
            </div>
            {health?.error && <p className="error-text">{health.error}</p>}
            <button type="button" className="btn" onClick={() => void checkHealth()}>
              Recheck /health
            </button>
          </div>
        </section>
      </main>

      <footer className="footer">
        <p>
          Disclaimer: Arcametra provides technical market-structure tools and news summaries for
          informational purposes only. Not financial advice.
        </p>
      </footer>
    </div>
  );
}
