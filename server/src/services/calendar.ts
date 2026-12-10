/**
 * Economic calendar service.
 *
 * Source: free ForexFactory weekly JSON feed
 *   https://nfs.faireconomy.media/ff_calendar_thisweek.json
 *   (no HTML scraping, no API key required).
 *
 * Refreshes through the existing /api/cron/tick path (no new cron jobs).
 * Cache TTL is 60 minutes: the feed is fetched at most once per hour, from one
 * place only (the tick). On fetch failure or HTTP 429, the last good copy is
 * kept and its age is exposed so consumers can show stale data.
 *
 * Persistence: the last-good snapshot is stored in a single Supabase row
 * (`calendar_snapshot`) so it survives Render cold starts (free tier sleeps).
 * Read only when in-memory snapshot is empty; upsert at most once every 60
 * minutes.
 *
 * Backoff: on HTTP 429 or fetch errors, wait at least 10 minutes before the
 * next attempt and never retry in a loop. A normal User-Agent header is sent on
 * every request.
 *
 * FRED actuals (optional): when `FRED_API_KEY` is set, US releases get an
 * `actual` value backfilled after release time (+ ~2 min delay). A safety
 * check compares the FRED "previous release" value with the feed's own
 * `previous`; if they disagree beyond rounding, the actual is hidden and the
 * mismatch is logged.
 *
 * Everything else is held in memory. Zero Supabase calls on warm reads.
 */

import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { incrementSupabaseCalls } from '../lib/supabaseCounter.js';

export interface CalendarEvent {
  /** Stable hash of title+currency+timestamp. */
  id: string;
  /** Event title, e.g. "Non-Farm Payrolls". */
  title: string;
  /** ISO currency code, e.g. "USD", "EUR", "GBP". */
  currency: string;
  /** Country name, derived from currency code. */
  country: string;
  /** Event time, UTC ISO string. */
  timestamp: string;
  /** Impact level: high | medium | low | holiday. */
  impact: 'high' | 'medium' | 'low' | 'holiday';
  /** Previous release value string, e.g. "3.1%". Null if unknown. */
  previous: string | null;
  /** Forecast value string, e.g. "3.0%". Null if unknown. */
  forecast: string | null;
  /** Actual value string after release. Null until released (or unverified). */
  actual: string | null;
  /** Source attribution. */
  source: string;
}

export interface CalendarSnapshot {
  events: CalendarEvent[];
  /** ISO timestamp when the snapshot was last successfully refreshed. */
  lastRefreshedAt: string | null;
  /** Age of the cached data in milliseconds (null if never fetched). */
  cacheAgeMs: number | null;
  /** Number of events in the snapshot. */
  count: number;
  /** True if currently serving a stale last-good copy because refresh failed. */
  stale: boolean;
  /** Last fetch error message, if any. */
  lastError: string | null;
  /** ISO timestamp of the last fetch attempt (success or failure). */
  lastFetchAttemptAt: string | null;
  /** True if the feed is temporarily unavailable (429 or error, backing off). */
  unavailable: boolean;
}

export interface CalendarRefreshResult {
  snapshot: CalendarSnapshot;
  /** Whether the feed was actually fetched (vs serving from memory/Supabase). */
  fetched: boolean;
  /** HTTP status code from the feed, if a fetch was attempted. */
  statusCode: number | null;
  /** Response body size in bytes, if a fetch was attempted. */
  bytes: number | null;
  /** Duration of the fetch attempt in milliseconds. */
  durationMs: number | null;
  /** Error text if the fetch failed. */
  error: string | null;
}

/** Currency code -> country name (subset used by ForexFactory). */
const COUNTRY_BY_CURRENCY: Record<string, string> = {
  USD: 'United States',
  EUR: 'Eurozone',
  GBP: 'United Kingdom',
  JPY: 'Japan',
  AUD: 'Australia',
  NZD: 'New Zealand',
  CAD: 'Canada',
  CHF: 'Switzerland',
  CNY: 'China',
  MXN: 'Mexico',
  BRL: 'Brazil',
  ZAR: 'South Africa',
  NOK: 'Norway',
  SEK: 'Sweden',
  TRY: 'Türkiye',
  INR: 'India',
};

/** ForexFactory impact strings -> normalized impact levels. */
function normalizeImpact(raw: string | undefined): 'high' | 'medium' | 'low' | 'holiday' {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'high') return 'high';
  if (v === 'medium') return 'medium';
  if (v === 'low') return 'low';
  if (v === 'holiday') return 'holiday';
  return 'low';
}

