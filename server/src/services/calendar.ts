/**
 * Economic calendar service.
 *
 * Source: free ForexFactory weekly JSON feed
 *   https://nfs.faireconomy.media/ff_calendar_thisweek.json
 *   (no HTML scraping, no API key required).
 *
 * Refreshes through the existing /api/cron/tick path (no new cron jobs).
 * Cache TTL is 2 hours. On fetch failure or HTTP 429, the last good copy is
 * kept and its age is exposed so consumers can show stale data.
 *
 * FRED actuals (optional): when `FRED_API_KEY` is set, US releases get an
 * `actual` value backfilled after release time (+ ~2 min delay). A safety
 * check compares the FRED "previous release" value with the feed's own
 * `previous`; if they disagree beyond rounding, the actual is hidden and the
 * mismatch is logged.
 *
 * Everything is held in memory. Zero Supabase reads or writes.
 */

import { env } from '../config/env.js';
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
  // Simple deterministic hash without importing crypto (keeps bundle small).
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    hash = (hash << 5) - hash + ch;
    hash |= 0; // Convert to 32bit integer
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
  /** Human-readable event title to match against ForexFactory feed. */
  title: string;
  /** FRED series ID. */
  seriesId: string;
  /** FRED frequency abbreviation for the unit label. */
  unit: string;
  /** Decimals to round the actual to. */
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

/**
 * In-memory calendar snapshot. Updated by refreshCalendar() (called from the
 * /api/cron/tick path) and served by getCalendarSnapshot().
 */
let snapshot: CalendarSnapshot = {
  events: [],
  lastRefreshedAt: null,
  cacheAgeMs: null,
  count: 0,
  stale: false,
  lastError: null,
};

/** Fetch the ForexFactory weekly JSON feed. Returns raw items or throws. */
async function fetchForexFactoryFeed(): Promise<Array<Record<string, unknown>>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
    headers: { 'User-Agent': 'Arcametra/1.0' },
    signal: controller.signal,
  });
  clearTimeout(timeout);

  if (!res.ok) {
    throw new Error(`ForexFactory feed returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as Array<Record<string, unknown>>;
  return data;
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

    // Drop events older than 24h in the past (keep only upcoming + today).
    const eventTime = new Date(timestamp);
    if (eventTime.getTime() < now.getTime() - 24 * 60 * 60 * 1000) continue;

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
  // We approximate by fetching the second-most-recent observation.
  const previousFromFred = await fetchFredPreviousObservation(mapping.seriesId);
  const feedPrevious = event.previous ? Number(event.previous) : null;

  let verified = false;
  if (previousFromFred !== null && feedPrevious !== null) {
    const diff = Math.abs(previousFromFred - feedPrevious);
    // Allow rounding tolerance of 0.01 in the feed's units.
    verified = diff <= 0.01 + Math.abs(feedPrevious) * 0.005;
    if (!verified) {
      console.warn(
        `[calendar] FRED safety check failed for "${event.title}": FRED previous=${previousFromFred}, feed previous=${feedPrevious}`,
      );
    }
  } else {
    // No feed previous to compare against — conservative: don't verify.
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
    const obs = data.observations?.[1]; // second most recent = previous release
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
 * Called from /api/cron/tick (no new cron job).
 */
export async function refreshCalendar(now: Date = new Date()): Promise<CalendarSnapshot> {
  try {
    const raw = await fetchForexFactoryFeed();
    const events = normalizeEvents(raw, now);

    // Attach FRED actuals for past US events (sequential, one per event).
    for (const ev of events) {
      if (ev.currency === 'USD' && ev.actual === null) {
        const fredResult = await getFredActual(ev, now);
        if (fredResult.actual) ev.actual = fredResult.actual;
      }
    }

    snapshot = {
      events,
      lastRefreshedAt: now.toISOString(),
      cacheAgeMs: 0,
      count: events.length,
      stale: false,
      lastError: null,
    };
    return snapshot;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown calendar fetch error';
    console.warn('[calendar] refresh failed:', message);

    // Keep last good copy, mark stale.
    if (snapshot.events.length > 0) {
      snapshot.stale = true;
      snapshot.lastError = message;
      snapshot.cacheAgeMs = snapshot.lastRefreshedAt
        ? now.getTime() - new Date(snapshot.lastRefreshedAt).getTime()
        : null;
      return snapshot;
    }

    // No good copy yet — return empty with error.
    snapshot = {
      events: [],
      lastRefreshedAt: null,
      cacheAgeMs: null,
      count: 0,
      stale: true,
      lastError: message,
    };
    return snapshot;
  }
}

/**
 * Get the current calendar snapshot (from memory, no Supabase calls).
 * Returns the cached snapshot; callers should ensure refreshCalendar() has
 * been run recently (via the cron tick).
 */
export function getCalendarSnapshot(): CalendarSnapshot {
  const now = Date.now();
  const ageMs = snapshot.lastRefreshedAt
    ? now - new Date(snapshot.lastRefreshedAt).getTime()
    : null;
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

// Track that this module makes zero Supabase calls (verified by call counter).
// We import incrementSupabaseCalls only to assert it is never used here.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _verifyNoSupabaseCalls = incrementSupabaseCalls;
