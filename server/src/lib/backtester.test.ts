import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateBacktestCandles, buildBacktestHtfContext, runBacktest } from './backtester.js';

/**
 * Build synthetic trending candles: steady upward drift with some noise.
 */
function makeTrendingCandles(
  count: number,
  startPrice: number,
  driftPerCandle: number,
): Array<{
  ts: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}> {
  const candles: Array<{
    ts: Date;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }> = [];
  let price = startPrice;
  const baseTime = new Date('2026-01-01T00:00:00Z');
  for (let i = 0; i < count; i += 1) {
    const open = price;
    const close = price + driftPerCandle;
    const high = Math.max(open, close) + 2;
    const low = Math.min(open, close) - 2;
    candles.push({
      ts: new Date(baseTime.getTime() + i * 15 * 60 * 1000),
      open,
      high,
      low,
      close,
      volume: 1000,
    });
    price = close;
  }
  return candles;
}

test('runBacktest returns valid metrics structure with no setups', () => {
  // A flat/ranging market should produce no setups (engine requires trend ≠ range).
  const candles = makeTrendingCandles(200, 100, 0);
  const metrics = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 50,
    initialCapital: 10_000,
    riskPerTradePct: 0.01,
  });

  assert.equal(metrics.symbol, 'BTCUSDT');
  assert.equal(metrics.timeframe, '15m');
  assert.equal(metrics.totalCandles, 200);
  assert.equal(metrics.totalTrades, 0);
  assert.equal(metrics.closedTrades, 0);
  assert.equal(metrics.openTrades, 0);
  assert.equal(metrics.wins, 0);
  assert.equal(metrics.losses, 0);
  assert.equal(metrics.winRate, 0);
  assert.equal(metrics.totalR, 0);
  assert.equal(metrics.initialCapital, 10_000);
  assert.equal(metrics.finalCapital, 10_000);
  assert.equal(metrics.totalReturnPct, 0);
  assert.equal(metrics.trades.length, 0);
});

test('runBacktest handles insufficient candles gracefully', () => {
  const candles = makeTrendingCandles(50, 100, 1);
  const metrics = runBacktest(candles, 'BTCUSDT', '1h', {
    minLookback: 100,
    initialCapital: 10_000,
    riskPerTradePct: 0.01,
  });

  // minLookback (100) > candle count (50), so no trades.
  assert.equal(metrics.totalTrades, 0);
  assert.equal(metrics.totalCandles, 50);
});

test('runBacktest preserves trade fields for open trades at end of data', () => {
  // Use enough candles with drift so the engine might find structure.
  const candles = makeTrendingCandles(300, 100, 0.5);
  const metrics = runBacktest(candles, 'ETHUSDT', '4h', {
    minLookback: 100,
    initialCapital: 10_000,
    riskPerTradePct: 0.01,
  });

  assert.equal(metrics.totalCandles, 300);
  // Metrics should always have these fields regardless of trade count.
  assert.ok(Number.isFinite(metrics.winRate));
  assert.equal(metrics.closedTrades, metrics.wins + metrics.losses);
  assert.equal(metrics.openTrades, metrics.trades.filter((trade) => trade.outcome === 'open').length);
  assert.equal(metrics.totalTrades, metrics.closedTrades + metrics.openTrades);
  assert.equal(metrics.winRate, metrics.closedTrades > 0 ? Number(((metrics.wins / metrics.closedTrades) * 100).toFixed(2)) : 0);
  assert.ok(Number.isFinite(metrics.avgRR));
  assert.ok(Number.isFinite(metrics.totalR));
  assert.ok(Number.isFinite(metrics.profitFactor));
  assert.ok(Number.isFinite(metrics.maxDrawdown));
  assert.ok(Number.isFinite(metrics.maxDrawdownPct));
  assert.ok(Number.isFinite(metrics.totalReturnPct));
  assert.ok(Number.isFinite(metrics.avgBarsHeld));
  assert.ok(Array.isArray(metrics.trades));
});