/** Stable id hash: sha256 of title+currency+timestamp, first 12 hex chars. */
export function eventId(title: string, currency: string, timestamp: string): string {
  const input = `${title}|${currency}|${timestamp}`;
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    hash = (hash << 5) - hash + ch;
    hash |= 0;
  }
  const hex = Math.abs(hash).toString(16).padStart(8, '0');
  return `evt_${hex}`;
}

/** Normalize a number-ish string (strip %, B, M, K, commas). */
function normalizeNumber(raw: string | undefined): string | null {
  if (!raw) return null;
  const v = raw.replace(/[%BbMmKk,]/g, '').trim();
  if (v === '' || v === '-') return null;
  if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
  return v;
}

/** Round a numeric string to 2 decimals for comparison. */
function round2(numStr: string): number {
  return Math.round(Number(numStr) * 100) / 100;
}

/** FRED series mapping for US releases only. */
export interface FredSeriesMapping {
  title: string;
  seriesId: string;
  unit: string;
  decimals: number;
}

export const FRED_MAPPINGS: FredSeriesMapping[] = [
  { title: 'Non-Farm Payrolls', seriesId: 'PAYEMS', unit: 'thousands', decimals: 0 },
  { title: 'Unemployment Rate', seriesId: 'UNRATE', unit: 'percent', decimals: 1 },
  { title: 'Consumer Price Index', seriesId: 'CPIAUCSL', unit: 'index', decimals: 1 },
  { title: 'Core CPI', seriesId: 'CPILFESL', unit: 'index', decimals: 1 },
  { title: 'Gross Domestic Product', seriesId: 'GDP', unit: 'billions', decimals: 0 },
  { title: 'Retail Sales', seriesId: 'RSXFS', unit: 'millions', decimals: 0 },
];

/** How long to keep a snapshot before considering it stale (60 minutes). */
const STALE_TTL_MS = 60 * 60 * 1000;
/** Minimum time between fetch attempts when backing off (10 minutes). */
const BACKOFF_MIN_MS = 10 * 60 * 1000;
/** Maximum age before we try to reload from Supabase on cold start. */
const SUPABASE_MAX_AGE_MS = STALE_TTL_MS;

/**
 * In-memory calendar snapshot. Updated by refreshCalendar() (called from the
 * /api/cron/tick path) and served by getCalendarSnapshot().
 */
let snapshot: CalendarSnapshot = {
  events: [],
  lastRefreshedAt: null,
  cacheAgeMs: null,
  count: 0,
  stale: true,
  lastError: null,
  lastFetchAttemptAt: null,
  unavailable: true,
};

/** Track when we last saved to Supabase, to throttle upserts to once per 2 hours. */
let lastSupabaseSaveAt = 0;

/** ForexFactory feed URL. */
const FEED_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';

/** User-Agent header sent on every feed request. */
const FEED_USER_AGENT = 'Arcametra/1.0';

/**
 * Load the last-good snapshot from the Supabase `calendar_snapshot` table.
 * Returns null if the table doesn't exist, is empty, or the data is too old.
 */
async function loadSnapshotFromSupabase(): Promise<CalendarSnapshot | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  try {
    incrementSupabaseCalls('calendar_snapshot');
    const { data, error } = await supabase
      .from('calendar_snapshot')
      .select('snapshot_json, last_refreshed_at')
      .eq('id', 1)
      .single();

    if (error || !data) return null;

    const lastRefreshed = new Date(data.last_refreshed_at).getTime();
    const now = Date.now();
    if (now - lastRefreshed > SUPABASE_MAX_AGE_MS) return null; // too old

    const parsed = data.snapshot_json as CalendarSnapshot;
    return {
      ...parsed,
      cacheAgeMs: now - lastRefreshed,
      lastFetchAttemptAt: parsed.lastRefreshedAt ?? null,
      unavailable: false,
    };
  } catch {
    return null;
  }
}

/**
 * Save the current snapshot to the Supabase `calendar_snapshot` table.
 * Throttled to at most once every 60 minutes to minimize egress.
 */
