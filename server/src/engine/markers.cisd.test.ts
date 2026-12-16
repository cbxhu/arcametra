import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { EngineCandle } from './ictSmc.js';
import { extractCisdMarkers } from './markers.js';

function candles(rows: Array<[number, number, number, number]>): EngineCandle[] {
  return rows.map(([open, high, low, close], index) => ({
    ts: new Date(Date.UTC(2026, 0, 1, 0, index)),
    open, high, low, close, volume: 1,
  }));
}

describe('extractCisdMarkers', () => {
  it('detects bullish CISD after sell-side liquidity is swept and the delivery-run open is reclaimed', () => {
    const input = candles([
      [10, 11, 9, 10],
      [10, 10.8, 9.2, 10],
      [9.8, 10.2, 9.0, 9.8],
      [9.8, 10.2, 8.5, 9.2],
      [9.2, 10, 8.8, 9.6],
      [9.6, 9.8, 9.0, 9.3],
      [9.3, 9.5, 8.9, 9.0],
      [9.0, 9.2, 8.0, 8.7],
      [8.7, 9.9, 8.6, 9.7],
    ]);

    const markers = extractCisdMarkers('XAUUSD', '1m', input);
    assert.equal(markers.length, 1);
    assert.equal(markers[0].kind, 'cisd');
    assert.equal(markers[0].direction, 'long');
    assert.equal(markers[0].priceRange.mid, 9.6);
    assert.equal(markers[0].confirmedAt, input[7].ts.toISOString());
  });

  it('detects bearish CISD after buy-side liquidity is swept', () => {
    const input = candles([
      [10, 10.5, 9, 10],
      [10, 11, 9.5, 10.5],
      [10.2, 11.2, 10, 10.8],
      [10.5, 11.5, 10, 11],
      [11, 11.2, 10.2, 10.8],
      [10.5, 10.8, 10.3, 10.7],
      [10.7, 11, 10.5, 10.9],
      [10.9, 12, 10.8, 11.2],
      [11.2, 11.3, 10.2, 10.4],
    ]);

    const markers = extractCisdMarkers('XAUUSD', '1m', input);
    assert.equal(markers.length, 1);
    assert.equal(markers[0].direction, 'short');
    assert.equal(markers[0].priceRange.mid, 10.5);
  });

  it('does not count a wick through the delivery-run open without a close', () => {
    const input = candles([
      [10, 11, 9, 10],
      [10, 10.8, 9.2, 10],
      [9.8, 10.2, 9.0, 9.8],
      [9.8, 10.2, 8.5, 9.2],
      [9.2, 10, 8.8, 9.6],
      [9.6, 9.8, 9.0, 9.3],
      [9.3, 9.5, 8.9, 9.0],
      [9.0, 9.2, 8.0, 8.7],
      [8.7, 9.9, 8.6, 9.5],
    ]);

    assert.equal(extractCisdMarkers('XAUUSD', '1m', input).length, 0);
  });

  it('invalidates a CISD candidate if price makes a fresh extreme before confirmation', () => {
    const input = candles([
      [10, 11, 9, 10],
      [10, 10.8, 9.2, 10],
      [9.8, 10.2, 9.0, 9.8],
      [9.8, 10.2, 8.5, 9.2],
      [9.2, 10, 8.8, 9.6],
      [9.6, 9.8, 9.0, 9.3],
      [9.3, 9.5, 8.9, 9.0],
      [9.0, 9.2, 8.0, 8.7],
      [8.7, 9.0, 7.8, 8.6],
      [8.6, 9.9, 8.5, 9.7],
    ]);

    assert.equal(extractCisdMarkers('XAUUSD', '1m', input).length, 0);
  });
});
