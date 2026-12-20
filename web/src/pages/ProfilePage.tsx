import { Link, useNavigate } from 'react-router-dom';
import { useCallback, useEffect, useState } from 'react';
import { User, Mail, CreditCard, ShieldCheck, BarChart3, LogOut, ArrowLeft, ExternalLink, Copy, Trash2, Download, Shield, Calendar, Send, RefreshCw } from 'lucide-react';
import { useAuthContext } from '../App';
import { Head } from '../components/Head';
import { Button, Card, Badge, Input, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '../components/ui';
import {
  clearClientApiCaches,
  fetchDeleteMe,
  fetchExportMe,
  fetchTelegramLinkCode,
  unlinkTelegramAccount,
} from '../lib/api';
import { getBotUrlForPlan, getChannelUrl, hasChannelUrl, hasFreeBotUrl, hasProBotUrl } from '../config/telegram';

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function getPlanLabel(plan: string): string {
  const labels: Record<string, string> = { free: 'Free', pro: 'Pro', max: 'Max' };
  return labels[plan] || plan;
}

function getBotLabel(plan: string): string {
  return plan === 'free' ? 'Free bot' : 'Pro bot';
}

export function ProfilePage() {
  const { me, session, handleSignOut, refreshAccount } = useAuthContext();
  const navigate = useNavigate();
  if (!me) throw new Error('ProfilePage requires authenticated user');

  const accessToken = session?.access_token ?? '';
  const { profile, plan, quota } = me;

  useEffect(() => {
    // Admin membership can change while this account is already signed in.
    // Refresh on entry, while the profile remains open, and when it regains focus
    // so promotions and demotions update the dashboard link without re-login.
    void refreshAccount();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshAccount();
    };
    const interval = window.setInterval(refreshWhenVisible, 15000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refreshAccount]);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Telegram linking state
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [linkCodeLoading, setLinkCodeLoading] = useState(false);
  const [linkCodeError, setLinkCodeError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [unlinkError, setUnlinkError] = useState<string | null>(null);

  const handleCopyChannelLink = useCallback(async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // noop
    }
  }, []);

  const handleCopyBotLink = useCallback(async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // noop
    }
  }, []);

  const handleCopyLinkCode = useCallback(async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // noop
    }
  }, []);

  const handleGenerateLinkCode = useCallback(async () => {
    setLinkCodeLoading(true);
    setLinkCodeError(null);
    try {
      const code = await fetchTelegramLinkCode(accessToken);
      setLinkCode(code);
    } catch (err) {
      setLinkCodeError(err instanceof Error ? err.message : 'Failed to generate link code');
    } finally {
      setLinkCodeLoading(false);
    }
  }, [accessToken]);

  const handleLinkTelegram = useCallback(() => {
    // The linking is done by the bot: user sends /start <code> to the bot
    // We just clear the code and reload to check for linked status
    setLinkCode(null);
    window.location.reload();
  }, []);

  const handleDownloadData = useCallback(async () => {
    try {
      const data = await fetchExportMe(accessToken);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `arcametra-profile-${profile.email.replace(/[^a-z0-9]/gi, '_')}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to download your data.');
    }
  }, [accessToken, profile.email]);

  const handleDeleteRequest = useCallback(async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await fetchDeleteMe(accessToken);
      // Clear all client caches and sign out.
      clearClientApiCaches();
      await handleSignOut();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete account.');
    } finally {
      setDeleting(false);
    }
  }, [accessToken, handleSignOut]);

  const handleCloseDelete = useCallback(() => {
    setDeleteOpen(false);
    setDeleteError(null);
  }, []);

  const handleUnlinkTelegram = useCallback(async () => {
    setUnlinking(true);
    setUnlinkError(null);
    try {
      await unlinkTelegramAccount(accessToken);
      setUnlinkOpen(false);
      // Refresh the page to show unlinked status
      window.location.reload();
    } catch (err) {
      setUnlinkError(err instanceof Error ? err.message : 'Failed to unlink Telegram account');
    } finally {
      setUnlinking(false);
    }
  }, [accessToken]);

  const channelUrl = getChannelUrl();
  const botUrl = getBotUrlForPlan(plan.effective as 'free' | 'pro' | 'max');
  const showChannel = hasChannelUrl();
  const showBot = plan.effective === 'free' ? hasFreeBotUrl() : hasProBotUrl();

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg">
      <Head
        title="Profile"
        description="Your Arcametra account details, subscription plan, monthly usage, and data management."
        path="/profile"
        noIndex
      />

      {/* Header */}
      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/analysis" className="flex items-center gap-gutter-sm">
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>

          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
            <Link to="/analysis" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Analysis</Link>
            <Link to="/news" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">News</Link>
            <Link to="/ai-chat" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">AI Chat</Link>
            <Link to="/profile" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Profile</Link>
            <Link to="/plans" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Plans</Link>
             <Link to="/contact" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Contact</Link>
          </nav>

          <div className="flex items-center gap-gutter-md">
            <span className="font-mono text-label-sm text-dark-on-surface-variant hidden sm:block">
              {me?.profile?.email ?? 'trader@arcametra.app'}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void handleSignOut()}>
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">logout</span>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {/* Page Header */}
        <div className="flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">person</span>
              </span>
            </span>
            <div>
              <h1 className="font-headline text-headline-lg text-dark-on-surface">Profile & Account Data</h1>
              <p className="font-body text-body-sm text-dark-on-surface-variant">Your account details, subscription, and data management</p>
            </div>
          </div>
          <Link to="/workspace" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline transition-colors duration-state-change ease-state-change">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Workspace
          </Link>
        </div>

        {plan.isAdmin && (
          <Link
            to="/admin"
            className="inline-flex w-fit items-center gap-gutter-sm rounded-full border border-dark-primary/50 bg-dark-primary/10 px-5 py-3 font-label text-label-md text-dark-primary hover:bg-dark-primary/20 transition-colors"
          >
            <Shield className="w-5 h-5" aria-hidden="true" />
            Open Admin Dashboard
          </Link>
        )}

        {/* Account Card */}
        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6">
            <div className="flex items-center gap-gutter-sm mb-gutter-md">
              <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">mail</span>
              <h2 className="font-headline text-title-md text-dark-on-surface">Account</h2>
            </div>

            <div className="space-y-gutter-md">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md p-4 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Email</span>
                  <strong className="font-body text-body-md text-dark-on-surface">{profile.email}</strong>
                </div>
                <div className="w-8 h-8 rounded-full bg-dark-secondary/15 flex items-center justify-center text-dark-secondary">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md p-4 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Member since</span>
                  <strong className="font-body text-body-md text-dark-on-surface">{formatDate(profile.createdAt)}</strong>
                </div>
              </div>

              {profile.telegramUserId && (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md p-4 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Telegram user ID</span>
                    <strong className="font-body text-body-md text-dark-on-surface">{profile.telegramUserId}</strong>
                  </div>
                  <div className="flex items-center gap-gutter-sm">
                    <div className="w-8 h-8 rounded-full bg-dark-secondary/15 flex items-center justify-center text-dark-secondary">
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button variant="secondary" size="sm" onClick={() => setUnlinkOpen(true)}>
                          Unlink
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="max-w-md">
                        <DialogHeader>
                          <DialogTitle>Unlink Telegram account?</DialogTitle>
                          <DialogDescription>
                            This will unlink your Telegram account from Arcametra. You will no longer
                            receive plan-specific support through the bot. You can link again at any time.
                          </DialogDescription>
                        </DialogHeader>
                        <DialogFooter>
                          <Button variant="secondary" onClick={() => setUnlinkOpen(false)}>
                            Cancel
                          </Button>
                          <Button variant="icon-error" onClick={handleUnlinkTelegram} disabled={unlinking} isLoading={unlinking}>
                            Unlink
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  </div>
                </div>
              )}
              {!profile.telegramUserId && (
                <div className="space-y-gutter-sm pt-gutter-md border-t border-dark-outline-variant">
                  <p className="font-body text-body-sm text-dark-on-surface-variant">
                    Link your Telegram account to receive plan-specific support.
                  </p>
                  <div className="flex gap-gutter-sm flex-wrap">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleGenerateLinkCode}
                      disabled={linkCodeLoading}
                      isLoading={linkCodeLoading}
                    >
                      <RefreshCw className="w-4 h-4" aria-hidden="true" />
                      Generate link code
                    </Button>
                  </div>
                  {linkCode && (
                    <div className="space-y-gutter-sm p-4 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                      <div className="flex items-center gap-gutter-sm flex-wrap">
                        <span className="font-label text-label-sm text-dark-on-surface-variant">Your link code (valid 10 min, single use):</span>
                        <code className="font-mono text-body-md text-dark-primary bg-dark-surface px-3 py-1.5 rounded border border-dark-outline-variant">{linkCode}</code>
                        <Button variant="icon" size="sm" onClick={() => handleCopyLinkCode(linkCode)} title="Copy link code">
                          <Copy className="w-4 h-4" aria-hidden="true" />
                        </Button>
                      </div>
                      <p className="font-body text-body-sm text-dark-on-surface-variant">
                        Send <code className="bg-dark-surface px-1.5 py-0.5 rounded text-dark-primary font-mono text-sm">/start {linkCode}</code> to the bot.
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleLinkTelegram}
                        disabled={linking}
                        isLoading={linking}
                      >
                        <Send className="w-4 h-4" aria-hidden="true" />
                        Confirm link
                      </Button>
                      {linkError && (
                        <p className="font-body text-body-sm text-dark-error">{linkError}</p>
                      )}
                    </div>
                  )}
                  {linkCodeError && (
                    <p className="font-body text-body-sm text-dark-error">{linkCodeError}</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* Plan Card */}
        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6">
            <div className="flex items-center gap-gutter-sm mb-gutter-md">
              <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">workspace_premium</span>
              <h2 className="font-headline text-title-md text-dark-on-surface">Plan</h2>
            </div>

            <div className="space-y-gutter-md">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md p-4 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                <div className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Current plan</span>
                  <div className="font-headline text-title-md text-dark-primary">
                    {plan.effective === 'max' ? 'Max' : plan.effective === 'pro' ? 'Pro' : 'Free'}
                  </div>
                </div>
                <div className="w-8 h-8 rounded-full bg-dark-accent/15 flex items-center justify-center text-dark-accent">
                  <Shield className="w-4 h-4" aria-hidden="true" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-gutter-md">
                <div className="p-3 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                  <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Stored plan</span>
                  <strong className="font-body text-body-md text-dark-on-surface block mt-gutter-xs">{getPlanLabel(plan.stored)}</strong>
                </div>
                <div className="p-3 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                  <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Super admin</span>
                  <strong className="font-body text-body-md text-dark-on-surface block mt-gutter-xs">{plan.isSuperAdmin ? 'Yes' : 'No'}</strong>
                </div>
              </div>

              {plan.planExpiresAt && (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md p-4 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                  <div className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Expires at</span>
                    <strong className="font-body text-body-md text-dark-on-surface">{formatDateTime(plan.planExpiresAt)}</strong>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Card>

        {/* Monthly Usage Card */}
        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6">
            <div className="flex items-center gap-gutter-sm mb-gutter-md">
              <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">analytics</span>
              <h2 className="font-headline text-title-md text-dark-on-surface">Monthly Usage</h2>
            </div>

            <div className="space-y-gutter-md">
              <div className="grid grid-cols-2 gap-gutter-md">
                <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                  <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Used</span>
                  <div className="font-display text-headline-lg text-dark-on-surface mt-gutter-xs tabular-nums">{quota.used}</div>
                </div>
                <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                  <span className="font-label text-label-sm text-dark-on-surface-variant uppercase tracking-wider">Remaining</span>
                  <div className="font-display text-headline-lg text-dark-on-surface mt-gutter-xs tabular-nums">
                    {quota.unlimited ? '∞' : String(quota.remaining ?? 0)}
                  </div>
                </div>
              </div>

              <div className="w-full h-1.5 rounded-full bg-dark-surface-container-high overflow-hidden">
                <div
                  className="h-full bg-dark-primary transition-all duration-state-change"
                  style={{ width: quota.unlimited ? '100%' : Math.min((quota.used / (quota.limit ?? 1)) * 100, 100) }}
                />
              </div>

              <p className="font-body text-body-sm text-dark-on-surface-variant">
                {quota.periodType === 'day' ? 'Daily' : 'Monthly'} ({quota.period}) &nbsp;•&nbsp;
                {quota.unlimited ? 'Unlimited analyses' : `${quota.used} / ${quota.limit ?? 0} used`} &nbsp;•&nbsp;
                {quota.remaining ?? 0} left
              </p>
            </div>
          </div>
        </Card>

        {/* Telegram Card - shown for all plans */}
        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6">
            <div className="flex items-center gap-gutter-sm mb-gutter-md">
              <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">send</span>
              <h2 className="font-headline text-title-md text-dark-on-surface">Telegram</h2>
            </div>

            <div className="space-y-gutter-md">
              {/* Channel link */}
              {showChannel && channelUrl && (
                <div className="space-y-gutter-sm">
                  <p className="font-body text-body-sm text-dark-on-surface-variant">
                    Join our Telegram channel for updates and announcements.
                  </p>
                  <div className="flex gap-gutter-sm flex-wrap">
                    <Input
                      type="text"
                      value={channelUrl}
                      readOnly
                      className="flex-1 min-w-[200px]"
                    />
                    <Button variant="icon" size="sm" onClick={() => handleCopyChannelLink(channelUrl)} title="Copy channel link">
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <a
                      href={channelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="neon-gradient-btn inline-flex items-center justify-center gap-gutter-sm px-5 py-2.5 rounded-full text-dark-on-primary font-label text-label-lg"
                    >
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                      Join Channel
                    </a>
                  </div>
                </div>
              )}

              {/* Bot link for user's plan */}
              {showBot && botUrl && (
                <div className="space-y-gutter-sm">
                  <p className="font-body text-body-sm text-dark-on-surface-variant">
                    {getBotLabel(plan.effective as 'free' | 'pro' | 'max')} · Send <code className="bg-dark-surface-container-low px-1.5 py-0.5 rounded text-dark-primary font-mono text-sm">/start &lt;your_link_code&gt;</code> to link your account.
                  </p>
                  <div className="flex gap-gutter-sm flex-wrap">
                    <Input
                      type="text"
                      value={botUrl}
                      readOnly
                      className="flex-1 min-w-[200px]"
                    />
                    <Button variant="icon" size="sm" onClick={() => handleCopyBotLink(botUrl)} title="Copy bot link">
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <a
                      href={botUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="neon-gradient-btn inline-flex items-center justify-center gap-gutter-sm px-5 py-2.5 rounded-full text-dark-on-primary font-label text-label-lg"
                    >
                      <ExternalLink className="w-4 h-4" aria-hidden="true" />
                      Open {getBotLabel(plan.effective as 'free' | 'pro' | 'max')}
                    </a>
                  </div>
                </div>
              )}

              {/* Linking status and code generation */}
              <div className="space-y-gutter-sm pt-gutter-md border-t border-dark-outline-variant">
                {profile.telegramUserId ? (
                  <div className="p-4 rounded-lg bg-dark-secondary/10 border border-dark-secondary/30">
                    <div className="flex items-center gap-gutter-sm text-dark-secondary">
                      <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                      <span className="font-body text-body-md">Telegram linked</span>
                    </div>
                    <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-xs">
                      User ID: <code className="font-mono text-sm text-dark-on-surface">{profile.telegramUserId}</code>
                    </p>
                  </div>
                ) : (
                  <>
                    <p className="font-body text-body-sm text-dark-on-surface-variant">
                      Link your Telegram account to receive plan-specific support.
                    </p>
                    <div className="flex gap-gutter-sm flex-wrap">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={handleGenerateLinkCode}
                        disabled={linkCodeLoading}
                        isLoading={linkCodeLoading}
                      >
                        <RefreshCw className="w-4 h-4" aria-hidden="true" />
                        Generate link code
                      </Button>
                    </div>
                    {linkCode && (
                      <div className="space-y-gutter-sm p-4 rounded-lg bg-dark-surface-container-low border border-dark-outline-variant">
                        <div className="flex items-center gap-gutter-sm flex-wrap">
                          <span className="font-label text-label-sm text-dark-on-surface-variant">Your link code (valid 10 min, single use):</span>
                          <code className="font-mono text-body-md text-dark-primary bg-dark-surface px-3 py-1.5 rounded border border-dark-outline-variant">{linkCode}</code>
                          <Button variant="icon" size="sm" onClick={() => handleCopyLinkCode(linkCode)} title="Copy link code">
                            <Copy className="w-4 h-4" aria-hidden="true" />
                          </Button>
                        </div>
                        <p className="font-body text-body-sm text-dark-on-surface-variant">
                          Send <code className="bg-dark-surface px-1.5 py-0.5 rounded text-dark-primary font-mono text-sm">/start {linkCode}</code> to the bot.
                        </p>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={handleLinkTelegram}
                          disabled={linking}
                          isLoading={linking}
                        >
                          <Send className="w-4 h-4" aria-hidden="true" />
                          Confirm link
                        </Button>
                        {linkError && (
                          <p className="font-body text-body-sm text-dark-error">{linkError}</p>
                        )}
                      </div>
                    )}
                    {linkCodeError && (
                      <p className="font-body text-body-sm text-dark-error">{linkCodeError}</p>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </Card>

        {/* Your Data Card */}
        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6">
            <div className="flex items-center gap-gutter-sm mb-gutter-md">
              <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">download</span>
              <h2 className="font-headline text-title-md text-dark-on-surface">Your Data</h2>
            </div>

            <div className="space-y-gutter-md">
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                Download a JSON copy of your profile, analyses, and monthly usage.
                Only the columns needed for each table are fetched, keeping Supabase egress low.
              </p>
              <Button variant="secondary" fullWidth size="sm" onClick={handleDownloadData}>
                <Download className="w-4 h-4" aria-hidden="true" />
                Download my data (.json)
              </Button>

              <div className="pt-gutter-md border-t border-dark-outline-variant">
                <p className="font-body text-body-sm text-dark-error mb-gutter-md">
                  Deleting your account cannot be undone. Your profile, analyses, and usage
                  records will be permanently removed.
                </p>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="icon-error" fullWidth size="sm">
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                      Delete my account
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-md">
                    <DialogHeader>
                      <DialogTitle>Delete your account?</DialogTitle>
                      <DialogDescription>
                        This will permanently delete your profile and all associated data
                        (analyses and usage). You will be signed out and cannot
                        recover this account.
                      </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                      <Button variant="secondary" onClick={handleCloseDelete}>
                        Cancel
                      </Button>
                      <Button variant="icon-error" onClick={handleDeleteRequest} disabled={deleting} isLoading={deleting}>
                        Delete account
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                {deleteError && (
                  <div className="p-3 rounded-lg bg-dark-error/15 text-dark-error border border-dark-error/40 text-body-sm">
                    {deleteError}
                  </div>
                )}
              </div>
            </div>
          </div>
        </Card>

        {/* Disclaimer */}
        <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
          Disclaimer: Arcametra provides technical market-structure tools and news summaries for informational purposes only. Not financial advice.
        </p>

        {/* Back to Analysis */}
        <Link to="/workspace" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline transition-colors duration-state-change ease-state-change">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back to Workspace
        </Link>
      </main>
    </div>
  );
}