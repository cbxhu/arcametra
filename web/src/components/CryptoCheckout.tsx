import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuthContext } from '../App';
import { webEnv } from '../config/env';

type Tier = 'pro' | 'max';
type Network = 'bep20' | 'erc20' | 'trc20';
interface NetworkConfig { id: Network; label: string; wallet: string; confirmations: number }
interface PaymentConfig { networks: NetworkConfig[]; prices: Record<Tier, number>; currency: 'USDT' }
interface PaymentInvoice { id: string; tier: Tier; network: Network; amount_usdt: string; wallet: string; expires_at: string }
interface PaymentHistoryItem {
  id: string; tier: Tier; network: Network; tx_hash: string;
  amount_usdt: number; confirmations: number; status: string; paid_at: string;
}

const networkNames: Record<Network, string> = {
  bep20: 'BEP20 · BNB Smart Chain',
  erc20: 'ERC20 · Ethereum',
  trc20: 'TRC20 · TRON',
};

export function CryptoCheckout() {
  const { session, refreshAccount } = useAuthContext();
  const [searchParams] = useSearchParams();
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const [history, setHistory] = useState<PaymentHistoryItem[]>([]);
  const [invoice, setInvoice] = useState<PaymentInvoice | null>(null);
  const [tier, setTier] = useState<Tier>(searchParams.get('upgrade') === 'max' ? 'max' : 'pro');
  const [network, setNetwork] = useState<Network>('trc20');
  const [txHash, setTxHash] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function loadData() {
    if (!session?.access_token) return;
    const headers = { Authorization: `Bearer ${session.access_token}` };
    const [configResponse, historyResponse] = await Promise.all([
      fetch(`${webEnv.apiUrl}/api/payments/config`, { headers }),
      fetch(`${webEnv.apiUrl}/api/payments/history`, { headers }),
    ]);
    if (configResponse.ok) {
      const nextConfig = await configResponse.json() as PaymentConfig;
      setConfig(nextConfig);
      if (!nextConfig.networks.find((item) => item.id === network)?.wallet) {
        const available = nextConfig.networks.find((item) => item.wallet);
        if (available) setNetwork(available.id);
      }
    }
    if (historyResponse.ok) {
      const result = await historyResponse.json() as { payments: PaymentHistoryItem[] };
      setHistory(result.payments ?? []);
    }
  }

  useEffect(() => {
    void loadData().catch(() => setError('Unable to load payment options. Please refresh and try again.'));
  }, [session?.access_token]);

  useEffect(() => {
    const requestedTier = searchParams.get('upgrade');
    if (requestedTier === 'pro' || requestedTier === 'max') setTier(requestedTier);
  }, [searchParams]);

  const selectedNetwork = config?.networks.find((item) => item.id === network);
  const price = config?.prices[tier] ?? (tier === 'pro' ? 10 : 50);

  async function createInvoice() {
    if (!session?.access_token) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`${webEnv.apiUrl}/api/payments/invoices`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier, network }),
      });
      const result = await response.json() as { invoice?: PaymentInvoice; message?: string; error?: string };
      if (!response.ok || !result.invoice) throw new Error(result.message ?? result.error ?? 'Unable to create payment request.');
      setInvoice(result.invoice);
      setTxHash('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create payment request.');
    } finally {
      setBusy(false);
    }
  }

  async function submitTransaction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.access_token || !invoice || !txHash.trim()) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`${webEnv.apiUrl}/api/payments/verify`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ invoiceId: invoice.id, txHash: txHash.trim() }),
      });
      const result = await response.json() as { ok?: boolean; message?: string; error?: string; expiresAt?: string };
      if (!response.ok) throw new Error(result.message ?? result.error ?? 'Payment verification failed.');
      setMessage(`Payment verified. Your ${tier.toUpperCase()} plan is active until ${new Date(result.expiresAt ?? '').toLocaleDateString()}.`);
      setTxHash('');
      setInvoice(null);
      await refreshAccount();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify payment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-cyan-400/20 bg-slate-950/70 p-5 sm:p-7 space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">Direct crypto checkout</p>
        <h2 className="mt-2 text-2xl font-semibold text-white">Pay with USDT</h2>
        <p className="mt-1 text-sm text-slate-400">Choose the plan and network, transfer USDT, then submit the transaction hash for on-chain verification.</p>
      </div>

      <form onSubmit={(event) => void submitTransaction(event)} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm text-slate-300">
            Plan
            <select value={tier} onChange={(event) => { setTier(event.target.value as Tier); setInvoice(null); }} className="mt-2 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-3 text-white">
              <option value="pro">Pro · {config?.prices.pro ?? 10} USDT / 30 days</option>
              <option value="max">Max · {config?.prices.max ?? 50} USDT / 30 days</option>
            </select>
          </label>
          <label className="block text-sm text-slate-300">
            Network
            <select value={network} onChange={(event) => { setNetwork(event.target.value as Network); setInvoice(null); }} className="mt-2 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-3 text-white">
              <option value="bep20">BEP20 · BNB Smart Chain</option>
              <option value="erc20">ERC20 · Ethereum</option>
              <option value="trc20">TRC20 · TRON</option>
            </select>
          </label>
        </div>

        <div className="rounded-xl border border-white/10 bg-slate-900/80 p-4 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-slate-400">Send exactly</span>
            <strong className="text-xl text-cyan-300">{invoice ? `${invoice.amount_usdt} USDT` : `${price} USDT base`}</strong>
          </div>
          <p className="text-xs text-slate-500">{networkNames[network]} · USDT contract is checked automatically.</p>
          {!invoice && <p className="text-xs text-cyan-300">Create a payment request to receive a unique amount valid for 30 minutes.</p>}
          {invoice && <p className="text-xs text-amber-300">Pay the exact amount before {new Date(invoice.expires_at).toLocaleTimeString()}.</p>}
          <div className="text-xs text-slate-400">Receiving wallet</div>
          {(invoice?.wallet ?? selectedNetwork?.wallet) ? (
            <div className="flex items-start gap-2">
              <code className="min-w-0 flex-1 break-all text-sm text-white">{invoice?.wallet ?? selectedNetwork?.wallet}</code>
              <button type="button" onClick={() => void navigator.clipboard?.writeText(invoice?.wallet ?? selectedNetwork?.wallet ?? '')} className="shrink-0 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-cyan-300">Copy</button>
            </div>
          ) : (
            <p className="text-sm text-amber-300">This network is not configured yet. Please contact support.</p>
          )}
        </div>

        {!invoice ? (
          <button type="button" onClick={() => void createInvoice()} disabled={busy || !selectedNetwork?.wallet} className="w-full rounded-xl border border-cyan-400/40 px-4 py-3 font-semibold text-cyan-300 disabled:opacity-50">
            {busy ? 'Creating request…' : 'Create payment request'}
          </button>
        ) : (
        <label className="block text-sm text-slate-300">
          Transaction hash / ID
          <input value={txHash} onChange={(event) => setTxHash(event.target.value)} required maxLength={100} placeholder={network === 'trc20' ? 'Paste TRON transaction ID' : '0x… transaction hash'} className="mt-2 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-3 font-mono text-sm text-white placeholder:text-slate-600" />
        </label>
        )}

        <p className="text-xs text-amber-300/90">Only send USDT on the selected network. Transfers on the wrong network or to another address cannot be recovered. Never share your wallet recovery phrase or private key.</p>
        {invoice && <button type="submit" disabled={busy || !txHash.trim()} className="w-full rounded-xl bg-cyan-400 px-4 py-3 font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? 'Verifying on blockchain…' : `Verify ${tier.toUpperCase()} payment`}
        </button>}
      </form>

      {error && <p role="alert" className="rounded-lg border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-300">{error}</p>}
      {message && <p role="status" className="rounded-lg border border-emerald-400/20 bg-emerald-400/10 p-3 text-sm text-emerald-300">{message}</p>}

      <div className="border-t border-white/10 pt-4">
        <h3 className="text-sm font-semibold text-white">Recent payments</h3>
        {history.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No crypto payments yet.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {history.map((payment) => (
              <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900/70 p-3 text-xs">
                <div>
                  <p className="font-medium text-white">{payment.tier.toUpperCase()} · {payment.amount_usdt} USDT · {payment.network.toUpperCase()}</p>
                  <p className="mt-1 text-slate-500">{new Date(payment.paid_at).toLocaleString()} · {payment.tx_hash.slice(0, 12)}…</p>
                </div>
                <span className={payment.status === 'confirmed' ? 'text-emerald-300' : 'text-amber-300'}>{payment.status.replace('_', ' ')}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
