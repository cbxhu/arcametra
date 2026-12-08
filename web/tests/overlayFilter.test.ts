import { test } from 'node:test';
import assert from 'node:assert';
import { overlayFilter } from '../src/lib/overlayFilter.ts';
import type { EngineOutput } from '../src/lib/api.ts';

function makeOutput(opts: {
  zonesCount?: number;
  structurePrices?: number[];
  levelsPrices?: number[];
  liqPrices?: number[];
  setups?: Array<{ entry: number; stop: number; targets: number[]; rr: number; direction: 'long' | 'short' }>;
}): EngineOutput {
  const zones: EngineOutput['zones'] = [];
  for (let i = 0; i < (opts.zonesCount ?? 0); i++) {
    zones.push({
      type: 'fvg',
      top: 2000 + i * 10,
      bottom: 1990 + i * 10,
      direction: 'long',
      mitigated: false,
      startTs: `2026-12-08T10:0${i}:00Z`,
    });
  }

  const levels: EngineOutput['levels'] = (opts.levelsPrices ?? []).map((p, i) => ({
    type: i % 2 === 0 ? 'pdh' : 'equilibrium',
    price: p,
  }));

  const liquidity: EngineOutput['liquidity'] = (opts.liqPrices ?? []).map((p) => ({
    price: p,
    swept: false,
  }));

  const structure: EngineOutput['structure'] = (opts.structurePrices ?? []).map((p, i) => ({
    type: i % 2 === 0 ? 'BOS' : 'CHoCH',
    price: p,
    ts: `2026-12-08T10:0${i}:00Z`,
  }));

  const setups: EngineOutput['setups'] = (opts.setups ?? []).map((s) => ({
    direction: s.direction,
    entry: s.entry,
    stop: s.stop,
    targets: s.targets,
    rr: s.rr,
  }));

  return {
    symbol: 'BTCUSDT',
    timeframe: '15m',
    trend: 'bullish',
    levels,
    zones,
    liquidity,
    structure,
    setups,
  };
}

const inputBase = {
  lastPrice: 2000,
  atr: 10,
  layers: { zones: true, structure: true, levels: true, liquidity: true },
};

test('caps items at default max of 8', () => {
  // 12 levels spread out so none merge; all within ATR relevance
  const output = makeOutput({
    levelsPrices: Array.from({ length: 12 }, (_, i) => 1950 + i * 2),
  });
  const res = overlayFilter({ ...inputBase, engineOutput: output });
  assert.ok(res.items.length <= 8, `expected <= 8 items, got ${res.items.length}`);
});

test('merge nearby same-kind items', () => {
  const output = makeOutput({
    levelsPrices: [1999.5, 2000, 2000.5], // within merge distance (0.15*atr=1.5)
  });
  const res = overlayFilter({ ...inputBase, engineOutput: output });
  // The three nearby levels should merge into fewer items
  const levelItems = res.items.filter((i) => i.kind === 'level');
  assert.ok(levelItems.length <= 2, `expected merged levels <= 2, got ${levelItems.length}`);
});

test('drops structure older than latest 2 BOS/CHoCH', () => {
  const output = makeOutput({
    structurePrices: [1900, 1910, 1920, 1930, 1940], // 5 events; keep latest 2
  });
  const res = overlayFilter({ ...inputBase, engineOutput: output });
  const structItems = res.items.filter((i) => i.kind === 'structure');
  assert.ok(structItems.length <= 2, `expected <= 2 structure items, got ${structItems.length}`);
});

test('ranks higher priority first (setup=1, zoneFresh=2, ...)', () => {
  const output = makeOutput({
    zonesCount: 1,
    setups: [{ entry: 2005, stop: 1990, targets: [2020, 2030], rr: 2.5, direction: 'long' }],
  });
  const res = overlayFilter({ ...inputBase, engineOutput: output });
  const setupItems = res.items.filter((i) => i.kind === 'setup');
  const zoneItems = res.items.filter((i) => i.kind === 'zone');
  if (setupItems.length > 0 && zoneItems.length > 0) {
    assert.ok(
      setupItems[0].priority <= zoneItems[0].priority,
      `setup priority should be <= zone priority, got ${setupItems[0].priority} vs ${zoneItems[0].priority}`,
    );
  }
});

test('entrySetup picks the setup entry item', () => {
  const output = makeOutput({
    setups: [{ entry: 2005, stop: 1990, targets: [2020], rr: 2.5, direction: 'long' }],
  });
  const res = overlayFilter({ ...inputBase, engineOutput: output });
  assert.ok(res.entrySetup !== null, 'expected an entry setup');
  assert.equal(res.entrySetup?.subType, 'entry');
  assert.equal(res.entrySetup?.price, 2005);
});

test('axisLabels only include axisLabel items', () => {
  const output = makeOutput({
    levelsPrices: [1950, 2050], // axisLabel false
    setups: [{ entry: 2005, stop: 1990, targets: [2020], rr: 2.5, direction: 'long' }], // axisLabel true
  });
  const res = overlayFilter({ ...inputBase, engineOutput: output });
  for (const item of res.axisLabels) {
    assert.equal(item.axisLabel, true, `axis label item should have axisLabel=true: ${item.label}`);
  }
});

test('axisLabels capped at 3 (last price + entry/SL/TP)', () => {
  // One setup with entry + stop + 3 TPs = 5 axis-label candidates, cap at 3
  const output = makeOutput({
    setups: [
      { entry: 2005, stop: 1990, targets: [2020, 2030, 2040], rr: 2.5, direction: 'long' },
    ],
  });
  const res = overlayFilter({ ...inputBase, engineOutput: output });
  assert.ok(
    res.axisLabels.length <= 3,
    `expected <= 3 axis labels, got ${res.axisLabels.length}`,
  );
});

test('returns empty when no engine output items', () => {
  const output = makeOutput({});
  const res = overlayFilter({ ...inputBase, engineOutput: output });
  assert.equal(res.items.length, 0);
  assert.equal(res.entrySetup, null);
});
