import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { User, Mail, Calendar, CreditCard, ShieldCheck, BarChart3, LogOut, ArrowLeft, ExternalLink, Copy } from 'lucide-react';
import { useAuthContext } from '../App';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Separator,
} from '../components/ui';

// Max plan subscribers get this permanent Telegram channel link (never expires).
const TELEGRAM_CHANNEL_LINK = 'https://t.me/ARCAMETRA';

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

function planVariant(effective: string) {
  if (effective === 'max') return 'bg-gradient-to-br from-purple-500 via-purple-600 to-purple-700 text-white shadow-purple-500/25';
  if (effective === 'pro') return 'bg-gradient-to-br from-emerald-500 via-emerald-600 to-emerald-700 text-white shadow-emerald-500/25';
  return 'bg-gradient-to-br from-blue-500 via-blue-600 to-blue-700 text-white shadow-blue-500/25';
}

export function ProfilePage() {
  const { me, session, handleSignOut } = useAuthContext();
  if (!me) throw new Error('ProfilePage requires authenticated user');

  const accessToken = session?.access_token ?? '';
  const { profile, plan, quota } = me;

  const handleCopyChannelLink = async () => {
    try {
      await navigator.clipboard.writeText(TELEGRAM_CHANNEL_LINK);
    } catch {
      // noop
    }
  };

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-accent via-purple-500 to-blue-500 -z-10" />

      <Card variant="glow">
        <CardHeader className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
            <User className="w-5 h-5 text-slate-900" />
          </div>
          <div>
            <CardTitle className="text-xl text-gradient">Profile</CardTitle>
            <CardDescription>Your account details and subscription information.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Account card */}
          <Card variant="elevated" className="p-4">
            <CardHeader className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-muted" />
              <CardTitle className="text-sm">Account</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <span className="text-muted text-xs uppercase tracking-wider">Email</span>
                  <strong className="text-text text-sm">{profile.email}</strong>
                </div>
                <div className="w-8 h-8 rounded-full bg-accent/10 flex items-center justify-center text-accent">
                  <ShieldCheck className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-center justify-between gap-4 text-xs">
                <div className="flex flex-col gap-1">
                  <span className="text-muted uppercase tracking-wider">Member since</span>
                  <strong className="text-text">{formatDate(profile.createdAt)}</strong>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="badge-pill border-blue-500/30 text-blue-400">Free plan</span>
                </div>
              </div>
              {profile.telegramUserId && (
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex flex-col gap-1">
                    <span className="text-muted uppercase tracking-wider">Telegram user ID</span>
                    <strong className="text-text">{profile.telegramUserId}</strong>
                  </div>
                  <div className="w-8 h-8 rounded-full bg-green-500/10 flex items-center justify-center text-green-400">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-1" />

          {/* Plan card */}
          <Card variant="elevated" className="p-4">
            <CardHeader className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-muted" />
              <CardTitle className="text-sm">Plan</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <span className="text-muted text-xs uppercase tracking-wider">Current plan</span>
                  <div className={`text-sm font-semibold ${planVariant(plan.effective)}`}>
                    {plan.effective === 'max' ? 'Max ($50/mo)' : plan.effective === 'pro' ? 'Pro ($10/mo)' : 'Free'}
                  </div>
                </div>
                <div className="w-8 h-8 rounded-full bg-purple-500/10 flex items-center justify-center text-purple-400">
                  <LockIcon className="w-4 h-4" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2 rounded-lg bg-surface border border-border">
                  <span className="text-xs text-muted">Stored plan</span>
                  <strong className="text-text text-sm">{plan.stored}</strong>
                </div>
                <div className="p-2 rounded-lg bg-surface border border-border">
                  <span className="text-xs text-muted">Super admin</span>
                  <strong className="text-text text-sm">{plan.isSuperAdmin ? 'Yes' : 'No'}</strong>
                </div>
              </div>
              {plan.planExpiresAt && (
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex flex-col gap-1">
                    <span className="text-muted uppercase tracking-wider">Expires at</span>
                    <strong className="text-text">{formatDate(plan.planExpiresAt)}</strong>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-1" />

          {/* Monthly usage card */}
          <Card variant="elevated" className="p-4">
            <CardHeader className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-muted" />
              <CardTitle className="text-sm">Monthly Usage</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="p-3 rounded-xl bg-surface border border-border">
                  <span className="text-xs text-muted uppercase tracking-wider">Used</span>
                  <div className="text-lg font-semibold text-text">{quota.used}</div>
                </div>
                <div className="p-3 rounded-xl bg-surface border border-border">
                  <span className="text-xs text-muted uppercase tracking-wider">Remaining</span>
                  <div className="text-lg font-semibold text-text">
                    {quota.unlimited ? '∞' : String(quota.remaining ?? 0)}
                  </div>
                </div>
              </div>
              <div className="w-full h-1.5 rounded-full bg-surface border border-border overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-accent to-purple-500 transition-all duration-700 ease-out"
                  style={{ width: quota.unlimited ? 100 : Math.min((quota.used / (quota.limit ?? 1)) * 100, 100) }}
                />
              </div>
              <div className="text-xs text-muted">
                {quota.month} &nbsp;•&nbsp;
                {quota.unlimited ? 'Unlimited analyses' : `${quota.used} / ${quota.limit ?? 0} used`} &nbsp;•&nbsp;
                {quota.remaining ?? 0} left
              </div>
            </CardContent>
          </Card>

          <Button variant="outline" className="w-full" onClick={() => void handleSignOut()}>
            <LogOut className="w-4 h-4 mr-2" /> Sign out
          </Button>

          {/* Max plan: permanent Telegram channel link (never expires) */}
          {plan.effective === 'max' && (
            <Card variant="glow" className="p-4">
              <CardHeader className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-purple-400" />
                <CardTitle className="text-sm">Telegram Private Channel</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted">
                  Max subscribers get a permanent link to our Telegram channel, where our service
                  bot and specialized agents handle your requests. The link never expires.
                </p>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={TELEGRAM_CHANNEL_LINK}
                    readOnly
                    className="mono-link flex-1"
                  />
                  <button
                    type="button"
                    className="btn btn-icon btn-icon-sm"
                    onClick={handleCopyChannelLink}
                    title="Copy invite link"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <a
                    href={TELEGRAM_CHANNEL_LINK}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-4 h-4" /> Join Channel
                  </a>
                </div>

                <p className="text-xs text-muted">
                  Permanent link · never expires · {TELEGRAM_CHANNEL_LINK}
                </p>

                <p className="text-xs text-muted">
                  Find your Telegram user ID by messaging @userinfobot on Telegram.
                </p>
              </CardContent>
            </Card>
          )}

          <p className="muted-sm text-center">
            Disclaimer: Arcametra provides technical market-structure tools and news summaries for informational purposes only. Not financial advice.
          </p>
        </CardContent>
      </Card>

      <div className="flex justify-center">
        <Link to="/analysis" className="text-accent hover:underline flex items-center gap-1">
          <ArrowLeft className="w-4 h-4" /> Back to Analysis
        </Link>
      </div>
    </section>
  );
}

function LockIcon({ className }: { className?: string }) {
  return <svg className={className} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>;
}
