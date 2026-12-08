import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Signal outcome log.
 *
 * Checks open (active) signals against the latest candle close prices and
 * marks them as hit_tp / hit_sl / expired when price reaches the stop or target.
 * Provides query helpers for the /api/signal-outcomes routes and the client UI.
 */

/**
 * Result of checking one signal against a price.
 */
export type SignalCheckResult = {
  signalId: string;
  symbol: string;
  timeframe: string;
  direction: 'long' | 'short';
  entry: number;
  stopLoss: number;
  takeProfit: number;
  previousStatus: string;
  newStatus: 'hit_tp' | 'hit_sl' | 'expired' | 'unchanged';
  resolvedPrice?: number;
  resolvedAt?: string;
};

/**
 * Check all open signals against the latest close price per symbol/timeframe.
 *
 * `latestPrices` is keyed by `${symbol}:${timeframe}` and holds the most recent
 * candle close. Only signals whose status is 'active' are evaluated.
 *
 * - Long: hit_tp when price >= take_profit; hit_sl when price <= stop_loss
 * - Short: hit_tp when price <= take_profit; hit_sl when price >= stop_loss
 * - Expired: if the signal is older than `maxAgeHours` (default 168 = 7 days)
 *   and still active, mark it expired.
 *
 * Returns an array of signals whose status changed.
 */
export async function checkOpenSignals(
  supabase: SupabaseClient,
  latestPrices: Map<string, number>,
  maxAgeHours = 168,
): Promise<SignalCheckResult[]> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - maxAgeHours * 60 * 60 * 1000);

  const { data: openSignals, error } = await supabase
    .from('signals')
    .select('id, symbol, timeframe, direction, entry, stop_loss, take_profit, status, created_at')
    .eq('status', 'active')
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(`Failed to read open signals: ${error.message}`);
  }

  if (!openSignals || openSignals.length === 0) {
    return [];
  }

  const results: SignalCheckResult[] = [];

  for (const signal of openSignals) {
    const key = `${signal.symbol}:${signal.timeframe}`;
    const price = latestPrices.get(key);
    if (price === undefined) {
      continue; // no price data for this symbol/timeframe yet
    }

    const entry = Number(signal.entry);
    const stopLoss = Number(signal.stop_loss);
    const takeProfit = Number(signal.take_profit);
    const direction = signal.direction as 'long' | 'short';

    let newStatus: 'hit_tp' | 'hit_sl' | 'unchanged' = 'unchanged';
    let resolvedPrice: number | undefined;

    if (direction === 'long') {
      if (price >= takeProfit) {
        newStatus = 'hit_tp';
        resolvedPrice = takeProfit;
      } else if (price <= stopLoss) {
        newStatus = 'hit_sl';
        resolvedPrice = stopLoss;
      }
    } else {
      // short
      if (price <= takeProfit) {
        newStatus = 'hit_tp';
        resolvedPrice = takeProfit;
      } else if (price >= stopLoss) {
        newStatus = 'hit_sl';
        resolvedPrice = stopLoss;
      }
    }

    // Expire old signals that never resolved
    if (newStatus === 'unchanged') {
      const createdAt = new Date(signal.created_at);
      if (createdAt < cutoff) {
        newStatus = 'expired' as 'hit_tp' | 'hit_sl' | 'unchanged';
        resolvedPrice = price;
      }
    }

    if (newStatus === 'unchanged') {
      results.push({
        signalId: signal.id,
        symbol: signal.symbol,
        timeframe: signal.timeframe,
        direction,
        entry,
        stopLoss,
        takeProfit,
        previousStatus: signal.status,
        newStatus: 'unchanged',
      });
      continue;
    }

    const { error: updateError } = await supabase
      .from('signals')
      .update({
        status: newStatus === 'hit_tp' ? 'hit_tp' : newStatus === 'hit_sl' ? 'hit_sl' : 'expired',
        resolved_at: new Date().toISOString(),
        resolved_price: resolvedPrice,
      })
      .eq('id', signal.id);

    if (updateError) {
      throw new Error(`Failed to update signal ${signal.id}: ${updateError.message}`);
    }

    results.push({
      signalId: signal.id,
      symbol: signal.symbol,
      timeframe: signal.timeframe,
      direction,
      entry,
      stopLoss,
      takeProfit,
      previousStatus: signal.status,
      newStatus,
      resolvedPrice,
      resolvedAt: new Date().toISOString(),
    });
  }

  return results;
}

/**
 * Fetch signal outcomes with optional filtering.
 *
 * Returns signals ordered by created_at desc, with resolved signals first
 * within each batch. Includes `outcome` (win/loss/open) derived from status.
 */