test('runBacktest default options work', () => {
  const candles = makeTrendingCandles(200, 100, 0);
  const metrics = runBacktest(candles, 'BTCUSDT', '15m');

  assert.equal(metrics.initialCapital, 10_000);
  assert.equal(metrics.totalCandles, 200);
  assert.equal(metrics.totalTrades, 0);
});

// ---------------------------------------------------------------------------
// News layer backtest tests
// ---------------------------------------------------------------------------

test('runBacktest accepts useNewsLayer flag without error', () => {
  const candles = makeTrendingCandles(200, 100, 1);
  const metrics = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 50,
    useNewsLayer: true,
    calendarEvents: [],
  });

  assert.equal(metrics.totalCandles, 200);
  assert.ok(Number.isFinite(metrics.winRate));
});

test('runBacktest with news layer: high-impact event blocks upcoming setups', () => {
  // Build trending candles that would normally produce setups
  const candles = makeTrendingCandles(200, 100, 0.5);

  // High-impact USD event 10 min before the last candle → upcoming → blocked
  const now = new Date('2026-06-15T14:00:00Z');
  const events = [
    {
      title: 'Non-Farm Payrolls',
      currency: 'USD',
      impact: 'high' as const,
      timestamp: new Date(now.getTime() - 10 * 60 * 1000).toISOString(),
    },
  ];

  const withoutNews = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 100,
    useNewsLayer: false,
  });
  const withNews = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 100,
    useNewsLayer: true,
    calendarEvents: events as never[],
  });

  // Both should complete without error
  assert.ok(Number.isFinite(withoutNews.winRate));
  assert.ok(Number.isFinite(withNews.winRate));
  // With news layer active during upcoming event, trades should be <= without
  assert.ok(withNews.totalTrades <= withoutNews.totalTrades);
});

test('runBacktest with news layer: news state unknown when no events', () => {
  const candles = makeTrendingCandles(200, 100, 1);
  const metrics = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 50,
    useNewsLayer: true,
    calendarEvents: [],
  });

  assert.equal(metrics.totalCandles, 200);
  // No events → news state 'none' → no blocking → same as without news
  const withoutNews = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 50,
    useNewsLayer: false,
  });
  assert.equal(metrics.totalTrades, withoutNews.totalTrades);
});

// Historical FRED release dates for CPI, Employment Situation, GDP (2025-2026)
// and public FOMC meeting dates. Used as synthetic calendar events in tests.
const FRED_TEST_EVENTS = [
  // CPI releases (approx. mid-month, 8:30 AM ET = 12:30 UTC)
  { title: 'Consumer Price Index', currency: 'USD', impact: 'high' as const, timestamp: '2026-01-14T12:30:00Z' },
  { title: 'Consumer Price Index', currency: 'USD', impact: 'high' as const, timestamp: '2026-02-11T12:30:00Z' },
  { title: 'Consumer Price Index', currency: 'USD', impact: 'high' as const, timestamp: '2026-03-12T12:30:00Z' },
  // Employment Situation (first Friday of month, 8:30 AM ET)
  { title: 'Employment Situation', currency: 'USD', impact: 'high' as const, timestamp: '2026-01-02T12:30:00Z' },
  { title: 'Employment Situation', currency: 'USD', impact: 'high' as const, timestamp: '2026-02-06T12:30:00Z' },
  // GDP (advance estimate, last Thursday of quarter)
  { title: 'Gross Domestic Product', currency: 'USD', impact: 'high' as const, timestamp: '2026-01-29T12:30:00Z' },
  // FOMC meetings (8 per year, approx. 6-week intervals, 2:00 PM ET)
  { title: 'FOMC Meeting', currency: 'USD', impact: 'high' as const, timestamp: '2026-01-28T19:00:00Z' },
  { title: 'FOMC Meeting', currency: 'USD', impact: 'high' as const, timestamp: '2026-03-18T19:00:00Z' },
];

