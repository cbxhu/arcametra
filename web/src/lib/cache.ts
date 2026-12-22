/**
 * Client-side TTL cache for API responses.
 *
 * Reduces repeated fetches to the same endpoint within the TTL window.
 * This cuts Supabase egress because cached responses never hit the network
 * (and therefore never reach Supabase).
 *
 * Entries are keyed by a string and expire after `ttlMs`.
 */
export class ClientTtlCache<V> {
  private readonly store = new Map<string, { value: V; expires: number }>();
  private readonly ttlMs: number;

  constructor(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  get(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expires <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: V): void {
    this.store.set(key, { value, expires: Date.now() + this.ttlMs });
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

/**
 * Builds a stable cache key from parts.
 */
export function clientCacheKey(...parts: (string | number | boolean | null | undefined)[]): string {
  return parts.map((p) => (p === null || p === undefined ? 'null' : String(p))).join(':');
}


/**
 * Shares an identical in-flight request between concurrent callers.
 * The promise is removed on either success or failure; this never caches
 * account, quota, or other response data beyond the lifetime of the request.
 */
const inFlightRequests = new Map<string, Promise<unknown>>();

export function dedupeRequest<T>(key: string, request: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key);
  if (existing) return existing as Promise<T>;

  const pending = request();
  inFlightRequests.set(key, pending);
  void pending.finally(() => {
    if (inFlightRequests.get(key) === pending) inFlightRequests.delete(key);
  }).catch(() => {
    // The original promise carries the error to every caller.
  });
  return pending;
}
