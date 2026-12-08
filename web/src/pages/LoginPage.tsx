import { Navigate, Link } from 'react-router-dom';
import { ShieldCheck, Terminal, Loader2 } from 'lucide-react';
import { useAuthContext } from '../App';
import { AuthCard } from '../components/AuthCard';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../components/ui/card';

export function LoginPage() {
  const { session, me, authReady } = useAuthContext();

  // Still loading the cached session from Supabase — show a spinner, not the login form.
  if (!authReady) {
    return (
      <section className="page-container flex flex-col items-center justify-center min-h-screen pt-16 pb-24 relative">
        <div className="flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 text-accent animate-spin" />
          <p className="text-muted text-sm">Restoring your session…</p>
        </div>
      </section>
    );
  }

  // Already logged in — skip the login page and go straight to the analysis dashboard.
  if (session && me) {
    return <Navigate to="/analysis" replace />;
  }

  // Session exists but profile still loading (or failed) — show a spinner,
  // not the login form, so the user isn't stuck staring at a sign-in page
  // they can't use.
  if (session && !me) {
    return (
      <section className="page-container flex flex-col items-center justify-center min-h-screen pt-16 pb-24 relative">
        <div className="flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 text-accent animate-spin" />
          <p className="text-muted text-sm">Signing in…</p>
        </div>
      </section>
    );
  }

  return (
    <section className="page-container flex flex-col items-center justify-center min-h-screen pt-16 pb-24 relative">
      {/* Decorative alive background blobs */}
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-accent/10 rounded-full blur-3xl -z-10 animate-pulse" />
      <div className="absolute bottom-0 right-1/4 w-80 h-80 bg-purple-500/10 rounded-full blur-3xl -z-10 animate-pulse" style={{ animationDelay: '2s' }} />

      <Card className="w-full max-w-md p-8 glow-box accent-gradient">
        <CardHeader className="text-center space-y-3">
          <div className="flex items-center justify-center gap-2 mb-2">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-accent/90 to-[#1d4ed8] flex items-center justify-center shadow-lg shadow-accent/30">
              <ShieldCheck className="w-5 h-5 text-slate-900" />
            </div>
            <CardTitle className="text-2xl text-gradient">Arcametra</CardTitle>
          </div>
          <CardDescription className="text-muted">
            Sign in to access ICT/SMC market analysis, charts, and your account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <AuthCard />
        </CardContent>
        <CardFooter className="pt-6 text-center border-t border-border/50">
          <CardDescription className="text-sm">
            <Terminal className="w-4 h-4 inline mr-1 text-muted" /> New accounts start on the Free plan with 5 analyses per month.
          </CardDescription>
          <p className="text-xs text-muted mt-3 leading-relaxed">
            By continuing you agree to our{' '}
            <Link to="/terms" className="text-accent hover:underline">Terms of Service</Link>{' '}
            and{' '}
            <Link to="/privacy" className="text-accent hover:underline">Privacy Policy</Link>.
          </p>
        </CardFooter>
      </Card>
    </section>
  );
}
