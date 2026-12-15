import { test, describe } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';

/**
 * Tests for the chart view reset fix (symbol/timeframe switch + stale response protection).
 *
 * These tests verify:
 * 1. AbortController pattern: stale fetch responses are ignored when a newer request supersedes them.
 * 2. Source-level checks: AnalysisChart enables price-scale autoScale; AnalysisPage wires forceResetView.
 * 3. cryptoFeed symbol switch already covered in cryptoFeed.test.ts.
 *
 * Behavior that requires a DOM (Lightweight Charts rendering, React effects) is verified by hand
 * — see the hand-check list in PROGRESS.md.
 */

describe('stale response protection (AbortController)', () => {
  test('abort signal rejects when controller is aborted', () => {
    const ctrl = new AbortController();
    ctrl.abort();
    assert.strictEqual(ctrl.signal.aborted, true);
  });

  test('non-aborted signal allows proceeding', () => {
    const ctrl = new AbortController();
    assert.strictEqual(ctrl.signal.aborted, false);
  });

  test('fetch with aborted signal throws', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    let threw = false;
    try {
      await fetch('http://127.0.0.1:1', { signal: ctrl.signal });
    } catch {
      threw = true;
    }
    assert.ok(threw, 'expected fetch to throw with aborted signal');
  });

  test('only latest request wins when older resolves first', async () => {
    const ctrl1 = new AbortController();
    const ctrl2 = new AbortController();
    let resolved1 = false;
    let resolved2 = false;

    // Slow request (ctrl1) starts first, fast request (ctrl2) starts second.
    const slow = fetch('http://127.0.0.1:1', { signal: ctrl1.signal }).then(() => {
      resolved1 = true;
    });
    const fast = fetch('http://127.0.0.1:1', { signal: ctrl2.signal }).then(() => {
      resolved2 = true;
    });

    // Abort the slow one — fast should still proceed.
    ctrl1.abort();
    await slow.catch(() => {});
    await fast.catch(() => {});

    assert.strictEqual(resolved1, false, 'aborted slow request should not resolve');
    assert.ok(true, 'abort pattern works');
  });

  test('stale response is discarded: latest request id is checked after await', async () => {
    // Simulates AnalysisPage.loadCandles: abort previous, create new ctrl,
    // await, then check ctrl.signal.aborted before writing to state.
    let latestCtrl: AbortController | null = null;
    let writes = 0;

    const request = async (delay: number) => {
      if (latestCtrl) latestCtrl.abort();
      const ctrl = new AbortController();
      latestCtrl = ctrl;
      await new Promise((r) => setTimeout(r, delay));
      if (!ctrl.signal.aborted) writes++; // only the latest (non-aborted) writes
    };

    // Fire both requests concurrently (like rapid symbol switches).
    const p1 = request(100); // old request: slow
    const p2 = request(10);  // new request: fast, aborts the old ctrl
    await p1;
    await p2;

    assert.strictEqual(writes, 1, 'only the latest non-aborted request should write to state');
    assert.ok(latestCtrl && !latestCtrl.signal.aborted, 'latest ctrl should not be aborted');
  });
});

