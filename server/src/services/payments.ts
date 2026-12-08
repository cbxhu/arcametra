import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import type { AuthenticatedUser } from '../middleware/auth.js';
import { clearTokenVerifyCache } from '../middleware/auth.js';
import { ensureProfile, type PlanTier } from './plans.js';
import { clearProfileCache } from '../lib/profileCache.js';

export type PaidPlanTier = Exclude<PlanTier, 'free'>;
export type PaymentNetwork = 'bep20' | 'trc20' | 'erc20';
export type InvoiceStatus = 'pending' | 'paid' | 'expired' | 'review';

export const INVOICE_TTL_MS = 30 * 60 * 1000;
const CANDIDATE_LOOKBACK_MS = 48 * 60 * 60 * 1000;
const PRE_INVOICE_CLOCK_TOLERANCE_MS = 30 * 1000;
const WRONG_AMOUNT_WINDOW_AFTER_EXPIRY_MS = 60 * 60 * 1000;
const MIN_TRANSFER_ATTOUNITS = 10n ** 12n; // 0.000001 USDT (matches numeric(18, 6))

export interface NetworkConfig {
  network: PaymentNetwork;
  label: string;
  contractAddress: string;
  decimals: number;
  chainId: string | null;
  minConfirmations: number;
  caseSensitiveAddress: boolean;
}

export const BSC_PUBLIC_RPC_URL = 'https://bsc-rpc.publicnode.com';
const ERC20_TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const BSC_BLOCK_CHUNK = 8000;
const BSC_CHUNK_COUNT = 2; // 16,000 blocks (~2h at ~0.45s/block)

export const NETWORK_CONFIGS: Record<PaymentNetwork, NetworkConfig> = {
  bep20: {
    network: 'bep20',
    label: 'BEP20 (BNB Smart Chain)',
    contractAddress: '0x55d398326f99059fF775485246999027B3197955',
    decimals: 18,
    chainId: '56',
    minConfirmations: 20,
    caseSensitiveAddress: false,
  },
  erc20: {
    network: 'erc20',
    label: 'ERC20 (Ethereum)',
    contractAddress: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    decimals: 6,
    chainId: '1',
    minConfirmations: 12,
    caseSensitiveAddress: false,
  },
  trc20: {
    network: 'trc20',
    label: 'TRC20 (TRON)',
    contractAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    decimals: 6,
    chainId: null,
    minConfirmations: 19,
    caseSensitiveAddress: true,
  },
};

export interface InvoiceRow {
  id: string;
  user_id: string;
  plan: PaidPlanTier;
  network: PaymentNetwork;
  amount_usdt: number | string;
  wallet: string;
  status: InvoiceStatus;
  expires_at: string;
  tx_hash: string | null;
  created_at: string;
}

export interface OnChainTransfer {
  network: PaymentNetwork;
  txHash: string;
  from: string;
  to: string;
  contractAddress: string;
  amount18: bigint;
  amountDisplay: string;
  timestampMs: number;
  confirmations: number;
}

export interface PaymentWatcherSummary {
  checkedNetworks: PaymentNetwork[];
  checkedTransfers: number;
  matchedPaid: number;
  markedReview: number;
  unmatchedPayments: number;
  expiredCount: number;
  errors: string[];
  /** True when explorer calls were skipped because no pending invoices existed. */
  skippedNoPending?: boolean;
}

export function isValidPaidPlan(value: unknown): value is PaidPlanTier {
  return value === 'pro' || value === 'max';
}

export function isValidPaymentNetwork(value: unknown): value is PaymentNetwork {
  return value === 'bep20' || value === 'trc20' || value === 'erc20';
}

export function getWalletForNetwork(network: PaymentNetwork): string {
  switch (network) {
    case 'bep20':
      return env.walletBep20;
    case 'trc20':
      return env.walletTrc20;
    case 'erc20':
      return env.walletErc20;
  }
}

export function getPlanPriceUsd(plan: PaidPlanTier): number {
  return plan === 'max' ? env.priceMaxUsd : env.priceProUsd;
}

export function getNetworkWarning(network: PaymentNetwork): string | null {
  if (network === 'erc20') {
    return 'Ethereum (ERC20) gas fees are expensive. TRC20 or BEP20 is recommended for lower fees.';
  }
  return null;
}

