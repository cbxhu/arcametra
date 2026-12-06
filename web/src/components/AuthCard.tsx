import { useState, type FormEvent } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export function AuthCard() {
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

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;

    setBusy(true);
    setError(null);
    setMessage(null);

    const { error: otpError } = await client.auth.signInWithOtp({
      email: trimmed,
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
    setMessage(`We sent a 6-digit verification code to ${trimmed}.`);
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
      <h1>Sign in to Arcametra</h1>
      <p className="subtitle">
        New accounts include a <strong>30-day Pro trial</strong> (15 chart analyses/month), then
        fall back to the Free tier (5 analyses/month).
      </p>

      <button
        type="button"
        className="btn btn-secondary full-width"
        onClick={() => void handleGoogleSignIn()}
        disabled={busy}
      >
        Continue with Google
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
            {busy ? 'Sending code...' : 'Send sign-in code'}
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
            {busy ? 'Verifying...' : 'Verify & Sign In'}
          </button>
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
        </form>
      )}

      {message && <p className="success-text">{message}</p>}
      {error && <p className="error-text">{error}</p>}
    </section>
  );
}
