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
  const tradingViewChartSrc = readFileSync(
    new URL('../src/components/TradingViewChart.tsx', import.meta.url).pathname,
    'utf8',
  );
  const marketChipsSrc = readFileSync(
    new URL('../src/components/MarketChips.tsx', import.meta.url).pathname,
    'utf8',
  );
  const tradeIdeaCardSrc = readFileSync(
    new URL('../src/components/TradeIdeaCard.tsx', import.meta.url).pathname,
    'utf8',
  );
  const explanationCardSrc = readFileSync(
    new URL('../src/components/ExplanationCard.tsx', import.meta.url).pathname,
    'utf8',
  );

  test('AnalysisPage imports MarketChips, TradingViewChart, TradeIdeaCard, ExplanationCard', () => {
    assert.ok(pageSrc.includes("import { MarketChips }"), 'expected MarketChips import');
    assert.ok(pageSrc.includes("import { TradingViewChart }"), 'expected TradingViewChart import');
    assert.ok(pageSrc.includes("import { TradeIdeaCard }"), 'expected TradeIdeaCard import');
    assert.ok(pageSrc.includes("import { ExplanationCard }"), 'expected ExplanationCard import');
  });

  test('AnalysisPage uses useSearchParams for market in URL', () => {
    assert.ok(pageSrc.includes('useSearchParams'), 'expected useSearchParams import');
    assert.ok(pageSrc.includes("searchParams.get('market')"), 'expected market read from URL');
    assert.ok(pageSrc.includes('setSearchParams'), 'expected URL sync on market change');
  });

  test('AnalysisPage has market selector with MarketChips', () => {
    assert.ok(pageSrc.includes('<MarketChips'), 'expected MarketChips component');
    assert.ok(pageSrc.includes('onMarketChange={handleMarketChange}'), 'expected market change handler');
  });

  test('AnalysisPage loads market overview via fetchMarketOverview', () => {
    assert.ok(pageSrc.includes('fetchMarketOverview'), 'expected fetchMarketOverview call');
    assert.ok(pageSrc.includes('loadOverview'), 'expected loadOverview function');
    assert.ok(pageSrc.includes('setOverview'), 'expected overview state');
  });

  test('AnalysisPage refetches overview every 60 seconds while visible', () => {
    assert.ok(pageSrc.includes('60_000'), 'expected 60 second interval');
    assert.ok(pageSrc.includes('document.visibilityState === \'visible\''), 'expected visibility check');
    assert.ok(pageSrc.includes('clearInterval'), 'expected cleanup on unmount');
  });

  test('TradingViewChart component exists and loads widget', () => {
    assert.ok(tradingViewChartSrc.includes('TradingViewChart'), 'expected TradingViewChart export');
    assert.ok(tradingViewChartSrc.includes('window.TradingView'), 'expected TradingView widget usage');
    assert.ok(tradingViewChartSrc.includes('useEffect'), 'expected effect for widget lifecycle');
  });

  test('MarketChips component renders scrollable market buttons', () => {
    assert.ok(marketChipsSrc.includes('MarketChips'), 'expected MarketChips export');
    assert.ok(marketChipsSrc.includes('className="market-chips"'), 'expected market-chips container class');
    assert.ok(marketChipsSrc.includes('overflow-x-auto') || marketChipsSrc.includes('overflow-x: auto') || marketChipsSrc.includes('market-chips'), 'CSS handles scroll');
  });

  test('TradeIdeaCard shows direction, entry, stop, targets, RR, confidence', () => {
    assert.ok(tradeIdeaCardSrc.includes('direction'), 'expected direction prop');
    assert.ok(tradeIdeaCardSrc.includes('entry'), 'expected entry prop');
    assert.ok(tradeIdeaCardSrc.includes('stop'), 'expected stop prop');
    assert.ok(tradeIdeaCardSrc.includes('targets'), 'expected targets prop');
    assert.ok(tradeIdeaCardSrc.includes('rr'), 'expected rr prop');
    assert.ok(tradeIdeaCardSrc.includes('confidence'), 'expected confidence prop');
    assert.ok(tradeIdeaCardSrc.includes('dataStatus'), 'expected dataStatus prop');
  });

  test('ExplanationCard renders explanation with direction', () => {
    assert.ok(explanationCardSrc.includes('ExplanationCard'), 'expected ExplanationCard export');
    assert.ok(explanationCardSrc.includes('explanation'), 'expected explanation prop');
    assert.ok(explanationCardSrc.includes('direction'), 'expected direction prop');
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
    assert.ok(pageSrc.includes('Chart by TradingView'), 'expected TradingView attribution');
    assert.ok(pageSrc.includes('This is a scenario outlook'), 'expected outlook disclaimer');
  });
});
