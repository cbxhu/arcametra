/**
 * Generic TTL (time-to-live) in-memory cache.
 *
 * Entries expire after `ttlMs`. `get` returns `undefined` on miss or expiry.
 * `set` overwrites any existing entry and resets its expiry.
 *
 * This is a single-process Render instance cache. It reduces repeated
 * Supabase reads for hot endpoints (/api/me, /health, /api/admin/users,
 * engine analysis results) without introducing an external dependency.
 *
 * NOTE: Render free tier spins down instances after inactivity, so the cache
 * is cold on each new instance. That's fine — it still helps within a
 * running instance's lifetime.
 */
export class TtlCache<K, V> {
  private readonly store = new Map<K, { value: V; expires: number }>();
  private readonly ttlMs: number;

  constructor(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  get(key: K): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expires <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: K, value: V): void {
    this.store.set(key, { value, expires: Date.now() + this.ttlMs });
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    // Purge expired entries before reporting size.
    const now = Date.now();
    for (const [key, entry] of this.store) {
      if (entry.expires <= now) {
        this.store.delete(key);
      }
    }
    return this.store.size;
  }
}

/**
 * Helper to build a stable cache key from an object's stringifiable fields.
 */
export function cacheKey(...parts: (string | number | boolean | null | undefined)[]): string {
  return parts.map((p) => (p === null || p === undefined ? 'null' : String(p))).join(':');
}