function addressesEqual(a: string, b: string, caseSensitive: boolean): boolean {
  return caseSensitive ? a.trim() === b.trim() : a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * Converts a decimal string or number into 18-decimal integer attounits (BigInt)
 * so 6-decimal (ERC20/TRC20) and 18-decimal (BEP20) USDT amounts compare exactly.
 */
export function parseDecimalToAttounits(value: string | number): bigint {
  const raw = typeof value === 'number' ? value.toFixed(6) : String(value).trim();
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid decimal amount: ${raw}`);
  }
  const [whole, frac = ''] = raw.split('.');
  if (frac.length > 18) {
    throw new Error(`Too many decimal places in amount: ${raw}`);
  }
  const paddedFrac = frac.padEnd(18, '0');
  return BigInt(whole) * 10n ** 18n + BigInt(paddedFrac);
}

/**
 * Scales an on-chain integer token value from `tokenDecimals` to 18-decimal attounits.
 */
export function scaleBaseUnitsTo18(rawValue: string, tokenDecimals: number): bigint {
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid integer token value: ${rawValue}`);
  }
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 18) {
    throw new Error(`Unsupported token decimals: ${tokenDecimals}`);
  }
  const base = BigInt(trimmed);
  const scale = 18 - tokenDecimals;
  return scale === 0 ? base : base * 10n ** BigInt(scale);
}

/**
 * Formats 18-decimal attounits into a decimal string capped to `maxDecimals` (default 6).
 */
export function formatAttounitsToDecimal(attounits: bigint, maxDecimals = 6): string {
  const factor = 10n ** BigInt(18 - maxDecimals);
  const rounded = attounits / factor;
  const scale = 10n ** BigInt(maxDecimals);
  const whole = rounded / scale;
  const frac = rounded % scale;
  if (frac === 0n) {
    return whole.toString();
  }
  const fracStr = frac.toString().padStart(maxDecimals, '0').replace(/0+$/, '');
  return `${whole.toString()}.${fracStr}`;
}

/**
 * Formats an invoice amount consistently to 4 decimal places (e.g. "10.0137").
 */
export function formatInvoiceAmountUsdt(value: number | string): string {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num.toFixed(4) : String(value);
}

/**
 * Generates a unique 4-decimal USDT amount (e.g. "10.0137") above the base plan price.
 */
export function generateUniqueAmountUsdt(baseUsd: number): string {
  const suffix = crypto.randomInt(1, 10000); // 0.0001 .. 0.9999
  const baseAttounits = parseDecimalToAttounits(baseUsd);
  const offsetAttounits = BigInt(suffix) * 10n ** 14n;
  return formatAttounitsToDecimal(baseAttounits + offsetAttounits, 4);
}

/**
 * Parses Etherscan API V2 tokentx JSON into validated incoming USDT transfers.
 */
export function parseEtherscanTokenTransfers(
  payload: unknown,
  network: 'bep20' | 'erc20',
  expectedWallet: string,
): OnChainTransfer[] {
  const data = payload as { status?: string; message?: string; result?: unknown };
  if (data.status === '0') {
    const msg = String(data.message ?? '');
    if (Array.isArray(data.result) || /no transactions found/i.test(msg)) {
      return [];
    }
    throw new Error(
      `Etherscan ${network} error: ${typeof data.result === 'string' ? data.result : msg}`,
    );
  }

  if (!Array.isArray(data.result)) {
    return [];
  }

  const cfg = NETWORK_CONFIGS[network];
  const transfers: OnChainTransfer[] = [];

  for (const item of data.result) {
    const tx = item as Record<string, unknown>;
    if (String(tx.isError ?? '0') === '1') continue;

    const contractAddress = String(tx.contractAddress ?? '');
    const to = String(tx.to ?? '');
    if (!addressesEqual(contractAddress, cfg.contractAddress, cfg.caseSensitiveAddress)) continue;
    if (!addressesEqual(to, expectedWallet, cfg.caseSensitiveAddress)) continue;

    const rawValue = String(tx.value ?? '');
    const parsedDecimals = Number(tx.tokenDecimal ?? cfg.decimals);
    const decimals =
      Number.isInteger(parsedDecimals) && parsedDecimals >= 0 && parsedDecimals <= 18
        ? parsedDecimals
        : cfg.decimals;

    let amount18: bigint;
    try {
      amount18 = scaleBaseUnitsTo18(rawValue, decimals);
    } catch {
      continue;
    }
    if (amount18 < MIN_TRANSFER_ATTOUNITS) continue;

    const txHash = String(tx.hash ?? '').trim();
    const timeSec = Number(tx.timeStamp);
    const confirmations = Number(tx.confirmations ?? 0);
    if (!txHash || !Number.isFinite(timeSec) || !Number.isFinite(confirmations)) continue;

    transfers.push({
      network,
      txHash,
      from: String(tx.from ?? ''),
      to,
      contractAddress,
      amount18,
      amountDisplay: formatAttounitsToDecimal(amount18, 6),
      timestampMs: Math.trunc(timeSec) * 1000,
      confirmations: Math.max(0, Math.trunc(confirmations)),
    });
  }

  return transfers;
}

