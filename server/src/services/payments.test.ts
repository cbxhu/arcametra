import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  evaluateTransferAgainstInvoices,
  generateUniqueAmountUsdt,
  NETWORK_CONFIGS,
  parseBscRpcLogs,
  parseDecimalToAttounits,
  parseEtherscanTokenTransfers,
  parseTronGridTransfers,
  runPaymentWatcher,
  scaleBaseUnitsTo18,
  type InvoiceRow,
} from './payments.js';

const WALLET_EVM = '0x1111111111111111111111111111111111111111';
const WALLET_TRON = 'T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb';

function makeInvoice(overrides: Partial<InvoiceRow> = {}): InvoiceRow {
  return {
    id: 'inv-1',
    user_id: 'user-1',
    plan: 'pro',
    network: 'bep20',
    amount_usdt: 10.0137,
    wallet: WALLET_EVM,
    status: 'pending',
    expires_at: '2026-12-06T20:30:00.000Z',
    tx_hash: null,
    created_at: '2026-12-06T20:00:00.000Z',
    ...overrides,
  };
}

test('generateUniqueAmountUsdt generates a 4-decimal amount strictly above base USD price', () => {
  for (let i = 0; i < 20; i += 1) {
    const raw = generateUniqueAmountUsdt(10);
    const num = Number(raw);
    assert.ok(num > 10 && num < 11);
    const attounits = parseDecimalToAttounits(raw);
    assert.equal(attounits % 10n ** 14n, 0n);
  }
});

test('scaleBaseUnitsTo18 compares 6-decimal and 18-decimal USDT amounts without float drift', () => {
  const fromErc20 = scaleBaseUnitsTo18('10013700', 6);
  const fromBep20 = scaleBaseUnitsTo18('10013700000000000000', 18);
  const fromInvoice = parseDecimalToAttounits(10.0137);
  assert.equal(fromErc20, fromInvoice);
  assert.equal(fromBep20, fromInvoice);

  // 1 attounit dust difference on BEP20 must NOT match 10.0137
  const offByOneWei = scaleBaseUnitsTo18('10013700000000000001', 18);
  assert.notEqual(offByOneWei, fromInvoice);
});

test('parseEtherscanTokenTransfers filters contract, recipient, failed txs, and empty results', () => {
  const empty = parseEtherscanTokenTransfers(
    { status: '0', message: 'No transactions found', result: [] },
    'bep20',
    WALLET_EVM,
  );
  assert.deepEqual(empty, []);

  const parsed = parseEtherscanTokenTransfers(
    {
      status: '1',
      message: 'OK',
      result: [
        {
          hash: '0xvalid',
          timeStamp: '1796587800',
          from: '0x2222222222222222222222222222222222222222',
          to: WALLET_EVM.toUpperCase(),
          contractAddress: NETWORK_CONFIGS.bep20.contractAddress.toLowerCase(),
          value: '10013700000000000000',
          tokenDecimal: '18',
          confirmations: '20',
          isError: '0',
        },
        {
          hash: '0xwrongtoken',
          timeStamp: '1796587800',
          from: '0x2222222222222222222222222222222222222222',
          to: WALLET_EVM,
          contractAddress: '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
          value: '10013700000000000000',
          tokenDecimal: '18',
          confirmations: '20',
          isError: '0',
        },
        {
          hash: '0xfailedtx',
          timeStamp: '1796587800',
          from: '0x2222222222222222222222222222222222222222',
          to: WALLET_EVM,
          contractAddress: NETWORK_CONFIGS.bep20.contractAddress,
          value: '10013700000000000000',
          tokenDecimal: '18',
          confirmations: '20',
          isError: '1',
        },
      ],
    },
    'bep20',
    WALLET_EVM,
  );

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].txHash, '0xvalid');
  assert.equal(parsed[0].amountDisplay, '10.0137');
  assert.equal(parsed[0].confirmations, 20);
});

