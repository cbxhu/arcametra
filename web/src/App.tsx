import { useCallback, useEffect, useState } from 'react';
import React from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  BrowserRouter,
  Navigate,
  Routes,
  Route,
} from 'react-router-dom';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';
import { PrivacyPage } from './pages/PrivacyPage';
import { TermsPage } from './pages/TermsPage';
import { RefundPolicyPage } from './pages/RefundPolicyPage';
import { AnalysisPage } from './pages/AnalysisPage';
import { DeepAnalysisPage } from './pages/DeepAnalysisPage';
import { NewsPage } from './pages/NewsPage';
import { ProfilePage } from './pages/ProfilePage';
import { PlansBillingPage } from './pages/PlansBillingPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { AboutPage } from './pages/AboutPage';
import { ContactPage } from './pages/ContactPage';
import { AdminPage } from './pages/AdminPage';
import { AIChatPage } from './pages/AIChatPage';
import { LearnIctSmcBasicsPage } from './pages/LearnIctSmcBasicsPage';
import { LearnHowArcametraAnalysesPage } from './pages/LearnHowArcametraAnalysesPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { BottomNav } from './components/BottomNav';
import { Navbar } from './components/Navbar';
import { webEnv } from './config/env';
import {
  ApiError,
  clearClientApiCaches,
  fetchMe,
  type MeResponse,
} from './lib/api';
import { supabase } from './lib/supabase';

interface HealthStatus {
  ok: boolean;
  supabase?: string;
  error?: string;
}

interface AuthContextType {
  session: Session | null;
  me: MeResponse | null;
  authReady: boolean;
  meError: string | null;
  retryAccountLoad: () => void;
  refreshAccount: () => void;
  isResettingPassword: boolean;
  setIsResettingPassword: (v: boolean) => void;
  handleSignOut: () => Promise<void>;
}

function PrivateLayout({ children }: { children: React.ReactElement }) {
  return (
    <div className="min-h-screen flex flex-col lg:pb-0 pb-20">
      <Navbar />
      {children}
      <BottomNav />
    </div>
  );
}

function PrivateRoute({
  children,
  requireAdmin = false,
}: {
  children: React.ReactElement;
  requireAdmin?: boolean;
}) {
  const { session, me, authReady, meError, retryAccountLoad } = useAuthContext();

  if (!authReady) {
    return null;
  }
  if (!session) {
    return <Navigate to="/login" replace />;
  }
  if (!me) {
    if (meError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-950 px-5 py-10 text-slate-100">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-6 shadow-xl">
            <h1 className="text-lg font-semibold">Unable to load your account</h1>
            <p className="mt-2 text-sm text-slate-400">{meError}</p>
            <button
              type="button"
              onClick={retryAccountLoad}
              className="mt-5 w-full rounded-xl bg-cyan-500 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-sm text-slate-400">
        Loading your account…
      </div>
    );
  }
  if (requireAdmin && !me.plan.isAdmin) {
    return <Navigate to="/analysis" replace />;
  }
  return <PrivateLayout>{children}</PrivateLayout>;
}

const AuthContext = React.createContext<AuthContextType | null>(null);

export function useAuthContext() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuthContext used outside AuthProvider');
  return ctx;
}

function AuthProvider({ children }: { children: React.ReactElement }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [meError, setMeError] = useState<string | null>(null);
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  const loadHealth = useCallback(async () => {
    try {
      const res = await fetch(`${webEnv.apiUrl}/health`);
      const data = (await res.json()) as HealthStatus;
      void data;
    } catch {
      // ignore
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
        // Do not invent account or quota data when the server is unavailable.
        // Keep the authenticated session and let the user retry the server fetch.
        setMe(null);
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
    setMe(null);
    setMeError(null);
    if (session?.access_token) {
      void loadMe(session.access_token);
    }
  }, [session, loadMe]);

  const retryAccountLoad = useCallback(() => {
    if (!session?.access_token) return;
    void loadMe(session.access_token);
  }, [session, loadMe]);

  const refreshAccount = useCallback(async () => {
    if (!session?.access_token) return;
    try {
      const data = await fetchMe(session.access_token);
      setMe(data);
      setMeError(null);
    } catch {
      // A profile refresh must not discard an already loaded session on a
      // transient network failure.
    }
  }, [session]);

  const handleSignOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    clearClientApiCaches();
    setSession(null);
    setMe(null);
  };

  const value = { session, me, authReady, meError, retryAccountLoad, refreshAccount, isResettingPassword, setIsResettingPassword, handleSignOut };
  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

function AppRoutes() {
  return (
    <Routes>
      {/* Public routes (prerendered) */}
      <Route path="/" element={<HomePage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/refund-policy" element={<RefundPolicyPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/learn/ict-smc-basics" element={<LearnIctSmcBasicsPage />} />
      <Route path="/learn/how-arcametra-analyses" element={<LearnHowArcametraAnalysesPage />} />

      {/* Protected routes (client-only) */}
      <Route path="/ai-chat" element={<PrivateRoute><AIChatPage /></PrivateRoute>} />
      <Route path="/workspace" element={<PrivateRoute><AnalysisPage /></PrivateRoute>} />
      <Route path="/analysis" element={<PrivateRoute><AnalysisPage /></PrivateRoute>} />
      <Route path="/analysis/deep" element={<PrivateRoute><DeepAnalysisPage /></PrivateRoute>} />
      <Route path="/news" element={<PrivateRoute><NewsPage /></PrivateRoute>} />
      <Route path="/profile" element={<PrivateRoute><ProfilePage /></PrivateRoute>} />
      <Route path="/plans" element={<PrivateRoute><PlansBillingPage /></PrivateRoute>} />
      <Route path="/checkout" element={<PrivateRoute><CheckoutPage /></PrivateRoute>} />
      <Route path="/admin" element={<PrivateRoute requireAdmin><AdminPage /></PrivateRoute>} />

      {/* 404 Not Found */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <div className="min-h-screen neon-mesh-bg">
          <AppRoutes />
        </div>
      </AuthProvider>
    </BrowserRouter>
  );
}

// vite-react-ssg route configuration for prerendering
export const routes = [
  { path: '/', exact: true },
  { path: '/privacy', exact: true },
  { path: '/terms', exact: true },
  { path: '/refund-policy', exact: true },
  { path: '/login', exact: true },
  { path: '/about', exact: true },
  { path: '/contact', exact: true },
  { path: '/learn/ict-smc-basics', exact: true },
  { path: '/learn/how-arcametra-analyses', exact: true },
];