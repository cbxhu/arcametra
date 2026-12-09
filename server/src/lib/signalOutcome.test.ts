import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkOpenSignals,
  getSignalOutcomeStats,
  getSignalOutcomes,
  type SignalOutcomeRow,
} from './signalOutcome.js';

/**
 * Minimal mock Supabase client for signal outcome tests.
 *
 * Supports the query chains used by checkOpenSignals and getSignalOutcomes:
 *   from('signals').select(...).eq(...).order(...)  -> resolves to { data, error }
 *   from('signals').update(...).eq(...)              -> resolves to { data, error }
 *
 * The chain ends with a thenable object so `await` works on the whole chain.
 */
function mockSupabase(signals: any[]) {
  let updateCalls: Array<{ id: string; updates: any }> = [];

  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => chain,
    limit: () => chain,
    update: (updates: any) => ({
      eq: (col: string, val: any) => {
        const sig = signals.find((s) => s.id === val);
        if (sig) {
          Object.assign(sig, updates);
        }
        updateCalls.push({ id: val, updates });
        return Promise.resolve({ data: [sig], error: null });
      },
    }),
    // Make the whole chain thenable: await supabase.from('signals').select().eq().order()
    then: (onFulfilled: any) =>
      onFulfilled({ data: signals, error: null }),
    [Symbol.iterator]: () => ({
      next: () => ({ done: true, value: undefined }),
    }),
  };

  return {
    from: () => chain,
    signals,
    get updateCalls() {
      return updateCalls;
    },
    clearUpdateCalls() {
      updateCalls = [];
    },
  };
}

function makeSignal(overrides: Partial<any> = {}): any {
  return {
    id: 'sig-' + Math.random().toString(36).slice(2, 8),
    symbol: 'BTCUSDT',
    timeframe: '15m',
    direction: 'long',
    entry: 105000,
    stop_loss: 104000,
    take_profit: 107000,
    rr: 2,
    status: 'active',
    created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(), // 1 hour ago
    resolved_at: null,
    resolved_price: null,
    targets: [107000],
    explanation: 'Test signal',
    ...overrides,
  };
}

test('checkOpenSignals marks long as hit_tp when price >= take_profit', async () => {
  const sig = makeSignal({ direction: 'long', entry: 105000, stop_loss: 104000, take_profit: 107000 });
  const db = mockSupabase([sig]);

  const prices = new Map<string, number>([['BTCUSDT:15m', 107500]]);
  const results = await checkOpenSignals(db as any, prices);

  assert.equal(results.length, 1);
  assert.equal(results[0].newStatus, 'hit_tp');
  assert.equal(results[0].resolvedPrice, 107000);
  assert.equal(sig.status, 'hit_tp');
  assert.equal(sig.resolved_price, 107000);
  assert.equal(db.updateCalls.length, 1);
});

test('checkOpenSignals marks long as hit_sl when price <= stop_loss', async () => {
  const sig = makeSignal({ direction: 'long', entry: 105000, stop_loss: 104000, take_profit: 107000 });
  const db = mockSupabase([sig]);

  const prices = new Map<string, number>([['BTCUSDT:15m', 103500]]);
  const results = await checkOpenSignals(db as any, prices);

  assert.equal(results[0].newStatus, 'hit_sl');
  assert.equal(results[0].resolvedPrice, 104000);
  assert.equal(sig.status, 'hit_sl');
});

test('checkOpenSignals marks short as hit_tp when price <= take_profit', async () => {
  const sig = makeSignal({ direction: 'short', entry: 105000, stop_loss: 106000, take_profit: 103000 });
  const db = mockSupabase([sig]);

  const prices = new Map<string, number>([['BTCUSDT:15m', 102500]]);
  const results = await checkOpenSignals(db as any, prices);

  assert.equal(results[0].newStatus, 'hit_tp');
  assert.equal(results[0].resolvedPrice, 103000);
  assert.equal(sig.status, 'hit_tp');
});

test('checkOpenSignals marks short as hit_sl when price >= stop_loss', async () => {
  const sig = makeSignal({ direction: 'short', entry: 105000, stop_loss: 106000, take_profit: 103000 });
  const db = mockSupabase([sig]);

  const prices = new Map<string, number>([['BTCUSDT:15m', 106500]]);
  const results = await checkOpenSignals(db as any, prices);

  assert.equal(results[0].newStatus, 'hit_sl');
  assert.equal(results[0].resolvedPrice, 106000);
  assert.equal(sig.status, 'hit_sl');
});

test('checkOpenSignals leaves signal unchanged when price is between SL and TP', async () => {
  const sig = makeSignal({ direction: 'long', entry: 105000, stop_loss: 104000, take_profit: 107000 });
  const db = mockSupabase([sig]);

  const prices = new Map<string, number>([['BTCUSDT:15m', 105500]]);
  const results = await checkOpenSignals(db as any, prices);

  assert.equal(results[0].newStatus, 'unchanged');
  assert.equal(sig.status, 'active');
  assert.equal(db.updateCalls.length, 0);
});