test('parseTronGridTransfers validates Transfer type, TRC20 contract, and recipient', () => {
  const parsed = parseTronGridTransfers(
    {
      success: true,
      data: [
        {
          transaction_id: 'tron-valid',
          type: 'Transfer',
          block_timestamp: 1796587800000,
          from: 'TFrom111111111111111111111111111111',
          to: WALLET_TRON,
          value: '50241800',
          token_info: {
            address: NETWORK_CONFIGS.trc20.contractAddress,
            decimals: 6,
          },
        },
        {
          transaction_id: 'tron-approval',
          type: 'Approval',
          block_timestamp: 1796587800000,
          from: 'TFrom111111111111111111111111111111',
          to: WALLET_TRON,
          value: '50241800',
          token_info: {
            address: NETWORK_CONFIGS.trc20.contractAddress,
            decimals: 6,
          },
        },
      ],
    },
    WALLET_TRON,
  );

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].txHash, 'tron-valid');
  assert.equal(parsed[0].amountDisplay, '50.2418');
  assert.equal(parsed[0].confirmations, NETWORK_CONFIGS.trc20.minConfirmations);
});

test('parseBscRpcLogs decodes 18-decimal BEP20 USDT logs and filters invalid/removed entries', () => {
  const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const fromTopic = '0x0000000000000000000000002222222222222222222222222222222222222222';
  const toTopic = '0x0000000000000000000000001111111111111111111111111111111111111111';
  const otherTopic = '0x0000000000000000000000009999999999999999999999999999999999999999';
  const valueHex = `0x${parseDecimalToAttounits('10.0137').toString(16)}`;
  const blockMap = new Map<number, number>([[1000, 1796587800000]]);

  const parsed = parseBscRpcLogs(
    [
      {
        address: NETWORK_CONFIGS.bep20.contractAddress.toLowerCase(),
        topics: [transferTopic, fromTopic, toTopic],
        data: valueHex,
        blockNumber: '0x3e8', // 1000
        transactionHash: '0xbsc-valid',
        removed: false,
      },
      {
        address: NETWORK_CONFIGS.bep20.contractAddress,
        topics: [transferTopic, fromTopic, toTopic],
        data: valueHex,
        blockNumber: '0x3e8',
        transactionHash: '0xbsc-removed',
        removed: true,
      },
      {
        address: NETWORK_CONFIGS.bep20.contractAddress,
        topics: [transferTopic, fromTopic, otherTopic],
        data: valueHex,
        blockNumber: '0x3e8',
        transactionHash: '0xbsc-other-recipient',
        removed: false,
      },
      {
        address: '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
        topics: [transferTopic, fromTopic, toTopic],
        data: valueHex,
        blockNumber: '0x3e8',
        transactionHash: '0xbsc-wrong-token',
        removed: false,
      },
    ],
    WALLET_EVM,
    1025,
    blockMap,
  );

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].txHash, '0xbsc-valid');
  assert.equal(parsed[0].amountDisplay, '10.0137');
  assert.equal(parsed[0].confirmations, 25);
  assert.equal(parsed[0].timestampMs, 1796587800000);
});

test('evaluateTransferAgainstInvoices enforces exact amount, window, confirmations, and review rules', () => {
  const inv = makeInvoice();
  const baseTx = {
    network: 'bep20' as const,
    txHash: '0xtx1',
    from: '0xsender',
    to: WALLET_EVM,
    contractAddress: NETWORK_CONFIGS.bep20.contractAddress,
    amount18: parseDecimalToAttounits('10.0137'),
    amountDisplay: '10.0137',
    timestampMs: Date.parse('2026-12-06T20:10:00.000Z'),
    confirmations: 15,
  };

  assert.equal(evaluateTransferAgainstInvoices(baseTx, [inv], 15).type, 'paid');

  // Insufficient confirmations waits
  assert.equal(
    evaluateTransferAgainstInvoices({ ...baseTx, confirmations: 4 }, [inv], 15).type,
    'pending_confirmations',
  );

  // Late payment goes to review
  const lateOutcome = evaluateTransferAgainstInvoices(
    { ...baseTx, timestampMs: Date.parse('2026-12-06T20:35:00.000Z') },
    [inv],
    15,
  );
  assert.equal(lateOutcome.type, 'review');

  // Wrong amount against single pending invoice goes to review
  const wrongAmountOutcome = evaluateTransferAgainstInvoices(
    { ...baseTx, amount18: parseDecimalToAttounits('10.0000'), amountDisplay: '10' },
    [inv],
    15,
  );
  assert.equal(wrongAmountOutcome.type, 'review');

  // Historical transfer before invoice creation is ignored
  const oldTxOutcome = evaluateTransferAgainstInvoices(
    { ...baseTx, timestampMs: Date.parse('2026-12-06T19:00:00.000Z') },
    [inv],
    15,
  );
  assert.equal(oldTxOutcome.type, 'ignore');
});

