import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runIctV2HistoricalBacktest, scanIctV2, detectIctV2Fvg, isIctV2Displacement, normalizeIctV2Candles, createIctV2CsvDiagnostics, streamIctV2CsvSegments } from './index.js';
import type { IctV2Candle } from './types.js';

type ArchivedDataset = { symbol: string; timeframe: string; rows: number[][] };
const archive = JSON.parse(readFileSync(new URL('./fixtures/historical-candles.json', import.meta.url), 'utf8')) as {
  source: string;
  datasets: ArchivedDataset[];
};
function candlesFrom(rows: number[][]): IctV2Candle[] {
  return rows.map(([ts, open, high, low, close, volume]) => ({
    ts: new Date(ts), open, high, low, close, volume,
  }));
}
function intervalMs(timeframe: string): number {
  return timeframe === '1h' ? 3_600_000 : timeframe === '15m' ? 900_000 : 60_000;
}

test('candle normalization reports malformed, out-of-order and duplicate timestamps', () => {
  const valid = (ts: number): IctV2Candle => ({
    ts: new Date(ts), open: 10, high: 11, low: 9, close: 10, volume: 1,
  });
  const malformed = { ...valid(3), high: 8 };
  const result = normalizeIctV2Candles([valid(2), valid(1), valid(1), malformed]);
  assert.deepEqual(result.candles.map((candle) => candle.ts.getTime()), [2]);
  assert.ok(result.warnings.some((warning) => warning.includes('malformed')));
  assert.ok(result.warnings.some((warning) => warning.includes('out-of-order')));
  assert.ok(result.warnings.some((warning) => warning.includes('duplicate-timestamp')));
  const scan = scanIctV2('XAUUSD', '15m', [valid(2), valid(1), valid(1), malformed]);
  assert.equal(scan.candlesProcessed, 1);
  assert.ok(scan.warnings.length >= 3);
});

test('ICT v2 primitives preserve standard FVG geometry and displacement direction', () => {
  const candles: IctV2Candle[] = [
    { ts: new Date(0), open: 10, high: 10.5, low: 9.5, close: 10.2, volume: 1 },
    { ts: new Date(1), open: 10.2, high: 13, low: 10.1, close: 12.8, volume: 1 },
    { ts: new Date(2), open: 12.7, high: 13.5, low: 11, close: 13.3, volume: 1 },
  ];
  const fvg = detectIctV2Fvg(candles, 2, 'long');
  assert.deepEqual(fvg && [fvg.bottom, fvg.top], [10.5, 11]);
  const displacementCandles: IctV2Candle[] = Array.from({ length: 5 }, (_, index) => ({
    ts: new Date(index),
    open: 100,
    high: index === 4 ? 106 : 101,
    low: index === 4 ? 99 : 99,
    close: index === 4 ? 105.5 : 100,
    volume: 1,
  }));
  assert.equal(isIctV2Displacement(displacementCandles, 4, 'long'), true);
  assert.equal(isIctV2Displacement(displacementCandles, 4, 'short'), false);
});

test('archived historical replay is causal and reports a chronological holdout', (t) => {
  assert.equal(archive.datasets.length, 3);
  const report = archive.datasets.map((dataset) => {
    const candles = candlesFrom(dataset.rows);
    assert.ok(candles.length >= 100, `${dataset.symbol} ${dataset.timeframe} sample too small`);
    assert.ok(candles.every((candle, index) => index === 0 || candle.ts > candles[index - 1].ts));
    const split60 = Math.floor(candles.length * 0.6);
    const split80 = Math.floor(candles.length * 0.8);
    const scan = scanIctV2(dataset.symbol, dataset.timeframe, candles);
    const backtest = runIctV2HistoricalBacktest(dataset.symbol, dataset.timeframe, candles, {
      firstEvaluationIndex: split80,
      lastEvaluationIndex: candles.length - 1,
      maxHoldingBars: 48,
    });
    const step = intervalMs(dataset.timeframe);
    const gaps = candles.slice(1).filter((candle, index) =>
      candle.ts.getTime() - candles[index].ts.getTime() > step * 1.5).length;
    const flat = candles.filter((candle) => candle.high === candle.low).length;
    return {
      symbol: dataset.symbol,
      timeframe: dataset.timeframe,
      candleCount: candles.length,
      first: candles[0].ts.toISOString(),
      last: candles.at(-1)!.ts.toISOString(),
      trainBars: split60,
      validationBars: split80 - split60,
      holdoutBars: candles.length - split80,
      gaps,
      flatBars: flat,
      eventCount: scan.events.length,
      setupCount: scan.setups.length,
      holdout: backtest,
    };
  });
  assert.ok(report.every((item) => item.holdout.evaluationCandles > 0));
  assert.ok(report.every((item) => Number.isFinite(item.holdout.netR)));
  console.log(`[ict-v2 archived historical holdout] ${JSON.stringify({ source: archive.source, report })}`);
  t.diagnostic(`[ict-v2 archived historical holdout] ${JSON.stringify({ source: archive.source, report })}`);
});

test('appending future candles cannot rewrite events or setups already knowable at the cutoff', () => {
  const dataset = archive.datasets.find((item) => item.symbol === 'XAUUSD' && item.timeframe === '15m');
  assert.ok(dataset);
  const candles = candlesFrom(dataset.rows);
  const cutoff = Math.floor(candles.length * 0.7);
  const prefix = scanIctV2(dataset.symbol, dataset.timeframe, candles.slice(0, cutoff));
  const complete = scanIctV2(dataset.symbol, dataset.timeframe, candles);
  assert.deepEqual(prefix.events, complete.events.filter((event) => event.index < cutoff));
  assert.deepEqual(prefix.setups, complete.setups.filter((setup) => setup.entryIndex < cutoff));
});

test('CSV streaming splits missing-minute gaps and reports invalid rows without filling data', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ict-v2-csv-'));
  const filePath = join(directory, 'candles.csv');
  const csv = [
    'timestamp_utc,open,high,low,close,volume',
    '2025-01-01T00:00:00Z,1,2,0.5,1.5,0',
    '2025-01-01T00:01:00Z,1.5,2,1,1.8,0',
    '2025-01-01T00:03:00Z,1.8,2.2,1.7,2,0',
    '2025-01-01T00:03:00Z,1.8,2.2,1.7,2,0',
    'not-a-timestamp,1,2,0.5,1.5,0',
    '2025-01-01T00:04:00Z,1,1,1,1,0',
  ].join(String.fromCharCode(10));
  writeFileSync(filePath, csv);
  const diagnostics = createIctV2CsvDiagnostics();
  try {
    const segments: IctV2Candle[][] = [];
    for await (const segment of streamIctV2CsvSegments(filePath, 60_000, diagnostics)) segments.push(segment);
    assert.deepEqual(segments.map((segment) => segment.length), [2, 2]);
    assert.equal(diagnostics.rowsRead, 5);
    assert.equal(diagnostics.acceptedRows, 4);
    assert.equal(diagnostics.gaps, 1);
    assert.equal(diagnostics.duplicateOrOutOfOrderRows, 1);
    assert.equal(diagnostics.malformedRows, 1);
    assert.equal(diagnostics.flatCandles, 1);
    assert.equal(diagnostics.zeroVolumeRows, 4);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
