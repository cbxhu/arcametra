import crypto from 'node:crypto';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { clearProfileCache } from '../lib/profileCache.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

export type UsdtNetwork = 'bep20' | 'erc20' | 'trc20';
export type PaidTier = 'pro' | 'max';

export function toMicroUsdt(value: string): bigint | null {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > 6 && /[1-9]/.test(fraction.slice(6))) return null;
  return BigInt(whole) * 1_000_000n + BigInt((fraction.slice(0, 6) + '000000').slice(0, 6));
}

const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const EVM_USDT: Record<'bep20' | 'erc20', { contract: string; decimals: number; confirmations: number }> = {
  bep20: { contract: '0x55d398326f99059ff775485246999027b3197955', decimals: 18, confirmations: 15 },
  erc20: { contract: '0xdac17f958d2ee523a2206206994597c13d831ec7', decimals: 6, confirmations: 12 },
};
const TRON_USDT_CONTRACT = 'a614f803b6fd780986a42c78ec9c7f77e6ded13';

interface ChainPayment {
  amount: string;
  confirmations: number;
  recipient: string;
}

export interface PaymentsRouteDeps {
  supabase?: SupabaseClient | null;
  fetcher?: typeof fetch;
  now?: () => Date;
}

function parseUnits(value: string, decimals: number): bigint {
  if (!/^\d+(?:\.\d+)?$/.test(value)) throw new Error('Invalid decimal amount');
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > decimals) throw new Error('Amount precision exceeds token decimals');
  return BigInt(whole) * (10n ** BigInt(decimals)) + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
}

function formatUnits(value: bigint, decimals: number): string {
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const fraction = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

async function postJson<T>(url: string, body: unknown, fetcher: typeof fetch, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetcher(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Blockchain provider returned HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

async function verifyEvmPayment(
  network: 'bep20' | 'erc20',
  txHash: string,
  wallet: string,
  fetcher: typeof fetch,
): Promise<ChainPayment> {
  if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) throw new Error(`Invalid ${network.toUpperCase()} receiving wallet configuration`);
  const config = EVM_USDT[network];
  const rpc = network === 'bep20' ? env.bscRpcUrl : env.ethereumRpcUrl;
  const receiptResult = await postJson<{ result?: any; error?: { message?: string } }>(
    rpc,
    { jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [txHash] },
    fetcher,
  );
  if (receiptResult.error) throw new Error(receiptResult.error.message ?? 'Blockchain receipt lookup failed');
  const receipt = receiptResult.result;
  if (!receipt) throw new Error('Transaction not found yet. Wait for it to appear on-chain.');
  if (receipt.status !== '0x1') throw new Error('Transaction failed on-chain.');

  const latestResult = await postJson<{ result?: string; error?: { message?: string } }>(
    rpc,
    { jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] },
    fetcher,
  );
  if (latestResult.error) throw new Error(latestResult.error.message ?? 'Latest block lookup failed');
  if (!latestResult.result) throw new Error('Unable to read latest block height');
  const confirmations = Number(BigInt(latestResult.result) - BigInt(receipt.blockNumber) + 1n);
  if (confirmations < config.confirmations) {
    throw new Error(`Payment is not final yet (${Math.max(0, confirmations)}/${config.confirmations} confirmations).`);
  }

  const expectedRecipient = wallet.slice(2).toLowerCase().padStart(64, '0');
  const matchingLogs = (receipt.logs ?? []).filter((log: any) => {
    if (String(log.address).toLowerCase() !== config.contract.toLowerCase()) return false;
    const topics: string[] = log.topics ?? [];
    return String(topics[0] ?? '').toLowerCase() === TRANSFER_TOPIC
      && String(topics[2] ?? '').slice(-64).toLowerCase() === expectedRecipient;
  });
  if (matchingLogs.length === 0) throw new Error('No USDT transfer to the configured receiving wallet was found in this transaction.');
  if (matchingLogs.length !== 1) throw new Error('This transaction contains multiple USDT transfers to the receiving wallet. Send the exact invoice amount in one transfer.');
  const transferData = matchingLogs[0].data;
  if (typeof transferData !== 'string' || !/^0x[0-9a-f]+$/i.test(transferData)) throw new Error('The USDT transfer amount could not be read.');
  const amount = formatUnits(BigInt(transferData), config.decimals);
  if (toMicroUsdt(amount) === null) throw new Error('The USDT transfer amount has unsupported precision.');
  return { amount, confirmations, recipient: wallet };
}

function base58Decode(value: string): Buffer {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let number = 0n;
  for (const char of value) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) throw new Error('Invalid TRON wallet address');
    number = number * 58n + BigInt(digit);
  }
  let hex = number.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  let decoded = number === 0n ? Buffer.alloc(0) : Buffer.from(hex, 'hex');
  let zeros = 0;
  while (value[zeros] === '1') zeros += 1;
  decoded = Buffer.concat([Buffer.alloc(zeros), decoded]);
  return decoded;
}

