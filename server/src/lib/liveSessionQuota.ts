/**
 * Live session quota service.
 *
 * Tracks how many analyses a user has run within a rolling time window
 * (default 1 hour), separate from the daily/monthly analysis quota. All state is
 * in-memory (TtlCache) — zero Supabase writes. The cache is cold when a
 * Render instance spins up, which is fine: it still limits rapid-fire
 * analysis within a running instance's lifetime.
 *
 * Limits per tier (aligned with plan quotas):
 *   Free: 3 per hour (allows using all daily quota in one hour)
 *   Pro: 10 per hour (well above 350/month average of ~0.5/hour)
 *   Max: unlimited
 *
 * The window length is 60 minutes.
 */
import { TtlCache } from './cache.js';

export type LiveSessionTier = 'free' | 'pro' | 'max';

export interface LiveSessionQuotaInfo {
  windowMinutes: number;
  limit: number | null;
  used: number;
  remaining: number | null;
  unlimited: boolean;
}

const LIMITS: Record<LiveSessionTier, number | null> = {
  free: 3,
  pro: 10,
  max: null,
};

const WINDOW_MINUTES = 60;
const WINDOW_MS = WINDOW_MINUTES * 60 * 1000;

// Keyed by user id. Entries hold the count and the window start time.
// When the window expires, the count resets to 0.
interface LiveSessionEntry {
  count: number;
  windowStart: number;
}

const liveSessionCache = new Map<string, LiveSessionEntry>();

/**
 * Returns the current live session quota usage for a user, without consuming
 * anything. Call this for a pre-check (early feedback) or display.
 */
export function getLiveSessionQuota(
  userId: string,
  tier: LiveSessionTier,
): LiveSessionQuotaInfo {
  const entry = liveSessionCache.get(userId);
  const now = Date.now();

  let used = 0;
  if (entry && entry.windowStart + WINDOW_MS > now) {
    used = entry.count;
  } else {
    // Window expired (or no entry): reset.
    liveSessionCache.delete(userId);
  }

  const limit = LIMITS[tier];
  const unlimited = limit === null;

  return {
    windowMinutes: WINDOW_MINUTES,
    limit,
    used,
    remaining: unlimited ? null : Math.max(0, limit - used),
    unlimited,
  };
}

/**
 * Consumes one unit of live session quota for a user.
 *
 * Returns `{ allowed: true, quota }` if the user is within their limit, or
 * `{ allowed: false, quota }` if they have exceeded it. Nothing is consumed
 * when not allowed.
 */
export function consumeLiveSessionQuota(
  userId: string,
  tier: LiveSessionTier,
): { allowed: boolean; quota: LiveSessionQuotaInfo } {
  const limit = LIMITS[tier];
  const unlimited = limit === null;

  if (unlimited) {
    return {
      allowed: true,
      quota: {
        windowMinutes: WINDOW_MINUTES,
        limit: null,
        used: 0,
        remaining: null,
        unlimited: true,
      },
    };
  }

  const now = Date.now();
  const entry = liveSessionCache.get(userId);

  let count = 0;
  let windowStart = now;

  if (entry && entry.windowStart + WINDOW_MS > now) {
    // Still inside the current window.
    count = entry.count;
    windowStart = entry.windowStart;
  }
  // else: expired window — start fresh.

  if (count >= limit) {
    // Quota exceeded — do not consume.
    const remainingInfo: LiveSessionQuotaInfo = {
      windowMinutes: WINDOW_MINUTES,
      limit,
      used: count,
      remaining: 0,
      unlimited: false,
    };
    return { allowed: false, quota: remainingInfo };
  }

  // Consume one.
  const nextCount = count + 1;
  liveSessionCache.set(userId, { count: nextCount, windowStart });

  return {
    allowed: true,
    quota: {
      windowMinutes: WINDOW_MINUTES,
      limit,
      used: nextCount,
      remaining: Math.max(0, limit - nextCount),
      unlimited: false,
    },
  };
}

/**
 * Clears a user's live session quota (call on logout or plan change).
 * If no userId is given, clears all entries (useful for test isolation).
 */
export function clearLiveSessionQuota(userId?: string): void {
  if (userId) {
    liveSessionCache.delete(userId);
  } else {
    liveSessionCache.clear();
  }
}

/**
 * Returns the number of users currently tracked in the live session cache
 * (useful for debugging / monitoring).
 */
export function liveSessionCacheSize(): number {
  const now = Date.now();
  let active = 0;
  for (const [userId, entry] of liveSessionCache) {
    if (entry.windowStart + WINDOW_MS > now) {
      active += 1;
    } else {
      liveSessionCache.delete(userId);
    }
  }
  return active;
}

/**
 * Releases one live-session reservation when a persisted analysis fails.
 * The cache mutation is synchronous, so concurrent requests cannot interleave
 * between reading and writing this counter.
 */
export function releaseLiveSessionQuota(userId: string): void {
  const entry = liveSessionCache.get(userId);
  if (!entry || entry.windowStart + WINDOW_MS <= Date.now()) return;
  if (entry.count <= 1) liveSessionCache.delete(userId);
  else liveSessionCache.set(userId, { ...entry, count: entry.count - 1 });
}
