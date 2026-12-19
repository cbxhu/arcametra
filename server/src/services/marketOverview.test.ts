import assert from 'node:assert/strict';
import test from 'node:test';
import { MARKET_CONFIGS } from '../config/marketOverview.js';
import { classifyMarketDataStatus } from './marketOverview.js';

const gold = MARKET_CONFIGS.find((market) => market.key === 'XAUUSD')!;

test('provider-reported market closure takes precedence over old candle age', () => {
  assert.equal(classifyMarketDataStatus(gold, 8 * 60, 'closed'), 'market_closed');
});

// Monday during the normal UTC trading session: keep these tests independent
// of the weekday on which CI happens to execute.
const openMarketMonday = new Date('2026-12-21T12:00:00.000Z');

test('old candles remain stale when provider confirms the market is open', () => {
  assert.equal(classifyMarketDataStatus(gold, 8 * 60, 'open', openMarketMonday), 'stale');
});

test('fresh candles remain live when provider reports an open market', () => {
  assert.equal(classifyMarketDataStatus(gold, 10, 'open', openMarketMonday), 'ok');
});
