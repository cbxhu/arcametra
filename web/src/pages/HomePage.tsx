import { Link, useNavigate } from 'react-router-dom';
import { Head } from '../components/Head';
import { Button, Card, Badge } from '../components/ui';
import { Footer } from '../components/Footer';

const MARKETS = [
  { symbol: 'XAUUSD', name: 'Gold', rr: 'BOS +2.8 RR', entry: '2,652.40', sl: '2,640.80', tp: '2,684.90', tagEn: 'EN 2,652', tagSl: 'SL 2,640', tagTp: 'TP 2,684' },
  { symbol: 'USOIL', name: 'Crude Oil', rr: 'CHoCH +3.1 RR', entry: '78.45', sl: '77.90', tp: '80.20', tagEn: 'EN 78.45', tagSl: 'SL 77.90', tagTp: 'TP 80.20' },
  { symbol: 'BTCUSD', name: 'Bitcoin', rr: 'BOS +2.5 RR', entry: '64,250', sl: '63,800', tp: '65,300', tagEn: 'EN 64,250', tagSl: 'SL 63,800', tagTp: 'TP 65,300' },
  { symbol: 'ETHUSD', name: 'Ethereum', rr: 'CHoCH +2.9 RR', entry: '3,180', sl: '3,150', tp: '3,270', tagEn: 'EN 3,180', tagSl: 'SL 3,150', tagTp: 'TP 3,270' },
  { symbol: 'EURUSD', name: 'EUR/USD', rr: 'BOS +3.0 RR', entry: '1.0842', sl: '1.0815', tp: '1.0920', tagEn: 'EN 1.0842', tagSl: 'SL 1.0815', tagTp: 'TP 1.0920' },
  { symbol: 'GBPUSD', name: 'GBP/USD', rr: 'CHoCH +2.7 RR', entry: '1.2985', sl: '1.2950', tp: '1.3090', tagEn: 'EN 1.2985', tagSl: 'SL 1.2950', tagTp: 'TP 1.3090' },
  { symbol: 'USDJPY', name: 'USD/JPY', rr: 'BOS +2.6 RR', entry: '151.42', sl: '151.05', tp: '152.50', tagEn: 'EN 151.42', tagSl: 'SL 151.05', tagTp: 'TP 152.50' },
] as const;

const STEPS = [
  { n: '1', title: 'Pick a market', text: 'Choose from 7 markets: XAUUSD, Crude Oil, BTCUSD, ETHUSD, EURUSD, USDJPY, GBPUSD.' },
  { n: '2', title: 'Run analysis', text: 'Click "Analyse [Symbol]" to generate an entry model with entry, stop, targets, and R:R.' },
  { n: '3', title: 'Review & deep dive', text: 'Check the trade idea, then click "Deep Analysis" for a full explanation.' },
] as const;

const FEATURES = [
  { label: 'Charts', text: 'TradingView charts for 7 markets with dark theme, zoom, crosshair.' },
  { label: 'Analysis engine', text: 'Rule-based ICT/SMC: FVG, OB, liquidity, BOS/CHoCH, entry/SL/TP with RR filtering.' },
  { label: 'News & calendar', text: 'Market news plus NFP/CPI/FOMC economic events.' },
] as const;

