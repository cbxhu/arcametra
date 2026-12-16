import { Navigate, Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuthContext } from '../App';
import { AuthCard } from '../components/AuthCard';
import { Button, Card } from '../components/ui';
import { Head } from '../components/Head';

export function LoginPage() {
  const { session, me, authReady, isResettingPassword } = useAuthContext();

  // Still loading the cached session from Supabase — show a spinner, not the login form.
  if (!authReady) {
    return (
      <div className="min-h-screen flex flex-col neon-mesh-bg-auth">
        <Head title="Sign In" description="Sign in to Arcametra for ICT/SMC market analysis" path="/login" noIndex />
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
  // Suppress redirect while the user is in the middle of a password-reset flow.
  if (session && me && !isResettingPassword) {
    return <Navigate to="/workspace" replace />;
  }

  // Session exists but profile still loading (or failed) — show a spinner,
  // not the login form, so the user isn't stuck staring at a sign-in page
  // they can't use.
  // Skip the spinner during password reset so AuthCard stays mounted and
  // shows the "Set a new password" form.
  if (session && !me && !isResettingPassword) {
    return (
      <div className="min-h-screen flex flex-col neon-mesh-bg-auth">
        <Head title="Sign In" description="Sign in to Arcametra for ICT/SMC market analysis" path="/login" noIndex />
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
      <Head
        title="Sign In"
        description="Sign in to Arcametra for ICT/SMC market analysis, charts, and your account. Free tier: 3 analyses/day, 10 AI chat/day."
        path="/login"
        noIndex
      />

      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-gutter-sm">
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-gutter-md py-section">
        <Card variant="elevated" className="neon-card-glow w-full max-w-md">
          <div className="p-8 text-center">
            <div className="flex items-center justify-center gap-gutter-sm mb-gutter-md">
              <h1 className="font-display text-display-lg-mobile text-dark-on-surface">Arcametra</h1>
            </div>
            <p className="font-body text-body-md text-dark-on-surface-variant mb-gutter-xl">
              Sign in to access ICT/SMC market analysis, charts, and your account.
            </p>
            <AuthCard />
            <div className="mt-gutter-xl pt-gutter-lg border-t border-dark-outline-variant space-y-gutter-md">
              <p className="font-body text-body-sm text-dark-on-surface-variant">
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