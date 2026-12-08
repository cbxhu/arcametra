import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  PLAN_MONTHLY_LIMITS,
  type PlanTier,
} from './services/plans.js';
import { env } from './config/env.js';
import {
  SUPPORTED_SYMBOLS,
  SUPPORTED_TIMEFRAMES,
} from './config/markets.js';

const KB_PATH = new URL('../../knowledge/arcametra.md', import.meta.url).pathname;
const kb = readFileSync(KB_PATH, 'utf-8');

test('knowledge file mentions supported symbols', () => {
  for (const symbol of SUPPORTED_SYMBOLS) {
    assert.ok(kb.includes(symbol), `knowledge file should mention ${symbol}`);
  }
});

test('knowledge file mentions supported timeframes', () => {
  for (const tf of SUPPORTED_TIMEFRAMES) {
    assert.ok(kb.includes(tf), `knowledge file should mention ${tf}`);
  }
});

test('knowledge file plan prices match code constants', () => {
  // Free plan price ($0)
  assert.ok(kb.includes('\$0'), 'knowledge file should mention Free plan price $0');
  // Pro plan price
  assert.ok(
    kb.includes(env.priceProUsd.toString()),
    `knowledge file should mention Pro plan price $${env.priceProUsd}`,
  );
  // Max plan price
  assert.ok(
    kb.includes(env.priceMaxUsd.toString()),
    `knowledge file should mention Max plan price $${env.priceMaxUsd}`,
  );
});

test('knowledge file plan quotas match code constants', () => {
  for (const [plan, limit] of Object.entries(PLAN_MONTHLY_LIMITS) as [PlanTier, number | null][]) {
    if (limit === null) {
      assert.ok(
        kb.toLowerCase().includes(`${plan}.*unlimited`) || kb.includes('Unlimited'),
        `knowledge file should mention ${plan} plan is unlimited`,
      );
    } else {
      assert.ok(
        kb.includes(limit.toString()),
        `knowledge file should mention ${plan} plan quota of ${limit}`,
      );
    }
  }
});

test('knowledge file has SHORT condensed block for web', () => {
  assert.ok(kb.includes('### SHORT'), 'knowledge file should have a ### SHORT block');
  const shortStart = kb.indexOf('### SHORT');
  const shortEnd = kb.indexOf('\n---\n', shortStart);
  const shortBlock = shortEnd > 0 ? kb.slice(shortStart, shortEnd) : kb.slice(shortStart);
  assert.ok(shortBlock.length > 50, 'SHORT block should have meaningful content');
  assert.ok(shortBlock.length < 2000, 'SHORT block should be ~1000 tokens (condensed)');
});

test('knowledge file has scope and behavior section', () => {
  assert.ok(kb.includes('Scope and behavior'), 'knowledge file should have Scope and behavior section');
  assert.ok(
    kb.includes('financial advice'),
    'knowledge file should mention not financial advice',
  );
});

test('knowledge file mentions contact page', () => {
  assert.ok(kb.includes('/contact'), 'knowledge file should mention /contact');
});

test('knowledge file mentions privacy and terms pages', () => {
  assert.ok(kb.includes('/privacy'), 'knowledge file should mention /privacy');
  assert.ok(kb.includes('/terms'), 'knowledge file should mention /terms');
});