function tronAddressPayload(address: string): string {
  const decoded = base58Decode(address);
  if (decoded.length !== 25) throw new Error('Invalid TRON wallet address length');
  const payload = decoded.subarray(0, 21);
  const checksum = decoded.subarray(21);
  const first = crypto.createHash('sha256').update(payload).digest();
  const expected = crypto.createHash('sha256').update(first).digest().subarray(0, 4);
  if (!crypto.timingSafeEqual(checksum, expected) || payload[0] !== 0x41) {
    throw new Error('Invalid TRON wallet address checksum');
  }
  return payload.subarray(1).toString('hex').toLowerCase();
}

async function verifyTronPayment(txHash: string, wallet: string, fetcher: typeof fetch): Promise<ChainPayment> {
  const recipientHex = tronAddressPayload(wallet);
  const headers: Record<string, string> = {};
  if (env.tronGridApiKey) headers['TRON-PRO-API-KEY'] = env.tronGridApiKey;
  const info = await postJson<any>(
    'https://api.trongrid.io/walletsolidity/gettransactioninfobyid',
    { value: txHash },
    fetcher,
    headers,
  );
  if (!info?.id) throw new Error('Transaction not found in TRON solidified blocks yet.');
  if (info.result === 'FAILED' || info.receipt?.result === 'REVERT') throw new Error('Transaction failed on-chain.');

  const matchingLogs = (info.log ?? []).filter((log: any) => {
    const contract = String(log.address ?? '').replace(/^41/i, '').toLowerCase();
    const topics: string[] = log.topics ?? [];
    return contract === TRON_USDT_CONTRACT
      && String(topics[0] ?? '').toLowerCase() === TRANSFER_TOPIC.slice(2)
      && String(topics[2] ?? '').slice(-40).toLowerCase() === recipientHex;
  });
  if (matchingLogs.length === 0) throw new Error('No USDT TRC20 transfer to the configured receiving wallet was found.');
  if (matchingLogs.length !== 1) throw new Error('This transaction contains multiple USDT transfers to the receiving wallet. Send the exact invoice amount in one transfer.');
  const transferData = matchingLogs[0].data;
  if (typeof transferData !== 'string' || !/^[0-9a-f]+$/i.test(transferData)) throw new Error('The TRC20 transfer amount could not be read.');
  const amount = formatUnits(BigInt(`0x${transferData}`), 6);
  return { amount, confirmations: 1, recipient: wallet };
}

export async function verifyUsdtTransaction(
  network: UsdtNetwork,
  txHash: string,
  wallet: string,
  fetcher: typeof fetch = fetch,
): Promise<ChainPayment> {
  if (network === 'trc20') {
    if (!/^[a-fA-F0-9]{64}$/.test(txHash)) throw new Error('Enter a valid TRON transaction ID.');
    return verifyTronPayment(txHash, wallet, fetcher);
  }
  if (!/^0x[a-fA-F0-9]{64}$/.test(txHash)) throw new Error('Enter a valid EVM transaction hash.');
  return verifyEvmPayment(network, txHash, wallet, fetcher);
}

