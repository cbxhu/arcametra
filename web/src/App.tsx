import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AccountDashboard } from './components/AccountDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthCard } from './components/AuthCard';
import { webEnv } from './config/env';
import {
  ApiError,
  clearClientApiCaches,
  clearClientCandlesCache,
  fetchMe,
  type MeResponse,
} from './lib/api';
import { supabase } from './lib/supabase';

interface HealthStatus {
  ok: boolean;
  supabase?: string;
  error?: string;
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [viewAsUser, setViewAsUser] = useState(false);

  const loadHealth = useCallback(async () => {
    try {
      const res = await fetch(`${webEnv.apiUrl}/health`);
      const data = (await res.json()) as HealthStatus;
      setHealth(data);
    } catch {
      setHealth({ ok: false, error: 'Server unreachable' });
    }
  }, []);

  const loadMe = useCallback(async (accessToken: string) => {
    setMeError(null);
    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const data = await fetchMe(accessToken);
        setMe(data);
        return;
      } catch (err) {
        const isTransientNotReady =
          err instanceof ApiError &&
          (err.status === 404 || err.status === 503) &&
          !/row-level security/i.test(err.message);

        if (isTransientNotReady && attempt < maxAttempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 400));
          continue;
        }

        const baseMsg = err instanceof Error ? err.message : 'Unable to load account';
        if (baseMsg === 'Failed to fetch') {
          const isLocalhostOnHttps =
            window.location.protocol === 'https:' && webEnv.apiUrl.includes('localhost');
          setMeError(
            isLocalhostOnHttps
              ? 'VITE_API_URL is not configured in Vercel (currently defaulting to localhost).'
              : `Cannot reach server at ${webEnv.apiUrl}. If Render free tier is waking up, wait ~30–50s and tap Retry (otherwise check Vercel VITE_API_URL and Render ALLOWED_ORIGIN).`,
          );
        } else {
          setMeError(baseMsg);
        }
        return;
      }
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    if (!supabase) return;

    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session ?? null);
      setAuthReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setMe(null);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session?.access_token) {
      void loadMe(session.access_token);
    }
  }, [session?.access_token, loadMe]);

  const handleSignOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    clearClientApiCaches();
    setSession(null);
    setMe(null);
  };

  return (
    <div className="page">
      <header className="header">
        <div className="brand">Arcametra</div>
        <span className="badge">
          API: {health ? (health.ok ? 'Online' : 'Offline') : 'Checking...'}
        </span>
      </header>

      <main className="main">
        {!authReady ? (
          <section className="card">
            <p className="subtitle">Checking session...</p>
          </section>
        ) : !session ? (
          <AuthCard />
        ) : me ? (
          <>
            {me.plan.isSuperAdmin && (
              <div className="view-toggle">
                <label className="view-toggle-label">
                  <input
                    type="checkbox"
                    checked={viewAsUser}
                    onChange={() => setViewAsUser(!viewAsUser)}
                  />
                  View as normal user
                </label>
              </div>
            )}
            {me.plan.isSuperAdmin && viewAsUser ? (
              <AccountDashboard
                accessToken={session.access_token}
                me={me}
                onMeUpdated={async () => {
                  await loadMe(session.access_token);
                  clearClientCandlesCache();
                }}
                onSignOut={handleSignOut}
              />
            ) : me.plan.isSuperAdmin ? (
              <AdminDashboard
                accessToken={session.access_token}
                onMeUpdated={async () => {
                  await loadMe(session.access_token);
                }}
                onSignOut={handleSignOut}
              />
            ) : (
              <AccountDashboard
                accessToken={session.access_token}
                me={me}
                onMeUpdated={async () => {
                  await loadMe(session.access_token);
                  clearClientCandlesCache();
                }}
                onSignOut={handleSignOut}
              />
            )}
          </>
        ) : (
          <section className="card stack">
            <h1>Loading account...</h1>
            {meError && <p className="error-text">{meError}</p>}
            <div className="controls-grid">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void loadHealth();
                  void loadMe(session.access_token);
                }}
              >
                Retry
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleSignOut()}
              >
                Sign out
              </button>
            </div>
          </section>
        )}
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
