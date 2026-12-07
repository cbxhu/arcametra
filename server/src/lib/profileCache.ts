import type { SupabaseClient } from '@supabase/supabase-js';
import { TtlCache } from './cache.js';
import { incrementSupabaseCalls } from './supabaseCounter.js';

export interface CachedProfile {
  id: string;
  email: string;
  plan: 'free' | 'pro' | 'max';
  planExpiresAt: string | null;
  isSuperAdmin: boolean;
  isBanned: boolean;
  bannedReason: string | null;
  monthlyUsage: number;
  monthlyLimit: number | null;
  updatedAt: string | null;
}

// Keyed by user id. TTL 60s.
const profileCache = new TtlCache<string, CachedProfile>(60 * 1000);

/**
 * Gets a cached profile, or null if missing/expired.
 */
export function getCachedProfile(userId: string): CachedProfile | undefined {
  return profileCache.get(userId);
}

/**
 * Stores a profile in the cache.
 */
export function setCachedProfile(userId: string, profile: CachedProfile): void {
  profileCache.set(userId, profile);
}

/**
 * Removes a profile from the cache (call after plan/ban/quota changes).
 */
export function clearProfileCache(userId?: string): void {
  if (userId) {
    profileCache.delete(userId);
  } else {
    profileCache.clear();
  }
}

/**
 * Returns the number of cached profiles (useful for debugging egress).
 */
export function profileCacheSize(): number {
  return profileCache.size();
}

/**
 * Fetches a user's profile with a 60s server-side cache.
 * On cache miss, queries Supabase with only the columns needed for authz
 * (plan, ban status, super-admin flag, monthly usage).
 *
 * `fetchFromDb` receives a SupabaseClient and must return the minimal profile
 * row or null if not found. On cache miss it is called once and the result is
 * cached for 60s.
 */
export async function getProfileCached(
  userId: string,
  supabase: SupabaseClient,
  fetchFromDb: (client: SupabaseClient) => Promise<CachedProfile | null>,
): Promise<CachedProfile | null> {
  const cached = getCachedProfile(userId);
  if (cached) {
    return cached;
  }

  incrementSupabaseCalls('profiles');
  const profile = await fetchFromDb(supabase);
  if (profile) {
    setCachedProfile(userId, profile);
  }
  return profile;
}
