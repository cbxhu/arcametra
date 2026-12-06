import { useState, type FormEvent } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

type AuthMode = 'signin' | 'signup';

export function AuthCard() {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isSupabaseConfigured || !supabase) {
    return (
      <section className="card">
        <h1>Sign in to Arcametra</h1>
        <p className="error-text">
          Missing <code>VITE_SUPABASE_URL</code> or <code>VITE_SUPABASE_ANON_KEY</code>. Add them
          in your environment variables to enable login.
        </p>
      </section>
    );
  }

  const client = supabase;
  const isSignUp = mode === 'signup';

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setOtpSent(false);
    setOtpCode('');
    setMessage(null);
    setError(null);
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setMessage(null);
    setBusy(true);
    const { error: oauthError } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });
    if (oauthError) {
      setError(oauthError.message);
      setBusy(false);
    }
  };

  const sendOtpCode = async (targetEmail: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);

    const { error: otpError } = await client.auth.signInWithOtp({
      email: targetEmail,
      options: {
        shouldCreateUser: true,
      },
    });

    setBusy(false);
    if (otpError) {
      setError(otpError.message);
      return;
    }

    setOtpSent(true);
    setMessage(
      isSignUp
        ? `We sent a 6-digit account verification code to ${targetEmail}.`
        : `We sent a 6-digit sign-in code to ${targetEmail}.`,
    );
  };

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;
    await sendOtpCode(trimmed);
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    const trimmedCode = otpCode.trim();
    if (!trimmedEmail || !trimmedCode) return;

    setBusy(true);
    setError(null);
    setMessage(null);

    const { error: verifyError } = await client.auth.verifyOtp({
      email: trimmedEmail,
      token: trimmedCode,
      type: 'email',
    });

    setBusy(false);
    if (verifyError) {
      setError(verifyError.message);
    }
  };

  return (
    <section className="card">
      <div className="auth-tabs" role="tablist" aria-label="Account access">
        <button
          type="button"
          role="tab"
          aria-selected={!isSignUp}
          className={`auth-tab ${!isSignUp ? 'auth-tab-active' : ''}`}
          onClick={() => switchMode('signin')}
          disabled={busy}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isSignUp}
          className={`auth-tab ${isSignUp ? 'auth-tab-active' : ''}`}
          onClick={() => switchMode('signup')}
          disabled={busy}
        >
          Create account
        </button>
      </div>

      <h1>{isSignUp ? 'Create your Arcametra account' : 'Sign in to Arcametra'}</h1>
      <p className="subtitle">
        {isSignUp
          ? 'Enter your email for a 6-digit code or use Google. New accounts start with a 30-day Pro trial (15 analyses/month), then fall back to Free (5/month).'
          : 'Sign in with Google or an email code. First-time emails also create an account automatically with a 30-day Pro trial.'}
      </p>

      <button
        type="button"
        className="btn btn-secondary full-width"
        onClick={() => void handleGoogleSignIn()}
        disabled={busy}
      >
        {isSignUp ? 'Sign up with Google' : 'Continue with Google'}
      </button>

      <div className="divider">
        <span>or use an email code</span>
      </div>

      {!otpSent ? (
        <form onSubmit={(e) => void handleSendOtp(e)} className="stack">
          <label className="field">
            <span>Email address</span>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
            />
          </label>
          <button type="submit" className="btn full-width" disabled={busy}>
            {busy
              ? 'Sending code...'
              : isSignUp
                ? 'Send verification code'
                : 'Send sign-in code'}
          </button>
        </form>
      ) : (
        <form onSubmit={(e) => void handleVerifyOtp(e)} className="stack">
          <label className="field">
            <span>One-time numeric code</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              placeholder="123456"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              disabled={busy}
            />
          </label>
          <button type="submit" className="btn full-width" disabled={busy}>
            {busy
              ? 'Verifying...'
              : isSignUp
                ? 'Verify & Create Account'
                : 'Verify & Sign In'}
          </button>
          <div className="row-between">
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => {
                setOtpSent(false);
                setOtpCode('');
                setMessage(null);
                setError(null);
              }}
            >
              Use a different email
            </button>
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => {
                const trimmed = email.trim();
                if (trimmed) void sendOtpCode(trimmed);
              }}
            >
              Resend code
            </button>
          </div>
        </form>
      )}

      {message && <p className="success-text">{message}</p>}
      {error && <p className="error-text">{error}</p>}
    </section>
  );
}
