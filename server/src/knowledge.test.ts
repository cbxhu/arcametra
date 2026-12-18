import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { it } from 'node:test';
import {
  PLAN_QUOTAS,
  type PlanTier,
} from './services/plans.js';
import { env } from './config/env.js';
import { buildSystemPrompt, CHAT_DAILY_CAPS } from './routes/chat.js';
import {
  SUPPORTED_SYMBOLS,
  SUPPORTED_TIMEFRAMES,
} from './config/markets.js';

const KB_PATH = new URL('../../knowledge/arcametra.md', import.meta.url).pathname;
const kb = readFileSync(KB_PATH, 'utf-8');

it('knowledge file mentions supported symbols', () => {
  for (const symbol of SUPPORTED_SYMBOLS) {
    assert.ok(kb.includes(symbol), `knowledge file should mention ${symbol}`);
  }
});

it('knowledge file mentions supported timeframes', () => {
  for (const tf of SUPPORTED_TIMEFRAMES) {
    assert.ok(kb.includes(tf), `knowledge file should mention ${tf}`);
  }
});

it('knowledge file plan prices match code constants', () => {
  // Free plan price ($0)
  assert.ok(kb.includes('$0'), 'knowledge file should mention Free plan price $0');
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

it('knowledge file plan quotas match code constants', () => {
  for (const [plan, config] of Object.entries(PLAN_QUOTAS)) {
    if (config.limit === null) {
      assert.ok(
        kb.toLowerCase().includes(`${plan}.*unlimited`) || kb.includes('Unlimited'),
        `knowledge file should mention ${plan} plan is unlimited`,
      );
    } else {
      assert.ok(
        kb.includes(config.limit.toString()),
        `knowledge file should mention ${plan} plan quota of ${config.limit}`,
      );
    }
  }
});

it('knowledge file has SHORT condensed block for web', () => {
  assert.ok(kb.includes('### SHORT'), 'knowledge file should have a ### SHORT block');
  const shortStart = kb.indexOf('### SHORT');
  const shortEnd = kb.indexOf('\n---\n', shortStart);
  const shortBlock = shortEnd > 0 ? kb.slice(shortStart, shortEnd) : kb.slice(shortStart);
  assert.ok(shortBlock.length > 50, 'SHORT block should have meaningful content');
  assert.ok(shortBlock.length < 2000, 'SHORT block should be ~1000 tokens (condensed)');
});

it('knowledge file has AI assistant behavior guidance', () => {
  assert.ok(kb.includes('AI assistant behavior'), 'knowledge file should have AI assistant behavior guidance');
  assert.ok(
    kb.includes('financial advice'),
    'knowledge file should mention not financial advice',
  );
});

it('knowledge file mentions contact page', () => {
  assert.ok(kb.includes('/contact'), 'knowledge file should mention /contact');
});

it('knowledge file mentions privacy and terms pages', () => {
  assert.ok(kb.includes('/privacy'), 'knowledge file should mention /privacy');
  assert.ok(kb.includes('/terms'), 'knowledge file should mention /terms');
});

it('knowledge file documents the current plan-based AI chat quotas', () => {
  for (const [plan, limit] of Object.entries(CHAT_DAILY_CAPS)) {
    assert.ok(
      kb.includes(`${plan === 'free' ? 'Free' : plan === 'pro' ? 'Pro' : 'Max'}`),
      `knowledge file should mention the ${plan} plan`,
    );
    assert.ok(kb.includes(`${limit}`), `knowledge file should mention ${limit} AI chats/day`);
  }
});

it('knowledge file covers the ICT/SMC terms used by the assistant', () => {
  for (const term of ['BOS', 'CHoCH', 'MSS', 'CISD', 'FVG', 'OB', 'internal range liquidity', 'external range liquidity']) {
    assert.ok(kb.toLowerCase().includes(term.toLowerCase()), `knowledge file should cover ${term}`);
  }
});

it('knowledge file contains no retired crypto payment claims', () => {
  assert.ok(!/non-custodial crypto payments for plan upgrades/i.test(kb), 'legacy crypto payment support must not be advertised');
});

it('AI Chat system prompt is loaded from the full knowledge file', () => {
  const prompt = buildSystemPrompt(false);
  for (const term of ['Arcametra', 'MSS', 'CISD', 'internal range liquidity', 'external range liquidity']) {
    assert.ok(prompt.toLowerCase().includes(term.toLowerCase()), `AI Chat prompt should include ${term}`);
  }
  assert.ok(!prompt.includes('5 analyses/month'), 'AI Chat must not use obsolete quota wording');
  assert.ok(!prompt.includes('BTCUSDT'), 'AI Chat must not use the obsolete market symbol');
  assert.ok(!prompt.includes('non-custodial crypto payments for plan upgrades'), 'AI Chat must not use obsolete payment wording');
});
