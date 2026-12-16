import { Link } from 'react-router-dom';
import { CheckCircle, ArrowLeft } from 'lucide-react';
import { Button, Card } from '../components/ui';

export function AboutPage() {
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

      <main className="flex-1 max-w-4xl w-full mx-auto px-gutter-md md:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
        <div className="flex flex-col gap-gutter-sm">
          <h1 className="font-headline text-headline-lg text-dark-on-surface">About Arcametra</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">Technical market-structure analysis for traders.</p>
        </div>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">What is Arcametra?</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              Arcametra is a trading analysis platform that combines candlestick charts with ICT/SMC
              (Inner Circle Trader / Smart Money Concepts) market-structure detection. It identifies
              order blocks, fair value gaps, liquidity sweeps, BOS/CHoCH structure breaks, and
              risk/reward setups — all rendered on a TradingView-style dark canvas.
            </p>
          </div>
        </Card>

        <Card variant="elevated" className="neon-card-glow-sm">
          <div className="p-6 flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-title-md text-dark-on-surface">Features</h2>
            <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-xs list-disc list-inside">
              <li>TradingView charts for XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY</li>
              <li>Rule-based ICT/SMC analysis: FVG, OB, liquidity, BOS/CHoCH, entry/SL/TP with RR filtering</li>
              <li>Brief explanation and Deep Analysis for each trade idea</li>
              <li>Economic calendar and market news feed</li>
              <li>Market data from biquote.io (free, no API key)</li>
            </ul>
          </div>
        </Card>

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