test('runPaymentWatcher pays matching invoice once, activates plan, routes wrong/late to review, and expires overdue', async () => {
  const invoices: InvoiceRow[] = [
    makeInvoice({
      id: 'inv-paid',
      user_id: 'user-paid',
      plan: 'pro',
      network: 'trc20',
      wallet: WALLET_TRON,
      amount_usdt: 10.0137,
      created_at: '2026-12-06T20:00:00.000Z',
      expires_at: '2026-12-06T20:30:00.000Z',
    }),
    makeInvoice({
      id: 'inv-wrong',
      user_id: 'user-wrong',
      plan: 'max',
      network: 'bep20',
      wallet: WALLET_EVM,
      amount_usdt: 50.1111,
      created_at: '2026-12-06T20:00:00.000Z',
      expires_at: '2026-12-06T20:30:00.000Z',
    }),
    makeInvoice({
      id: 'inv-expire',
      user_id: 'user-expire',
      plan: 'pro',
      network: 'erc20',
      wallet: WALLET_EVM,
      amount_usdt: 10.9999,
      created_at: '2026-12-06T19:00:00.000Z',
      expires_at: '2026-12-06T19:30:00.000Z',
    }),
  ];

  const payments: Array<{ invoice_id: string | null; tx_hash: string; amount: string }> = [];
  const profiles = new Map<string, { id: string; plan: string; plan_expires_at: string | null }>([
    ['user-paid', { id: 'user-paid', plan: 'free', plan_expires_at: null }],
    ['user-wrong', { id: 'user-wrong', plan: 'free', plan_expires_at: null }],
  ]);

  const mockSupabase = {
    from(table: string) {
      if (table === 'invoices') {
        return {
          select(cols: string) {
            if (cols === 'tx_hash') {
              return {
                in(_col: string, hashes: string[]) {
                  const rows = invoices
                    .filter((i) => i.tx_hash && hashes.includes(i.tx_hash))
                    .map((i) => ({ tx_hash: i.tx_hash }));
                  return Promise.resolve({ data: rows, error: null });
                },
              };
            }
            return {
              in(_col: string, statuses: string[]) {
                const filtered = invoices.filter((i) => statuses.includes(i.status));
                return {
                  limit() {
                    return Promise.resolve({ data: filtered.map((r) => ({ ...r })), error: null });
                  },
                  gte() {
                    return {
                      order() {
                        return Promise.resolve({ data: filtered.map((r) => ({ ...r })), error: null });
                      },
                    };
                  },
                };
              },
            };
          },
          update(payload: Record<string, unknown>) {
            const filters: Record<string, unknown> = {};
            const builder = {
              eq(col: string, val: unknown) {
                filters[col] = val;
                return builder;
              },
              is(col: string, val: unknown) {
                filters[col] = val;
                return builder;
              },
              in(col: string, vals: unknown[]) {
                filters[`in:${col}`] = vals;
                const updated = invoices.filter((inv) => {
                  if (filters.id && inv.id !== filters.id) return false;
                  const statusVals = filters['in:status'] as string[] | undefined;
                  if (statusVals && !statusVals.includes(inv.status)) return false;
                  return true;
                });
                for (const inv of updated) {
                  Object.assign(inv, payload);
                }
                return Promise.resolve({ error: null });
              },
              lte(col: string, iso: string) {
                filters[`lte:${col}`] = iso;
                return builder;
              },
              limit(_n: number) {
                return builder;
              },
              select() {
                const matched = invoices.filter((inv) => {
                  if (filters.id && inv.id !== filters.id) return false;
                  if (filters.status && inv.status !== filters.status) return false;
                  if ('tx_hash' in filters && inv.tx_hash !== filters.tx_hash) return false;
                  const lteExp = filters['lte:expires_at'] as string | undefined;
                  if (lteExp && inv.expires_at > lteExp) return false;
                  return true;
                });
                for (const inv of matched) {
                  Object.assign(inv, payload);
                }
                return {
                  maybeSingle() {
                    return Promise.resolve({ data: matched[0] ? { ...matched[0] } : null, error: null });
                  },
                  then(resolve: (val: unknown) => void) {
                    resolve({ data: matched.map((m) => ({ id: m.id })), error: null });
                  },
                };
              },
            };
            return builder;
          },
        };
      }

      if (table === 'payments') {
        return {
          select() {
            return {
              in(_col: string, hashes: string[]) {
                const rows = payments.filter((p) => hashes.includes(p.tx_hash));
                return Promise.resolve({ data: rows, error: null });
              },
            };
          },
          insert(row: { invoice_id: string | null; tx_hash: string; amount: string }) {
            if (payments.some((p) => p.tx_hash === row.tx_hash)) {
              return Promise.resolve({ error: { code: '23505', message: 'duplicate' } });
            }
            payments.push(row);
            return Promise.resolve({ error: null });
          },
        };
      }

      if (table === 'profiles') {
        return {
          select() {
            return {
              eq(_col: string, id: string) {
                return {
                  maybeSingle() {
                    return Promise.resolve({ data: profiles.get(id) ?? null, error: null });
                  },
                };
              },
            };
          },
          update(payload: { plan: string; plan_expires_at: string }) {
            return {
              eq(_col: string, id: string) {
                const current = profiles.get(id);
                if (current) {
                  current.plan = payload.plan;
                  current.plan_expires_at = payload.plan_expires_at;
                }
                return Promise.resolve({ error: null });
              },
            };
          },
        };
      }

      throw new Error(`Unexpected table ${table}`);
    },
  } as unknown as SupabaseClient;

  const now = new Date('2026-12-06T20:15:00.000Z');
  const fetchTransfers = async (network: 'bep20' | 'trc20' | 'erc20') => {
    if (network === 'trc20') {
      return [
        {
          network: 'trc20' as const,
          txHash: 'tron-hash-1',
          from: 'TSender',
          to: WALLET_TRON,
          contractAddress: NETWORK_CONFIGS.trc20.contractAddress,
          amount18: parseDecimalToAttounits('10.0137'),
          amountDisplay: '10.0137',
          timestampMs: Date.parse('2026-12-06T20:10:00.000Z'),
          confirmations: 19,
        },
      ];
    }
    if (network === 'bep20') {
      return [
        {
          network: 'bep20' as const,
          txHash: 'bsc-wrong-1',
          from: '0xsender',
          to: WALLET_EVM,
          contractAddress: NETWORK_CONFIGS.bep20.contractAddress,
          amount18: parseDecimalToAttounits('50.0000'),
          amountDisplay: '50',
          timestampMs: Date.parse('2026-12-06T20:12:00.000Z'),
          confirmations: 20,
        },
      ];
    }
    return [];
  };

  const firstRun = await runPaymentWatcher(mockSupabase, {
    now,
    wallets: { trc20: WALLET_TRON, bep20: WALLET_EVM, erc20: WALLET_EVM },
    fetchTransfers,
  });

  assert.equal(firstRun.matchedPaid, 1);
  assert.equal(firstRun.markedReview, 1);
  assert.equal(firstRun.expiredCount, 1);
  assert.equal(invoices.find((i) => i.id === 'inv-paid')?.status, 'paid');
  assert.equal(invoices.find((i) => i.id === 'inv-wrong')?.status, 'review');
  assert.equal(invoices.find((i) => i.id === 'inv-expire')?.status, 'expired');
  assert.equal(profiles.get('user-paid')?.plan, 'pro');
  assert.equal(profiles.get('user-wrong')?.plan, 'free');
  assert.equal(payments.length, 2);

  // Second run with identical chain response must be completely idempotent
  const secondRun = await runPaymentWatcher(mockSupabase, {
    now,
    wallets: { trc20: WALLET_TRON, bep20: WALLET_EVM, erc20: WALLET_EVM },
    fetchTransfers,
  });

  assert.equal(secondRun.matchedPaid, 0);
  assert.equal(secondRun.markedReview, 0);
  assert.equal(secondRun.expiredCount, 0);
  assert.equal(payments.length, 2);
});
