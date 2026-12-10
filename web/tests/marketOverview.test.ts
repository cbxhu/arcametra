import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MARKET_CONFIGS,
  DEFAULT_MARKET_KEY,
  getMarketConfig,
  getAllMarketKeys,
  isValidMarketKey,
} from '../src/config/marketOverview.ts';

test('Market Overview Config (Web) - has exactly 7 markets', () => {
  assert.strictEqual(MARKET_CONFIGS.length, 7);
});

test('Market Overview Config (Web) - has all required market keys', () => {
  const keys = MARKET_CONFIGS.map((m) => m.key);
  assert.deepStrictEqual(keys, ['XAUUSD', 'USOIL', 'BTCUSD', 'ETHUSD', 'EURUSD', 'USDJPY', 'GBPUSD']);
});

test('Market Overview Config (Web) - each market has required fields', () => {
  for (const m of MARKET_CONFIGS) {
    assert.ok(m.key, 'key is truthy');
    assert.ok(m.label, 'label is truthy');
    assert.ok(m.tvSymbol, 'tvSymbol is truthy');
    assert.strictEqual(typeof m.usesTwelveData, 'boolean');
    assert.ok(['metal', 'energy', 'crypto', 'forex'].includes(m.category));
    if (m.usesTwelveData) {
      assert.ok(m.twelveDataSymbol, 'twelveDataSymbol is truthy');
    } else {
      assert.ok(m.binanceSymbol, 'binanceSymbol is truthy');
    }
  }
});

test('Market Overview Config (Web) - DEFAULT_MARKET_KEY is XAUUSD', () => {
  assert.strictEqual(DEFAULT_MARKET_KEY, 'XAUUSD');
});

test('Market Overview Config (Web) - getMarketConfig returns correct config', () => {
  const config = getMarketConfig('XAUUSD');
  assert.ok(config, 'config is defined');
  assert.strictEqual(config?.key, 'XAUUSD');
  assert.strictEqual(config?.label, 'Gold');
  assert.strictEqual(config?.tvSymbol, 'OANDA:XAUUSD');
});

test('Market Overview Config (Web) - getMarketConfig returns undefined for invalid key', () => {
  assert.strictEqual(getMarketConfig('INVALID'), undefined);
});

test('Market Overview Config (Web) - getAllMarketKeys returns all 7 keys', () => {
  const keys = getAllMarketKeys();
  assert.strictEqual(keys.length, 7);
  assert.ok(keys.includes('XAUUSD'));
  assert.ok(keys.includes('BTCUSD'));
});

test('Market Overview Config (Web) - isValidMarketKey works correctly', () => {
  assert.strictEqual(isValidMarketKey('XAUUSD'), true);
  assert.strictEqual(isValidMarketKey('BTCUSD'), true);
  assert.strictEqual(isValidMarketKey('INVALID'), false);
  assert.strictEqual(isValidMarketKey(''), false);
});