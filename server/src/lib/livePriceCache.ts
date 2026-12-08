/**
 * Server-side live price cache — in-memory, single-process.
 *
 * Stores the latest close price per symbol (across all timeframes).
 * Updated by the tick cron job after fetching fresh candles, so
 * /api/live-price/:symbol can serve the latest price with ZERO Supabase calls
 * on cache hit.
 *
 * TTL is short (60s) because the cache is meant to be refreshed by the tick.
 * Render free tier spins down instances after inactivity, so the cache is
 * cold on each new instance — that's fine, it still helps within a running
 * instance's lifetime.
 */
export interface LivePriceEntry {
  symbol: string;
  price: number;      // latest close
  ts: string;         // ISO timestamp of the candle
  timeframe: string;  // timeframe the price came from
  source: 'binance' | 'coinbase' | 'twelve-data' | 'supabase' | 'stale';
}

export class LivePriceCache {
  private readonly store = new Map<string, { value: LivePriceEntry; expires: number }>();
  private readonly ttlMs: number;

  constructor(ttlMs: number = 60_000) {
    this.ttlMs = ttlMs;
  }

  get(symbol: string): LivePriceEntry | undefined {
    const entry = this.store.get(symbol);
    if (!entry) return undefined;
    if (entry.expires <= Date.now()) {
      this.store.delete(symbol);
      return undefined;
    }
    return entry.value;
  }

  set(symbol: string, entry: LivePriceEntry): void {
    this.store.set(symbol, { value: entry, expires: Date.now() + this.ttlMs });
  }

  delete(symbol: string): boolean {
    return this.store.delete(symbol);
  }

  clear(): void {
    this.store.clear();
  }

  /** Returns all live prices (expired entries purged first). */
  getAll(): LivePriceEntry[] {
    const now = Date.now();
    for (const [symbol, entry] of this.store) {
      if (entry.expires <= now) {
        this.store.delete(symbol);
      }
    }
    return [...this.store.values()].map((e) => e.value);
  }

  size(): number {
    this.getAll(); // purge expired
    return this.store.size;
  }
}

/** Singleton instance shared across the server process. */
export const livePriceCache = new LivePriceCache();