/**
 * Parses TronGrid `/v1/accounts/:address/transactions/trc20` JSON into validated incoming USDT transfers.
 */
export function parseTronGridTransfers(
  payload: unknown,
  expectedWallet: string,
): OnChainTransfer[] {
  const res = payload as { success?: boolean; error?: string; data?: unknown };
  if (res.success === false) {
    throw new Error(`TronGrid error: ${res.error ?? 'request failed'}`);
  }
  if (!Array.isArray(res.data)) {
    return [];
  }

  const cfg = NETWORK_CONFIGS.trc20;
  const transfers: OnChainTransfer[] = [];

  for (const item of res.data) {
    const tx = item as Record<string, unknown>;
    if (String(tx.type ?? '') !== 'Transfer') continue;

    const tokenInfo = (tx.token_info ?? {}) as Record<string, unknown>;
    const contractAddress = String(tokenInfo.address ?? '');
    const to = String(tx.to ?? '');

    if (!addressesEqual(contractAddress, cfg.contractAddress, cfg.caseSensitiveAddress)) continue;
    if (!addressesEqual(to, expectedWallet, cfg.caseSensitiveAddress)) continue;

    const rawValue = String(tx.value ?? '');
    const parsedDecimals = Number(tokenInfo.decimals ?? cfg.decimals);
    const decimals =
      Number.isInteger(parsedDecimals) && parsedDecimals >= 0 && parsedDecimals <= 18
        ? parsedDecimals
        : cfg.decimals;

    let amount18: bigint;
    try {
      amount18 = scaleBaseUnitsTo18(rawValue, decimals);
    } catch {
      continue;
    }
    if (amount18 < MIN_TRANSFER_ATTOUNITS) continue;

    const txHash = String(tx.transaction_id ?? '').trim();
    const timestampMs = Number(tx.block_timestamp);
    if (!txHash || !Number.isFinite(timestampMs)) continue;

    transfers.push({
      network: 'trc20',
      txHash,
      from: String(tx.from ?? ''),
      to,
      contractAddress,
      amount18,
      amountDisplay: formatAttounitsToDecimal(amount18, 6),
      timestampMs: Math.trunc(timestampMs),
      // Queried with only_confirmed=true (TRON solidity finality)
      confirmations: cfg.minConfirmations,
    });
  }

  return transfers;
}

async function fetchJsonWithRetry(url: string, headers: Record<string, string>): Promise<unknown> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(url, { headers });
      if (res.status === 429) {
        lastError = new Error('HTTP 429 rate limited');
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        throw lastError;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }
      return await res.json();
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Network error');
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }
  throw lastError ?? new Error('Fetch failed');
}

export async function fetchEtherscanTransfers(
  network: 'bep20' | 'erc20',
  wallet: string,
  apiKey: string,
): Promise<OnChainTransfer[]> {
  const cfg = NETWORK_CONFIGS[network];
  const url = new URL('https://api.etherscan.io/v2/api');
  url.searchParams.set('chainid', cfg.chainId ?? '1');
  url.searchParams.set('module', 'account');
  url.searchParams.set('action', 'tokentx');
  url.searchParams.set('contractaddress', cfg.contractAddress);
  url.searchParams.set('address', wallet);
  url.searchParams.set('page', '1');
  url.searchParams.set('offset', '50');
  url.searchParams.set('sort', 'desc');
  url.searchParams.set('apikey', apiKey);

  const payload = await fetchJsonWithRetry(url.toString(), { 'User-Agent': 'Arcametra/1.0' });
  return parseEtherscanTokenTransfers(payload, network, wallet);
}

