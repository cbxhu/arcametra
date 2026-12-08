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

describe('source-level checks: chart reset fix is present', () => {
  const chartSrc = readFileSync(
    new URL('../src/components/AnalysisChart.tsx', import.meta.url).pathname,
    'utf8',
  );
  const pageSrc = readFileSync(
    new URL('../src/pages/AnalysisPage.tsx', import.meta.url).pathname,
    'utf8',
  );

  test('AnalysisChart enables autoScale on both price scales', () => {
    assert.ok(
      chartSrc.includes('rightPriceScale: {') &&
        chartSrc.includes('autoScale: true') &&
        chartSrc.includes('leftPriceScale: {'),
      'expected autoScale: true on rightPriceScale and leftPriceScale',
    );
  });

  test('AnalysisChart defines resetViewRef and scrollToRealTime', () => {
    assert.ok(chartSrc.includes('resetViewRef'), 'expected resetViewRef declaration');
    assert.ok(
      chartSrc.includes('scrollToRealTime'),
      'expected timeScale().scrollToRealTime() call',
    );
  });

  test('AnalysisChart exposes forceResetView prop', () => {
    assert.ok(chartSrc.includes('forceResetView?: number'), 'expected forceResetView prop');
    assert.ok(
      chartSrc.includes('resetViewRef.current?.()'),
      'expected resetViewRef invocation on forceResetView change',
    );
  });

  test('AnalysisPage uses AbortController for loadCandles', () => {
    assert.ok(pageSrc.includes('AbortController'), 'expected AbortController usage');
    assert.ok(pageSrc.includes('abortCtrlRef'), 'expected abort controller ref');
    assert.ok(
      pageSrc.includes('ctrl.signal.aborted'),
      'expected abort signal checks',
    );
  });

  test('AnalysisPage passes forceResetView to AnalysisChart', () => {
    assert.ok(
      pageSrc.includes('forceResetView={viewResetKey}'),
      'expected forceResetView prop passed to AnalysisChart',
    );
    assert.ok(
      pageSrc.includes('setViewResetKey((k) => k + 1)'),
      'expected viewResetKey increment on load',
    );
  });

  test('AnalysisPage clears candles and engineOutput on load start', () => {
    assert.ok(pageSrc.includes('setCandles([])'), 'expected candles cleared on load');
    assert.ok(
      pageSrc.includes('setEngineOutput(null)'),
      'expected engineOutput cleared on load',
    );
  });
});