export function HomePage() {
  const navigate = useNavigate();
  const goToLogin = () => void navigate('/login');
  const goToPlans = () => void navigate('/plans');

  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg">
      {/* Hero */}
      <header className="sticky top-0 z-30 border-b border-dark-outline-variant bg-dark-surface/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
              </span>
            </span>
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </Link>
          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden md:flex">
            <a href="#markets" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Markets</a>
            <a href="#how-it-works" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">How it works</a>
            <a href="#plans" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Plans</a>
            <a href="#contact" className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Contact</a>
            <Link to="/login" className="neon-gradient-btn px-5 py-2 rounded-full text-dark-on-primary font-label text-label-lg">Get started</Link>
          </nav>
          <div className="md:hidden">
            <button className="p-2 text-dark-on-surface-variant hover:text-dark-primary transition-colors" aria-label="Menu">
              <span className="material-symbols-outlined text-title-md">menu</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col">
        <section id="hero" className="relative flex-1 flex items-center justify-center px-gutter-md md:px-page-margin py-section md:py-[96px]">
          <div className="absolute inset-0 -z-10 pointer-events-none">
            <div className="absolute top-0 left-1/4 w-96 h-96 bg-dark-primary/10 rounded-full blur-3xl" />
            <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-dark-accent/10 rounded-full blur-3xl" />
          </div>

          <div className="max-w-5xl mx-auto w-full text-center">
            <div className="flex items-center justify-center gap-gutter-sm mb-gutter-md">
              <span className="neon-border-wrap rounded-DEFAULT">
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
                </span>
              </span>
              <h1 className="font-display text-display-lg text-dark-on-surface tracking-[-1px]">Arcametra</h1>
            </div>
            <p className="font-label text-label-lg text-dark-primary mb-gutter-md uppercase tracking-wider">
              Rule-based ICT/SMC chart analysis
            </p>
            <p className="font-body text-body-lg text-dark-on-surface-variant max-w-2xl mx-auto mb-gutter-xl leading-relaxed">
              Rule-based ICT/SMC analysis for <strong className="text-dark-on-surface">XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY</strong> —
              TradingView charts, entry models with risk/reward, market news and economic calendar.
              Built for traders who want clean, repeatable structure, not noise.
            </p>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-gutter-md">
              <Button size="lg" className="w-full sm:w-auto" onClick={goToLogin}>
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">play_arrow</span>
                Get started
              </Button>
              <Button variant="secondary" size="lg" className="w-full sm:w-auto" onClick={goToLogin}>
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">bar_chart</span>
                Sign in
              </Button>
            </div>
            <p className="mt-gutter-lg font-mono text-label-sm text-dark-on-surface-variant tabular-nums">
              New accounts start on Free: 3 analyses/day, 10 AI chat/day
            </p>
          </div>
        </section>

        {/* Live Market Preview */}
        <section id="markets" className="px-gutter-md md:px-page-margin py-section">
          <div className="max-w-7xl mx-auto">
            <div className="flex items-center justify-between gap-gutter-md mb-gutter-lg">
              <div className="flex items-center gap-gutter-sm">
                <span className="neon-border-wrap rounded-DEFAULT">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">trending_up</span>
                  </span>
                </span>
                <h2 className="font-headline text-headline-lg text-dark-on-surface">Live market preview</h2>
              </div>
              <span className="font-mono text-label-sm text-dark-primary">LIVE</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-gutter-md">
              {MARKETS.map((market) => (
                <Card key={market.symbol} variant="elevated" className="neon-card-glow-sm overflow-hidden">
                  <div className="p-5">
                    <div className="flex items-center justify-between gap-gutter-md mb-gutter-md">
                      <div className="flex items-center gap-gutter-sm">
                        <span className="neon-border-wrap rounded-DEFAULT">
                          <span className="inline-flex items-center justify-center w-8 h-8 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                            <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
                          </span>
                        </span>
                        <div>
                          <h3 className="font-headline text-title-md text-dark-on-surface">{market.name}</h3>
                          <p className="font-mono text-label-sm text-dark-primary">{market.symbol}</p>
                        </div>
                      </div>
                      <Badge variant="status-active">Live</Badge>
                    </div>

                    <div className="space-y-gutter-xs mb-gutter-md">
                      <div className="grid grid-cols-2 gap-gutter-xs text-sm">
                        <span className="font-body text-body-sm text-dark-on-surface-variant">Entry</span>
                        <span className="font-mono text-mono-md text-dark-on-surface tabular-nums text-right">{market.entry}</span>
                        <span className="font-body text-body-sm text-dark-on-surface-variant">Stop</span>
                        <span className="font-mono text-mono-md text-dark-error tabular-nums text-right">{market.sl}</span>
                        <span className="font-body text-body-sm text-dark-on-surface-variant">Target</span>
                        <span className="font-mono text-mono-md text-dark-secondary tabular-nums text-right">{market.tp}</span>
                        <span className="font-body text-body-sm text-dark-on-surface-variant">R:R</span>
                        <span className="font-mono text-mono-md text-dark-secondary tabular-nums text-right">{market.rr}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-gutter-xs">
                      <span className="px-2 py-0.5 rounded-sm bg-dark-surface-container border border-dark-primary/40 text-dark-primary font-mono text-label-sm">{market.tagEn}</span>
                      <span className="px-2 py-0.5 rounded-sm bg-dark-surface-container border border-dark-error/40 text-dark-error font-mono text-label-sm">{market.tagSl}</span>
                      <span className="px-2 py-0.5 rounded-sm bg-dark-surface-container border border-dark-secondary/40 text-dark-secondary font-mono text-label-sm">{market.tagTp}</span>
                    </div>
                  </div>
                  <div className="px-5 pb-5">
                    <Button variant="secondary" fullWidth size="sm">
                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">analytics</span>
                      Analyse {market.symbol}
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* What you get */}
        <section className="px-gutter-md md:px-page-margin py-section bg-dark-surface-container-lowest/50">
          <div className="max-w-7xl mx-auto">
            <div className="flex items-center justify-between gap-gutter-md mb-gutter-lg">
              <div className="flex items-center gap-gutter-sm">
                <span className="neon-border-wrap rounded-DEFAULT">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">verified</span>
                  </span>
                </span>
                <h2 className="font-headline text-headline-lg text-dark-on-surface">What you get</h2>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
              {FEATURES.map((feature, i) => (
                <Card key={i} variant="elevated" className="neon-card-glow-sm">
                  <div className="p-6">
                    <div className="flex items-center gap-gutter-sm mb-gutter-sm">
                      <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">{i === 0 ? 'show_chart' : i === 1 ? 'psychology' : 'newspaper'}</span>
                      <h3 className="font-headline text-title-md text-dark-on-surface">{feature.label}</h3>
                    </div>
                    <p className="font-body text-body-md text-dark-on-surface-variant">{feature.text}</p>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="px-gutter-md md:px-page-margin py-section">
          <div className="max-w-7xl mx-auto">
            <div className="flex items-center justify-between gap-gutter-md mb-gutter-lg">
              <div className="flex items-center gap-gutter-sm">
                <span className="neon-border-wrap rounded-DEFAULT">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">steps</span>
                  </span>
                </span>
                <h2 className="font-headline text-headline-lg text-dark-on-surface">How it works</h2>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
              {STEPS.map((step) => (
                <Card key={step.n} variant="elevated" className="neon-card-glow-sm text-center">
                  <div className="p-6 flex flex-col items-center">
                    <div className="w-14 h-14 rounded-full bg-dark-primary/15 flex items-center justify-center mb-gutter-md">
                      <span className="font-display text-headline-lg text-dark-primary">{step.n}</span>
                    </div>
                    <h3 className="font-headline text-title-md text-dark-on-surface mb-gutter-sm">{step.title}</h3>
                    <p className="font-body text-body-md text-dark-on-surface-variant">{step.text}</p>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Plans */}
        <section id="plans" className="px-gutter-md md:px-page-margin py-section bg-dark-surface-container-lowest/50">
          <div className="max-w-7xl mx-auto">
            <div className="flex items-center justify-between gap-gutter-md mb-gutter-lg">
              <div className="flex items-center gap-gutter-sm">
                <span className="neon-border-wrap rounded-DEFAULT">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">workspace_premium</span>
                  </span>
                </span>
                <h2 className="font-headline text-headline-lg text-dark-on-surface">Plans</h2>
              </div>
              <p className="font-body text-body-sm text-dark-on-surface-variant">Payment integration (Razorpay) in progress</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
              {/* Free */}
              <Card variant="elevated" className="neon-card-glow-sm flex flex-col">
                <div className="p-6 flex flex-col flex-1">
                  <div className="flex items-center gap-gutter-sm mb-gutter-md">
                    <h3 className="font-headline text-headline-md text-dark-on-surface">Free</h3>
                    <Badge variant="plan-popular">Free</Badge>
                  </div>
                  <p className="font-body text-body-lg text-dark-primary font-semibold tabular-nums mb-gutter-xs">$0<span className="font-body text-body-sm text-dark-on-surface-variant font-normal">/month</span></p>
                  <p className="font-body text-body-sm text-dark-on-surface-variant mb-gutter-lg">Rule-based ICT/SMC analysis for 7 markets. No payment required.</p>
                  <ul className="space-y-gutter-xs mb-gutter-lg flex-1">
                    {[
                      'Live TradingView charts',
                      '7 markets (XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY)',
                      'News & economic calendar',
                      '3 analyses per day',
                      '10 AI chat messages per day',
                    ].map((feature) => (
                      <li key={feature} className="font-body text-body-sm text-dark-on-surface-variant flex items-center gap-gutter-sm">
                        <span className="material-symbols-outlined text-title-sm text-dark-secondary" aria-hidden="true">check</span>
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <Button variant="secondary" fullWidth size="sm" onClick={goToPlans}>
                    Choose Free
                  </Button>
                </div>
              </Card>

              {/* Pro */}
              <Card variant="elevated-accent" className="neon-card-glow flex flex-col relative">
                <div className="absolute -top-2 left-1/2 -translate-x-1/2">
                  <Badge variant="plan-popular">Popular</Badge>
                </div>
                <div className="p-6 flex flex-col flex-1 pt-10">
                  <div className="flex items-center gap-gutter-sm mb-gutter-md">
                    <h3 className="font-headline text-headline-md text-dark-on-surface">Pro</h3>
                  </div>
                  <p className="font-body text-body-lg text-dark-primary font-semibold tabular-nums mb-gutter-xs">$10<span className="font-body text-body-sm text-dark-on-surface-variant font-normal">/month</span></p>
                  <p className="font-body text-body-sm text-dark-on-surface-variant mb-gutter-lg">Higher monthly analysis quota for active traders.</p>
                  <ul className="space-y-gutter-xs mb-gutter-lg flex-1">
                    {[
                      'Everything in Free',
                      '350 analyses per month',
                      '20 AI chat messages per day',
                      'Telegram support bot',
                    ].map((feature) => (
                      <li key={feature} className="font-body text-body-sm text-dark-on-surface-variant flex items-center gap-gutter-sm">
                        <span className="material-symbols-outlined text-title-sm text-dark-secondary" aria-hidden="true">check</span>
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <Button fullWidth size="sm" onClick={goToPlans}>
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">arrow_upward</span>
                    Upgrade to Pro
                  </Button>
                </div>
              </Card>

              {/* Max */}
              <Card variant="elevated" className="neon-card-glow-sm flex flex-col">
                <div className="p-6 flex flex-col flex-1">
                  <div className="flex items-center gap-gutter-sm mb-gutter-md">
                    <h3 className="font-headline text-headline-md text-dark-on-surface">Max</h3>
                  </div>
                  <p className="font-body text-body-lg text-dark-primary font-semibold tabular-nums mb-gutter-xs">$50<span className="font-body text-body-sm text-dark-on-surface-variant font-normal">/month</span></p>
                  <p className="font-body text-body-sm text-dark-on-surface-variant mb-gutter-lg">Unlimited analyses plus premium support.</p>
                  <ul className="space-y-gutter-xs mb-gutter-lg flex-1">
                    {[
                      'Everything in Pro',
                      'Unlimited analyses',
                      '40 AI chat messages per day',
                      'Premium Telegram channel',
                    ].map((feature) => (
                      <li key={feature} className="font-body text-body-sm text-dark-on-surface-variant flex items-center gap-gutter-sm">
                        <span className="material-symbols-outlined text-title-sm text-dark-secondary" aria-hidden="true">check</span>
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <Button variant="secondary-accent" fullWidth size="sm" onClick={goToPlans}>
                    <span className="material-symbols-outlined text-title-md" aria-hidden="true">diamond</span>
                    Upgrade to Max
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        </section>

        {/* Honest limits */}
        <section className="px-gutter-md md:px-page-margin py-section">
          <div className="max-w-3xl mx-auto">
            <Card variant="elevated-accent" className="neon-card-glow text-center">
              <div className="p-8">
                <div className="flex items-center justify-center gap-gutter-sm mb-gutter-md">
                  <span className="material-symbols-outlined text-title-md text-dark-accent" aria-hidden="true">gavel</span>
                  <h2 className="font-headline text-headline-md text-dark-on-surface">Honest limits</h2>
                </div>
                <ul className="font-body text-body-md text-dark-on-surface-variant space-y-gutter-sm text-left max-w-md mx-auto list-disc list-inside">
                  <li>Analysis is rule-based code and informational only — it is not financial advice, a buy/sell signal, or a promise of profit.</li>
                  <li>Trading involves substantial risk of loss. Past results do not predict future results; you decide at your own risk.</li>
                  <li>Data can be delayed or wrong. Always verify before acting.</li>
                  <li>No ads, no selling of data. See <Link to="/privacy" className="text-dark-primary hover:underline">Privacy Policy</Link> and <Link to="/terms" className="text-dark-primary hover:underline">Terms of Service</Link>.</li>
                </ul>
              </div>
            </Card>
          </div>
        </section>

        {/* Final CTA */}
        <section className="px-gutter-md md:px-page-margin py-section">
          <div className="max-w-2xl mx-auto text-center">
            <h2 className="font-headline text-headline-lg text-dark-on-surface mb-gutter-md">Ready to look at the charts?</h2>
            <p className="font-body text-body-md text-dark-on-surface-variant mb-gutter-xl">
              Sign in — your session restores automatically and you start on Free with 3 analyses per day.
            </p>
            <Button size="lg" className="w-full sm:w-auto mx-auto" onClick={goToLogin}>
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">bar_chart</span>
              Open the app
            </Button>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}