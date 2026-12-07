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
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24">
      <Card>
        <CardHeader className="flex items-center gap-3">
          <Info className="w-6 h-6 text-accent" />
          <div>
            <CardTitle className="text-xl">About Arcametra</CardTitle>
            <CardDescription>
              Technical market-structure analysis for traders.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <Card className="p-4">
            <CardHeader className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-success" />
              <CardTitle className="text-sm">What is Arcametra?</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-muted text-sm">
                Arcametra is a trading analysis platform that combines candlestick charts with ICT/SMC
                (Inner Circle Trader / Smart Money Concepts) market-structure detection. It identifies
                order blocks, fair value gaps, liquidity sweeps, BOS/CHoCH structure breaks, and
                risk/reward setups — all rendered on a TradingView-style dark canvas.
              </p>
            </CardContent>
          </Card>

          <Separator />

          <Card className="p-4">
            <CardHeader className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-success" />
              <CardTitle className="text-sm">Features</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 space-y-2">
              <ul className="text-sm text-muted space-y-1 list-disc list-inside">
                <li>Live candlestick charts for XAUUSD, BTCUSDT, ETHUSDT</li>
                <li>15m / 1h / 4h / 1d timeframes</li>
                <li>ICT/SMC overlays: FVG, OB, liquidity, BOS/CHoCH, equilibrium</li>
                <li>Entry / stop / target setup detection with RR filtering</li>
                <li>PNG export with watermark and disclaimer</li>
                <li>Economic calendar and market news feed</li>
                <li>AI chat (WebLLM, on-device, no API key)</li>
                <li>Non-custodial USDT crypto invoices for plan upgrades</li>
                <li>Screenshot upload → ICT/SMC analysis (Gemini Vision)</li>
              </ul>
            </CardContent>
          </Card>

          <Separator />

          <Card className="p-4">
            <CardHeader className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-muted" />
              <CardTitle className="text-sm">Disclaimer</CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-muted text-sm text-xs">
                Arcametra provides technical market-structure tools and news summaries for informational
                purposes only. Nothing on this platform constitutes financial advice, investment
                recommendations, or an offer to buy or sell any financial instrument. Trading involves
                substantial risk of loss. Always do your own research and consult a qualified financial
                advisor before making trading decisions. AI-generated explanations may contain errors and
                should not be relied upon for trading decisions.
              </p>
            </CardContent>
          </Card>
        </CardContent>
        <CardFooter className="pt-6 border-t border-border">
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