export async function fetchTronGridTransfers(
  wallet: string,
  apiKey: string,
): Promise<OnChainTransfer[]> {
  const cfg = NETWORK_CONFIGS.trc20;
  const url = new URL(
    `https://api.trongrid.io/v1/accounts/${encodeURIComponent(wallet)}/transactions/trc20`,
  );
  url.searchParams.set('only_to', 'true');
  url.searchParams.set('only_confirmed', 'true');
  url.searchParams.set('contract_address', cfg.contractAddress);
  url.searchParams.set('limit', '50');

  const headers: Record<string, string> = { 'User-Agent': 'Arcametra/1.0' };
  if (apiKey) {
    headers['TRON-PRO-API-KEY'] = apiKey;
  }

  const payload = await fetchJsonWithRetry(url.toString(), headers);
  return parseTronGridTransfers(payload, wallet);
}

export interface EvmRpcLog {
  address?: string;
  topics?: string[];
  data?: string;
  blockNumber?: string;
  transactionHash?: string;
  removed?: boolean;
}

function padEvmAddressTopic(address: string): string {
  const clean = address.trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{40}$/.test(clean)) {
    throw new Error(`Invalid BEP20 wallet address: ${address}`);
  }
  return `0x${clean.padStart(64, '0')}`;
}

/**
 * Parses BEP20 USDT Transfer event logs returned by BSC JSON-RPC `eth_getLogs`.
 */
export function parseBscRpcLogs(
  logs: EvmRpcLog[],
  expectedWallet: string,
  latestBlock: number,
  blockTimestampsMs: Map<number, number>,
): OnChainTransfer[] {
  const cfg = NETWORK_CONFIGS.bep20;
  const transfers: OnChainTransfer[] = [];

  for (const log of logs) {
    if (log.removed) continue;
    const contractAddress = String(log.address ?? '');
    if (!addressesEqual(contractAddress, cfg.contractAddress, false)) continue;

    const topics = Array.isArray(log.topics) ? log.topics : [];
    if (topics.length < 3 || topics[0]?.toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;

    const from = `0x${String(topics[1]).slice(-40)}`;
    const to = `0x${String(topics[2]).slice(-40)}`;
    if (!addressesEqual(to, expectedWallet, false)) continue;

    const dataHex = String(log.data ?? '0x0');
    let amount18: bigint;
    try {
      amount18 = scaleBaseUnitsTo18(BigInt(dataHex).toString(), cfg.decimals);
    } catch {
      continue;
    }
    if (amount18 < MIN_TRANSFER_ATTOUNITS) continue;

    const txHash = String(log.transactionHash ?? '').trim();
    const blockNum = log.blockNumber ? Number.parseInt(log.blockNumber, 16) : Number.NaN;
    const timestampMs = Number.isFinite(blockNum) ? blockTimestampsMs.get(blockNum) : undefined;
    if (!txHash || !Number.isFinite(blockNum) || timestampMs === undefined) continue;

    transfers.push({
      network: 'bep20',
      txHash,
      from,
      to,
      contractAddress,
      amount18,
      amountDisplay: formatAttounitsToDecimal(amount18, 6),
      timestampMs,
      confirmations: Math.max(0, latestBlock - blockNum),
    });
  }

  return transfers;
}

async function bscRpcCall<T>(rpcUrl: string, method: string, params: unknown[]): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(rpcUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'User-Agent': 'Arcametra/1.0',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });

      if (res.status === 429) {
        lastError = new Error('HTTP 429 rate limited');
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }
        throw lastError;
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }

      const body = (await res.json()) as { result?: T; error?: { message?: string; code?: number } };
      if (body.error) {
        throw new Error(body.error.message ?? `RPC error ${body.error.code ?? ''}`.trim());
      }
      if (body.result === undefined) {
        throw new Error(`Missing RPC result for ${method}`);
      }
      return body.result;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('BSC RPC error');
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }
  throw lastError ?? new Error('BSC RPC call failed');
}

