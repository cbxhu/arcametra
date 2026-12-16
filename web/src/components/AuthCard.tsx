import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Mail, ShieldCheck, Lock, ArrowRight, Send, RefreshCw, UserPlus } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { useAuthContext } from '../App';
import { Button, Input } from '../components/ui';

type AuthMode = 'signin' | 'signup' | 'forgot-password' | 'verify-reset-code' | 'reset-password';

const RESET_STORAGE_KEY = 'arcametra:pw-reset';

export function AuthCard() {
  const { isResettingPassword, setIsResettingPassword, session } = useAuthContext();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Persist reset flow state across remounts
  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(RESET_STORAGE_KEY);
      if (stored) {
        const { mode: storedMode, email: storedEmail } = JSON.parse(stored);
        if (storedMode && ['verify-reset-code', 'reset-password'].includes(storedMode) && storedEmail) {
          setMode(storedMode);
          setEmail(storedEmail);
        }
      }
    } catch {
      // ignore parse errors
    }
  }, []);

  // Also initialize reset step if isResettingPassword is true and a session exists
  useEffect(() => {
    if (isResettingPassword && session && mode === 'signin') {
      setMode('reset-password');
    }
  }, [isResettingPassword, session, mode]);

  const saveResetState = useCallback((m: AuthMode, e: string) => {
    try {
      sessionStorage.setItem(RESET_STORAGE_KEY, JSON.stringify({ mode: m, email: e }));
    } catch {
      // ignore storage errors
    }
  }, []);

  const clearResetState = useCallback(() => {
    try {
      sessionStorage.removeItem(RESET_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  if (!isSupabaseConfigured || !supabase) {
    return (
      <div className="p-6 text-center">
        <h1 className="font-headline text-title-md text-dark-on-surface mb-gutter-sm">Sign in to Arcametra</h1>
        <p className="font-body text-body-md text-dark-error">
          Missing <code>VITE_SUPABASE_URL</code> or <code>VITE_SUPABASE_ANON_KEY</code>. Add them
          in your environment variables to enable login.
        </p>
      </div>
    );
  }

  const client = supabase;
  const isSignUp = mode === 'signup';
  const isSignIn = mode === 'signin';

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setOtpSent(false);
    setOtpCode('');
    setNewPassword('');
    setConfirmPassword('');
    setMessage(null);
    setError(null);
    // Leaving the reset-password flow: clear the suppress-redirect flag,
    // clear persisted reset state, and sign out the session that verifyOtp
    // may have created.
    if (nextMode !== 'reset-password' && nextMode !== 'verify-reset-code') {
      setIsResettingPassword(false);
      clearResetState();
      void supabase?.auth.signOut().catch(() => {
        // ignore signout errors during cleanup
      });
    }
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
    saveResetState('verify-reset-code', trimmedEmail);
    setMessage(
      `We sent a 6-digit verification code to ${trimmedEmail}. Enter it below to reset your password.`,
    );
  };

  /*──────────────────────────────────────────────
   * OTP (email code) — alternative login method
   *─────────────────────────────────────────────*/
  const sendOtpCode = async (targetEmail: string, options?: { shouldCreateUser?: boolean }) => {
    setBusy(true);
    clearMessages();

    const { error: otpError } = await client.auth.signInWithOtp({
      email: targetEmail,
      options: {
        shouldCreateUser: options?.shouldCreateUser ?? true,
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

    // Suppress auto-redirect to /workspace BEFORE verifyOtp creates a session.
    // verifyOtp(type: 'email') immediately creates a session, which triggers
    // onAuthStateChange → LoginPage auto-redirects. Set the flag first so the
    // redirect is suppressed while we show the reset-password form.
    if (mode === 'verify-reset-code') {
      setIsResettingPassword(true);
    }

    const { error: verifyError } = await client.auth.verifyOtp({
      email: trimmedEmail,
      token: trimmedCode,
      type: 'email',
    });

    setBusy(false);
    if (verifyError) {
      setError(verifyError.message);
      if (mode === 'verify-reset-code') {
        setIsResettingPassword(false);
      }
      return;
    }

    if (mode === 'verify-reset-code') {
      // Code verified successfully → prompt user to set a new password.
      setOtpCode('');
      setOtpSent(false);
      setMode('reset-password');
      saveResetState('reset-password', email.trim());
      setMessage('Code verified. Please enter your new password below.');
    }
  };

  /*──────────────────────────────────────────────
   * Set a new password (after reset code verification)
   *─────────────────────────────────────────────*/
  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    clearMessages();
    const trimmedEmail = email.trim();
    const pwd = newPassword.trim();
    const confirm = confirmPassword.trim();

    if (!trimmedEmail) {
      setError('Missing email address. Please start over.');
      return;
    }
    if (!pwd || pwd.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (pwd !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);

    // Update the password for the currently authenticated user.
    // verifyOtp already created a session for this email.
    const { error: updateError } = await client.auth.updateUser({ password: pwd });

    setBusy(false);

    if (updateError) {
      setError(updateError.message);
      setIsResettingPassword(false);
      return;
    }

    // Success: clear persisted reset state, clear suppress-redirect flag,
    // let LoginPage redirect to /workspace via onAuthStateChange.
    clearResetState();
    setIsResettingPassword(false);
    setNewPassword('');
    setConfirmPassword('');
    setMessage('Password updated successfully. You are now signed in.');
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
        void client.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' }).then(() => {
          window.history.replaceState({}, document.title, window.location.pathname);
          setIsResettingPassword(true);
          setMode('reset-password');
          setMessage('Recovery link verified. Please enter your new password below.');
          saveResetState('reset-password', '');
        });
      } else {
        window.history.replaceState({}, document.title, window.location.pathname);
        setMode('forgot-password');
      }
    }
  }, [supabase, saveResetState]);

  /*──────────────────────────────────────────────
   * Render
   *─────────────────────────────────────────────*/
  return (
    <div className="space-y-gutter-lg">
      <div className="flex gap-gutter-xs" role="tablist" aria-label="Account access">
        <Button
          type="button"
          variant={isSignIn ? 'primary' : 'secondary'}
          size="sm"
          className="flex-1"
          role="tab"
          aria-selected={isSignIn}
          onClick={() => switchMode('signin')}
          disabled={busy}
        >
          <Lock className="w-4 h-4" aria-hidden="true" />
          Sign in
        </Button>
        <Button
          type="button"
          variant={isSignUp ? 'primary' : 'secondary'}
          size="sm"
          className="flex-1"
          role="tab"
          aria-selected={isSignUp}
          onClick={() => switchMode('signup')}
          disabled={busy}
        >
          <UserPlus className="w-4 h-4" aria-hidden="true" />
          Create account
        </Button>
      </div>

      <h1 className="font-headline text-title-md text-dark-on-surface text-center">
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

      <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
        {isSignUp
          ? 'Sign up with email and password, or use Google. New accounts start on the Free plan with 3 analyses/day, 10 AI chat/day.'
          : isSignIn
          ? 'Sign in with your email and password, or use Google.'
          : mode === 'forgot-password'
          ? "Enter your email and we'll send a 6-digit verification code."
          : mode === 'verify-reset-code'
          ? 'Enter the 6-digit code sent to your email.'
          : mode === 'reset-password'
          ? 'Enter your new password and confirm it below.'
          : 'Enter the 6-digit code sent to your email.'}
      </p>

      {/* Google OAuth */}
      <Button
        variant="secondary"
        fullWidth
        onClick={() => void handleGoogleSignIn()}
        disabled={busy}
        className="flex items-center justify-center gap-gutter-sm"
      >
        <ShieldCheck className="w-4 h-4" aria-hidden="true" />
        {isSignUp ? 'Sign up with Google' : 'Continue with Google'}
      </Button>

      <div className="flex items-center gap-gutter-md my-gutter-md">
        <div className="flex-1 border-t border-dark-outline-variant" />
        <span className="font-label text-label-sm text-dark-on-surface-variant">or use email</span>
        <div className="flex-1 border-t border-dark-outline-variant" />
      </div>

      {/* ── Sign up form ── */}
      {isSignUp && (
        <form onSubmit={handleSignUp} className="space-y-gutter-md">
          <Input
            type="email"
            label="Email address"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
            required
            autoComplete="email"
          />
          <Input
            type="password"
            label="Password"
            placeholder="••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
            required
            autoComplete="new-password"
            minLength={6}
          />
          <Button type="submit" fullWidth className="flex items-center justify-center gap-gutter-sm" disabled={busy}>
            {busy ? 'Creating account...' : <><ArrowRight className="w-4 h-4" aria-hidden="true" /> Create account</>}
          </Button>
          <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
            Already have an account?{' '}
            <Button type="button" variant="ghost" size="sm" onClick={() => switchMode('signin')}>
              Sign in
            </Button>
          </p>
        </form>
      )}

      {/* ── Sign in form ── */}
      {isSignIn && (
        <>
          <form onSubmit={handleSignIn} className="space-y-gutter-md">
            <Input
              type="email"
              label="Email address"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
              required
              autoComplete="email"
            />
            <Input
              type="password"
              label="Password"
              placeholder="••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
              required
              autoComplete="current-password"
            />
            <Button type="submit" fullWidth className="flex items-center justify-center gap-gutter-sm" disabled={busy}>
              {busy ? 'Signing in...' : <><Lock className="w-4 h-4" aria-hidden="true" /> Sign in</>}
            </Button>
          </form>

          <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
            Don't have an account?{' '}
            <Button type="button" variant="ghost" size="sm" onClick={() => switchMode('signup')} disabled={busy}>
              Create account
            </Button>
          </p>
          <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
            Forgot your password?{' '}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => {
                setMode('forgot-password');
                clearMessages();
              }}
            >
              Reset password
            </Button>
          </p>

          <div className="flex items-center gap-gutter-md my-gutter-md">
            <div className="flex-1 border-t border-dark-outline-variant" />
            <span className="font-label text-label-sm text-dark-on-surface-variant">or use an email code</span>
            <div className="flex-1 border-t border-dark-outline-variant" />
          </div>

          {!otpSent ? (
            <form onSubmit={handleSendOtp} className="space-y-gutter-md">
              <Input
                type="email"
                label="Email address"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
                required
                autoComplete="email"
              />
              <Button type="submit" fullWidth className="flex items-center justify-center gap-gutter-sm" disabled={busy}>
                {busy ? 'Sending code...' : <><Send className="w-4 h-4" aria-hidden="true" /> Send sign-in code</>}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-gutter-md">
              <Input
                type="text"
                label="One-time numeric code"
                placeholder="123456"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                disabled={busy}
                required
                inputMode="numeric"
                autoComplete="one-time-code"
              />
              <Button type="submit" fullWidth className="flex items-center justify-center gap-gutter-sm" disabled={busy}>
                {busy ? 'Verifying...' : <><ArrowRight className="w-4 h-4" aria-hidden="true" /> Verify & Sign In</>}
              </Button>
              <div className="flex items-center justify-between">
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => {
                  setOtpSent(false);
                  setOtpCode('');
                  setMessage(null);
                  setError(null);
                }}>
                  Use a different email
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => {
                  const trimmed = email.trim();
                  if (trimmed) void sendOtpCode(trimmed);
                }}>
                  Resend code
                </Button>
              </div>
            </form>
          )}
        </>
      )}

      {/* ── Forgot password form ── */}
      {mode === 'forgot-password' && (
        <form onSubmit={handleForgotPassword} className="space-y-gutter-md">
          <Input
            type="email"
            label="Email address"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
            required
            autoComplete="email"
          />
          <Button type="submit" fullWidth className="flex items-center justify-center gap-gutter-sm" disabled={busy}>
            {busy ? 'Sending code...' : <><Send className="w-4 h-4" aria-hidden="true" /> Send verification code</>}
          </Button>
          <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
            Remember your password?{' '}
            <Button type="button" variant="ghost" size="sm" onClick={() => switchMode('signin')}>
              Sign in
            </Button>
          </p>
        </form>
      )}

      {/* ── Verify reset code form ── */}
      {mode === 'verify-reset-code' && (
        <form onSubmit={handleVerifyOtp} className="space-y-gutter-md">
          <Input
            type="text"
            label="Verification code"
            placeholder="123456"
            value={otpCode}
            onChange={(e) => setOtpCode(e.target.value)}
            disabled={busy}
            required
            inputMode="numeric"
            autoComplete="one-time-code"
          />
          <Button type="submit" fullWidth className="flex items-center justify-center gap-gutter-sm" disabled={busy}>
            {busy ? 'Verifying...' : <><ArrowRight className="w-4 h-4" aria-hidden="true" /> Verify code</>}
          </Button>
          <div className="flex items-center justify-between">
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => {
              setOtpSent(false);
              setOtpCode('');
              setMessage(null);
              setError(null);
            }}>
              Use a different email
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => {
              const trimmed = email.trim();
              if (trimmed) void sendOtpCode(trimmed, { shouldCreateUser: false });
            }}>
              Resend code
            </Button>
          </div>
          <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
            Didn't receive a code?{' '}
            <Button type="button" variant="ghost" size="sm" onClick={() => switchMode('signin')}>
              Sign in instead
            </Button>
          </p>
        </form>
      )}

      {/* ── Set new password form ── */}
      {mode === 'reset-password' && (
        <form onSubmit={handleResetPassword} className="space-y-gutter-md">
          <Input
            type="password"
            label="New password"
            placeholder="••••••"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={busy}
            required
            autoComplete="new-password"
            minLength={6}
          />
          <Input
            type="password"
            label="Confirm new password"
            placeholder="••••••"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={busy}
            required
            autoComplete="new-password"
            minLength={6}
          />
          <Button type="submit" fullWidth className="flex items-center justify-center gap-gutter-sm" disabled={busy}>
            {busy ? 'Updating...' : <><Lock className="w-4 h-4" aria-hidden="true" /> Update password</>}
          </Button>
          <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
            Remember your new password?{' '}
            <Button type="button" variant="ghost" size="sm" onClick={() => switchMode('signin')}>
              Sign in
            </Button>
          </p>
        </form>
      )}

      {message && (
        <div className="p-3 rounded-lg bg-dark-secondary/15 text-dark-secondary border border-dark-secondary/40">
          <p className="font-body text-body-sm">{message}</p>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-dark-error/15 text-dark-error border border-dark-error/40">
          <p className="font-body text-body-sm">{error}</p>
        </div>
      )}
    </div>
  );
}