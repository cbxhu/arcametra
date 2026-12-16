import assert from 'node:assert/strict';
import test from 'node:test';
import type { EngineOutput } from '../engine/ictSmc.js';
import { buildDeepExplanationPrompt } from './explanations.js';

const engineOutput: EngineOutput = {
  symbol: 'XAUUSD',
  timeframe: '15m',
  trend: 'bullish',
  levels: [{ type: 'swing_high', price: 2700 }, { type: 'swing_low', price: 2680 }],
  zones: [{ type: 'ob', top: 2690, bottom: 2688, direction: 'long', mitigated: false, startTs: '2026-12-17T00:00:00.000Z' }],
  liquidity: [{ price: 2700, swept: false }],
  structure: [{ type: 'BOS', price: 2695, ts: '2026-12-17T00:15:00.000Z' }],
  setups: [{ direction: 'long', entry: 2690, stop: 2685, targets: [2700], rr: 2, confidence: 78, postNews: false }],
  news: { state: 'none', eventTitle: null, eventTimeUtc: null, minutesUntil: null, blocked: false },
};

test('deep explanation prompt includes actual engine and fractal evidence without hiding methodology', () => {
  const prompt = buildDeepExplanationPrompt(engineOutput, 'XAUUSD', '15m', {
    timeframes: { '4h': { trend: 'bearish' } },
    markers: { '15m': [{ kind: 'mss', direction: 'long' }] },
    fractal: { primaryTimeframe: '15m' },
    liquidity: { setupFlow: { direction: 'long' } },
  });
  assert.match(prompt, /Do not hide the methodology/);
  assert.match(prompt, /external liquidity/i);
  assert.match(prompt, /"price":2700/);
  assert.match(prompt, /"kind":"mss"/);
  assert.match(prompt, /"trend":"bearish"/);
  assert.match(prompt, /WHY THIS SETUP WAS SELECTED/);
});
