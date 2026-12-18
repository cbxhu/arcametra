/**
 * Bounded TTL cache with LRU eviction and single-flight loading.
 *
 * This is process-local by design: no paid cache service or extra database
 * traffic is required. It is most effective on the single Render web service.
 */
export interface TtlCacheStats {
  size: number;
  inFlight: number;
  hits: number;
  misses: number;
  loads: number;
  evictions: number;
}

export class TtlCache<K, V> {
  private readonly store = new Map<K, { value: V; expires: number }>();
  private readonly pending = new Map<K, Promise<V>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private hits = 0;
  private misses = 0;
  private loads = 0;
  private evictions = 0;
  private generation = 0;

  constructor(ttlMs: number, maxEntries = 1000) {
    this.ttlMs = Math.max(1, ttlMs);
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  get(key: K): V | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }
    if (entry.expires <= Date.now()) {
      this.store.delete(key);
      this.misses += 1;
      return undefined;
    }
    // Refresh insertion order to make this an LRU cache.
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits += 1;
    return entry.value;
  }

  set(key: K, value: V, ttlMs = this.ttlMs): void {
    this.store.delete(key);
    this.store.set(key, { value, expires: Date.now() + Math.max(1, ttlMs) });
    this.evictExpired();
    while (this.store.size > this.maxEntries) {
      const oldest = this.store.keys().next();
      if (oldest.done) break;
      this.store.delete(oldest.value);
      this.evictions += 1;
    }
  }

  async getOrLoad(
    key: K,
    loader: () => Promise<V>,
    ttl: number | ((value: V) => number) = this.ttlMs,
  ): Promise<V> {
    const cached = this.get(key);
    if (cached !== undefined) return cached;

    const existing = this.pending.get(key);
    if (existing) return existing;

    this.loads += 1;
    const generation = this.generation;
    const task = loader()
      .then((value) => {
        // A cache clear during an in-flight load must not repopulate stale data.
        if (generation === this.generation) {
          const ttlMs = typeof ttl === 'function' ? ttl(value) : ttl;
          this.set(key, value, ttlMs);
        }
        return value;
      })
      .finally(() => {
        if (this.pending.get(key) === task) this.pending.delete(key);
      });
    this.pending.set(key, task);
    return task;
  }

  delete(key: K): boolean {
    this.generation += 1;
    this.pending.delete(key);
    return this.store.delete(key);
  }

  clear(): void {
    this.generation += 1;
    this.store.clear();
    this.pending.clear();
  }

  size(): number {
    this.evictExpired();
    return this.store.size;
  }

  stats(): TtlCacheStats {
    this.evictExpired();
    return {
      size: this.store.size,
      inFlight: this.pending.size,
      hits: this.hits,
      misses: this.misses,
      loads: this.loads,
      evictions: this.evictions,
    };
  }

  private evictExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.store) {
      if (entry.expires <= now) this.store.delete(key);
    }
  }
}

/** Helper to build a stable cache key from an object's stringifiable fields. */
export function cacheKey(...parts: (string | number | boolean | null | undefined)[]): string {
  return parts.map((part) => (part === null || part === undefined ? 'null' : String(part))).join(':');
}
