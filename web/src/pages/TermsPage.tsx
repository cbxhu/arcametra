import { Link } from 'react-router-dom';
import { ShieldCheck, Mail, Info, AlertTriangle, ArrowLeft } from 'lucide-react';
import { Head } from '../components/Head';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Separator,
} from '../components/ui';
import { Footer } from '../components/Footer';

export function TermsPage() {
  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <Head
        title="Terms of Service"
        description="Plain-language terms for using Arcametra: not financial advice, accounts, plans and quotas, acceptable use, and liability."
        path="/terms"
      />
      {/* Decorative background */}
      <div className="absolute inset-0 -z-10 radial-gradient [background-image:radial-gradient(circle_at_50%_0%_rgba(56,189,248,0.04)_0%_,transparent_50%)] pointer-events-none" />

      <Card variant="glass" className="p-6 md:p-8">
        <CardHeader className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-accent/90 to-[#1d4ed8] flex items-center justify-center shadow-lg shadow-accent/30">
            <Info className="w-5 h-5 text-slate-900" />
          </div>
          <div>
            <CardTitle className="text-xl text-gradient">Terms of Service</CardTitle>
            <CardDescription className="text-sm text-muted">Last updated: 10 December 2026</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="pt-0 space-y-5">

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <CardTitle className="text-sm">What this service is</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-sm text-muted leading-relaxed">
                Arcametra provides technical-analysis tools and news summaries. It shows candlestick charts,
                rule-based ICT/SMC market-structure detection (order blocks, fair value gaps, liquidity sweeps,
                BOS/CHoCH), and entry / stop / target setups with risk/reward filtering, plus market news and an
                economic calendar.
              </p>
              <p className="text-sm text-muted leading-relaxed">
                <strong>This is not financial advice.</strong> Nothing here is a recommendation or signal to buy
                or sell anything. Trading involves substantial risk of loss. Past results do not predict future
                results. You make every trading decision at your own risk.
              </p>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">How analysis works</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <ul className="text-sm text-muted space-y-2 list-disc list-inside">
                <li>Analysis is rule-based code applied to candlestick data — not a person forecasting markets.</li>
                <li>Data comes from biquote.io (free, no API key). It can be delayed, missing, or wrong.</li>
                <li>The engine detects market structure (swings, BOS/CHoCH, order blocks, fair value gaps, liquidity sweeps) and produces an entry model with risk/reward filtering.</li>
                <li>Free-tier hosting (Render, Vercel) may sleep or be briefly unavailable; market data providers may be rate-limited or unreachable.</li>
                <li>We make no guarantees about accuracy, availability, or any trading outcome.</li>
              </ul>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">Accounts</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <ul className="text-sm text-muted space-y-2 list-disc list-inside">
                <li>One person per account. You must be 18 or older.</li>
                <li>Keep your credentials safe. You are responsible for activity under your account.</li>
                <li>Admins may suspend or ban accounts that abuse the service (scraping, reselling, sharing, or quota abuse).</li>
                <li>You can delete your account anytime from your <Link to="/profile">Profile</Link> page.</li>
              </ul>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">Plans and quotas</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <ul className="text-sm text-muted space-y-2 list-disc list-inside">
                <li><strong>Free:</strong> 3 market analyses per day. 10 AI chat messages per day.</li>
                <li><strong>Pro:</strong> 350 market analyses per month. 20 AI chat messages per day. Includes access to the Telegram support bot.</li>
                <li><strong>Max:</strong> Unlimited market analyses. 40 AI chat messages per day. Includes access to the premium Telegram channel.</li>
                <li>Daily usage counters reset at midnight UTC. Monthly usage counters reset on the 1st of each month UTC.</li>
                <li>New accounts start on Free. Paid plans run for 30 days; after expiry your account returns to Free.</li>
              </ul>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Mail className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">Payments</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <ul className="text-sm text-muted space-y-2 list-disc list-inside">
                <li>Payment processing (Razorpay) will be integrated for Pro/Max plan upgrades.</li>
                <li>Invoices will be generated and stored for your records, downloadable from your Profile page.</li>
                <li>We do not store full payment card details — that is handled by Razorpay.</li>
                <li><strong>No refunds.</strong> All payments are final. We do not issue refunds under any circumstances.</li>
              </ul>
              <p className="text-sm text-muted">
                <span className="text-xs text-muted italic">
                  NOTE: payment integration is in progress. Current plans are Free-only; Pro/Max tiers can be assigned by admins.
                </span>
              </p>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">Acceptable use</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <ul className="text-sm text-muted space-y-2 list-disc list-inside">
                <li>Do not scrape, resell, share accounts, or abuse quotas.</li>
                <li>Telegram community rules apply to the Pro/Max channels.</li>
                <li>We may suspend accounts that abuse the service without notice.</li>
              </ul>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-muted" />
              <CardTitle className="text-sm">Service as is, changes, contact</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <p className="text-sm text-muted">
                The service is provided "as is" without warranties. Our liability is limited to the extent
                permitted by law. We may update these terms; continued use means you accept the changes. If you
                have questions, contact us through the <Link to="/contact">Contact</Link> page.
              </p>
              <p className="text-xs text-muted mt-2">
                Contact details (email address) for Arcametra are not yet configured.
                <strong>TODO for the owner:</strong> add a contact email to the Contact page and here.
              </p>
            </CardContent>
          </Card>

        </CardContent>
        <CardFooter className="pt-6 border-t border-border/50">
          <div className="flex justify-center gap-4">
            <Button variant="outline" size="sm">
              <Link to="/privacy">Privacy Policy</Link>
            </Button>
            <Button variant="outline" size="sm">
              <Link to="/contact">Contact</Link>
            </Button>
            <Button variant="ghost" size="sm">
              <Link to="/">Home</Link>
            </Button>
          </div>
        </CardFooter>
      </Card>
      <Footer />
    </section>
  );
}