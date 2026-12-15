import { Link } from 'react-router-dom';
import { ShieldCheck, Mail, Info, ArrowLeft } from 'lucide-react';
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

export function PrivacyPage() {
  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <Head
        title="Privacy Policy"
        description="What Arcametra collects, what stays on your device, who processes your data, and how to export or delete your account."
        path="/privacy"
      />
      {/* Decorative background */}
      <div className="absolute inset-0 -z-10 radial-gradient [background-image:radial-gradient(circle_at_50%_0%_rgba(56,189,248,0.04)_0%_,transparent_50%)] pointer-events-none" />

      <Card variant="glass" className="p-6 md:p-8">
        <CardHeader className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-accent/90 to-[#1d4ed8] flex items-center justify-center shadow-lg shadow-accent/30">
            <ShieldCheck className="w-5 h-5 text-slate-900" />
          </div>
          <div>
            <CardTitle className="text-xl text-gradient">Privacy Policy</CardTitle>
            <CardDescription className="text-sm text-muted">Last updated: 10 December 2026</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="pt-0 space-y-5">

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">In short</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-sm text-muted leading-relaxed">
                Arcametra is operated by <strong>Arcametra</strong>. We collect only what the app needs to
                work: your account email, plan and usage, saved market analyses, payment invoice details, and
                contact-form messages. We do not show ads and we do not sell your data.
              </p>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">What we collect</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <ul className="text-sm text-muted space-y-2 list-disc list-inside">
                <li>
                  <strong>Account:</strong> email address and password (hashed by Supabase Auth), plus Google
                  sign-in profile details if you sign in with Google.
                </li>
                <li>
                  <strong>Plan and usage:</strong> your plan (Free / Pro / Max), daily/monthly analysis counts,
                  daily AI chat message counts, and saved analysis results.
                </li>
                <li>
                  <strong>Market analyses:</strong> when you click "Analyse" on a market, the engine computes
                  an entry model (direction, entry, stop, targets, risk/reward) and a brief explanation. The
                  result is saved to your history along with the market symbol and timestamp.
                </li>
                <li>
                  <strong>Payments (planned):</strong> when payments are enabled (Razorpay), we will store
                  invoice plan, amount, status, and payment reference. We do not store full card details.
                </li>
                <li>
                  <strong>Contact form:</strong> your email and message, forwarded to us via Telegram.
                </li>
                <li>
                  <strong>Server logs:</strong> basic logs from our hosting providers (Render and Vercel), such as
                  request timestamps and status codes.
                </li>
              </ul>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">What stays on your device</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <ul className="text-sm text-muted space-y-2 list-disc list-inside">
                <li>
                  <strong>Browser storage:</strong> preferences are kept in your browser's local storage, not on our server.
                </li>
              </ul>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">Who processes your data</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <ul className="text-sm text-muted space-y-2 list-disc list-inside">
                <li>
                  <strong>Supabase:</strong> accounts (auth) and database (profiles, analyses, usage, invoices).
                </li>
                <li>
                  <strong>Render and Vercel:</strong> hosting of our server and web app, including basic server
                  logs.
                </li>
                <li>
                  <strong>Google:</strong> sign-in (if you use Google).
                </li>
                <li>
                  <strong>Telegram:</strong> contact-form messages and the Pro/Max plan community channel link.
                </li>
                <li>
                  <strong>biquote.io:</strong> market data (OHLC candles, live ticks, economic calendar) for
                  XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY. No API key, no signup, CORS open.
                  Your browser contacts biquote directly for some live price data.
                </li>
                <li>
                  <strong>TradingView:</strong> chart iframes are embedded from TradingView. We do not control
                  their data practices; refer to TradingView's privacy policy.
                </li>
                <li>
                  <strong>Razorpay (when enabled):</strong> payment processing for plan upgrades.
                </li>
              </ul>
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
                <li>Analysis is rule-based code (ICT/SMC engine) applied to candlestick data — not a person forecasting markets.</li>
                <li>Data comes from biquote.io (free, no API key). It can be delayed, missing, or wrong.</li>
                <li>The engine detects market structure (swings, BOS/CHoCH, order blocks, fair value gaps, liquidity sweeps) and produces an entry model with risk/reward filtering.</li>
                <li>Free-tier hosting (Render, Vercel) may sleep or be briefly unavailable; biquote.io may be rate-limited or unreachable.</li>
                <li>We make no guarantees about accuracy, availability, or any trading outcome.</li>
              </ul>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-accent" />
              <CardTitle className="text-sm">Retention, export and deletion</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-3">
              <ul className="text-sm text-muted space-y-2 list-disc list-inside">
                <li>
                  We keep your account and analysis data for as long as your account exists.
                </li>
                <li>
                  Market candle data is stored in Supabase for the 7 supported markets (15m, 1h, 4h, 1d timeframes).
                  Data older than 7 days is automatically pruned by a scheduled cleanup job.
                </li>
                <li>
                  You can download a copy of your account data (profile, analyses, usage, invoices) from your
                  <Link to="/profile">Profile</Link> page.
                </li>
                <li>
                  You can permanently delete your account from your <Link to="/profile">Profile</Link> page. This
                  removes your profile and your Supabase auth account.
                </li>
                <li>
                  If you cannot access your account or have other questions, contact us through the
                  <Link to="/contact">Contact</Link> page.
                </li>
              </ul>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-2" />

          <Card variant="elevated" className="p-5 border-border/50">
            <CardHeader className="flex items-center gap-2 p-0 mb-3">
              <Info className="w-4 h-4 text-muted" />
              <CardTitle className="text-sm">Not financial advice</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-sm text-muted leading-relaxed">
                Nothing in this privacy policy or on the Arcametra platform is financial advice. Analysis is
                rule-based code and informational only. Trading involves risk; you decide at your own risk.
              </p>
            </CardContent>
          </Card>

        </CardContent>
        <CardFooter className="pt-6 border-t border-border/50">
          <div className="flex justify-center gap-4">
            <Button variant="outline" size="sm">
              <Link to="/terms">Terms of Service</Link>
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