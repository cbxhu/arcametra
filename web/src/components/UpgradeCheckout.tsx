import { useCallback, useEffect, useState } from 'react';
import { Copy, RefreshCw, Send, DollarSign, ExternalLink, ShieldCheck } from 'lucide-react';
import {
  ApiError,
  createInvoice,
  fetchInvoice,
  fetchInvoices,
  type CryptoInvoice,
  type PaidPlanTier,
  type PaymentNetwork,
} from '../lib/api';

interface UpgradeCheckoutProps {
  accessToken: string;
  currentEffectivePlan: 'free' | 'pro' | 'max';
  onPlanActivated: () => Promise<void>;
}

const NETWORK_OPTIONS: { value: PaymentNetwork; label: string; hint: string }[] = [
  { value: 'trc20', label: 'TRC20 (TRON)', hint: 'Recommended · low fees' },
  { value: 'bep20', label: 'BEP20 (BNB Smart Chain)', hint: 'Recommended · low fees' },
  { value: 'erc20', label: 'ERC20 (Ethereum)', hint: 'High gas fees' },
];

// Max plan subscribers get this permanent Telegram channel link (never expires).
const TELEGRAM_CHANNEL_LINK = 'https://t.me/ARCAMETRA';

function formatCountdown(expiresAt: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.parse(expiresAt) - nowMs) / 1000));
  const mins = String(Math.floor(diffSec / 60)).padStart(2, '0');
  const secs = String(diffSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function statusPillClass(status: CryptoInvoice['status'], isExpired: boolean): string {
  if (status === 'paid') return 'pill pill-bull';
  if (status === 'review') return 'pill pill-warn';
  if (status === 'expired' || isExpired) return 'pill pill-bear';
  return 'pill';
}

function statusLabel(invoice: CryptoInvoice): string {
  if (invoice.status === 'paid') return 'Paid · Plan Activated';
  if (invoice.status === 'review') return 'Under Admin Review';
  if (invoice.status === 'expired' || invoice.isExpired) return 'Expired';
  return 'Awaiting Exact USDT Transfer';
}

export function UpgradeCheckout({
  accessToken,
  currentEffectivePlan,
  onPlanActivated,
}: UpgradeCheckoutProps) {
  const [selectedPlan, setSelectedPlan] = useState<PaidPlanTier>(
    currentEffectivePlan === 'pro' ? 'max' : 'pro',
  );
  const [selectedNetwork, setSelectedNetwork] = useState<PaymentNetwork>('trc20');
  const [invoice, setInvoice] = useState<CryptoInvoice | null>(null);
  const [creating, setCreating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [copiedField, setCopiedField] = useState<'amount' | 'wallet' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadLatestInvoice = useCallback(async () => {
    try {
      const res = await fetchInvoices(accessToken);
      if (res.invoices.length > 0) {
        const pending = res.invoices.find((item) => item.status === 'pending' && !item.isExpired);
        setInvoice(pending ?? res.invoices[0]);
      }
    } catch {
      // Non-fatal on initial load; user can still create a new invoice.
    }
  }, [accessToken]);

  useEffect(() => {
    void loadLatestInvoice();
  }, [loadLatestInvoice]);

  useEffect(() => {
    if (!invoice || invoice.status !== 'pending') return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [invoice]);

  const refreshInvoice = useCallback(
    async (invoiceId: string) => {
      setChecking(true);
      try {
        const res = await fetchInvoice(accessToken, invoiceId);
        setInvoice(res.invoice);
        if (res.invoice.status === 'paid') {
          await onPlanActivated();
        }
      } catch (err) {
        if (err instanceof ApiError) {
          setErrorMsg(err.payload.message || err.message);
        }
      } finally {
        setChecking(false);
      }
    },
    [accessToken, onPlanActivated],
  );

  useEffect(() => {
    if (!invoice || invoice.status !== 'pending' || invoice.isExpired) return;
    const poller = window.setInterval(() => {
      void refreshInvoice(invoice.id);
    }, 15000);
    return () => window.clearInterval(poller);
  }, [invoice, refreshInvoice]);

  const handleCreateInvoice = async () => {
    setCreating(true);
    setErrorMsg(null);
    setCopiedField(null);
    try {
      const res = await createInvoice(accessToken, selectedPlan, selectedNetwork);
      setInvoice(res.invoice);
      setNowMs(Date.now());
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.payload.message || err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to create invoice');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (field: 'amount' | 'wallet', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setCopiedField(null);
    }
  };

  const showErc20Warning =
    selectedNetwork === 'erc20' || (invoice?.network === 'erc20' && invoice.status === 'pending');

  const handleCopyChannelLink = async () => {
    try {
      await navigator.clipboard.writeText(TELEGRAM_CHANNEL_LINK);
      setCopiedField('wallet');
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      setCopiedField(null);
    }
  };

  return (
    <div className="status-box">
      <div className="row-between">
        <div>
          <h2 className="section-title">Upgrade Plan (Non-Custodial USDT)</h2>
          <p className="muted-sm">
            Pay directly to our receiving wallet with a unique USDT amount. No custody of funds.
          </p>
        </div>
      </div>

      <div className="controls-grid">
        <label className="field">
          <span>Plan</span>
          <select
            value={selectedPlan}
            onChange={(e) => setSelectedPlan(e.target.value as PaidPlanTier)}
            disabled={creating}
          >
            <option value="pro">Pro — $10 / 30 days (15 analyses/mo)</option>
            <option value="max">Max — $50 / 30 days (Unlimited + Telegram)</option>
          </select>
        </label>

        <label className="field">
          <span>USDT Network</span>
          <select
            value={selectedNetwork}
            onChange={(e) => setSelectedNetwork(e.target.value as PaymentNetwork)}
            disabled={creating}
          >
            {NETWORK_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} ({opt.hint})
              </option>
            ))}
          </select>
        </label>
      </div>

      {showErc20Warning && (
        <p className="warn-text">
          Ethereum (ERC20) gas fees are expensive. TRC20 or BEP20 is recommended for lower fees.
        </p>
      )}

      <button
        type="button"
        className="btn btn-primary full-width flex items-center justify-center gap-2"
        disabled={creating}
        onClick={() => void handleCreateInvoice()}
      >
        {creating ? (
          <><Send className="w-4 h-4 animate-spin" /> Creating Invoice...</>
        ) : (
          <><DollarSign className="w-4 h-4" /> Create USDT Invoice (30 min)</>
        )}
      </button>

      {errorMsg && <p className="error-text">{errorMsg}</p>}

      {invoice && (
        <div className="invoice-card">
          <div className="row-between">
            <strong>
              {invoice.plan.toUpperCase()} · {invoice.network.toUpperCase()}
            </strong>
            <span className={statusPillClass(invoice.status, invoice.isExpired)}>
              {statusLabel(invoice)}
            </span>
          </div>

          <div className="invoice-row">
            <div>
              <span className="muted-sm">Exact Amount (USDT)</span>
              <div className="mono-highlight">{invoice.amountUsdtFormatted} USDT</div>
            </div>
            <button
              type="button"
              className="btn btn-icon btn-icon-sm"
              onClick={() => void handleCopy('amount', invoice.amountUsdtFormatted)}
              title={copiedField === 'amount' ? 'Copied!' : 'Copy amount'}
            >
              <Copy className="w-4 h-4" />
            </button>
          </div>

          <div className="invoice-row">
            <div className="wallet-wrap">
              <span className="muted-sm">Receiving Wallet ({invoice.network.toUpperCase()})</span>
              <div className="mono-address">{invoice.wallet}</div>
            </div>
            <button
              type="button"
              className="btn btn-icon btn-icon-sm"
              onClick={() => void handleCopy('wallet', invoice.wallet)}
              title={copiedField === 'wallet' ? 'Copied!' : 'Copy address'}
            >
              <Copy className="w-4 h-4" />
            </button>
          </div>

          {invoice.status === 'pending' && (
            <div className="row-between">
              <span className="muted-sm">
                Time remaining: <strong>{formatCountdown(invoice.expiresAt, nowMs)}</strong>
              </span>
              <button
                type="button"
                className="btn btn-secondary flex items-center gap-1.5"
                disabled={checking}
                onClick={() => void refreshInvoice(invoice.id)}
              >
                <RefreshCw className="w-3 h-3" />
                {checking ? 'Checking...' : 'Check payment status'}
              </button>
            </div>
          )}

          {invoice.status === 'paid' && (
            <p className="success-text">
              Payment confirmed{invoice.txHash ? ` (tx: ${invoice.txHash})` : ''}. Your{' '}
              {invoice.plan.toUpperCase()} plan is active for 30 days.
            </p>
          )}

          {invoice.status === 'review' && (
            <p className="warn-text">
              Payment mismatch or late transfer detected{invoice.txHash ? ` (tx: ${invoice.txHash})` : ''}.
              Your invoice is queued for manual admin review.
            </p>
          )}

          <p className="muted-sm">
            Send only USDT on {invoice.network.toUpperCase()} for the exact decimal amount above
            before expiry. Wrong amounts or late transfers are routed to manual review. Not
            financial advice.
          </p>
        </div>
      )}

      {/* Pro and Max plans: permanent Telegram channel link (never expires, no API calls) */}
      {invoice &&
        invoice.status === 'paid' &&
        (invoice.plan === 'pro' || invoice.plan === 'max') && (
          <section className="telegram-box">
            <div className="row-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-purple-400" />
                <h3 className="section-title">Telegram Private Channel</h3>
              </div>
              <p className="muted-sm text-sm">
                Pro and Max subscribers get a permanent link to our Telegram channel, where our service
                bot and specialized agents handle your requests. The link never expires.
              </p>
            </div>

            <div className="space-y-3">
              <div className="input-wrap">
                <label className="field-label">Invite Link</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={TELEGRAM_CHANNEL_LINK}
                    readOnly
                    className="mono-link flex-1"
                  />
                  <button
                    type="button"
                    className="btn btn-icon btn-icon-sm"
                    onClick={handleCopyChannelLink}
                    title="Copy invite link"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <a
                    href={TELEGRAM_CHANNEL_LINK}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-4 h-4" /> Join Channel
                  </a>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-muted">
                <span className="w-2 h-2 rounded-full bg-purple-500" />
                <span>
                  Permanent link · never expires · {TELEGRAM_CHANNEL_LINK}
                </span>
              </div>
            </div>
          </section>
        )}
    </div>
  );
}
