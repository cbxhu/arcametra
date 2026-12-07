/**
 * Twelve Data free-tier rate limiter.
 *
 * Limits: 8 requests / minute, 800 requests / day.
 * Enforced in-memory (single Render instance). Call acquireTwelveDataSlot()
 * before every Twelve Data HTTP request; it waits until a slot is available.
 */

const MAX_PER_MINUTE = 8;
const MAX_PER_DAY = 800;
const MINUTE_MS = 60 * 1000;

let minuteTimestamps: number[] = [];
let dailyCount = 0;
let dailyResetAt = 0;

function resetDailyIfNeeded(now: number): void {
  if (dailyResetAt === 0 || now >= dailyResetAt) {
    const tomorrow = new Date(now);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    tomorrow.setUTCHours(0, 0, 0, 0);
    dailyResetAt = tomorrow.getTime();
    dailyCount = 0;
  }
}

/**
 * Waits until a Twelve Data API slot is available, then reserves it.
 * Respects 8 requests/minute and 800 requests/day.
 */
export async function acquireTwelveDataSlot(): Promise<void> {
  while (true) {
    const now = Date.now();
    resetDailyIfNeeded(now);

    // Daily limit
    if (dailyCount >= MAX_PER_DAY) {
      const waitMs = dailyResetAt - now;
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, Math.min(waitMs, 60000)));
        continue;
      }
      resetDailyIfNeeded(Date.now());
      continue;
    }

    // Minute limit
    const oneMinuteAgo = now - MINUTE_MS;
    minuteTimestamps = minuteTimestamps.filter((t) => t > oneMinuteAgo);

    if (minuteTimestamps.length >= MAX_PER_MINUTE) {
      const oldest = minuteTimestamps[0];
      const waitMs = oldest + MINUTE_MS - now;
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, Math.min(waitMs, 60000)));
        continue;
      }
      continue;
    }

    // Reserve slot
    minuteTimestamps.push(now);
    dailyCount++;
    return;
  }
}

/**
 * Current rate-limit usage (for observability / debugging).
 */
export function getTwelveDataRateLimitStatus(): {
  minuteUsed: number;
  minuteLimit: number;
  dailyUsed: number;
  dailyLimit: number;
} {
  const now = Date.now();
  const oneMinuteAgo = now - MINUTE_MS;
  minuteTimestamps = minuteTimestamps.filter((t) => t > oneMinuteAgo);
  return {
    minuteUsed: minuteTimestamps.length,
    minuteLimit: MAX_PER_MINUTE,
    dailyUsed: dailyCount,
    dailyLimit: MAX_PER_DAY,
  };
}
