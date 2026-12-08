import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { SupportedSymbol } from '../config/markets.js';
import { isSupportedSymbol } from '../config/markets.js';
import { incrementSupabaseCalls } from '../lib/supabaseCounter.js';
import {
  fetch15mCandles,
  type RawCandle,
} from '../services/marketData.js';
import { livePriceCache, type LivePriceEntry } from '../lib/livePriceCache.js';

export interface LivePriceRouteDeps {
  getCandles?: (symbol: string, timeframe: string, limit: number) => Promise<RawCandle[]>;
}

const DEFAULT_TIMEFRAME: string = '15m';

function toLivePriceEntry(
  symbol: string,
  candles: RawCandle[],
  source: LivePriceEntry['source']
): LivePriceEntry | null {
  if (candles.length === 0) return null;
  const latest = candles[candles.length - 1];
  return {
    symbol,
    price: latest.close,
    ts: latest.ts.toISOString(),
    timeframe: DEFAULT_TIMEFRAME,
    source,
  };
}

/**
 * Builds a live price entry from a supported symbol.
 * Tries the in-memory cache first (zero Supabase calls on hit).
 * On miss, fetches from the provider (crypto) or Supabase (gold).
 */
async function getLivePrice(
  symbol: SupportedSymbol,
  deps: LivePriceRouteDeps
): Promise<LivePriceEntry | null> {
  // 1. Check in-memory cache first (zero Supabase calls).
  const cached = livePriceCache.get(symbol);
  if (cached) {
    return { ...cached, source: 'stale' }; // mark as potentially stale
  }

  // 2. Cache miss — fetch from provider.
  if (symbol === 'XAUUSD') {
    // Gold: read from Supabase (15m stored candles).
    const supabase = getSupabaseAdmin();
    if (!supabase) return null;

    incrementSupabaseCalls('candles');
    const { data, error } = await supabase
      .from('candles')
      .select('ts, close')
      .eq('symbol', symbol)
      .eq('timeframe', '15m')
      .order('ts', { ascending: false })
      .limit(1);

    if (error) return null;
    if (!data || data.length === 0) return null;

    const entry: LivePriceEntry = {
      symbol,
      price: Number(data[0].close),
      ts: data[0].ts,
      timeframe: DEFAULT_TIMEFRAME,
      source: 'supabase',
    };
    livePriceCache.set(symbol, entry);
    return entry;
  }

  // Crypto: fetch from exchange provider directly.
  const result = await fetch15mCandles(symbol, 2);
  if (result.candles.length === 0) return null;

  const entry = toLivePriceEntry(symbol, result.candles, result.delayed ? 'stale' : 'binance');
  if (entry) {
    livePriceCache.set(symbol, entry);
  }
  return entry;
}

export function createLivePriceRouter(deps: LivePriceRouteDeps = {}) {
  const router = Router();

  /**
   * GET /api/live-price/:symbol
   * Returns the latest close price for a symbol.
   * Cache hit = zero Supabase calls. Cache miss = one provider/Supabase call.
   */
  router.get('/live-price/:symbol', async (req: AuthenticatedRequest, res: Response) => {
    const rawSymbol = typeof req.params.symbol === 'string'
      ? req.params.symbol.trim().toUpperCase()
      : '';

    if (!isSupportedSymbol(rawSymbol)) {
      res.status(400).json({
        error: 'invalid_symbol',
        message: `Symbol must be one of: ${['XAUUSD', 'BTCUSDT', 'ETHUSDT'].join(', ')}`,
      });
      return;
    }

    try {
      const price = await getLivePrice(rawSymbol as SupportedSymbol, deps);
      if (!price) {
        res.status(404).json({
          error: 'price_not_found',
          message: `No live price available for ${rawSymbol}`,
        });
        return;
      }

      res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=10');
      res.json(price);
    } catch (err) {
      res.status(500).json({
        error: 'live_price_failed',
        message: err instanceof Error ? err.message : 'Unable to fetch live price',
      });
    }
  });

  /**
   * GET /api/live-prices
   * Returns all cached live prices.
   */
  router.get('/live-prices', async (_req: AuthenticatedRequest, res: Response) => {
    const prices = livePriceCache.getAll();
    res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=10');
    res.json({ prices, count: prices.length, timestamp: new Date().toISOString() });
  });

  return router;
}

export { livePriceCache };