export type SignalOutcomeRow = {
  id: string;
  symbol: string;
  timeframe: string;
  direction: string;
  entry: number;
  stop_loss: number;
  take_profit: number;
  rr: number;
  status: string;
  created_at: string;
  resolved_at: string | null;
  resolved_price: number | null;
  targets: unknown;
  explanation: string | null;
  outcome: 'win' | 'loss' | 'open' | 'expired';
  r_multiple: number;
};

export async function getSignalOutcomes(
  supabase: SupabaseClient,
  options?: {
    symbol?: string;
    timeframe?: string;
    status?: string;
    limit?: number;
  },
): Promise<SignalOutcomeRow[]> {
  let query = supabase
    .from('signals')
    .select(
      'id, symbol, timeframe, direction, entry, stop_loss, take_profit, rr, status, created_at, resolved_at, resolved_price, targets, explanation',
    )
    .order('created_at', { ascending: false });

  if (options?.symbol) {
    query = query.eq('symbol', options.symbol);
  }
  if (options?.timeframe) {
    query = query.eq('timeframe', options.timeframe);
  }
  if (options?.status) {
    query = query.eq('status', options.status);
  }
  if (options?.limit) {
    query = query.limit(options.limit);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(`Failed to read signal outcomes: ${error.message}`);
  }

  if (!data) {
    return [];
  }

  return data.map((row) => {
    const entry = Number(row.entry);
    const stopLoss = Number(row.stop_loss);
    const takeProfit = Number(row.take_profit);
    const rr = Number(row.rr);
    const risk = Math.abs(entry - stopLoss);
    const reward = Math.abs(takeProfit - entry);
    const rMultiple = risk > 0 ? reward / risk : 0;

    let outcome: 'win' | 'loss' | 'open' | 'expired';
    if (row.status === 'hit_tp') outcome = 'win';
    else if (row.status === 'hit_sl') outcome = 'loss';
    else if (row.status === 'expired' || row.status === 'cancelled') outcome = 'expired';
    else outcome = 'open';

    return {
      id: row.id,
      symbol: row.symbol,
      timeframe: row.timeframe,
      direction: row.direction,
      entry,
      stop_loss: stopLoss,
      take_profit: takeProfit,
      rr,
      status: row.status,
      created_at: row.created_at,
      resolved_at: row.resolved_at,
      resolved_price: row.resolved_price,
      targets: row.targets,
      explanation: row.explanation,
      outcome,
      r_multiple: Number(rMultiple.toFixed(2)),
    };
  });
}

/**
 * Compute aggregate stats from signal outcomes.
 */
export type SignalOutcomeStats = {
  totalSignals: number;
  wins: number;
  losses: number;
  open: number;
  expired: number;
  winRate: number;
  avgRR: number;
  totalR: number;
  profitFactor: number;
  avgBarsHeld: number | null;
};

export async function getSignalOutcomeStats(
  supabase: SupabaseClient,
): Promise<SignalOutcomeStats> {
  const outcomes = await getSignalOutcomes(supabase, { limit: 10000 });

  const total = outcomes.length;
  const wins = outcomes.filter((o) => o.outcome === 'win').length;
  const losses = outcomes.filter((o) => o.outcome === 'loss').length;
  const openCount = outcomes.filter((o) => o.outcome === 'open').length;
  const expiredCount = outcomes.filter((o) => o.outcome === 'expired').length;

  const winRate = total > 0 ? (wins / total) * 100 : 0;
  const avgRR =
    outcomes.length > 0
      ? outcomes.reduce((sum, o) => sum + o.rr, 0) / outcomes.length
      : 0;
  const totalR =
    outcomes.reduce(
      (sum, o) =>
        sum +
        (o.outcome === 'win' ? o.r_multiple : o.outcome === 'loss' ? -o.r_multiple : 0),
      0,
    ) || 0;

  const grossProfit = outcomes
    .filter((o) => o.outcome === 'win')
    .reduce((sum, o) => sum + o.r_multiple, 0);
  const grossLoss = outcomes
    .filter((o) => o.outcome === 'loss')
    .reduce((sum, o) => sum + o.r_multiple, 0);
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;

  return {
    totalSignals: total,
    wins,
    losses,
    open: openCount,
    expired: expiredCount,
    winRate: Number(winRate.toFixed(1)),
    avgRR: Number(avgRR.toFixed(2)),
    totalR: Number(totalR.toFixed(2)),
    profitFactor: profitFactor === Infinity ? -1 : Number(profitFactor.toFixed(2)),
    avgBarsHeld: null,
  };
}
