import { Link, useNavigate } from 'react-router-dom';
import { Head } from '../components/Head';
import { Button, Card } from '../components/ui';
import { Footer } from '../components/Footer';

export function TermsPage() {
  const navigate = useNavigate();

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
          <span className="font-mono text-label-sm text-dark-accent">LEGAL · LAST UPDATED 10 DECEMBER 2026</span>
          <h1 className="font-headline text-headline-lg text-dark-on-surface">Terms of Service</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">Informational technical-analysis tools only — not financial advice.</p>
        </div>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md text-dark-on-surface">Plans &amp; Quotas</h2>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li><strong className="text-dark-on-surface">Free:</strong> 3 market analyses per day, 10 AI chat messages per day.</li>
              <li><strong className="text-dark-on-surface">Pro ($10/mo):</strong> 350 market analyses per month, 20 AI chat messages per day, Telegram support bot.</li>
              <li><strong className="text-dark-on-surface">Max ($50/mo):</strong> Unlimited market analyses, 40 AI chat messages per day, premium Telegram channel.</li>
              <li>Daily counters reset at midnight UTC; monthly counters reset on the 1st of each month UTC.</li>
            </ul>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md text-dark-on-surface">Payments &amp; No Refunds</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Razorpay payment processing will be integrated for Pro/Max upgrades (30-day duration, returns to Free on expiry).
              All payments are final with no refunds under any circumstances.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md text-dark-on-surface">Acceptable Use &amp; Risk</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              One person per account (18+). Do not scrape, resell, share accounts, or abuse quotas.
              Market data from biquote.io may be delayed or wrong; you make every trading decision at your own risk.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md text-dark-on-surface">Service &amp; Changes</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              The service is provided "as is" without warranties. Our liability is limited to the extent permitted by law.
              We may update these terms; continued use means you accept the changes.
              If you have questions, contact us through the <Link to="/contact" className="text-dark-primary hover:underline">Contact</Link> page.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-title-md text-dark-on-surface">How Analysis Works</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Analysis is rule-based code applied to candlestick data — not a person forecasting markets.
              Data comes from biquote.io (free, no API key). It can be delayed, missing, or wrong.
              The engine detects market structure (swings, BOS/CHoCH, order blocks, fair value gaps, liquidity sweeps)
              and produces an entry model with risk/reward filtering.
              Free-tier hosting (Render, Vercel) may sleep or be briefly unavailable; market data providers may be rate-limited or unreachable.
              We make no guarantees about accuracy, availability, or any trading outcome.
            </p>
          </div>
        </Card>
      </main>

      <footer className="border-t border-dark-outline-variant bg-dark-surface-container-lowest">
        <div className="max-w-4xl mx-auto px-gutter-md md:px-gutter-lg py-6 flex flex-col md:flex-row items-center justify-between gap-gutter-sm">
          <p className="font-body text-body-sm text-dark-on-surface-variant">Charting by TradingView Lightweight Charts · Not financial advice.</p>
          <div className="flex items-center gap-gutter-md font-body text-body-sm text-dark-on-surface-variant">
            <Link to="/privacy" className="hover:text-dark-primary">Privacy</Link>
            <Link to="/refund-policy" className="hover:text-dark-primary">Refund Policy</Link>
            <span className="font-mono text-label-sm">© 2026 Arcametra</span>
          </div>
        </div>
      </footer>
    </div>
  );
}