export async function fetchBscRpcTransfers(
  wallet: string,
  rpcUrl: string = BSC_PUBLIC_RPC_URL,
): Promise<OnChainTransfer[]> {
  const cfg = NETWORK_CONFIGS.bep20;
  const toTopic = padEvmAddressTopic(wallet);
  const latestHex = await bscRpcCall<string>(rpcUrl, 'eth_blockNumber', []);
  const latestBlock = Number.parseInt(latestHex, 16);
  if (!Number.isFinite(latestBlock) || latestBlock <= 0) {
    throw new Error('Invalid BSC block number');
  }

  const allLogs: EvmRpcLog[] = [];
  for (let i = 0; i < BSC_CHUNK_COUNT; i += 1) {
    const toBlock = Math.max(0, latestBlock - i * BSC_BLOCK_CHUNK);
    const fromBlock = Math.max(0, toBlock - (BSC_BLOCK_CHUNK - 1));
    const logs = await bscRpcCall<EvmRpcLog[]>(rpcUrl, 'eth_getLogs', [
      {
        address: cfg.contractAddress,
        fromBlock: `0x${fromBlock.toString(16)}`,
        toBlock: `0x${toBlock.toString(16)}`,
        topics: [ERC20_TRANSFER_TOPIC, null, toTopic],
      },
    ]);
    if (Array.isArray(logs)) {
      allLogs.push(...logs);
    }
  }

  if (allLogs.length === 0) {
    return [];
  }

  const blockNums = Array.from(
    new Set(
      allLogs
        .map((l) => (l.blockNumber ? Number.parseInt(l.blockNumber, 16) : Number.NaN))
        .filter((n) => Number.isFinite(n)),
    ),
  );

  const blockTimestampsMs = new Map<number, number>();
  for (const blockNum of blockNums) {
    const block = await bscRpcCall<{ timestamp?: string }>(rpcUrl, 'eth_getBlockByNumber', [
      `0x${blockNum.toString(16)}`,
      false,
    ]);
    const tsSec = block?.timestamp ? Number.parseInt(block.timestamp, 16) : Number.NaN;
    if (Number.isFinite(tsSec)) {
      blockTimestampsMs.set(blockNum, tsSec * 1000);
    }
  }

  return parseBscRpcLogs(allLogs, wallet, latestBlock, blockTimestampsMs);
}

const INVOICE_COLUMNS =
  'id, user_id, plan, network, amount_usdt, wallet, status, expires_at, tx_hash, created_at';

/**
 * Creates a 30-minute pending invoice with a unique 4-decimal USDT amount.
 */
export async function createInvoice(
  supabase: SupabaseClient,
  user: AuthenticatedUser,
  plan: PaidPlanTier,
  network: PaymentNetwork,
  now: Date = new Date(),
): Promise<InvoiceRow> {
  const wallet = getWalletForNetwork(network);
  if (!wallet) {
    throw new Error(`Wallet for ${network.toUpperCase()} is not configured`);
  }

  await ensureProfile(supabase, user);

  // Free up expired pending amounts before allocating a new unique pending amount.
  await supabase
    .from('invoices')
    .update({ status: 'expired' })
    .eq('status', 'pending')
    .lt('expires_at', now.toISOString());

  const basePrice = getPlanPriceUsd(plan);
  const expiresAt = new Date(now.getTime() + INVOICE_TTL_MS).toISOString();

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const amountUsdt = generateUniqueAmountUsdt(basePrice);
    const { data, error } = await supabase
      .from('invoices')
      .insert({
        user_id: user.id,
        plan,
        network,
        amount_usdt: amountUsdt,
        wallet,
        status: 'pending',
        expires_at: expiresAt,
      })
      .select(INVOICE_COLUMNS)
      .single<InvoiceRow>();

    if (!error && data) {
      return data;
    }

    if (error?.code === '23505') {
      continue;
    }

    throw new Error(`Failed to create invoice: ${error?.message ?? 'unknown error'}`);
  }

  throw new Error('Could not allocate a unique pending invoice amount; please retry');
}

export async function getInvoiceForUser(
  supabase: SupabaseClient,
  userId: string,
  invoiceId: string,
): Promise<InvoiceRow | null> {
  const { data, error } = await supabase
    .from('invoices')
    .select(INVOICE_COLUMNS)
    .eq('id', invoiceId)
    .eq('user_id', userId)
    .maybeSingle<InvoiceRow>();

  if (error) {
    throw new Error(`Failed to load invoice: ${error.message}`);
  }
  return data;
}

export async function listInvoicesForUser(
  supabase: SupabaseClient,
  userId: string,
  limit = 10,
): Promise<InvoiceRow[]> {
  const { data, error } = await supabase
    .from('invoices')
    .select(INVOICE_COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`Failed to list invoices: ${error.message}`);
  }
  return (data ?? []) as InvoiceRow[];
}

