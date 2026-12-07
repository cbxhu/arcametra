import { Link } from 'react-router-dom';

export function AboutPage() {
  return (
    <section className="page-about card stack">
      <div className="row-between">
        <div>
          <h1>About Arcametra</h1>
          <p className="muted-sm">
            Technical market-structure analysis for traders.
          </p>
        </div>
        <Link to="/analysis" className="btn btn-secondary">
          ← Back to Analysis
        </Link>
      </div>

      <div className="status-box">
        <h2 className="section-title">What is Arcametra?</h2>
        <p className="muted-sm">
          Arcametra is a trading analysis platform that combines candlestick charts with ICT/SMC
          (Inner Circle Trader / Smart Money Concepts) market-structure detection. It identifies
          order blocks, fair value gaps, liquidity sweeps, BOS/CHoCH structure breaks, and
          risk/reward setups — all rendered on a TradingView-style dark canvas.
        </p>
      </div>

      <div className="status-box">
        <h2 className="section-title">Features</h2>
        <ul className="plan-features">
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
      </div>

      <div className="status-box">
        <h2 className="section-title">Disclaimer</h2>
        <p className="muted-sm" style={{ fontSize: '0.85rem' }}>
          Arcametra provides technical market-structure tools and news summaries for informational
          purposes only. Nothing on this platform constitutes financial advice, investment
          recommendations, or an offer to buy or sell any financial instrument. Trading involves
          substantial risk of loss. Always do your own research and consult a qualified financial
          advisor before making trading decisions. AI-generated explanations may contain errors and
          should not be relied upon for trading decisions.
        </p>
      </div>
    </section>
  );
}
