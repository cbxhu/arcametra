import { Link } from 'react-router-dom';
import { Head } from '../components/Head';
import { Card } from '../components/ui';

const articleJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: 'How Arcametra Works',
  description: 'A user-focused overview of Arcametra market analysis, chart timeframes, AI explanations, and trading risk.',
  url: 'https://arcametra.vercel.app/learn/how-arcametra-analyses',
  author: { '@type': 'Organization', name: 'Arcametra' },
  publisher: { '@type': 'Organization', name: 'Arcametra', logo: { '@type': 'ImageObject', url: 'https://arcametra.vercel.app/favicon.ico' } },
  datePublished: '2026-12-16',
  dateModified: '2026-12-18',
  mainEntityOfPage: { '@type': 'WebPage', '@id': 'https://arcametra.vercel.app/learn/how-arcametra-analyses' },
};

export function LearnHowArcametraAnalysesPage() {
  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-legal">
      <Head
        title="How Arcametra Works"
        description="A user-focused overview of Arcametra market analysis, chart timeframes, AI explanations, and trading risk."
        path="/learn/how-arcametra-analyses"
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
          <Link to="/" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline">
            <span aria-hidden="true">←</span>
            Home
          </Link>
          <h1 className="font-headline text-headline-lg text-dark-on-surface">How Arcametra Works</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">
            A practical overview of the information Arcametra provides to help traders review market conditions.
          </p>
        </div>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Market analysis</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Arcametra presents technical market analysis using candlestick data and ICT/SMC concepts. Results can include
              market direction, structure, liquidity areas, potential entry zones, invalidation levels, and targets.
              A setup is not guaranteed to appear; when the available evidence does not qualify, the platform can report
              that no trade is available.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Choose your chart timeframe</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              The selected chart timeframe determines the timeframe of the setup being reviewed. Higher-timeframe
              information may provide additional context, but it should not be mistaken for an entry signal on the
              selected timeframe.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Deep Analysis</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Deep Analysis explains the evidence shown in a completed analysis, including why a setup qualified or
              why no setup was selected. It is an explanation of the available market data, not a prediction engine
              or a substitute for independent review.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Market data and limitations</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Market sessions can close, feeds can be delayed, and data providers can temporarily return incomplete
              information. Arcametra may use the latest completed candles when a market is closed. Always check the
              displayed data status before relying on an analysis.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Risk reminder</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Arcametra is an informational tool, not financial advice. Trading involves substantial risk, and no
              analysis, signal, confidence score, or target guarantees an outcome. Review every setup independently
              and manage risk according to your own plan.
            </p>
          </div>
        </Card>

        <div className="flex flex-wrap gap-gutter-sm">
          <Link to="/analysis" className="inline-flex items-center justify-center rounded-full bg-dark-primary px-5 py-3 font-label text-label-md text-dark-on-primary">
            Open Market Analysis
          </Link>
          <Link to="/learn/ict-smc-basics" className="inline-flex items-center justify-center rounded-full border border-dark-outline-variant px-5 py-3 font-label text-label-md text-dark-on-surface">
            Learn ICT/SMC basics
          </Link>
        </div>
      </main>
    </div>
  );
}
