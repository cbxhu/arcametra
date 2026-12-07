import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request Supabase call counter using AsyncLocalStorage.
 *
 * Middleware in app.ts reads `takeSupabaseCalls()` at the end of each request
 * and logs how many Supabase calls were made. This lets us measure before/after
 * egress reduction without calling Supabase itself.
 *
 * Call `incrementSupabaseCalls()` anywhere a Supabase query is issued
 * (e.g. in profile cache, admin routes, market data).
 */
const als = new AsyncLocalStorage<Map<string, number>>();

export function withSupabaseCallTracking<T>(reqId: string, fn: () => Promise<T>): Promise<T> {
  const store = new Map<string, number>();
  return als.run(store, fn);
}

export function incrementSupabaseCalls(table: string): void {
  const store = als.getStore();
  if (!store) return;
  const key = table;
  store.set(key, (store.get(key) ?? 0) + 1);
}

export function takeSupabaseCalls(): Record<string, number> {
  const store = als.getStore();
  if (!store) return {};
  return Object.fromEntries(store);
}
