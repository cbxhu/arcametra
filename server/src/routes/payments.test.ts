import test from 'node:test';
import assert from 'node:assert/strict';
import { toMicroUsdt, verifyUsdtTransaction } from './payments.js';

const wallet = '0x1111111111111111111111111111111111111111';
const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const recipientTopic = `0x${wallet.slice(2).toLowerCase().padStart(64, '0')}`;

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

test('verifies ERC20 USDT only after 12 confirmations and matches recipient', async () => {
  const responses = [
    { result: {
      status: '0x1',
      blockNumber: '0x10',
      logs: [{
        address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
        topics: [transferTopic, `0x${'2'.repeat(64)}`, recipientTopic],
        data: '0x989680',
      }],
    } },
    { result: '0x1b' },
  ];
  const fetcher = (async () => jsonResponse(responses.shift())) as typeof fetch;
  const result = await verifyUsdtTransaction('erc20', `0x${'a'.repeat(64)}`, wallet, fetcher);
  assert.equal(result.amount, '10');
  assert.equal(result.confirmations, 12);
  assert.equal(result.recipient, wallet);
});

test('rejects EVM transfers below the required confirmation threshold', async () => {
  const responses = [
    { result: {
      status: '0x1',
      blockNumber: '0x10',
      logs: [{
        address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
        topics: [transferTopic, `0x${'2'.repeat(64)}`, recipientTopic],
        data: '0x989680',
      }],
    } },
    { result: '0x15' },
  ];
  const fetcher = (async () => jsonResponse(responses.shift())) as typeof fetch;
  await assert.rejects(
    verifyUsdtTransaction('erc20', `0x${'b'.repeat(64)}`, wallet, fetcher),
    /not final yet/,
  );
});

test('rejects a transaction without a USDT transfer to the configured wallet', async () => {
  const responses = [
    { result: { status: '0x1', blockNumber: '0x10', logs: [] } },
    { result: '0x30' },
  ];
  const fetcher = (async () => jsonResponse(responses.shift())) as typeof fetch;
  await assert.rejects(
    verifyUsdtTransaction('erc20', `0x${'c'.repeat(64)}`, wallet, fetcher),
    /No USDT transfer/,
  );
});

test('rejects malformed transaction hashes before making a provider request', async () => {
  let called = false;
  const fetcher = (async () => {
    called = true;
    return jsonResponse({});
  }) as typeof fetch;
  await assert.rejects(
    verifyUsdtTransaction('bep20', 'not-a-hash', wallet, fetcher),
    /valid EVM transaction hash/,
  );
  assert.equal(called, false);
});

test('matches invoice amounts at six USDT decimals without floating-point rounding', () => {
  assert.equal(toMicroUsdt('10.000001'), 10_000_001n);
  assert.equal(toMicroUsdt('50'), 50_000_000n);
  assert.equal(toMicroUsdt('10.000001000000'), 10_000_001n);
  assert.equal(toMicroUsdt('10.000001000001'), null);
  assert.equal(toMicroUsdt('10.0000011'), null);
  assert.equal(toMicroUsdt('invalid'), null);
});

test('rejects multiple matching EVM transfers instead of combining them', async () => {
  const transfer = {
    address: '0xdac17f958d2ee523a2206206994597c13d831ec7',
    topics: [transferTopic, `0x${'2'.repeat(64)}`, recipientTopic],
    data: '0x4c4b40',
  };
  const responses = [
    { result: { status: '0x1', blockNumber: '0x10', logs: [transfer, transfer] } },
    { result: '0x30' },
  ];
  const fetcher = (async () => jsonResponse(responses.shift())) as typeof fetch;
  await assert.rejects(
    verifyUsdtTransaction('erc20', `0x${'d'.repeat(64)}`, wallet, fetcher),
    /multiple USDT transfers/,
  );
});
