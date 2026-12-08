import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Mail, ShieldCheck, Lock, ArrowRight, Send, RefreshCw, UserPlus } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

type AuthMode = 'signin' | 'signup' | 'forgot-password' | 'verify-reset-code' | 'reset-password' | 'verify-otp';

export function AuthCard() {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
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
  const isSignIn = mode === 'signin';

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setOtpSent(false);
    setOtpCode('');
    setMessage(null);
    setError(null);
  };

  const clearMessages = useCallback(() => {
    setMessage(null);
    setError(null);
  }, []);

  /*──────────────────────────────────────────────
   * Google OAuth (unchanged)
   *─────────────────────────────────────────────*/
  const handleGoogleSignIn = async () => {
    clearMessages();
    setBusy(true);
    const { error: oauthError } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: window.location.origin,
      },
    });
    setBusy(false);
    if (oauthError) {
      setError(oauthError.message);
    }
  };

  /*──────────────────────────────────────────────
   * Email + Password sign up
   *─────────────────────────────────────────────*/
  const handleSignUp = async (e: FormEvent) => {
    e.preventDefault();
    clearMessages();
    const trimmedEmail = email.trim();
    const pwd = password.trim();
    if (!trimmedEmail || !pwd) {
      setError('Please enter both email and password.');
      return;
    }
    if (pwd.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setBusy(true);
    const { data: signUpData, error: signUpError } = await client.auth.signUp({
      email: trimmedEmail,
      password: pwd,
      options: {
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
    setBusy(false);

    if (signUpError) {
      setError(signUpError.message);
      return;
    }

    // If Supabase auto-confirms (email confirmations disabled), session exists → session
    // is propagated via onAuthStateChange; LoginPage auto-redirects to /analysis.
    // Otherwise user must check email to confirm before signing in.
    if (signUpData?.session) {
      // Session propagated via onAuthStateChange in AuthProvider.
      // Do not navigate here — it races with session propagation.
    } else {
      setMessage(
        'Account created. Check your email to confirm your address, then sign in with your password.',
      );
      switchMode('signin');
    }
  };

  /*──────────────────────────────────────────────
   * Email + Password sign in
   *─────────────────────────────────────────────*/
  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    clearMessages();
    const trimmedEmail = email.trim();
    const pwd = password.trim();
    if (!trimmedEmail || !pwd) {
      setError('Please enter both email and password.');
      return;
    }

    setBusy(true);
    const { error: signInError } = await client.auth.signInWithPassword({
      email: trimmedEmail,
      password: pwd,
    });
    setBusy(false);

    if (signInError) {
      setError(signInError.message);
      return;
    }

    // Session is propagated via onAuthStateChange in AuthProvider.
    // LoginPage auto-redirects to /analysis once session && me are ready.
    // Do not navigate here — it races with session propagation and bounces users back to /login.
  };

  /*──────────────────────────────────────────────
   * Forgot password → send verification code (replaces reset link)
   *─────────────────────────────────────────────*/
  const handleForgotPassword = async (e: FormEvent) => {
    e.preventDefault();
    clearMessages();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Please enter your email address.');
      return;
    }

    setBusy(true);

    // Send a 6-digit verification code to the email (no link).
    // shouldCreateUser: false → only existing users receive a code (no email enumeration).
    const { error: otpError } = await client.auth.signInWithOtp({
      email: trimmedEmail,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });

    setBusy(false);

    if (otpError) {
      setError(otpError.message);
      return;
    }

    setOtpSent(true);
    setMode('verify-reset-code');
    setMessage(
      `We sent a 6-digit verification code to ${trimmedEmail}. Enter it below to reset your password.`,
    );
  };

  /*──────────────────────────────────────────────
   * Reset password (from recovery link)
   *─────────────────────────────────────────────*/
  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    clearMessages();
    const newPwd = password.trim();
    const confirmPwd = confirmPassword.trim();
    if (!newPwd || newPwd.length < 6) {
      setError('Please enter a new password (at least 6 characters).');
      return;
    }
    if (newPwd !== confirmPwd) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    const { error: updateError } = await client.auth.updateUser({ password: newPwd });
    setBusy(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    // Sign out after password reset so the user signs in fresh with the new password.
    if (supabase) {
      await supabase.auth.signOut();
    }

    setMessage('Password reset successful. You can now sign in with your new password.');
    switchMode('signin');
  };

  /*──────────────────────────────────────────────
   * OTP (email code) — alternative login method
   *─────────────────────────────────────────────*/
  const sendOtpCode = async (targetEmail: string) => {
    setBusy(true);
    clearMessages();

    const { error: otpError } = await client.auth.signInWithOtp({
      email: targetEmail,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: `${window.location.origin}/login`,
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
    clearMessages();

    const { error: verifyError } = await client.auth.verifyOtp({
      email: trimmedEmail,
      token: trimmedCode,
      type: 'email',
    });

    setBusy(false);
    if (verifyError) {
      setError(verifyError.message);
      return;
    }

    // If this was a reset-code verification, move to the reset-password form.
    // Otherwise (sign-in OTP), session is propagated via onAuthStateChange;
    // LoginPage auto-redirects to /analysis once session && me are ready.
    if (mode === 'verify-reset-code') {
      setMode('reset-password');
      setMessage('Code verified. Enter your new password below.');
    }
  };

  /*──────────────────────────────────────────────
   * Detect Supabase recovery URL params (?type=recovery&...)
   * (Kept for backward compatibility with any old links.)
   *─────────────────────────────────────────────*/
  useEffect(() => {
    if (!supabase) return;
    const params = new URLSearchParams(window.location.search);
    const type = params.get('type');
    if (type === 'recovery') {
      const tokenHash = params.get('token_hash');
      if (tokenHash) {
        void client.auth.verifyOtp({ token_hash: tokenHash, type: type as any }).then(() => {
          window.history.replaceState({}, document.title, window.location.pathname);
          setMode('reset-password');
          setMessage(
            'Recovery link verified. Please enter and confirm your new password below.',
          );
        });
      } else {
        setMode('reset-password');
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }
  }, [supabase]);

  /*──────────────────────────────────────────────
   * Render
   *─────────────────────────────────────────────*/
  return (
    <section className="alive-card p-0">
      <div className="p-6">
        <div className="auth-tabs" role="tablist" aria-label="Account access">
        <button
          type="button"
          role="tab"
          aria-selected={isSignIn}
          className={`auth-tab flex-1 py-3 rounded-xl font-semibold transition-all ${
            isSignIn
              ? 'bg-gradient-to-br from-accent via-accent/90 to-[#1d4ed8] text-slate-900 shadow-lg shadow-accent/25'
              : 'bg-surface border border-border text-slate-400 hover:bg-slate-800/50 hover:text-white hover:border-accent/50'
          }`}
          onClick={() => switchMode('signin')}
          disabled={busy}
        >
          <Lock className="w-4 h-4 mr-1.5" /> Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={isSignUp}
          className={`auth-tab flex-1 py-3 rounded-xl font-semibold transition-all ${
            isSignUp
              ? 'bg-gradient-to-br from-accent via-accent/90 to-[#1d4ed8] text-slate-900 shadow-lg shadow-accent/25'
              : 'bg-surface border border-border text-slate-400 hover:bg-slate-800/50 hover:text-white hover:border-accent/50'
          }`}
          onClick={() => switchMode('signup')}
          disabled={busy}
        >
          <UserPlus className="w-4 h-4 mr-1.5" /> Create account
        </button>
      </div>

      <h1>
        {isSignUp
          ? 'Create your Arcametra account'
          : isSignIn
            ? 'Sign in to Arcametra'
            : mode === 'forgot-password'
              ? 'Reset your password'
              : mode === 'reset-password'
                ? 'Set a new password'
                : 'Verify your code'}
      </h1>

      <p className="subtitle">
        {isSignUp
          ? 'Sign up with email and password, or use Google. New accounts start on the Free plan with 5 analyses per month.'
          : isSignIn
            ? 'Sign in with your email and password, or use Google.'
            : mode === 'forgot-password'
              ? "Enter your email and we'll send a 6-digit verification code to reset your password."
              : mode === 'verify-reset-code'
                ? 'Enter the 6-digit code sent to your email to verify and reset your password.'
                : mode === 'reset-password'
                  ? 'Enter your new password below to complete the reset.'
                  : 'Enter the 6-digit code sent to your email to sign in.'}
      </p>

      {/* Google OAuth */}
      <button
        type="button"
        className="btn btn-secondary full-width flex items-center justify-center gap-2"
        onClick={() => void handleGoogleSignIn()}
        disabled={busy}
      >
        <ShieldCheck className="w-4 h-4" />
        {isSignUp ? 'Sign up with Google' : 'Continue with Google'}
      </button>

      <div className="divider">
        <span>or use email</span>
      </div>

      {/* ── Sign up form ── */}
      {isSignUp && (
        <form onSubmit={handleSignUp} className="stack">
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
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              required
              autoComplete="new-password"
              minLength={6}
              placeholder="••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
          </label>
          <button type="submit" className="btn btn-primary full-width flex items-center justify-center gap-2" disabled={busy}>
            {busy ? 'Creating account...' : <><ArrowRight className="w-4 h-4" /> Create account</>}
          </button>
          <p className="muted-sm">
            Already have an account?{' '}
            <button type="button" className="link-btn" onClick={() => switchMode('signin')}>
              Sign in
            </button>
          </p>
        </form>
      )}

      {/* ── Sign in form ── */}
      {isSignIn && (
        <>
          <form onSubmit={handleSignIn} className="stack">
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
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                required
                autoComplete="current-password"
                placeholder="••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
              />
            </label>
            <button type="submit" className="btn btn-primary full-width flex items-center justify-center gap-2" disabled={busy}>
              {busy ? 'Signing in...' : <><Lock className="w-4 h-4" /> Sign in</>}
            </button>
          </form>

          <p className="muted-sm" style={{ marginTop: '0.75rem', textAlign: 'center' }}>
            Don't have an account?{' '}
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => switchMode('signup')}
            >
              Create account
            </button>
          </p>
          <p className="muted-sm" style={{ textAlign: 'center' }}>
            Forgot your password?{' '}
            <button
              type="button"
              className="link-btn"
              disabled={busy}
              onClick={() => {
                setMode('forgot-password');
                clearMessages();
              }}
            >
              Reset password
            </button>
          </p>

          <div className="divider" style={{ marginTop: '1rem' }}>
            <span>or use an email code</span>
          </div>

          {!otpSent ? (
            <form onSubmit={handleSendOtp} className="stack">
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
              <button type="submit" className="btn btn-primary full-width flex items-center justify-center gap-2" disabled={busy}>
                {busy ? 'Sending code...' : <><Send className="w-4 h-4" /> Send sign-in code</>}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="stack">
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
              <button type="submit" className="btn btn-primary full-width flex items-center justify-center gap-2" disabled={busy}>
                {busy ? 'Verifying...' : <><ArrowRight className="w-4 h-4" /> Verify & Sign In</>}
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
        </>
      )}

      {/* ── Forgot password form ── */}
      {mode === 'forgot-password' && (
        <form onSubmit={handleForgotPassword} className="stack">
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
          <button type="submit" className="btn btn-primary full-width flex items-center justify-center gap-2" disabled={busy}>
            {busy ? 'Sending code...' : <><Send className="w-4 h-4" /> Send verification code</>}
          </button>
          <p className="muted-sm">
            Remember your password?{' '}
            <button type="button" className="link-btn" onClick={() => switchMode('signin')}>
              Sign in
            </button>
          </p>
        </form>
      )}

      {/* ── Verify reset code form ── */}
      {mode === 'verify-reset-code' && (
        <form onSubmit={handleVerifyOtp} className="stack">
          <label className="field">
            <span>Verification code</span>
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
          <button type="submit" className="btn btn-primary full-width flex items-center justify-center gap-2" disabled={busy}>
            {busy ? 'Verifying...' : <><ArrowRight className="w-4 h-4" /> Verify code</>}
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
          <p className="muted-sm">
            Didn't receive a code?{' '}
            <button type="button" className="link-btn" onClick={() => switchMode('signin')}>
              Sign in instead
            </button>
          </p>
        </form>
      )}

      {/* ── Reset password form ── */}
      {mode === 'reset-password' && (
        <form onSubmit={handleResetPassword} className="stack">
          <label className="field">
            <span>New password</span>
            <input
              type="password"
              required
              autoComplete="new-password"
              minLength={6}
              placeholder="••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
          </label>
          <label className="field">
            <span>Confirm new password</span>
            <input
              type="password"
              required
              autoComplete="new-password"
              minLength={6}
              placeholder="••••••"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={busy}
            />
          </label>
          <button type="submit" className="btn btn-primary full-width flex items-center justify-center gap-2" disabled={busy}>
            {busy ? 'Resetting...' : <><Lock className="w-4 h-4" /> Reset password</>}
          </button>
        </form>
      )}

      {message && <p className="success-text">{message}</p>}
      {error && <p className="error-text">{error}</p>}
        </div>
      </section>
  );
}