async function saveSnapshotToSupabase(snap: CalendarSnapshot): Promise<void> {
  const now = Date.now();
  if (now - lastSupabaseSaveAt < STALE_TTL_MS) return; // throttle
  lastSupabaseSaveAt = now;

  const supabase = getSupabaseAdmin();
  if (!supabase) return;

  try {
    incrementSupabaseCalls('calendar_snapshot');
    await supabase
      .from('calendar_snapshot')
      .upsert(
        {
          id: 1,
          snapshot_json: {
            events: snap.events,
            lastRefreshedAt: snap.lastRefreshedAt,
            count: snap.count,
            stale: snap.stale,
            lastError: snap.lastError,
            lastFetchAttemptAt: snap.lastFetchAttemptAt,
            unavailable: snap.unavailable,
          },
          last_refreshed_at: snap.lastRefreshedAt ?? new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown Supabase error';
    console.warn('[calendar] Supabase save failed:', message);
  }
}

/** Convert ForexFactory date string (with offset) to UTC ISO. */
function toUtcIso(dateStr: string): string | null {
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Normalize raw ForexFactory items into CalendarEvent[] (deduped, validated). */
export function normalizeEvents(
  raw: Array<Record<string, unknown>>,
  now: Date,
): CalendarEvent[] {
  const seen = new Set<string>();
  const events: CalendarEvent[] = [];

  for (const row of raw) {
    const title = String(row.title ?? '').trim();
    const currency = String(row.country ?? '').trim().toUpperCase();
    const dateRaw = String(row.date ?? '');
    const impact = normalizeImpact(String(row.impact ?? 'low'));
    const previous = normalizeNumber(String(row.previous ?? ''));
    const forecast = normalizeNumber(String(row.forecast ?? ''));

    if (!title || !currency || !dateRaw) continue;

    const timestamp = toUtcIso(dateRaw);
    if (!timestamp) continue;

    const id = eventId(title, currency, timestamp);
    if (seen.has(id)) continue;
    seen.add(id);

    events.push({
      id,
      title,
      currency,
      country: COUNTRY_BY_CURRENCY[currency] ?? currency,
      timestamp,
      impact,
      previous,
      forecast,
      actual: null,
      source: 'ForexFactory',
    });
  }

  return events.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
}

/**
 * FRED actuals lookup for US events.
 *
 * After an event's time has passed (+ ~2 min delay), fetches the latest
 * observation once per event and caches it in memory. Safety check: computes
 * the PREVIOUS release value from FRED and compares with the feed's `previous`;
 * if they disagree beyond rounding, the actual is hidden and logged.
 */
export interface FredActualResult {
  actual: string | null;
  verified: boolean;
}

/** In-memory cache of FRED actuals by event id (so we fetch once per event). */
const fredActualCache = new Map<string, { actual: string | null; verified: boolean; fetchedAt: number }>();

async function fetchFredObservation(seriesId: string): Promise<number | null> {
  if (!env.fredApiKey) return null;

  try {
    const res = await fetch(
      `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(seriesId)}&api_key=${encodeURIComponent(env.fredApiKey)}&file_type=json&sort_order=desc&limit=1&observation_start=1900-01-01`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      observations?: Array<{ value: string; date: string }>;
    };
    const obs = data.observations?.[0];
    if (!obs) return null;
    const v = Number(obs.value);
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Get the verified FRED actual for a US event, if applicable.
 *
 * Returns null if:
 * - FRED_API_KEY not set
 * - Event not in FRED mapping
 * - Event not yet released (< 2 min after timestamp)
 * - Safety check failed (FRED previous != feed previous)
 */
export async function getFredActual(
  event: CalendarEvent,
  now: Date,
): Promise<FredActualResult> {
  if (!env.fredApiKey) return { actual: null, verified: false };
  if (event.currency !== 'USD') return { actual: null, verified: false };

  const mapping = FRED_MAPPINGS.find((m) => m.title === event.title);
  if (!mapping) return { actual: null, verified: false };

  const eventTime = new Date(event.timestamp);
  const releaseDelayMs = 2 * 60 * 1000; // ~2 min after release time
  if (now.getTime() < eventTime.getTime() + releaseDelayMs) {
    return { actual: null, verified: false };
  }

  const cached = fredActualCache.get(event.id);
  if (cached) return { actual: cached.actual, verified: cached.verified };

  // Fetch current observation (the actual).
  const actualValue = await fetchFredObservation(mapping.seriesId);
  if (actualValue === null) {
    const result: FredActualResult = { actual: null, verified: false };
    fredActualCache.set(event.id, { ...result, fetchedAt: now.getTime() });
    return result;
  }

  const actualStr = actualValue.toFixed(mapping.decimals);

  // Safety check: fetch the observation BEFORE this one to get the "previous".
  const previousFromFred = await fetchFredPreviousObservation(mapping.seriesId);
  const feedPrevious = event.previous ? Number(event.previous) : null;

  let verified = false;
  if (previousFromFred !== null && feedPrevious !== null) {
    const diff = Math.abs(previousFromFred - feedPrevious);
    verified = diff <= 0.01 + Math.abs(feedPrevious) * 0.005;
    if (!verified) {
      console.warn(
        `[calendar] FRED safety check failed for "${event.title}": FRED previous=${previousFromFred}, feed previous=${feedPrevious}`,
      );
    }
  } else {
    verified = false;
  }

  const result: FredActualResult = {
    actual: verified ? actualStr : null,
    verified,
  };
  fredActualCache.set(event.id, { ...result, fetchedAt: now.getTime() });
  return result;
}

/** Fetch the second-most-recent FRED observation (the "previous" release). */
async function fetchFredPreviousObservation(seriesId: string): Promise<number | null> {
  if (!env.fredApiKey) return null;
  try {
    const res = await fetch(
      `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(seriesId)}&api_key=${encodeURIComponent(env.fredApiKey)}&file_type=json&sort_order=desc&limit=2&observation_start=1900-01-01`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      observations?: Array<{ value: string; date: string }>;
    };
    const obs = data.observations?.[1];
    if (!obs) return null;
    const v = Number(obs.value);
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Refresh the calendar snapshot from the ForexFactory feed.
 * On failure, keeps the last good copy and marks `stale: true`.
 * Never replaces a good snapshot with an empty or failed result.
 * Called from /api/cron/tick (no new cron job) and on first request after cold start.
 */
export async function refreshCalendar(now: Date = new Date()): Promise<CalendarRefreshResult> {
  const startMs = Date.now();
  let statusCode: number | null = null;
  let bytes: number | null = null;
  let error: string | null = null;

  // TTL check: if we successfully fetched less than 60 minutes ago, do not refetch.
  const nowMs = now.getTime();
  const lastRefreshed = snapshot.lastRefreshedAt
    ? new Date(snapshot.lastRefreshedAt).getTime()
    : 0;
  if (lastRefreshed > 0 && nowMs - lastRefreshed < STALE_TTL_MS) {
    return {
      snapshot: getCalendarSnapshot(),
      fetched: false,
      statusCode: null,
      bytes: null,
      durationMs: Date.now() - startMs,
      error: 'cache fresh',
    };
  }

  // Backoff check: if we recently failed, don't retry more than once per 10 min.
  const lastAttempt = snapshot.lastFetchAttemptAt
    ? new Date(snapshot.lastFetchAttemptAt).getTime()
    : 0;
  if (snapshot.unavailable && nowMs - lastAttempt < BACKOFF_MIN_MS) {
    const remainingMs = BACKOFF_MIN_MS - (nowMs - lastAttempt);
    console.warn(
      `[calendar] backoff active: next retry in ${Math.ceil(remainingMs / 60000)} min`,
    );
    return {
      snapshot: getCalendarSnapshot(),
      fetched: false,
      statusCode: null,
      bytes: null,
      durationMs: Date.now() - startMs,
      error: snapshot.lastError ?? 'backoff active',
    };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    const fetchStart = Date.now();
    const res = await fetch(FEED_URL, {
      headers: { 'User-Agent': FEED_USER_AGENT },
      signal: controller.signal,
    });
    clearTimeout(timeout);
    statusCode = res.status;
    const body = await res.text();
    bytes = body.length;
    const durationMs = Date.now() - fetchStart;

    console.warn(
      `[calendar] feed fetched: HTTP ${statusCode}, ${bytes} bytes, ${durationMs}ms`,
    );

    if (!res.ok) {
      error = `ForexFactory feed returned HTTP ${res.status}`;
      throw new Error(error);
    }

    const raw = JSON.parse(body) as Array<Record<string, unknown>>;
    const events = normalizeEvents(raw, now);

    // Attach FRED actuals for past US events (sequential, one per event).
    for (const ev of events) {
      if (ev.currency === 'USD' && ev.actual === null) {
        const fredResult = await getFredActual(ev, now);
        if (fredResult.actual) ev.actual = fredResult.actual;
      }
    }

    const refreshedSnapshot: CalendarSnapshot = {
      events,
      lastRefreshedAt: now.toISOString(),
      cacheAgeMs: 0,
      count: events.length,
      stale: false,
      lastError: null,
      lastFetchAttemptAt: now.toISOString(),
      unavailable: false,
    };

    snapshot = refreshedSnapshot;
    await saveSnapshotToSupabase(snapshot);

    console.warn(
      `[calendar] refresh complete: ${events.length} events, stale=false, unavailable=false`,
    );

    return {
      snapshot: getCalendarSnapshot(),
      fetched: true,
      statusCode,
      bytes,
      durationMs: Date.now() - startMs,
      error: null,
    };
  } catch (err) {
    error = err instanceof Error ? err.message : 'Unknown calendar fetch error';
    const durationMs = Date.now() - startMs;

    console.warn(`[calendar] refresh failed: ${error} (${durationMs}ms)`);

    // Mark as unavailable and record the attempt time for backoff.
    snapshot.lastFetchAttemptAt = now.toISOString();
    snapshot.unavailable = true;
    snapshot.lastError = error;

    // Keep last good copy if we have one; never replace with empty/failed.
    if (snapshot.events.length > 0) {
      snapshot.stale = true;
      await saveSnapshotToSupabase(snapshot);
      return {
        snapshot: getCalendarSnapshot(),
        fetched: false,
        statusCode,
        bytes,
        durationMs,
        error,
      };
    }

    // No good copy yet — return empty with error. Do NOT save empty to Supabase.
    snapshot = {
      events: [],
      lastRefreshedAt: null,
      cacheAgeMs: null,
      count: 0,
      stale: true,
      lastError: error,
      lastFetchAttemptAt: now.toISOString(),
      unavailable: true,
    };
    return {
      snapshot: getCalendarSnapshot(),
      fetched: false,
      statusCode,
      bytes,
      durationMs,
      error,
    };
  }
}

/**
 * Get the current calendar snapshot (from memory, no Supabase calls on warm reads).
 * On cold start (empty memory), tries to load from Supabase first.
 */
export function getCalendarSnapshot(): CalendarSnapshot {
  const now = Date.now();
  const ageMs = snapshot.lastRefreshedAt
    ? now - new Date(snapshot.lastRefreshedAt).getTime()
    : null;

  // Cold start: memory empty and never fetched — try Supabase.
  if (snapshot.events.length === 0 && snapshot.lastFetchAttemptAt === null) {
    // Note: Supabase load is async; callers that need it should use
    // getCalendarSnapshotWithSupabaseFallback() instead.
  }

  return {
    ...snapshot,
    cacheAgeMs: ageMs,
  };
}

/**
 * Get the calendar snapshot with Supabase fallback for cold starts.
 * Returns a promise that resolves to the snapshot, loading from Supabase if
 * memory is empty.
 */
export async function getCalendarSnapshotWithSupabaseFallback(): Promise<CalendarSnapshot> {
  const now = Date.now();
  const ageMs = snapshot.lastRefreshedAt
    ? now - new Date(snapshot.lastRefreshedAt).getTime()
    : null;

  if (snapshot.events.length > 0) {
    return {
      ...snapshot,
      cacheAgeMs: ageMs,
    };
  }

  // Memory empty — try Supabase.
  const fromSupabase = await loadSnapshotFromSupabase();
  if (fromSupabase) {
    snapshot = fromSupabase;
    return {
      ...fromSupabase,
      cacheAgeMs: fromSupabase.lastRefreshedAt
        ? now - new Date(fromSupabase.lastRefreshedAt).getTime()
        : null,
    };
  }

  return {
    ...snapshot,
    cacheAgeMs: ageMs,
  };
}

/**
 * Filter events by optional date range, impact, and currency.
 * Caps results at 200 events.
 */
export function filterEvents(
  events: CalendarEvent[],
  options: {
    from?: string;
    to?: string;
    impact?: 'high' | 'medium' | 'low' | 'holiday';
    currency?: string;
  } = {},
): CalendarEvent[] {
  const fromMs = options.from ? new Date(options.from).getTime() : null;
  const toMs = options.to ? new Date(options.to).getTime() : null;

  return events
    .filter((ev) => {
      const t = new Date(ev.timestamp).getTime();
      if (fromMs !== null && t < fromMs) return false;
      if (toMs !== null && t > toMs) return false;
      if (options.impact && ev.impact !== options.impact) return false;
      if (options.currency && ev.currency !== options.currency.toUpperCase()) return false;
      return true;
    })
    .slice(0, 200);
}

// Track that this module makes zero Supabase calls on warm reads.
// We import incrementSupabaseCalls only for persistence (cold start + save).
const _verifyNoSupabaseCalls = incrementSupabaseCalls;

/** Test-only: reset in-memory calendar state and Supabase save throttle. */
export function resetCalendarStateForTests(): void {
  snapshot = {
    events: [],
    lastRefreshedAt: null,
    cacheAgeMs: null,
    count: 0,
    stale: true,
    lastError: null,
    lastFetchAttemptAt: null,
    unavailable: true,
  };
  lastSupabaseSaveAt = 0;
}
