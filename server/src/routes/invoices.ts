import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import type { AuthenticatedRequest, AuthenticatedUser } from '../middleware/auth.js';
import {
  createInvoice,
  formatInvoiceAmountUsdt,
  getInvoiceForUser,
  getNetworkWarning,
  getWalletForNetwork,
  isValidPaidPlan,
  isValidPaymentNetwork,
  listInvoicesForUser,
  type InvoiceRow,
  type PaidPlanTier,
  type PaymentNetwork,
} from '../services/payments.js';

export interface InvoicesRouteDeps {
  createInvoice?: (
    user: AuthenticatedUser,
    plan: PaidPlanTier,
    network: PaymentNetwork,
  ) => Promise<InvoiceRow>;
  getInvoice?: (userId: string, invoiceId: string) => Promise<InvoiceRow | null>;
  listInvoices?: (userId: string) => Promise<InvoiceRow[]>;
  getWallet?: (network: PaymentNetwork) => string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_DISCLAIMER = 'Non-custodial USDT payment. Not financial advice.';

function formatInvoiceDto(row: InvoiceRow) {
  const expiresMs = Date.parse(row.expires_at);
  const pastExpiry = Number.isFinite(expiresMs) && expiresMs <= Date.now();
  return {
    id: row.id,
    plan: row.plan,
    network: row.network,
    amountUsdt: Number(row.amount_usdt),
    amountUsdtFormatted: formatInvoiceAmountUsdt(row.amount_usdt),
    wallet: row.wallet,
    status: row.status,
    isExpired: row.status === 'expired' || (row.status === 'pending' && pastExpiry),
    expiresAt: row.expires_at,
    txHash: row.tx_hash,
    createdAt: row.created_at,
  };
}

export function createInvoicesRouter(deps: InvoicesRouteDeps = {}) {
  const router = Router();

  router.post('/invoices', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const plan = typeof req.body?.plan === 'string' ? req.body.plan.trim().toLowerCase() : '';
    const network =
      typeof req.body?.network === 'string' ? req.body.network.trim().toLowerCase() : '';

    if (!isValidPaidPlan(plan)) {
      res.status(400).json({
        error: 'invalid_plan',
        message: 'Plan must be pro or max',
      });
      return;
    }

    if (!isValidPaymentNetwork(network)) {
      res.status(400).json({
        error: 'invalid_network',
        message: 'Network must be bep20, trc20, or erc20',
      });
      return;
    }

    const wallet = (deps.getWallet ?? getWalletForNetwork)(network);
    if (!wallet) {
      res.status(503).json({
        error: 'wallet_not_configured',
        message: `Receiving wallet for ${network.toUpperCase()} is not configured yet.`,
      });
      return;
    }

    try {
      let invoice: InvoiceRow;
      if (deps.createInvoice) {
        invoice = await deps.createInvoice(user, plan, network);
      } else {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'supabase_not_configured' });
          return;
        }
        invoice = await createInvoice(supabase, user, plan, network);
      }

      res.status(201).json({
        invoice: formatInvoiceDto(invoice),
        warning: getNetworkWarning(network),
        disclaimer: PAYMENT_DISCLAIMER,
      });
    } catch (err) {
      res.status(500).json({
        error: 'invoice_create_failed',
        message: err instanceof Error ? err.message : 'Unable to create invoice',
      });
    }
  });

  router.get('/invoices', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    try {
      let rows: InvoiceRow[];
      if (deps.listInvoices) {
        rows = await deps.listInvoices(user.id);
      } else {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'supabase_not_configured' });
          return;
        }
        rows = await listInvoicesForUser(supabase, user.id);
      }

      res.set('Cache-Control', 'private, max-age=30, stale-while-revalidate=15');
      res.json({
        invoices: rows.map(formatInvoiceDto),
        disclaimer: PAYMENT_DISCLAIMER,
      });
    } catch (err) {
      res.status(500).json({
        error: 'invoice_list_failed',
        message: err instanceof Error ? err.message : 'Unable to list invoices',
      });
    }
  });

  router.get('/invoices/:id', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const invoiceId = typeof rawId === 'string' ? rawId.trim() : '';
    if (!invoiceId || (!deps.getInvoice && !UUID_REGEX.test(invoiceId))) {
      res.status(400).json({
        error: 'invalid_invoice_id',
        message: 'Valid invoice id is required',
      });
      return;
    }

    try {
      let invoice: InvoiceRow | null;
      if (deps.getInvoice) {
        invoice = await deps.getInvoice(user.id, invoiceId);
      } else {
        const supabase = getSupabaseAdmin();
        if (!supabase) {
          res.status(503).json({ error: 'supabase_not_configured' });
          return;
        }
        invoice = await getInvoiceForUser(supabase, user.id, invoiceId);
      }

      if (!invoice) {
        res.status(404).json({
          error: 'invoice_not_found',
          message: 'Invoice not found',
        });
        return;
      }

      res.set('Cache-Control', 'private, max-age=30, stale-while-revalidate=15');
      res.json({
        invoice: formatInvoiceDto(invoice),
        warning: getNetworkWarning(invoice.network),
        disclaimer: PAYMENT_DISCLAIMER,
      });
    } catch (err) {
      res.status(500).json({
        error: 'invoice_fetch_failed',
        message: err instanceof Error ? err.message : 'Unable to load invoice',
      });
    }
  });

  return router;
}
