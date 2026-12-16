import { Link, useNavigate } from 'react-router-dom';
import { useAuthContext } from '../App';
import { Button, Card } from '../components/ui';

export function RefundPolicyPage() {
  const navigate = useNavigate();
  const { me } = useAuthContext();

  // Public page - no auth required
  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-legal">
      <header className="sticky top-0 z-30 border-b border-dark-outline-variant bg-dark-surface/90">
        <div className="max-w-4xl mx-auto px-gutter-md md:px-gutter-lg h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
              </span>
            </span>
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>
          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant">
            <Link to="/" className="hover:text-dark-primary">Home</Link>
            <Link to="/plans" className="hover:text-dark-primary">Plans</Link>
            <Link to="/contact" className="hover:text-dark-primary">Contact</Link>
          </nav>
        </div>
      </header>

      <main id="top" className="flex-1 max-w-4xl w-full mx-auto px-gutter-md md:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex flex-col gap-gutter-sm">
          <span className="font-mono text-label-sm text-dark-tertiary">BILLING · 10 DEC 2026</span>
          <h1 className="font-headline text-headline-lg text-dark-on-surface">Refund Policy</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">Upfront billing terms for Free, Pro, and Max plans.</p>
        </div>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <div className="flex items-center gap-gutter-sm">
              <span className="material-symbols-outlined text-title-md text-dark-error" aria-hidden="true">gavel</span>
              <h2 className="font-headline text-title-md text-dark-on-surface">No Refunds — All Payments Final</h2>
            </div>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              All payments for Pro ($10/mo) and Max ($50/mo) are final. We do not issue refunds under any circumstances once activated.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Try Free First</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Every account starts on Free (3 analyses/day &amp; 10 AI chat/day across 7 markets) with no card required.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Razorpay Invoices &amp; Expiry</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Paid plans run 30 days via Razorpay (in progress) and return to Free on expiry. Invoices are downloadable on Profile.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Cancellation &amp; Expiry</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              You may cancel anytime. Your plan stays active until the period ends, then reverts to Free.
              No refunds or credits for the remaining time.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Billing Disputes</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              If a charge was made in error (duplicate/unauthorized), contact us via <Link to="/contact" className="text-dark-primary hover:underline">Contact</Link> within 7 days.
              We will investigate and correct genuine billing errors. This does not constitute a refund for voluntary purchases.
            </p>
          </div>
        </Card>
      </main>

      <footer className="border-t border-dark-outline-variant bg-dark-surface-container-lowest">
        <div className="max-w-4xl mx-auto px-gutter-md md:px-gutter-lg py-6 flex flex-col md:flex-row items-center justify-between gap-gutter-sm">
          <p className="font-body text-body-sm text-dark-on-surface-variant">Charting by TradingView Lightweight Charts · Not financial advice.</p>
          <div className="flex items-center gap-gutter-md font-body text-body-sm text-dark-on-surface-variant">
            <Link to="/terms" className="hover:text-dark-primary">Terms</Link>
            <Link to="/privacy" className="hover:text-dark-primary">Privacy</Link>
            <span className="font-mono text-label-sm">© 2026 Arcametra</span>
          </div>
        </div>
      </footer>
    </div>
  );
}