import { Link } from 'react-router-dom';
import { Head } from '../components/Head';
import { Card } from '../components/ui';

const articleJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: 'ICT/SMC Basics',
  description: 'Learn the fundamentals of ICT (Inner Circle Trader) and SMC (Smart Money Concepts) market structure analysis: FVG, OB, liquidity, BOS/CHoCH.',
  url: 'https://arcametra.vercel.app/learn/ict-smc-basics',
  author: { '@type': 'Organization', name: 'Arcametra' },
  publisher: { '@type': 'Organization', name: 'Arcametra', logo: { '@type': 'ImageObject', url: 'https://arcametra.vercel.app/favicon.ico' } },
  datePublished: '2026-12-16',
  dateModified: '2026-12-16',
  mainEntityOfPage: { '@type': 'WebPage', '@id': 'https://arcametra.vercel.app/learn/ict-smc-basics' },
};

export function LearnIctSmcBasicsPage() {
  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-legal">
      <Head
        title="ICT/SMC Basics"
        description="Learn the fundamentals of ICT (Inner Circle Trader) and SMC (Smart Money Concepts) market structure analysis: FVG, OB, liquidity, BOS/CHoCH."
        path="/learn/ict-smc-basics"
        jsonLd={articleJsonLd}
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

      <main id="top" className="flex-1 max-w-4xl w-full mx-auto px-gutter-md md:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex flex-col gap-gutter-sm">
          <Link to="/" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline transition-colors duration-state-change ease-state-change">
            <span aria-hidden="true">←</span>
            Home
          </Link>
          <h1 className="font-headline text-headline-lg text-dark-on-surface">ICT/SMC Basics</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">Fundamentals of Inner Circle Trader and Smart Money Concepts market structure analysis.</p>
        </div>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">What is ICT/SMC?</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              <strong className="text-dark-on-surface">ICT (Inner Circle Trader)</strong> and <strong className="text-dark-on-surface">SMC (Smart Money Concepts)</strong> are rule-based market structure frameworks
              that aim to identify institutional order flow through price action. Rather than following lagging indicators,
              these concepts focus on where "smart money" (institutions, banks, hedge funds) is likely entering and exiting the market.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Core Concepts</h2>
            <dl className="space-y-gutter-md font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              <div>
                <dt className="font-headline text-title-sm text-dark-on-surface">Fair Value Gap (FVG)</dt>
                <dd className="mt-gutter-xs">A 3-candle pattern where the bodies of candle 1 and candle 3 do not overlap, leaving a "gap" in price. FVGs represent imbalance that price tends to revisit and fill.</dd>
              </div>
              <div>
                <dt className="font-headline text-title-sm text-dark-on-surface">Order Block (OB)</dt>
                <dd className="mt-gutter-xs">A candle (or group of candles) representing institutional order flow where price is likely to react. OBs are identified by strong displacement away from a level, followed by a return to that level.</dd>
              </div>
              <div>
                <dt className="font-headline text-title-sm text-dark-on-surface">Liquidity Sweeps</dt>
                <dd className="mt-gutter-xs">Price moves to clear equal highs/lows, session extremes, or prior swing points where stop-losses and pending orders cluster. A sweep often precedes a reversal or continuation.</dd>
              </div>
              <div>
                <dt className="font-headline text-title-sm text-dark-on-surface">Break of Structure (BOS)</dt>
                <dd className="mt-gutter-xs">A confirmed break above a prior swing high (bullish BOS) or below a prior swing low (bearish BOS) on the same timeframe. BOS confirms trend continuation.</dd>
              </div>
              <div>
                <dt className="font-headline text-title-sm text-dark-on-surface">Change of Character (CHoCH)</dt>
                <dd className="mt-gutter-xs">A break of structure in the opposite direction of the prevailing trend, signaling a potential trend reversal. CHoCH is the primary trigger for counter-trend setups.</dd>
              </div>
              <div>
                <dt className="font-headline text-title-sm text-dark-on-surface">Market Structure Map</dt>
                <dd className="mt-gutter-xs">The combination of swings, BOS, CHoCH, OBs, FVGs, and liquidity pools across timeframes (1D, 4H, 1H, 15m) that forms a complete picture of where price is likely to go next.</dd>
              </div>
            </dl>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">How Arcametra Uses These Concepts</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Arcametra's engine applies these concepts algorithmically:
            </p>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li>Multi-timeframe aggregation (15m, 1h, 4h, 1d) to determine higher-timeframe bias</li>
              <li>Algorithmic swing detection (confirmed highs/lows) on each timeframe</li>
              <li>BOS/CHoCH detection with validation (displacement)</li>
              <li>Order Block and Fair Value Gap identification with mitigation tracking</li>
              <li>Liquidity pool mapping (buy-side and sell-side) with status tracking (untouched, swept, taken)</li>
              <li>Entry model generation: entry zone (discount/premium), stop loss (beyond invalidation), targets (opposing liquidity)</li>
              <li>Risk/reward filtering (minimum 1.5 RR) and confidence scoring</li>
            </ul>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Important Limitations</h2>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li>Analysis is deterministic code applied to candlestick data — not a person forecasting markets</li>
              <li>Data comes from third-party market data providers and can be delayed, missing, or wrong</li>
              <li>No guarantees about accuracy, availability, or any trading outcome</li>
              <li>This is informational only — not financial advice</li>
            </ul>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Further Reading</h2>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li><Link to="/learn/how-arcametra-analyses" className="text-dark-primary hover:underline">How Arcametra Analyses Work</Link> — Deep dive into the engine pipeline</li>
              <li><Link to="/about" className="text-dark-primary hover:underline">About Arcametra</Link> — Platform overview and features</li>
              <li><Link to="/terms" className="text-dark-primary hover:underline">Terms of Service</Link> — Plans, quotas, and acceptable use</li>
            </ul>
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