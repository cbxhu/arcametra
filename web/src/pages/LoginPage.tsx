import { Navigate, Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuthContext } from '../App';
import { AuthCard } from '../components/AuthCard';
import { Button, Card } from '../components/ui';

export function LoginPage() {
  const { session, me, authReady } = useAuthContext();

  // Still loading the cached session from Supabase — show a spinner, not the login form.
  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col neon-mesh-bg-auth">
        <div className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center justify-center gap-gutter-md">
            <Loader2 className="w-10 h-10 text-dark-primary animate-spin" />
            <p className="font-body text-body-md text-dark-on-surface-variant">Restoring your session…</p>
          </div>
        </div>
      </div>
    );
  }

  // Already logged in — skip the login page and go straight to the analysis dashboard.
  if (session && me) {
    return <Navigate to="/workspace" replace />;
  }

  // Session exists but profile still loading (or failed) — show a spinner,
  // not the login form, so the user isn't stuck staring at a sign-in page
  // they can't use.
  if (session && !me) {
    return (
      <div className="min-h-screen flex flex-col neon-mesh-bg-auth">
        <div className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center justify-center gap-gutter-md">
            <Loader2 className="w-10 h-10 text-dark-primary animate-spin" />
            <p className="font-body text-body-md text-dark-on-surface-variant">Signing in…</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-auth">
      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
              </span>
            </span>
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-gutter-md py-section">
        <Card variant="elevated" className="neon-card-glow w-full max-w-md">
          <div className="p-8 text-center">
            <div className="flex items-center justify-center gap-gutter-sm mb-gutter-md">
              <span className="neon-border-wrap rounded-DEFAULT">
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
                </span>
              </span>
              <h1 className="font-display text-display-lg-mobile text-dark-on-surface">Arcametra</h1>
            </div>
            <p className="font-body text-body-md text-dark-on-surface-variant mb-gutter-xl">
              Sign in to access ICT/SMC market analysis, charts, and your account.
            </p>
            <AuthCard />
            <div className="mt-gutter-xl pt-gutter-lg border-t border-dark-outline-variant space-y-gutter-md">
              <p className="font-body text-body-sm text-dark-on-surface-variant flex items-center justify-center gap-gutter-sm">
                <span className="material-symbols-outlined text-title-sm" aria-hidden="true">terminal</span>
                New accounts start on the Free plan with 3 analyses/day, 10 AI chat/day.
              </p>
              <p className="font-body text-body-sm text-dark-on-surface-variant leading-relaxed">
                By continuing you agree to our{' '}
                <Link to="/terms" className="text-dark-primary hover:underline">Terms of Service</Link>{' '}
                and{' '}
                <Link to="/privacy" className="text-dark-primary hover:underline">Privacy Policy</Link>.
              </p>
            </div>
          </div>
        </Card>
      </main>
    </div>
  );
}