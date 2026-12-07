import { Link } from 'react-router-dom';
import { BarChart3, Bot, Image as ImageIcon, Newspaper, Play, ShieldCheck } from 'lucide-react';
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

const PLANS = [
  {
    name: 'Free',
    price: '$0',
    period: '/month',
    limit: '5 analyses',
    desc: 'Rule-based ICT/SMC charts for XAUUSD, BTCUSDT, ETHUSDT. No payment required.',
    features: ['Live candlestick charts', '15m / 1h / 4h / 1d timeframes', 'News & economic calendar', 'PNG export with disclaimer'],
  },
  {
    name: 'Pro',
    price: '$10',
    period: '/month',
    limit: '15 analyses',
    desc: 'Higher monthly analysis quota for active traders. Paid with USDT (crypto only).',
    features: ['Everything in Free', '15 analyses per month', 'Screenshot upload analysis', 'On-device AI chat (WebLLM)'],
  },
  {
    name: 'Max',
    price: '$50',
    period: '/month',
    limit: 'Unlimited',
    desc: 'Unlimited analyses plus access to the Telegram community channel. Paid with USDT (crypto only).',
    features: ['Everything in Pro', 'Unlimited analyses', 'Telegram community link', 'Priority quota'],
  },
] as const;

export function HomePage() {
  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <Head
        title="Arcametra — ICT/SMC Chart Analysis & Market Signals"
        description="Rule-based ICT/SMC market-structure analysis for XAUUSD, BTCUSDT and ETHUSDT. Candlestick charts, order blocks, fair value gaps, liquidity sweeps, BOS/CHoCH, news and an economic calendar. Not financial advice."
        path="/"
      />
      {/* Decorative background */}
      <div className="absolute inset-0 -z-10 radial-gradient [background-image:radial-gradient(circle_at_50%_0%_rgba(56,189,248,0.04)_0%_,transparent_50%)] pointer-events-none" />

      {/* Hero */}
      <Card variant="glass" className="p-6 md:p-8 text-center">
        <div className="flex items-center justify-center gap-2 mb-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-accent/90 to-[#1d4ed8] flex items-center justify-center shadow-lg shadow-accent/30">
            <ShieldCheck className="w-5 h-5 text-slate-900" />
          </div>
          <CardTitle className="text-2xl md:text-3xl text-gradient">Arcametra</CardTitle>
        </div>
        <p className="text-sm font-semibold text-accent tracking-wide uppercase mb-3">
          Rule-based ICT/SMC chart analysis
        </p>
        <CardDescription className="text-muted text-sm md:text-base leading-relaxed max-w-2xl mx-auto">
          Candlestick charts with order blocks, fair value gaps, liquidity sweeps, BOS/CHoCH structure breaks
          and risk/reward setups for <strong>XAUUSD, BTCUSDT and ETHUSDT</strong> — plus market news and an
          economic calendar. Built for traders who want clean, repeatable structure, not noise.
        </CardDescription>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mt-6">
          <Button size="lg" className="w-full sm:w-auto">
            <Link to="/login" className="flex items-center justify-center gap-2">
              <Play className="w-4 h-4" /> Get started
            </Link>
          </Button>
          <Button variant="outline" size="lg" className="w-full sm:w-auto">
            <Link to="/login" className="flex items-center justify-center gap-2">
              <BarChart3 className="w-4 h-4" /> Sign in
            </Link>
          </Button>
        </div>
        <CardFooter className="pt-4 border-t border-border/50">
          <CardDescription className="text-xs text-muted">
            New accounts start on the Free plan: 5 analyses per month.
          </CardDescription>
        </CardFooter>
      </Card>

      {/* What you get */}
      <Card variant="elevated" className="p-6 md:p-8">
        <CardHeader>
          <CardTitle className="text-lg">What you get</CardTitle>
        </CardHeader>
        <CardContent className="pt-0 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: BarChart3, label: 'Charts', text: 'Dark candlestick charts, drag + pinch zoom, crosshair, fullscreen.' },
            { icon: ShieldCheck, label: 'Analysis engine', text: 'Rule-based ICT/SMC: FVG, OB, liquidity, BOS/CHoCH, entry/SL/TP with RR filtering.' },
            { icon: ImageIcon, label: 'Screenshot analysis', text: 'Upload a chart image; it is read once and turned into an annotated ICT/SMC chart.' },
            { icon: Newspaper, label: 'News & calendar', text: 'Market news plus NFP/CPI/FOMC economic events for the next 30 days.' },
            { icon: Bot, label: 'On-device AI chat', text: 'WebLLM runs in your browser — no API key, unlimited free local chats.' },
          ].map((item, i) => (
            <Card key={i} variant="default" className="p-4 border-border/50">
              <CardHeader className="flex items-center gap-2 p-0 mb-2">
                <item.icon className="w-4 h-4 text-accent" />
                <CardTitle className="text-sm">{item.label}</CardTitle>
              </CardHeader>
              <CardContent className="pt-0">
                <CardDescription className="text-xs text-muted leading-relaxed">{item.text}</CardDescription>
              </CardContent>
            </Card>
          ))}
        </CardContent>
      </Card>

      <Separator variant="gradient" className="my-2" />

      {/* How it works */}
      <Card variant="elevated" className="p-6 md:p-8">
        <CardHeader>
          <CardTitle className="text-lg">How it works</CardTitle>
        </CardHeader>
        <CardContent className="pt-0 grid gap-4 md:grid-cols-3">
          {[
            { n: '1', title: 'Pick a market', text: 'Choose XAUUSD, BTCUSDT or ETHUSDT and a timeframe (15m / 1h / 4h / 1d).' },
            { n: '2', title: 'Run analysis', text: 'Tap "Save & Run Analysis" to generate ICT/SMC overlays and an entry model.' },
            { n: '3', title: 'Review & export', text: 'Check the setup card, then download a PNG with the disclaimer.' },
          ].map((step) => (
            <Card key={step.n} variant="default" className="p-4 border-border/50 flex flex-col items-center text-center">
              <div className="w-8 h-8 rounded-full bg-accent/10 text-accent flex items-center justify-center font-bold mb-3">
                {step.n}
              </div>
              <CardTitle className="text-sm">{step.title}</CardTitle>
              <CardContent className="pt-0">
                <CardDescription className="text-xs text-muted leading-relaxed">{step.text}</CardDescription>
              </CardContent>
            </Card>
          ))}
        </CardContent>
      </Card>

      <Separator variant="gradient" className="my-2" />

      {/* Plans summary */}
      <Card variant="elevated" className="p-6 md:p-8">
        <CardHeader>
          <CardTitle className="text-lg">Plans</CardTitle>
          <CardDescription className="text-sm text-muted">Read from the plan constants in code. Payments are USDT (crypto only).</CardDescription>
        </CardHeader>
        <CardContent className="pt-0 grid gap-3 md:grid-cols-3">
          {PLANS.map((plan) => (
            <Card key={plan.name} variant="default" className="p-5 border-border/50 flex flex-col">
              <CardHeader className="flex items-baseline gap-1 p-0 mb-3">
                <CardTitle className="text-lg font-bold">{plan.name}</CardTitle>
                <span className="text-muted text-sm">{plan.price}</span>
                <span className="text-xs text-muted">{plan.period}</span>
              </CardHeader>
              <CardContent className="pt-0 flex-1">
                <CardDescription className="text-sm font-semibold">{plan.limit}</CardDescription>
                <p className="text-xs text-muted mt-2 leading-relaxed">{plan.desc}</p>
                <ul className="text-xs text-muted mt-4 space-y-1 list-disc list-inside">
                  {plan.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </CardContent>
              <CardFooter className="pt-3 border-t border-border/50">
                <Button variant="outline" className="w-full text-xs" size="sm">
                  <Link to="/plans">Choose {plan.name}</Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
        </CardContent>
      </Card>

      <Separator variant="gradient" className="my-2" />

      {/* Honest limits */}
      <Card variant="glass" className="p-6 md:p-8">
        <CardHeader className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-muted" />
          <CardTitle className="text-sm">Honest limits</CardTitle>
        </CardHeader>
        <CardContent className="pt-0 space-y-2">
          <ul className="text-sm text-muted space-y-1 list-disc list-inside">
            <li>Analysis is rule-based code and informational only — it is not financial advice, a buy/sell signal, or a promise of profit.</li>
            <li>Trading involves substantial risk of loss. Past results do not predict future results; you decide at your own risk.</li>
            <li>Gold (XAUUSD) updates on candle close; free-tier hosting may sleep or be briefly unavailable.</li>
            <li>Data can be delayed or wrong. Screenshot analysis is approximate. Always verify before acting.</li>
            <li>No ads, no selling of data. See <Link to="/privacy">Privacy Policy</Link> and <Link to="/terms">Terms of Service</Link>.</li>
          </ul>
        </CardContent>
      </Card>

      {/* Final CTA */}
      <Card variant="elevated" className="p-8 text-center">
        <CardTitle className="text-lg">Ready to look at the charts?</CardTitle>
        <CardDescription className="text-muted text-sm mt-2 mb-6">
          Sign in — your session restores automatically and you start on Free with 5 analyses per month.
        </CardDescription>
        <Button size="lg" className="w-full sm:w-auto mx-auto">
          <Link to="/login" className="flex items-center justify-center gap-2">
            <BarChart3 className="w-4 h-4" /> Open the app
          </Link>
        </Button>
      </Card>

      <Footer />
    </section>
  );
}
