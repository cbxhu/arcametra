import { Link } from 'react-router-dom';
import { Head } from '../components/Head';
import { Card } from '../components/ui';

const articleJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: 'How Arcametra Analyses Work',
  description: 'Deep dive into the Arcametra ICT/SMC engine pipeline: data ingestion, multi-timeframe aggregation, structure detection, liquidity mapping, and entry model generation.',
  url: 'https://arcametra.vercel.app/learn/how-arcametra-analyses',
  author: { '@type': 'Organization', name: 'Arcametra' },
  publisher: { '@type': 'Organization', name: 'Arcametra', logo: { '@type': 'ImageObject', url: 'https://arcametra.vercel.app/favicon.ico' } },
  datePublished: '2026-12-16',
  dateModified: '2026-12-16',
  mainEntityOfPage: { '@type': 'WebPage', '@id': 'https://arcametra.vercel.app/learn/how-arcametra-analyses' },
};

export function LearnHowArcametraAnalysesPage() {
  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg-legal">
      <Head
        title="How Arcametra Analyses Work"
        description="Deep dive into the Arcametra ICT/SMC engine pipeline: data ingestion, multi-timeframe aggregation, structure detection, liquidity mapping, and entry model generation."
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
          <Link to="/" className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-dark-primary hover:underline transition-colors duration-state-change ease-state-change">
            <span aria-hidden="true">←</span>
            Home
          </Link>
          <h1 className="font-headline text-headline-lg text-dark-on-surface">How Arcametra Analyses Work</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">A deep dive into the rule-based ICT/SMC engine pipeline — from raw candles to entry models.</p>
        </div>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Overview</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Arcametra's analysis engine is a deterministic TypeScript pipeline that transforms raw candlestick data
              into trade-ready entry models. There is no AI "prediction" — every output is derived from hard-coded rules
              applied to the same data any trader can see. The pipeline runs on the server (Node.js) and results are
              cached per market until the next 15m candle closes.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">1. Data Ingestion</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Market data comes from <strong className="text-dark-on-surface">third-party market data providers</strong> —
              free, no-API-key feeds sourced from MetaTrader 5. They provide OHLCV candles for all 7 markets (XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY)
              across timeframes 1m, 15m, 1h, 4h, 1d. The server fetches candles via REST and streams real-time updates via SignalR.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">2. Multi-Timeframe Aggregation</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              The engine builds higher timeframes from 15m candles:
            </p>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li><strong>1h:</strong> 4 × 15m candles</li>
              <li><strong>4h:</strong> 16 × 15m candles</li>
              <li><strong>1d:</strong> 96 × 15m candles</li>
            </ul>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Higher timeframe bias filters setups: only longs when 1D/4H/1H bias is bullish, only shorts when bearish.
              If HTF bias is neutral/range, both directions are allowed but confidence is reduced.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">3. Market Structure Detection</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              On each timeframe, the engine detects:
            </p>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li><strong>Swings:</strong> Algorithmically confirmed highs/lows (fractal-based with confirmation candles)</li>
              <li><strong>BOS (Break of Structure):</strong> Close above prior swing high (bullish) or below prior swing low (bearish)</li>
              <li><strong>CHoCH (Change of Character):</strong> BOS in the opposite direction of the prevailing trend</li>
              <li><strong>Structure hierarchy:</strong> 1D &gt; 4H &gt; 1H &gt; 15m — higher TF structure takes precedence</li>
            </ul>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">4. Liquidity Mapping</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Liquidity pools are identified on 1D, 4H, and 1H using:
            </p>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li><strong>Buy-side liquidity:</strong> Equal highs, session high, prior swing highs</li>
              <li><strong>Sell-side liquidity:</strong> Equal lows, session low, prior swing lows</li>
            </ul>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Each pool tracks status: <strong>untouched</strong>, <strong>swept</strong>, or <strong>taken</strong>.
              The engine requires a liquidity sweep before a CHoCH for a valid setup, ensuring entries align with institutional order flow.
              After a sweep, the opposing liquidity pool becomes the primary target.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">5. Order Blocks & Fair Value Gaps</h2>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li><strong>Order Blocks:</strong> Institutional candles with strong displacement away from a level. Validated by price rejection on return.</li>
              <li><strong>Fair Value Gaps:</strong> 3-candle patterns with non-overlapping bodies. Validated by subsequent price action (fill or rejection).</li>
              <li>Both are marked as zones on the chart and used as potential entry areas (discount for longs, premium for shorts).</li>
              <li>Stop loss is placed beyond the invalidation structure (wick of the OB/FVG or the structure point that would invalidate the setup).</li>
            </ul>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">6. Entry Model Generation</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              When all conditions align (HTF bias, liquidity sweep, CHoCH/BOS, valid entry zone), the engine outputs:
            </p>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li><strong>Direction:</strong> Long or Short</li>
              <li><strong>Entry zone:</strong> Mid-point of OB/FVG to edge (discount/premium)</li>
              <li><strong>Stop loss:</strong> Beyond invalidation structure + news wick buffer if applicable</li>
              <li><strong>Targets:</strong> Nearest untouched opposing liquidity pool (TP1), next pool (TP2)</li>
              <li><strong>Risk:Reward:</strong> Calculated from entry to stop vs entry to TP1 (minimum 1.5)</li>
              <li><strong>Confidence:</strong> 0–100 confluence score (HTF alignment + structure quality + liquidity clarity + zone freshness)</li>
              <li><strong>News state:</strong> Setups paused during high-impact events; post-news requires sweep + CHoCH after release candle</li>
            </ul>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">7. Caching & Freshness</h2>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li>Trade ideas are cached in server memory per market</li>
              <li>Recomputed only when a new 15m candle closes (triggered by existing cron/tick)</li>
              <li>Opening the page never triggers market data requests</li>
              <li>If engine data is older than 45 minutes, status shows "Stale" with a notice</li>
              <li>No per-user compute — one trade idea per market for all users</li>
            </ul>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Important Limitations</h2>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li>Analysis is deterministic code — not a person forecasting markets</li>
              <li>Data from third-party market data providers can be delayed, missing, or wrong</li>
              <li>No guarantees about accuracy, availability, or any trading outcome</li>
              <li>This is informational only — not financial advice</li>
            </ul>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-md">
            <h2 className="font-headline text-title-md text-dark-on-surface">Further Reading</h2>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li><Link to="/learn/ict-smc-basics" className="text-dark-primary hover:underline">ICT/SMC Basics</Link> — Core concepts and terminology</li>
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