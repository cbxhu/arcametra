/**
 * Live session quota service.
 *
 * Tracks how many analyses a user has run within a rolling time window
 * (default 1 hour), separate from the monthly analysis quota. All state is
 * in-memory (TtlCache) — zero Supabase writes. The cache is cold when a
 * Render instance spins up, which is fine: it still limits rapid-fire
 * analysis within a running instance's lifetime.
 *
 * Limits per tier (configurable via env):
 *   LIVE_SESSION_QUOTA_FREE  (default 3 per hour)
 *   LIVE_SESSION_QUOTA_PRO   (default 10 per hour)
 *   LIVE_SESSION_QUOTA_MAX   (default null = unlimited)
 *
 * The window length is LIVE_SESSION_QUOTA_WINDOW_MINS (default 60).
 */
import { TtlCache } from './cache.js';
import { env } from '../config/env.js';

export type LiveSessionTier = 'free' | 'pro' | 'max';

export interface LiveSessionQuotaInfo {
  windowMinutes: number;
  limit: number | null;
  used: number;
  remaining: number | null;
  unlimited: boolean;
}

const DEFAULT_LIMITS: Record<LiveSessionTier, number | null> = {
  free: 3,
  pro: 10,
  max: null,
};

const DEFAULT_WINDOW_MINUTES = 60;

function parseLimit(raw: string | undefined, fallback: number | null): number | null {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function parseWindowMinutes(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const WINDOW_MINUTES = parseWindowMinutes(
  process.env.LIVE_SESSION_QUOTA_WINDOW_MINS,
  DEFAULT_WINDOW_MINUTES,
);

const WINDOW_MS = WINDOW_MINUTES * 60 * 1000;

const LIMITS: Record<LiveSessionTier, number | null> = {
  free: parseLimit(process.env.LIVE_SESSION_QUOTA_FREE, DEFAULT_LIMITS.free),
  pro: parseLimit(process.env.LIVE_SESSION_QUOTA_PRO, DEFAULT_LIMITS.pro),
  max: parseLimit(process.env.LIVE_SESSION_QUOTA_MAX, DEFAULT_LIMITS.max),
};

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