function walletFor(network: UsdtNetwork): string {
  if (network === 'bep20') return env.usdtBep20Wallet;
  if (network === 'erc20') return env.usdtErc20Wallet;
  return env.usdtTrc20Wallet;
}

export async function activateCryptoPayment(
  supabase: SupabaseClient,
  paymentId: string,
): Promise<{ status: 'activated'; expires_at: string }> {
  const { data, error } = await supabase.rpc('activate_crypto_subscription', {
    p_payment_id: paymentId,
  });
  if (error) throw new Error(error.message || 'Subscription activation failed.');
  if (!data || data.status !== 'activated' || typeof data.expires_at !== 'string') {
    throw new Error('Subscription activation returned an invalid result.');
  }
  return data as { status: 'activated'; expires_at: string };
}

export function createPaymentsRouter(deps: PaymentsRouteDeps = {}) {
  const router = express.Router();
  const supabase = deps.supabase ?? getSupabaseAdmin();
  const fetcher = deps.fetcher ?? fetch;
  const now = deps.now ?? (() => new Date());

  router.get('/payments/config', (_req, res) => {
    res.json({
      networks: [
        { id: 'bep20', label: 'BNB Smart Chain (BEP20)', wallet: env.usdtBep20Wallet, confirmations: 15 },
        { id: 'erc20', label: 'Ethereum (ERC20)', wallet: env.usdtErc20Wallet, confirmations: 12 },
        { id: 'trc20', label: 'TRON (TRC20)', wallet: env.usdtTrc20Wallet, confirmations: 1 },
      ],
      prices: { pro: env.priceProUsd, max: env.priceMaxUsd },
      currency: 'USDT',
    });
  });

  router.get('/payments/history', async (req: AuthenticatedRequest, res) => {
    if (!supabase || !req.user) {
      res.status(503).json({ error: 'payments_unavailable' });
      return;
    }
    const { data, error } = await supabase
      .from('crypto_payments')
      .select('id, tier, network, tx_hash, amount_usdt, confirmations, status, paid_at')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) {
      res.status(500).json({ error: 'payment_history_unavailable' });
      return;
    }
    res.json({ payments: data ?? [] });
  });

  router.post('/payments/invoices', async (req: AuthenticatedRequest, res) => {
    if (!supabase || !req.user) {
      res.status(503).json({ error: 'payments_unavailable' });
      return;
    }
    const { tier, network } = req.body as { tier?: unknown; network?: unknown };
    if (tier !== 'pro' && tier !== 'max') {
      res.status(400).json({ error: 'invalid_plan', message: 'Choose Pro or Max.' });
      return;
    }
    if (network !== 'bep20' && network !== 'erc20' && network !== 'trc20') {
      res.status(400).json({ error: 'invalid_network', message: 'Choose BEP20, ERC20 or TRC20.' });
      return;
    }
    const wallet = walletFor(network);
    if (!wallet) {
      res.status(503).json({ error: 'wallet_not_configured', message: 'Payments on this network are not configured yet.' });
      return;
    }

    const baseUnits = BigInt(Math.round((tier === 'pro' ? env.priceProUsd : env.priceMaxUsd) * 1_000_000));
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const amount = formatUnits(baseUnits + BigInt(crypto.randomInt(1, 999_999)), 6);
      const expiresAt = new Date(now().getTime() + 30 * 60 * 1000).toISOString();
      const { data, error } = await supabase
        .from('crypto_payment_invoices')
        .insert({
          user_id: req.user.id,
          tier,
          network,
          amount_usdt: amount,
          wallet,
          status: 'pending',
          expires_at: expiresAt,
        })
        .select('id, tier, network, amount_usdt, wallet, expires_at')
        .single();
      if (!error && data) {
        res.status(201).json({ invoice: data });
        return;
      }
      if (error?.code !== '23505') {
        res.status(500).json({ error: 'invoice_create_failed', message: 'Unable to create a payment request.' });
        return;
      }
    }
    res.status(503).json({ error: 'invoice_amount_unavailable', message: 'Unable to reserve a unique payment amount. Please retry.' });
  });

  router.post('/payments/activation/retry', async (req: AuthenticatedRequest, res) => {
    if (!supabase || !req.user) {
      res.status(503).json({ error: 'payments_unavailable' });
      return;
    }
    const { paymentId } = req.body as { paymentId?: unknown };
    if (typeof paymentId !== 'string' || paymentId.length > 64) {
      res.status(400).json({ error: 'invalid_payment', message: 'Payment reference is invalid.' });
      return;
    }
    const { data: payment, error: paymentReadError } = await supabase
      .from('crypto_payments')
      .select('id, user_id, tier, network, amount_usdt, tx_hash, confirmations, recipient_wallet, status')
      .eq('id', paymentId)
      .eq('user_id', req.user.id)
      .maybeSingle<{ id: string; user_id: string; tier: PaidTier; network: UsdtNetwork; amount_usdt: string; tx_hash: string; confirmations: number; recipient_wallet: string; status: string }>();
    if (paymentReadError) {
      res.status(500).json({ error: 'payment_lookup_failed', message: 'Unable to load this payment.' });
      return;
    }
    if (!payment) {
      res.status(404).json({ error: 'payment_not_found', message: 'Payment record not found.' });
      return;
    }
    if (payment.status === 'activated') {
      const { data: profile } = await supabase.from('profiles').select('plan_expires_at').eq('id', req.user.id).maybeSingle<{ plan_expires_at: string | null }>();
      clearProfileCache(req.user.id);
      res.json({ ok: true, tier: payment.tier, expiresAt: profile?.plan_expires_at ?? null, alreadyActive: true });
      return;
    }
    if (payment.status !== 'activation_pending' && payment.status !== 'confirmed') {
      res.status(409).json({ error: 'payment_not_pending', message: 'This payment is not awaiting activation.' });
      return;
    }
    try {
      const activation = await activateCryptoPayment(supabase, payment.id);
      await supabase.from('user_audit_log').insert({
        user_id: req.user.id,
        user_email: req.user.email,
        event_type: 'crypto_subscription_payment',
        plan: payment.tier,
        amount_minor: Math.round(Number(payment.amount_usdt) * 100),
        currency: 'USDT',
        payment_id: payment.tx_hash,
        subscription_id: payment.id,
        status: 'confirmed',
        metadata: { network: payment.network, confirmations: payment.confirmations, recipient: payment.recipient_wallet, activation_retry: true },
      });
      clearProfileCache(req.user.id);
      res.json({ ok: true, tier: payment.tier, expiresAt: activation.expires_at });
    } catch {
      res.status(202).json({
        error: 'activation_pending',
        paymentId: payment.id,
        message: 'Your payment remains verified. Activation is still pending; please retry shortly. Do not send another payment.',
      });
    }
  });

  router.post('/payments/verify', async (req: AuthenticatedRequest, res) => {
    if (!supabase || !req.user) {
      res.status(503).json({ error: 'payments_unavailable' });
      return;
    }
    const { invoiceId, txHash } = req.body as { invoiceId?: unknown; txHash?: unknown };
    if (typeof invoiceId !== 'string' || invoiceId.length > 64) {
      res.status(400).json({ error: 'invalid_invoice', message: 'Create a payment request first.' });
      return;
    }
    if (typeof txHash !== 'string' || txHash.length > 100) {
      res.status(400).json({ error: 'invalid_transaction', message: 'Enter a valid transaction hash.' });
      return;
    }

    const { data: invoice, error: invoiceReadError } = await supabase
      .from('crypto_payment_invoices')
      .select('id, tier, network, amount_usdt, wallet, status, expires_at')
      .eq('id', invoiceId)
      .eq('user_id', req.user.id)
      .maybeSingle<{ id: string; tier: PaidTier; network: UsdtNetwork; amount_usdt: string; wallet: string; status: string; expires_at: string }>();
    if (invoiceReadError) {
      res.status(500).json({ error: 'invoice_lookup_failed' });
      return;
    }
    if (!invoice) {
      res.status(404).json({ error: 'invoice_not_found', message: 'Payment request not found.' });
      return;
    }
    if (invoice.status === 'paid') {
      res.status(409).json({ error: 'invoice_already_paid', message: 'This payment request has already been used.' });
      return;
    }
    // Keep expired invoices matchable for 24 hours so a transfer delayed by
    // network congestion can still be credited when the customer submits its TXID.
    const invoiceExpiry = Date.parse(invoice.expires_at);
    const latePaymentDeadline = invoiceExpiry + 24 * 60 * 60 * 1000;
    if (!Number.isFinite(invoiceExpiry) || now().getTime() > latePaymentDeadline) {
      if (invoice.status === 'pending') {
        await supabase.from('crypto_payment_invoices').update({ status: 'expired' }).eq('id', invoice.id).eq('status', 'pending');
      }
      res.status(410).json({ error: 'invoice_expired', message: 'The 24-hour late-payment matching window has passed. Contact support with your transaction ID.' });
      return;
    }

    let verified: ChainPayment;
    try {
      verified = await verifyUsdtTransaction(invoice.network, txHash.trim(), invoice.wallet, fetcher);
    } catch (error) {
      res.status(422).json({
        error: 'payment_not_verified',
        message: error instanceof Error ? error.message : 'Unable to verify this transaction.',
      });
      return;
    }

    const receivedUnits = toMicroUsdt(verified.amount);
    const invoiceUnits = toMicroUsdt(String(invoice.amount_usdt));
    if (receivedUnits === null || invoiceUnits === null || receivedUnits !== invoiceUnits) {
      res.status(422).json({
        error: 'amount_mismatch',
        message: `This transaction transferred ${verified.amount} USDT; this request requires exactly ${invoice.amount_usdt} USDT.`,
      });
      return;
    }

    const { data: payment, error: paymentError } = await supabase
      .from('crypto_payments')
      .insert({
        user_id: req.user.id,
        invoice_id: invoice.id,
        user_email: req.user.email,
        tier: invoice.tier,
        network: invoice.network,
        tx_hash: txHash.trim().toLowerCase(),
        amount_usdt: verified.amount,
        recipient_wallet: verified.recipient,
        confirmations: verified.confirmations,
        status: 'activation_pending',
      })
      .select('id')
      .single<{ id: string }>();

    if (paymentError || !payment) {
      if (paymentError?.code === '23505') {
        res.status(409).json({ error: 'transaction_already_used', message: 'This transaction or payment request has already been used.' });
        return;
      }
      res.status(500).json({ error: 'payment_record_failed', message: 'The transfer was verified but could not be recorded. Contact support before submitting it again.' });
      return;
    }

    let activation: { expires_at: string };
    try {
      activation = await activateCryptoPayment(supabase, payment.id);
    } catch {
      res.status(202).json({
        error: 'activation_pending',
        paymentId: payment.id,
        message: 'Payment verified. Subscription activation is pending. You do not need to pay again; retry activation below.',
      });
      return;
    }

    const expiresAt = activation.expires_at;
    await supabase.from('user_audit_log').insert({
      user_id: req.user.id,
      user_email: req.user.email,
      event_type: 'crypto_subscription_payment',
      plan: invoice.tier,
      amount_minor: Math.round(Number(verified.amount) * 100),
      currency: 'USDT',
      payment_id: txHash.trim().toLowerCase(),
      subscription_id: payment.id,
      status: 'confirmed',
      metadata: { network: invoice.network, confirmations: verified.confirmations, recipient: verified.recipient, invoice_id: invoice.id },
    });
    clearProfileCache(req.user.id);
    res.json({ ok: true, tier: invoice.tier, expiresAt, amount: verified.amount, network: invoice.network });
  });

  return router;
}
