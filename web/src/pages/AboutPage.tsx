import { Link } from 'react-router-dom';
import { Info, CheckCircle, ArrowLeft } from 'lucide-react';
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

export function AboutPage() {
  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute inset-0 -z-10 radial-gradient [background-image:radial-gradient(circle_at_50%_0%_rgba(56,189,248,0.04)_0%_,transparent_50%)] pointer-events-none" />

      <Card variant="glass">
        <CardHeader className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
            <Info className="w-5 h-5 text-slate-900" />
          </div>
          <div>
            <CardTitle className="text-xl text-gradient">About Arcametra</CardTitle>
            <CardDescription>Technical market-structure analysis for traders.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* What is Arcametra card */}
          <Card variant="elevated" className="p-5">
            <CardHeader className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <CardTitle className="text-sm">What is Arcametra?</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-muted text-sm leading-relaxed">
                Arcametra is a trading analysis platform that combines candlestick charts with ICT/SMC
                (Inner Circle Trader / Smart Money Concepts) market-structure detection. It identifies
                order blocks, fair value gaps, liquidity sweeps, BOS/CHoCH structure breaks, and
                risk/reward setups — all rendered on a TradingView-style dark canvas.
              </p>
            </CardContent>
          </Card>

          <Separator variant="gradient" />

          {/* Features card */}
          <Card variant="elevated" className="p-5">
            <CardHeader className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-emerald-400" />
              <CardTitle className="text-sm">Features</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-2">
              <ul className="text-sm text-muted space-y-1 list-disc list-inside">
                <li>TradingView charts for XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY</li>
                <li>Rule-based ICT/SMC analysis: FVG, OB, liquidity, BOS/CHoCH, entry/SL/TP with RR filtering</li>
                <li>Brief explanation and Deep Analysis for each trade idea</li>
                <li>Economic calendar and market news feed</li>
                <li>Market data from biquote.io (free, no API key)</li>
              </ul>
            </CardContent>
          </Card>

          <Separator variant="gradient" />

          {/* Disclaimer card */}
          <Card variant="elevated" className="p-5">
            <CardHeader className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-muted" />
              <CardTitle className="text-sm">Disclaimer</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-muted text-sm leading-relaxed">
                Arcametra provides technical market-structure tools and news summaries for informational purposes only. Nothing on this platform constitutes financial advice, investment recommendations, or an offer to buy or sell any financial instrument. Trading involves substantial risk of loss. Always do your own research and consult a qualified financial advisor before making trading decisions. AI-generated explanations may contain errors and should not be relied upon for trading decisions.
              </p>
            </CardContent>
          </Card>
        </CardContent>
        <CardFooter className="pt-6 border-t border-border/50">
          <div className="flex justify-center">
            <Link to="/login" className="text-accent hover:underline text-sm flex items-center gap-1">
              <ArrowLeft className="w-4 h-4" /> Back to Login
            </Link>
          </div>
        </CardFooter>
      </Card>
    </section>
  );
}
