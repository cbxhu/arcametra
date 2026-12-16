import { Link, useNavigate } from 'react-router-dom';
import { Head } from '../components/Head';
import { Button, Card } from '../components/ui';
import { Footer } from '../components/Footer';

export function PrivacyPage() {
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
          <span className="font-mono text-label-sm text-dark-primary">PRIVACY · 10 DEC 2026</span>
          <h1 className="font-headline text-headline-lg text-dark-on-surface">Privacy Policy</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">No ads, and we never sell your data.</p>
        </div>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">What We Collect</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Account email/password (Supabase Auth), Google profile (if used), plan tier &amp; daily/monthly usage, saved market analyses,
              planned Razorpay invoice references, and Telegram contact messages.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">What Stays on Your Device</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Browser localStorage: preferences (e.g., theme, last selected market). No sensitive data stored locally.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Who Processes Your Data</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Supabase (Auth &amp; database), Render &amp; Vercel (hosting &amp; basic logs), biquote.io (market data for all 7 symbols),
              Telegram (contact form messages &amp; Pro/Max channel link), Razorpay (when enabled), TradingView (chart embeds).
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">How Analysis Works</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Analysis is rule-based code (ICT/SMC engine) applied to candlestick data — not a person forecasting markets.
              Data comes from biquote.io (free, no API key). It can be delayed, missing, or wrong.
              The engine detects market structure (swings, BOS/CHoCH, order blocks, fair value gaps, liquidity sweeps)
              and produces an entry model with risk/reward filtering.
              Free-tier hosting (Render, Vercel) may sleep or be briefly unavailable; biquote.io may be rate-limited or unreachable.
              We make no guarantees about accuracy, availability, or any trading outcome.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Retention, Export &amp; Deletion</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Account &amp; analysis data kept while account exists.
              Market candle data in Supabase (7 markets, 15m/1h/4h/1d) auto-pruned after 7 days.
              Download your data (profile, analyses, usage, invoices) from <Link to="/profile" className="text-dark-primary hover:underline">Profile</Link>.
              Permanently delete your account from <Link to="/profile" className="text-dark-primary hover:underline">Profile</Link>.
              Contact us via <Link to="/contact" className="text-dark-primary hover:underline">Contact</Link> page.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Not Financial Advice</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant">
              Nothing in this privacy policy or on the Arcametra platform is financial advice. Analysis is
              rule-based code and informational only. Trading involves risk; you decide at your own risk.
            </p>
          </div>
        </Card>
      </main>

      <footer className="border-t border-dark-outline-variant bg-dark-surface-container-lowest">
        <div className="max-w-4xl mx-auto px-gutter-md md:px-gutter-lg py-6 flex flex-col md:flex-row items-center justify-between gap-gutter-sm">
          <p className="font-body text-body-sm text-dark-on-surface-variant">Charting by TradingView Lightweight Charts · Not financial advice.</p>
          <div className="flex items-center gap-gutter-md font-body text-body-sm text-dark-on-surface-variant">
            <Link to="/terms" className="hover:text-dark-primary">Terms</Link>
            <Link to="/refund-policy" className="hover:text-dark-primary">Refund Policy</Link>
            <span className="font-mono text-label-sm">© 2026 Arcametra</span>
          </div>
        </div>
      </footer>
    </div>
  );
}