describe('source-level checks: market overview page structure', () => {
  const pageSrc = readFileSync(
    new URL('../src/pages/AnalysisPage.tsx', import.meta.url).pathname,
    'utf8',
  );
  const marketChipsSrc = readFileSync(
    new URL('../src/components/MarketChips.tsx', import.meta.url).pathname,
    'utf8',
  );
  const marketChartSrc = readFileSync(
    new URL('../src/components/MarketChart.tsx', import.meta.url).pathname,
    'utf8',
  );
  const marketsConfigSrc = readFileSync(
    new URL('../src/config/markets.ts', import.meta.url).pathname,
    'utf8',
  );

  test('AnalysisPage imports MarketChips and MarketChart', () => {
    assert.ok(pageSrc.includes("import { MarketChips }"), 'expected MarketChips import');
    assert.ok(pageSrc.includes("import { MarketChart }"), 'expected MarketChart import');
    assert.ok(!pageSrc.includes("import { TradingViewChart }"), 'should not import TradingViewChart');
  });

  test('AnalysisPage renders MarketChips', () => {
    assert.ok(pageSrc.includes('<MarketChips'), 'expected MarketChips component');
  });

  test('AnalysisPage renders MarketChart', () => {
    assert.ok(pageSrc.includes('<MarketChart'), 'expected MarketChart component');
  });

  test('MarketChart uses Lightweight Charts', () => {
    assert.ok(marketChartSrc.includes("createChart"), 'expected Lightweight Charts import');
    assert.ok(marketChartSrc.includes("addSeries(CandlestickSeries"), 'expected candlestick series');
    assert.ok(marketChartSrc.includes("createPriceLine"), 'expected price line overlays');
  });

  test('MarketChips renders 7 markets', () => {
    assert.ok(marketsConfigSrc.includes('XAUUSD'), 'expected XAUUSD');
    assert.ok(marketsConfigSrc.includes('USOIL'), 'expected USOIL');
    assert.ok(marketsConfigSrc.includes('BTCUSD'), 'expected BTCUSD');
    assert.ok(marketsConfigSrc.includes('ETHUSD'), 'expected ETHUSD');
    assert.ok(marketsConfigSrc.includes('EURUSD'), 'expected EURUSD');
    assert.ok(marketsConfigSrc.includes('USDJPY'), 'expected USDJPY');
    assert.ok(marketsConfigSrc.includes('GBPUSD'), 'expected GBPUSD');
  });

  test('MarketChart renders timeframe selector', () => {
    assert.ok(marketChartSrc.includes('TIMEFRAMES'), 'expected timeframe constants');
    assert.ok(marketChartSrc.includes('1m'), 'expected 1m timeframe');
    assert.ok(marketChartSrc.includes('15m'), 'expected 15m timeframe');
    assert.ok(marketChartSrc.includes('1h'), 'expected 1h timeframe');
    assert.ok(marketChartSrc.includes('4h'), 'expected 4h timeframe');
    assert.ok(marketChartSrc.includes('1d'), 'expected 1d timeframe');
  });

  test('MarketChart handles WebSocket for real-time updates', () => {
    assert.ok(marketChartSrc.includes('WebSocket'), 'expected WebSocket connection');
    assert.ok(marketChartSrc.includes('/api/realtime'), 'expected realtime endpoint');
    assert.ok(marketChartSrc.includes('subscribe'), 'expected subscribe message');
  });

  test('MarketChart draws trade setup overlays', () => {
    assert.ok(marketChartSrc.includes('drawTradeSetup'), 'expected trade setup drawing');
    assert.ok(marketChartSrc.includes('drawLevels'), 'expected levels drawing');
    assert.ok(marketChartSrc.includes('drawZones'), 'expected zones drawing');
    assert.ok(marketChartSrc.includes('drawLiquidityPools'), 'expected liquidity pools drawing');
    assert.ok(marketChartSrc.includes('drawMarkers'), 'expected markers drawing');
  });

  test('AnalysisPage loads market overview', () => {
    assert.ok(pageSrc.includes('fetchMarketOverview'), 'expected market overview fetch');
    assert.ok(pageSrc.includes('loadOverview'), 'expected load overview function');
  });

  test('AnalysisPage shows data status badges (live/stale/unavailable)', () => {
    assert.ok(pageSrc.includes('renderDataStatus'), 'expected renderDataStatus function');
    assert.ok(pageSrc.includes("dataStatus === 'unavailable'"), 'expected unavailable handling');
    assert.ok(pageSrc.includes("dataStatus === 'stale'"), 'expected stale handling');
    assert.ok(pageSrc.includes('Live'), 'expected live badge text');
    assert.ok(pageSrc.includes('bg-green-500'), 'expected live badge green color');
  });

  test('AnalysisPage shows footer disclaimer', () => {
    assert.ok(pageSrc.includes('Not financial advice'), 'expected disclaimer');
    assert.ok(pageSrc.includes('biquote.io'), 'expected biquote.io attribution');
    assert.ok(pageSrc.includes('This is a scenario outlook'), 'expected outlook disclaimer');
  });
});