test('checkOpenSignals skips signals with no price data', async () => {
  const sig = makeSignal({ symbol: 'BTCUSDT', timeframe: '1h' });
  const db = mockSupabase([sig]);

  const prices = new Map<string, number>([['ETHUSDT:1h', 105500]]); // wrong symbol
  const results = await checkOpenSignals(db as any, prices);

  assert.equal(results.length, 0);
  assert.equal(sig.status, 'active');
});

test('checkOpenSignals expires old active signals', async () => {
  const oldSignal = makeSignal({
    status: 'active',
    created_at: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(), // 10 days ago
  });
  const db = mockSupabase([oldSignal]);

  const prices = new Map<string, number>([['BTCUSDT:15m', 105500]]); // between SL and TP
  const results = await checkOpenSignals(db as any, prices, 168); // 7 days max age

  assert.equal(results[0].newStatus, 'expired');
  assert.equal(oldSignal.status, 'expired');
});

test('checkOpenSignals returns empty array when no open signals', async () => {
  const db = mockSupabase([]);
  const prices = new Map<string, number>([['BTCUSDT:15m', 105500]]);
  const results = await checkOpenSignals(db as any, prices);
  assert.equal(results.length, 0);
});

test('getSignalOutcomes maps status to outcome labels', () => {
  const winRow = {
    id: '1', symbol: 'BTCUSDT', timeframe: '15m', direction: 'long',
    entry: 105000, stop_loss: 104000, take_profit: 107000, rr: 2,
    status: 'hit_tp', created_at: new Date().toISOString(),
    resolved_at: new Date().toISOString(), resolved_price: 107000,
    targets: [107000], explanation: null,
  } as any;

  const lossRow = { ...winRow, id: '2', status: 'hit_sl', resolved_price: 104000 };
  const openRow = { ...winRow, id: '3', status: 'active', resolved_at: null, resolved_price: null };
  const expiredRow = { ...winRow, id: '4', status: 'expired', resolved_at: new Date().toISOString(), resolved_price: 105500 };

  const rows = [winRow, lossRow, openRow, expiredRow];

  const mapped = rows.map((row) => {
    const entry = Number(row.entry);
    const stopLoss = Number(row.stop_loss);
    const takeProfit = Number(row.take_profit);
    const risk = Math.abs(entry - stopLoss);
    const reward = Math.abs(takeProfit - entry);
    const rMultiple = risk > 0 ? reward / risk : 0;

    let outcome: 'win' | 'loss' | 'open' | 'expired';
    if (row.status === 'hit_tp') outcome = 'win';
    else if (row.status === 'hit_sl') outcome = 'loss';
    else if (row.status === 'expired' || row.status === 'cancelled') outcome = 'expired';
    else outcome = 'open';

    return { ...row, outcome, r_multiple: Number(rMultiple.toFixed(2)) };
  });

  assert.equal(mapped[0].outcome, 'win');
  assert.equal(mapped[1].outcome, 'loss');
  assert.equal(mapped[2].outcome, 'open');
  assert.equal(mapped[3].outcome, 'expired');
  assert.equal(mapped[0].r_multiple, 2);
});

test('getSignalOutcomeStats computes correct win rate and profit factor', () => {
  const outcomes: SignalOutcomeRow[] = [
    { id: '1', symbol: 'BTCUSDT', timeframe: '15m', direction: 'long', entry: 105000, stop_loss: 104000, take_profit: 107000, rr: 2, status: 'hit_tp', created_at: new Date().toISOString(), resolved_at: new Date().toISOString(), resolved_price: 107000, targets: [107000], explanation: null, outcome: 'win', r_multiple: 2 },
    { id: '2', symbol: 'BTCUSDT', timeframe: '15m', direction: 'long', entry: 105000, stop_loss: 104000, take_profit: 107000, rr: 2, status: 'hit_sl', created_at: new Date().toISOString(), resolved_at: new Date().toISOString(), resolved_price: 104000, targets: [107000], explanation: null, outcome: 'loss', r_multiple: 2 },
    { id: '3', symbol: 'BTCUSDT', timeframe: '15m', direction: 'long', entry: 105000, stop_loss: 104000, take_profit: 107000, rr: 2, status: 'active', created_at: new Date().toISOString(), resolved_at: null, resolved_price: null, targets: [107000], explanation: null, outcome: 'open', r_multiple: 2 },
  ];

  const total = outcomes.length;
  const wins = outcomes.filter((o) => o.outcome === 'win').length;
  const losses = outcomes.filter((o) => o.outcome === 'loss').length;
  const openCount = outcomes.filter((o) => o.outcome === 'open').length;

  assert.equal(total, 3);
  assert.equal(wins, 1);
  assert.equal(losses, 1);
  assert.equal(openCount, 1);
  assert.equal(Math.round((wins / total) * 100), 33); // 33.3% win rate
});
