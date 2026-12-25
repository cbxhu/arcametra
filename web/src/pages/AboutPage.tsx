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

      <main className="flex-1 max-w-6xl w-full mx-auto px-gutter-md md:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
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

        <section aria-labelledby="founder-social-heading" className="relative isolate overflow-hidden rounded-3xl border border-dark-primary/30 bg-[#050b16] shadow-[0_0_56px_rgba(0,190,255,0.12)]">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute -left-20 top-1/3 h-72 w-72 rounded-full bg-blue-500/10 blur-3xl" />
            <div className="absolute -right-20 -top-20 h-80 w-80 rounded-full bg-fuchsia-500/10 blur-3xl" />
            <div className="absolute inset-y-0 right-[34%] hidden w-px bg-gradient-to-b from-transparent via-cyan-400/30 to-transparent lg:block" />
            <div className="absolute right-8 top-8 h-40 w-40 rounded-full border border-cyan-300/10" />
            <div className="absolute right-14 top-14 h-28 w-28 rounded-full border border-fuchsia-400/10" />
          </div>

          <div className="relative grid gap-10 p-6 sm:p-9 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)] lg:items-center lg:p-12">
            <div className="flex flex-col">
              <span className="mb-5 inline-flex w-fit items-center gap-2 font-mono text-label-sm tracking-[0.28em] text-cyan-300">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                ABOUT US
                <span className="ml-2 hidden h-px w-20 bg-cyan-400/60 sm:inline-block" />
              </span>
              <h2 id="founder-social-heading" className="max-w-2xl font-headline text-3xl font-bold leading-[1.08] text-white sm:text-4xl lg:text-5xl">
                Built with Passion.<br />Driven by <span className="bg-gradient-to-r from-cyan-300 to-fuchsia-400 bg-clip-text text-transparent">Purpose.</span>
              </h2>
              <p className="mt-6 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
                Arcametra is more than just a trading platform — it’s a vision to make smart, data-driven and structured analysis accessible to every trader.
              </p>
              <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
                I’m <strong className="text-white">Chaitanya Chaudhary</strong>, known as <strong className="text-white">Cbx Dynamo</strong>, and I’m the founder of Arcametra. Through this platform, I aim to share powerful insights, advanced ICT/SMC analysis and a deeper understanding of the markets.
              </p>
              <p className="mt-6 text-lg font-semibold italic text-white sm:text-xl">
                Trade Smarter. Analyze Better. Grow Together.
              </p>
              <div className="mt-7 h-px w-full max-w-xl bg-gradient-to-r from-fuchsia-500 via-cyan-400/70 to-transparent" />
            </div>

            <a
              href="https://www.instagram.com/cbx_chaudhary_/"
              target="_blank"
              rel="noopener noreferrer"
              className="group mx-auto flex w-full max-w-sm flex-col items-center rounded-3xl border border-cyan-300/30 bg-black/35 p-6 text-center shadow-[0_0_40px_rgba(0,190,255,0.08)] transition-all hover:-translate-y-1 hover:border-cyan-300/60 hover:shadow-[0_0_48px_rgba(0,190,255,0.16)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-300"
              aria-label="Open Cbx Dynamo Instagram profile @cbx_chaudhary_"
            >
              <div className="relative mb-5 flex h-36 w-36 items-center justify-center rounded-full bg-gradient-to-br from-fuchsia-500 via-blue-500 to-cyan-300 p-[4px] shadow-[0_0_36px_rgba(0,190,255,0.24)]">
                <img
                  src="https://instagram.fdel65-3.fna.fbcdn.net/v/t51.82787-19/656745477_18429500830185925_8150719824860798369_n.jpg?_nc_cat=107&_nc_map=urlgen_bucketless&ig_cache_key=GAUkJSfF_V6KiHlBAKHdjxB-LB1xbmNDAQAB0j-ccb7-5&ccb=7-5&_nc_sid=669407&efg=eyJ2ZW5jb2RlX3RhZyI6InByb2ZpbGVfcGljLnd3dy4xMDgwLkMzIn0%3D&_nc_ohc=6dIDw0pLDvEQ7kNvwHlagfC&_nc_oc=AdqYh8nRB28AQg2oqCbIQIWU7YC2lBvdx0GgjcycrPE4l2-V_CWzm4C6U-Ku1jWdB41SqRMXJiZwoIbmMWIIGEKf&_nc_zt=24&_nc_ht=instagram.fdel65-3.fna&_nc_gid=k1uZPbYterdfNBkgbVM7cw&_nc_ss=7b7a8&_nc_ct=FQQlChUKLDwVAhUCAAAA&oh=00_AQX3hNGN-hbYNuQXaQzGZsMpDmgS-fPP6zLpjtu7Ae6sgw&oe=6B34A28D"
                  alt="Cbx Dynamo Instagram profile photo"
                  className="h-full w-full rounded-full border-4 border-[#07101d] object-cover"
                  referrerPolicy="no-referrer"
                />
                <span className="absolute -bottom-1 -right-1 flex h-11 w-11 items-center justify-center rounded-full border-4 border-[#07101d] bg-gradient-to-br from-fuchsia-500 to-orange-400 text-white">
                  <Instagram className="h-5 w-5" aria-hidden="true" />
                </span>
              </div>
              <span className="font-headline text-xl font-bold text-white">Chaitanya Chaudhary</span>
              <span className="mt-1 font-label text-base font-semibold text-fuchsia-400">Cbx Dynamo</span>
              <span className="mt-2 text-sm text-slate-300">@cbx_chaudhary_</span>
              <div className="mt-5 flex w-full max-w-[230px] items-center justify-center divide-x divide-cyan-200/30">
                <div className="flex-1">
                  <span className="block text-2xl font-bold text-white">2.9K</span>
                  <span className="text-xs text-slate-300">Followers*</span>
                </div>
                <div className="flex-1">
                  <span className="block text-2xl font-bold text-white">139</span>
                  <span className="text-xs text-slate-300">Following*</span>
                </div>
              </div>
              <span className="mt-6 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-fuchsia-600 via-blue-600 to-cyan-500 px-5 py-3 font-semibold text-white shadow-lg transition-all group-hover:brightness-110">
                <Instagram className="h-5 w-5" aria-hidden="true" />
                Follow on Instagram
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="mt-4 text-xs italic text-slate-400">Behind the charts. Beyond the trades.</span>
            </a>
          </div>
          <div className="relative grid grid-cols-2 border-t border-cyan-300/15 bg-black/20 sm:grid-cols-4">
            <div className="flex flex-col items-center justify-center gap-2 border-b border-r border-cyan-300/10 px-3 py-5 text-center sm:border-b-0">
              <span className="text-2xl font-bold text-cyan-300">A</span>
              <span className="font-semibold text-white">Arcametra</span>
            </div>
            <div className="flex flex-col items-center justify-center gap-2 border-b border-cyan-300/10 px-3 py-5 text-center sm:border-b-0 sm:border-r">
              <span className="text-2xl text-cyan-300">↗</span>
              <span className="text-sm text-slate-200">Trading Analysis<br />&amp; Signals</span>
            </div>
            <div className="flex flex-col items-center justify-center gap-2 border-r border-cyan-300/10 px-3 py-5 text-center">
              <span className="text-2xl text-cyan-300">⌘</span>
              <span className="text-sm text-slate-200">ICT / SMC<br />Insights</span>
            </div>
            <div className="flex flex-col items-center justify-center gap-2 px-3 py-5 text-center">
              <span className="text-2xl text-cyan-300">◎</span>
              <span className="text-sm text-slate-200">Market Education<br />&amp; Community</span>
            </div>
          </div>
        </section>
        <p className="text-right text-xs text-dark-on-surface-variant">*Instagram profile counts are an approximate snapshot and may change.</p>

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