export async function activatePaidPlan(
  supabase: SupabaseClient,
  userId: string,
  plan: PaidPlanTier,
  now: Date = new Date(),
): Promise<string> {
  const { data: profile, error: readErr } = await supabase
    .from('profiles')
    .select('id, plan, plan_expires_at')
    .eq('id', userId)
    .maybeSingle<{ id: string; plan: string; plan_expires_at: string | null }>();

  if (readErr) {
    throw new Error(`Failed to read profile for plan activation: ${readErr.message}`);
  }

  let baseMs = now.getTime();
  if (profile && profile.plan === plan && profile.plan_expires_at) {
    const existingExpMs = Date.parse(profile.plan_expires_at);
    if (Number.isFinite(existingExpMs) && existingExpMs > baseMs) {
      baseMs = existingExpMs;
    }
  }

  const nextExpiresAt = new Date(baseMs + 30 * 24 * 60 * 60 * 1000).toISOString();
  const { error: updateErr } = await supabase
    .from('profiles')
    .update({ plan, plan_expires_at: nextExpiresAt })
    .eq('id', userId);

  if (updateErr) {
    throw new Error(`Failed to activate ${plan} plan: ${updateErr.message}`);
  }

  // Invalidate profile cache so the plan change is reflected within one request,
  // not after the 60s TTL. Quota enforcement reads the DB directly, so this
  // ensures the next /api/analyze sees the updated plan immediately.
  clearProfileCache(userId);
  clearTokenVerifyCache();

  return nextExpiresAt;
}

export type TransferMatchOutcome =
  | { type: 'ignore' }
  | { type: 'pending_confirmations' }
  | { type: 'paid'; invoice: InvoiceRow }
  | { type: 'review'; invoices: InvoiceRow[]; reason: string }
  | { type: 'unmatched_payment'; reason: string };

/**
 * Pure matching logic deciding how a verified incoming transfer maps to candidate invoices.
 */
export function evaluateTransferAgainstInvoices(
  transfer: OnChainTransfer,
  candidates: InvoiceRow[],
  minConfirmations: number,
): TransferMatchOutcome {
  if (transfer.confirmations < minConfirmations) {
    return { type: 'pending_confirmations' };
  }

  const cfg = NETWORK_CONFIGS[transfer.network];
  const networkCandidates = candidates.filter(
    (inv) =>
      inv.network === transfer.network &&
      addressesEqual(inv.wallet, transfer.to, cfg.caseSensitiveAddress) &&
      transfer.timestampMs >= Date.parse(inv.created_at) - PRE_INVOICE_CLOCK_TOLERANCE_MS,
  );

  if (networkCandidates.length === 0) {
    return { type: 'ignore' };
  }

  const exactPending = networkCandidates.filter((inv) => {
    if (inv.status !== 'pending') return false;
    try {
      return parseDecimalToAttounits(inv.amount_usdt) === transfer.amount18;
    } catch {
      return false;
    }
  });

  if (exactPending.length > 1) {
    return { type: 'review', invoices: exactPending, reason: 'ambiguous_exact_match' };
  }

  if (exactPending.length === 1) {
    const inv = exactPending[0];
    const expiresMs = Date.parse(inv.expires_at);
    if (transfer.timestampMs <= expiresMs) {
      return { type: 'paid', invoice: inv };
    }
    return { type: 'review', invoices: [inv], reason: 'late_payment' };
  }

  const exactExpired = networkCandidates.filter((inv) => {
    if (inv.status !== 'expired') return false;
    try {
      return parseDecimalToAttounits(inv.amount_usdt) === transfer.amount18;
    } catch {
      return false;
    }
  });

  if (exactExpired.length > 0) {
    return { type: 'review', invoices: exactExpired, reason: 'late_payment_after_expiry' };
  }

  const windowPending = networkCandidates.filter((inv) => {
    if (inv.status !== 'pending') return false;
    const expiresMs = Date.parse(inv.expires_at);
    return transfer.timestampMs <= expiresMs + WRONG_AMOUNT_WINDOW_AFTER_EXPIRY_MS;
  });

  if (windowPending.length === 1) {
    return { type: 'review', invoices: [windowPending[0]], reason: 'wrong_amount' };
  }

  return {
    type: 'unmatched_payment',
    reason: windowPending.length > 1 ? 'ambiguous_wrong_amount' : 'unmatched_transfer',
  };
}