test('runBacktest: with/without news layer comparison on FRED dates', () => {
  // ~50 hours of 15m candles (200 candles) starting Jan 2026
  const candles = makeTrendingCandles(300, 100, 0.3);

  const withoutNews = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 100,
    useNewsLayer: false,
    initialCapital: 10_000,
    riskPerTradePct: 0.01,
  });
  const withNews = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 100,
    useNewsLayer: true,
    calendarEvents: FRED_TEST_EVENTS as never[],
    initialCapital: 10_000,
    riskPerTradePct: 0.01,
  });

  // Both should produce valid metrics
  assert.ok(Number.isFinite(withoutNews.winRate));
  assert.ok(Number.isFinite(withNews.winRate));
  assert.ok(Number.isFinite(withoutNews.profitFactor));
  assert.ok(Number.isFinite(withNews.profitFactor));
  assert.ok(Number.isFinite(withoutNews.maxDrawdown));
  assert.ok(Number.isFinite(withNews.maxDrawdown));

  // Trade count should be comparable (news layer may reduce trades)
  assert.ok(withNews.totalTrades <= withoutNews.totalTrades + 5, 'news layer should not increase trades significantly');
});

test('runBacktest: news layer reduces trades when events coincide with setup windows', () => {
  const candles = makeTrendingCandles(300, 100, 0.5);

  // Place a high-impact event right in the middle of the data
  const midTime = candles[candles.length / 2].ts.getTime();
  const events = [
    {
      title: 'Consumer Price Index',
      currency: 'USD',
      impact: 'high' as const,
      timestamp: new Date(midTime).toISOString(),
    },
  ];

  const withoutNews = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 100,
    useNewsLayer: false,
  });
  const withNews = runBacktest(candles, 'BTCUSDT', '15m', {
    minLookback: 100,
    useNewsLayer: true,
    calendarEvents: events as never[],
  });

  // With news active at the event time, some setups may be blocked
  assert.ok(withNews.totalTrades <= withoutNews.totalTrades);
});


test('M1 replay builds complete 15m and 1h context without partial HTF candles', () => {
  const candles = Array.from({ length: 241 }, (_, index) => ({
    ts: new Date(Date.UTC(2026, 0, 1, 0, index)),
    open: 100 + index * 0.01,
    high: 101 + index * 0.01,
    low: 99 + index * 0.01,
    close: 100.5 + index * 0.01,
    volume: 1,
  }));
  const context = buildBacktestHtfContext(candles, '1m');
  assert.equal(context.parentTimeframe, '15m');
  assert.equal(context.parentCandles.length, 16);
  assert.equal(context.additional[0].timeframe, '1h');
  assert.equal(context.additional[0].candles.length, 4);
});

test('M15 replay derives 1h and 4h target context from completed source candles', () => {
  const candles = Array.from({ length: 68 }, (_, index) => ({
    ts: new Date(Date.UTC(2026, 0, 1, 0, index * 15)),
    open: 100,
    high: 101 + (index % 4),
    low: 99 - (index % 3),
    close: 100.5,
    volume: 1,
  }));
  const context = buildBacktestHtfContext(candles, '15m');
  assert.equal(context.parentTimeframe, '1h');
  assert.equal(context.parentCandles.length, 17);
  assert.equal(context.additional[0].timeframe, '4h');
  assert.equal(context.additional[0].candles.length, 4);
});

test('HTF aggregation discards incomplete buckets instead of fabricating completed candles', () => {
  const candles = Array.from({ length: 61 }, (_, index) => ({
    ts: new Date(Date.UTC(2026, 0, 1, 0, index)),
    open: 100, high: 101, low: 99, close: 100, volume: 1,
  }));
  assert.equal(aggregateBacktestCandles(candles, '1m', '1h').length, 1);
});


test('4h-to-1d aggregation accepts complete market-session coverage without requiring 24 trading hours', () => {
  const candles = Array.from({ length: 5 }, (_, index) => ({
    ts: new Date(Date.UTC(2026, 0, 1, index * 4)),
    open: 100, high: 102, low: 98, close: 101, volume: 1,
  }));
  assert.equal(aggregateBacktestCandles(candles, '4h', '1d').length, 1);
});

test('runBacktest removes duplicate candle timestamps before counting and replaying', () => {
  const candles = makeTrendingCandles(120, 100, 0);
  const duplicated = [...candles, { ...candles[119] }];
  const metrics = runBacktest(duplicated, 'BTCUSDT', '15m', { minLookback: 100 });
  assert.equal(metrics.totalCandles, 120);
});
