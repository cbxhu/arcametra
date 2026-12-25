import { Link } from 'react-router-dom';
import { ArrowUpRight, Instagram, Sparkles } from 'lucide-react';
import { Head } from '../components/Head';
import { Card } from '../components/ui';

export function AboutPage() {
  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-legal">
      <Head
        title="About"
        description="Learn about Arcametra — structured ICT/SMC market analysis, and meet the person behind the platform."
        path="/about"
      />

      <header className="sticky top-0 z-30 border-b border-dark-outline-variant bg-dark-surface/90">
        <div className="max-w-4xl mx-auto px-gutter-md md:px-gutter-lg h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-gutter-sm">
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>
          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant">
            <Link to="/" className="hover:text-dark-primary">Home</Link>
            <Link to="/plans" className="hover:text-dark-primary">Plans</Link>
            <Link to="/contact" className="hover:text-dark-primary">Contact</Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-gutter-md md:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex flex-col gap-gutter-sm">
          <span className="font-mono text-label-sm uppercase tracking-[0.22em] text-dark-primary">The platform & the people behind it</span>
          <h1 className="font-headline text-headline-lg text-dark-on-surface">About Arcametra</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">Technical market-structure analysis, built around clarity and process.</p>
        </div>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">What is Arcametra?</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Arcametra is a trading analysis platform that combines candlestick charts with ICT/SMC
              (Inner Circle Trader / Smart Money Concepts) market-structure detection. It identifies
              order blocks, fair value gaps, liquidity sweeps, BOS/CHoCH structure breaks, and
              risk/reward setups — all rendered on an interactive chart.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Features</h2>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li>Multi-market charting for supported forex, commodities, and crypto instruments</li>
              <li>Rule-based ICT/SMC analysis: FVG, OB, liquidity, BOS/CHoCH, and trade levels</li>
              <li>Concise setup explanations and deeper technical analysis</li>
              <li>Economic calendar and market news context</li>
              <li>Market data supplied by third-party providers</li>
            </ul>
          </div>
        </Card>

        <section aria-labelledby="founder-social-heading" className="relative overflow-hidden rounded-2xl border border-dark-primary/30 bg-dark-surface-container-low shadow-[0_0_48px_rgba(0,240,255,0.09)]">
          <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
            <div className="absolute -top-28 -right-16 h-72 w-72 rounded-full bg-dark-primary/10 blur-3xl" />
            <div className="absolute -bottom-32 -left-10 h-72 w-72 rounded-full bg-purple-500/10 blur-3xl" />
            <div className="absolute right-8 top-8 h-36 w-36 rounded-full border border-dark-primary/10" />
            <div className="absolute right-14 top-14 h-24 w-24 rounded-full border border-purple-400/15" />
          </div>
          <div className="relative grid gap-7 p-6 sm:p-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
            <div className="flex flex-col gap-gutter-md">
              <div className="inline-flex w-fit items-center gap-2 rounded-full border border-dark-primary/30 bg-dark-primary/10 px-3 py-1.5 font-mono text-label-sm text-dark-primary">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                BEHIND THE PLATFORM
              </div>
              <div>
                <h2 id="founder-social-heading" className="font-headline text-headline-md text-dark-on-surface">Meet the mind behind Arcametra.</h2>
                <p className="mt-3 max-w-2xl font-body text-body-md leading-relaxed text-dark-on-surface-variant">
                  I’m Chaitanya Chaudhary, known as Cbx Dynamo — the creator behind Arcametra.
                  I’m building a more structured way to read the markets through ICT/SMC concepts,
                  disciplined analysis, and technology. Follow my journey for market perspectives,
                  ideas behind the platform, and updates on what I’m building.
                </p>
              </div>
              <a
                href="https://www.instagram.com/cbx_chaudhary_/"
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex min-h-12 w-fit items-center justify-center gap-2 rounded-full border border-dark-primary/50 bg-dark-surface-container-high px-5 py-3 font-label text-label-lg text-dark-on-surface transition-all hover:-translate-y-0.5 hover:border-dark-primary hover:shadow-[0_0_24px_rgba(0,240,255,0.18)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dark-primary"
                aria-label="Visit Cbx Dynamo on Instagram"
              >
                <Instagram className="h-5 w-5 text-dark-primary" aria-hidden="true" />
                @cbx_chaudhary_
                <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
              </a>
            </div>

            <a
              href="https://www.instagram.com/cbx_chaudhary_/"
              target="_blank"
              rel="noopener noreferrer"
              className="group mx-auto flex w-full max-w-[250px] flex-col items-center rounded-2xl border border-white/10 bg-black/25 p-5 text-center transition-transform hover:-translate-y-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-dark-primary md:mx-0"
              aria-label="Open Cbx Dynamo Instagram profile @cbx_chaudhary_"
            >
              <div className="relative mb-4 flex h-32 w-32 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 via-blue-500 to-fuchsia-500 p-[3px] shadow-[0_0_32px_rgba(0,240,255,0.2)]">
                <div className="flex h-full w-full items-center justify-center rounded-full border-4 border-dark-surface-container-low bg-[#0b1019]">
                  <span className="font-headline text-3xl font-bold tracking-tight text-white">CBX</span>
                </div>
                <span className="absolute -bottom-1 -right-1 flex h-10 w-10 items-center justify-center rounded-full border-4 border-dark-surface-container-low bg-gradient-to-br from-fuchsia-500 to-orange-400 text-white">
                  <Instagram className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <span className="font-headline text-title-md text-dark-on-surface">Chaitanya Chaudhary</span>
              <span className="font-label text-label-md text-dark-primary">Cbx Dynamo</span>
              <span className="mt-1 font-body text-body-sm text-dark-on-surface-variant">@cbx_chaudhary_ · Instagram</span>
              <div className="mt-4 flex items-center gap-5">
                <div className="text-center">
                  <span className="block font-headline text-title-lg text-dark-on-surface">2.9K</span>
                  <span className="font-body text-body-xs text-dark-on-surface-variant">Followers</span>
                </div>
                <div className="text-center">
                  <span className="block font-headline text-title-lg text-dark-on-surface">139</span>
                  <span className="font-body text-body-xs text-dark-on-surface-variant">Following</span>
                </div>
              </div>
              <span className="mt-4 inline-flex items-center gap-1 font-label text-label-sm text-dark-primary">
                View profile <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </a>
          </div>
        </section>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Disclaimer</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Arcametra provides technical market-structure tools and news summaries for informational purposes only. Nothing on this platform constitutes financial advice, investment recommendations, or an offer to buy or sell any financial instrument. Trading involves substantial risk of loss. Always do your own research and consult a qualified financial advisor before making trading decisions. AI-generated explanations may contain errors and should not be relied upon for trading decisions.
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
            <Link to="/refund-policy" className="hover:text-dark-primary">Refund Policy</Link>
            <span className="font-mono text-label-sm">© 2026 Arcametra</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