export interface PaymentWatcherDeps {
  now?: Date;
  wallets?: Partial<Record<PaymentNetwork, string>>;
  fetchTransfers?: (network: PaymentNetwork, wallet: string) => Promise<OnChainTransfer[]>;
  /** Best-effort callback fired when a Max plan is activated via payment. */
  onMaxPlanActivated?: (userId: string) => Promise<void>;
}

async function recordPaymentRow(
  supabase: SupabaseClient,
  invoiceId: string | null,
  transfer: OnChainTransfer,
  detectedAtIso: string,
): Promise<boolean> {
  const { error } = await supabase.from('payments').insert({
    invoice_id: invoiceId,
    tx_hash: transfer.txHash,
    network: transfer.network,
    amount: transfer.amountDisplay,
    confirmations: transfer.confirmations,
    detected_at: detectedAtIso,
  });

  if (!error) return true;
  if (error.code === '23505') return false;
  throw new Error(`Failed to save payment ${transfer.txHash}: ${error.message}`);
}

/**
 * Polls configured blockchain endpoints, matches incoming USDT transfers against invoices,
 * activates paid plans atomically, routes mismatches/late payments to review, and expires overdue invoices.
 */
export async function runPaymentWatcher(
  supabase: SupabaseClient,
  deps: PaymentWatcherDeps = {},
): Promise<PaymentWatcherSummary> {
  const now = deps.now ?? new Date();
  const nowIso = now.toISOString();
  const lookbackIso = new Date(now.getTime() - CANDIDATE_LOOKBACK_MS).toISOString();

  const summary: PaymentWatcherSummary = {
    checkedNetworks: [],
    checkedTransfers: 0,
    matchedPaid: 0,
    markedReview: 0,
    unmatchedPayments: 0,
    expiredCount: 0,
    errors: [],
  };

  const wallets: Record<PaymentNetwork, string> = {
    bep20: deps.wallets?.bep20 ?? env.walletBep20,
    trc20: deps.wallets?.trc20 ?? env.walletTrc20,
    erc20: deps.wallets?.erc20 ?? env.walletErc20,
  };

  const defaultFetchTransfers = async (
    network: PaymentNetwork,
    wallet: string,
  ): Promise<OnChainTransfer[]> => {
    if (network === 'bep20') {
      return fetchBscRpcTransfers(wallet);
    }
    if (network === 'trc20') {
      return fetchTronGridTransfers(wallet, env.trongridApiKey);
    }
    if (!env.etherscanApiKey) {
      throw new Error(`ETHERSCAN_API_KEY is not configured for ${network.toUpperCase()}`);
    }
    return fetchEtherscanTransfers(network, wallet, env.etherscanApiKey);
  };

  const fetchTransfers = deps.fetchTransfers ?? defaultFetchTransfers;

  // Skip explorer calls entirely when there are no pending/expired invoices to match against.
  // This avoids unnecessary external API calls on every cron tick.
  const { data: pendingInvoices } = await supabase
    .from('invoices')
    .select('id')
    .in('status', ['pending', 'expired'])
    .limit(1);

  const hasPendingInvoices = (pendingInvoices ?? []).length > 0;

  let allTransfers: OnChainTransfer[] = [];
  if (hasPendingInvoices) {
    for (const network of ['bep20', 'trc20', 'erc20'] as const) {
      const wallet = wallets[network]?.trim();
      if (!wallet) continue;

      summary.checkedNetworks.push(network);
      try {
        const txs = await fetchTransfers(network, wallet);
        allTransfers.push(...txs);
      } catch (err) {
        summary.errors.push(
          `${network.toUpperCase()}: ${err instanceof Error ? err.message : 'fetch failed'}`,
        );
      }
    }
    summary.checkedTransfers = allTransfers.length;
  } else {
    summary.checkedTransfers = 0;
    summary.skippedNoPending = true;
  }

  if (allTransfers.length > 0) {
    const { data: candidateData, error: candidateErr } = await supabase
      .from('invoices')
      .select(INVOICE_COLUMNS)
      .in('status', ['pending', 'expired'])
      .gte('created_at', lookbackIso)
      .order('created_at', { ascending: true });

    if (candidateErr) {
      throw new Error(`Failed to query candidate invoices: ${candidateErr.message}`);
    }

    const candidates = (candidateData ?? []) as InvoiceRow[];
    const txHashes = Array.from(new Set(allTransfers.map((t) => t.txHash)));

    const [{ data: existingPayments, error: payReadErr }, { data: existingInvoices, error: invReadErr }] =
      await Promise.all([
        supabase.from('payments').select('tx_hash').in('tx_hash', txHashes),
        supabase.from('invoices').select('tx_hash').in('tx_hash', txHashes),
      ]);

    if (payReadErr) {
      throw new Error(`Failed to check existing payments: ${payReadErr.message}`);
    }
    if (invReadErr) {
      throw new Error(`Failed to check existing invoice hashes: ${invReadErr.message}`);
    }

    const seenHashes = new Set<string>();
    for (const row of existingPayments ?? []) {
      if (row.tx_hash) seenHashes.add(String(row.tx_hash));
    }
    for (const row of existingInvoices ?? []) {
      if (row.tx_hash) seenHashes.add(String(row.tx_hash));
    }

    const sortedTransfers = [...allTransfers].sort((a, b) => a.timestampMs - b.timestampMs);

    for (const transfer of sortedTransfers) {
      if (seenHashes.has(transfer.txHash)) continue;

      const minConfirmations = NETWORK_CONFIGS[transfer.network].minConfirmations;
      const outcome = evaluateTransferAgainstInvoices(transfer, candidates, minConfirmations);

      if (outcome.type === 'ignore' || outcome.type === 'pending_confirmations') {
        continue;
      }

      if (outcome.type === 'paid') {
        const inv = outcome.invoice;
        const { data: claimed, error: claimErr } = await supabase
          .from('invoices')
          .update({ status: 'paid', tx_hash: transfer.txHash })
          .eq('id', inv.id)
          .eq('status', 'pending')
          .is('tx_hash', null)
          .select(INVOICE_COLUMNS)
          .maybeSingle<InvoiceRow>();

        if (claimErr) {
          if (claimErr.code === '23505') {
            seenHashes.add(transfer.txHash);
            continue;
          }
          throw new Error(`Failed to mark invoice ${inv.id} paid: ${claimErr.message}`);
        }

        if (!claimed) {
          continue;
        }

        seenHashes.add(transfer.txHash);
        inv.status = 'paid';
        inv.tx_hash = transfer.txHash;

        await recordPaymentRow(supabase, inv.id, transfer, nowIso);
        await activatePaidPlan(supabase, inv.user_id, inv.plan, now);
        summary.matchedPaid += 1;

        // Best-effort: provision Telegram channel access for newly paid Max plans.
        if (inv.plan === 'max' && deps.onMaxPlanActivated) {
          try {
            await deps.onMaxPlanActivated(inv.user_id);
          } catch {
            // Never fail a payment because Telegram provisioning failed.
          }
        }
        continue;
      }

      if (outcome.type === 'review') {
        const primaryInvoice = outcome.invoices.length === 1 ? outcome.invoices[0] : null;
        const recorded = await recordPaymentRow(
          supabase,
          primaryInvoice ? primaryInvoice.id : null,
          transfer,
          nowIso,
        );
        if (!recorded) {
          seenHashes.add(transfer.txHash);
          continue;
        }
        seenHashes.add(transfer.txHash);

        for (const inv of outcome.invoices) {
          const updatePayload: { status: 'review'; tx_hash?: string } = { status: 'review' };
          if (outcome.invoices.length === 1 && !inv.tx_hash) {
            updatePayload.tx_hash = transfer.txHash;
          }
          const { error: revErr } = await supabase
            .from('invoices')
            .update(updatePayload)
            .eq('id', inv.id)
            .in('status', ['pending', 'expired']);
          if (revErr && revErr.code !== '23505') {
            throw new Error(`Failed to flag invoice ${inv.id} for review: ${revErr.message}`);
          }
          inv.status = 'review';
          summary.markedReview += 1;
        }
        continue;
      }

      if (outcome.type === 'unmatched_payment') {
        const recorded = await recordPaymentRow(supabase, null, transfer, nowIso);
        if (recorded) {
          seenHashes.add(transfer.txHash);
          summary.unmatchedPayments += 1;
        }
      }
    }
  }

  const { data: expiredRows, error: expireErr } = await supabase
    .from('invoices')
    .update({ status: 'expired' })
    .eq('status', 'pending')
    .lte('expires_at', nowIso)
    .select('id');

  if (expireErr) {
    throw new Error(`Failed to expire overdue invoices: ${expireErr.message}`);
  }

  summary.expiredCount = expiredRows?.length ?? 0;
  return summary;
}
