import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { EngineCandle, EngineOutput } from './ictSmc.js';
import { extractMssMarkers } from './markers.js';

function makeCandles(displacement: boolean): EngineCandle[] {
  const candles: EngineCandle[] = Array.from({ length: 29 }, (_, index) => ({
    ts: new Date(Date.UTC(2026, 0, 1, 0, index)),
    open: 100,
    high: 101,
    low: 100,
    close: 100.5,
    volume: 100,
  }));
  candles.push({
    ts: new Date(Date.UTC(2026, 0, 1, 0, 29)),
    open: 100,
    high: displacement ? 103 : 101.2,
    low: 100,
    close: displacement ? 102.8 : 100.8,
    volume: displacement ? 200 : 100,
  });
  return candles;
}

function engineOutput(eventTs: string): EngineOutput {
  return {
    symbol: 'XAUUSD',
    timeframe: '1m',
    trend: 'bullish',
    levels: [],
    zones: [],
    liquidity: [],
    structure: [{ type: 'CHoCH', price: 101, ts: eventTs }],
    setups: [],
    news: { state: 'none', eventTitle: null, eventTimeUtc: null, minutesUntil: null, blocked: false },
  };
}

describe('extractMssMarkers', () => {
  it('marks a CHoCH with displacement as bullish MSS', () => {
    const candles = makeCandles(true);
    const markers = extractMssMarkers('XAUUSD', '1m', engineOutput(candles[29].ts.toISOString()), candles);

    assert.equal(markers.length, 1);
    assert.equal(markers[0].kind, 'mss');
    assert.equal(markers[0].direction, 'long');
  });

  it('does not label a plain CHoCH without displacement as MSS', () => {
    const candles = makeCandles(false);
    const markers = extractMssMarkers('XAUUSD', '1m', engineOutput(candles[29].ts.toISOString()), candles);

    assert.equal(markers.length, 0);
  });
});
