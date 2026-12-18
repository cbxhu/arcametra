import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuthContext } from '../App';
import { Head } from '../components/Head';
import { Button, Card, Badge } from '../components/ui';

export function PlansBillingPage() {
  const { me, handleSignOut } = useAuthContext();
  const navigate = useNavigate();
  if (!me) throw new Error('PlansBillingPage requires authenticated user');

  const planLabel =
    me.plan.effective === 'max' ? 'Max' : me.plan.effective === 'pro' ? 'Pro' : 'Free';

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg">
      <Head
        title="Plans & Billing"
        description="Arcametra plans: Free (3 analyses/day), Pro (350/month), Max (Unlimited). Upgrade for higher quotas and AI chat limits."
        path="/plans"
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
            {me?.plan?.isSuperAdmin && (
              <Link to="/admin" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Admin</Link>
            )}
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

      <main className="flex-1 max-w-4xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {/* Page Header */}
        <div className="flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">workspace_premium</span>
              </span>
            </span>
            <div>
              <h1 className="font-headline text-headline-lg text-dark-on-surface">Plans & Billing</h1>
              <p className="font-body text-body-sm text-dark-on-surface-variant">Upgrade your plan to increase your monthly analysis quota.</p>
            </div>
          </div>
          <Link to="/workspace" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline transition-colors duration-state-change ease-state-change">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Workspace
          </Link>
        </div>

        {/* Current Plan */}
        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">workspace_premium</span>
              <div>
                <p className="font-body text-body-sm text-dark-on-surface-variant">Current plan</p>
                <span className="font-headline text-headline-md text-dark-on-surface">{planLabel}</span>
              </div>
            </div>
          </div>
        </Card>

        {/* Plan Comparison */}
        <section className="flex flex-col gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">compare</span>
              </span>
            </span>
            <h2 className="font-headline text-headline-lg text-dark-on-surface">Plan Comparison</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
            {/* Free */}
            <Card variant="elevated" className="neon-card-glow-sm flex flex-col">
              <div className="p-6 flex flex-col flex-1">
                <div className="flex items-center gap-gutter-sm mb-gutter-md">
                  <h3 className="font-headline text-headline-md text-dark-on-surface">Free</h3>
                  <Badge variant="plan-popular">Free</Badge>
                </div>
                <p className="font-body text-body-lg text-dark-primary font-semibold tabular-nums mb-gutter-xs">$0<span className="font-body text-body-sm text-dark-on-surface-variant font-normal">/month</span></p>
                <p className="font-body text-body-sm text-dark-on-surface-variant mb-gutter-lg">Rule-based ICT/SMC analysis for 7 markets. No payment required.</p>
                <ul className="space-y-gutter-xs mb-gutter-lg flex-1">
                  {[
                    'Live TradingView charts',
                    '7 markets (XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY)',
                    'News & economic calendar',
                    '3 analyses per day',
                    '10 AI chat messages per day',
                    'Free support bot + channel',
                  ].map((feature) => (
                    <li key={feature} className="font-body text-body-sm text-dark-on-surface-variant flex items-center gap-gutter-sm">
                      <span className="material-symbols-outlined text-title-sm text-dark-secondary" aria-hidden="true">check</span>
                      {feature}
                    </li>
                  ))}
                </ul>
                <Button variant="secondary" fullWidth size="sm">
                  Current Plan
                </Button>
              </div>
            </Card>

            {/* Pro */}
            <Card variant="elevated-accent" className="neon-card-glow flex flex-col relative">
              <div className="absolute -top-2 left-1/2 -translate-x-1/2">
                <Badge variant="plan-popular">Popular</Badge>
              </div>
              <div className="p-6 flex flex-col flex-1 pt-10">
                <div className="flex items-center gap-gutter-sm mb-gutter-md">
                  <h3 className="font-headline text-headline-md text-dark-on-surface">Pro</h3>
                </div>
                <p className="font-body text-body-lg text-dark-primary font-semibold tabular-nums mb-gutter-xs">$10<span className="font-body text-body-sm text-dark-on-surface-variant font-normal">/month</span></p>
                <p className="font-body text-body-sm text-dark-on-surface-variant mb-gutter-lg">Higher monthly analysis quota for active traders.</p>
                <ul className="space-y-gutter-xs mb-gutter-lg flex-1">
                  {[
                    'Everything in Free',
                    '350 analyses per month',
                    '25 AI chat messages per day',
                    'Pro support bot + channel',
                  ].map((feature) => (
                    <li key={feature} className="font-body text-body-sm text-dark-on-surface-variant flex items-center gap-gutter-sm">
                      <span className="material-symbols-outlined text-title-sm text-dark-secondary" aria-hidden="true">check</span>
                      {feature}
                    </li>
                  ))}
                </ul>
                <Button fullWidth size="sm" onClick={() => void navigate('/plans?upgrade=pro')}>
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">arrow_upward</span>
                  Upgrade to Pro
                </Button>
              </div>
            </Card>

            {/* Max */}
            <Card variant="elevated" className="neon-card-glow-sm flex flex-col">
              <div className="p-6 flex flex-col flex-1">
                <div className="flex items-center gap-gutter-sm mb-gutter-md">
                  <h3 className="font-headline text-headline-md text-dark-on-surface">Max</h3>
                </div>
                <p className="font-body text-body-lg text-dark-primary font-semibold tabular-nums mb-gutter-xs">$50<span className="font-body text-body-sm text-dark-on-surface-variant font-normal">/month</span></p>
                <p className="font-body text-body-sm text-dark-on-surface-variant mb-gutter-lg">Unlimited analyses plus premium support.</p>
                <ul className="space-y-gutter-xs mb-gutter-lg flex-1">
                  {[
                    'Everything in Pro',
                    'Unlimited analyses',
                    '40 AI chat messages per day',
                    'Pro support bot + channel',
                  ].map((feature) => (
                    <li key={feature} className="font-body text-body-sm text-dark-on-surface-variant flex items-center gap-gutter-sm">
                      <span className="material-symbols-outlined text-title-sm text-dark-secondary" aria-hidden="true">check</span>
                      {feature}
                    </li>
                  ))}
                </ul>
                <Button variant="secondary-accent" fullWidth size="sm" onClick={() => void navigate('/plans?upgrade=max')}>
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">diamond</span>
                  Upgrade to Max
                </Button>
              </div>
            </Card>
          </div>
        </section>

        {/* Razorpay Notice & Sign Out */}
        <div className="flex flex-col items-center gap-gutter-md pt-gutter-md">
          <p className="font-body text-body-sm text-dark-on-surface-variant text-center">
            Payment integration (Razorpay) in progress. Disclaimer: Not financial advice.
          </p>
          <Button variant="secondary" fullWidth size="lg" onClick={() => void handleSignOut()}>
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">logout</span>
            Sign out
          </Button>
        </div>
      </main>
    </div>
  );
}