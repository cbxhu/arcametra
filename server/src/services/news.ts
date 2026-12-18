import { env } from '../config/env.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { generateStrictJson, llmFriendlyError, dailyCapRemaining } from '../lib/llm.js';

const MAX_TAG_RESPONSE_CHARS = 500;

/**
 * Free economic calendar sources:
 * - Recurring high-impact events are predictable (NFP = first Friday, FOMC = 8 dates/year, etc.).
 * - We generate events for the next 30 days based on known patterns.
 * - Admins can also add custom events via the admin dashboard (stored in news_items).
 */

/**
 * Known recurring US economic events with their typical monthly pattern.
 * These generate calendar entries for the next N days.
 */
const RECURRING_EVENTS: Array<{
  title: string;
  source: string;
  markets: string[];
  importance: 1 | 2 | 3;
  /** Generate a Date for this event within the next 30 days, or null if none. */
  nextOccurrence: (now: Date) => Date | null;
}> = [
  {
    title: 'Non-Farm Payrolls (NFP)',
    source: 'US Bureau of Labor Statistics',
    markets: ['crypto', 'crude'],
    importance: 3,
    nextOccurrence: (now: Date) => {
      // NFP: first Friday of each month
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      const dayOfWeek = firstDay.getUTCDay(); // 0 = Sunday
      const daysToFirstFriday = (5 - dayOfWeek + 7) % 7 || 0; // 5 = Friday
      const firstFriday = new Date(firstDay);
      firstFriday.setUTCDate(firstDay.getUTCDate() + daysToFirstFriday);
      if (firstFriday < now) {
        // Try next month
        const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        const nextDoW = nextMonth.getUTCDay();
        const nextDays = (5 - nextDoW + 7) % 7 || 0;
        const nf = new Date(nextMonth);
        nf.setUTCDate(nextMonth.getUTCDate() + nextDays);
        return nf;
      }
      return firstFriday;
    },
  },
  {
    title: 'Consumer Price Index (CPI)',
    source: 'US Bureau of Labor Statistics',
    markets: ['crude', 'crypto'],
    importance: 3,
    nextOccurrence: (now: Date) => {
      // CPI: typically mid-month (around 10th-15th)
      const target = new Date(now.getFullYear(), now.getMonth(), 13);
      if (target < now) {
        const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 13);
        return nextMonth;
      }
      return target;
    },
  },
  {
    title: 'FOMC Meeting',
    source: 'Federal Reserve',
    markets: ['crypto', 'crude'],
    importance: 3,
    nextOccurrence: (now: Date) => {
      // FOMC: 8 scheduled meetings per year, roughly every 6 weeks
      // 2026 dates (approximate): Jan 28-29, Mar 18-19, May 6-7, Jun 10-11, Jul 28-29, Sep 16-17, Oct 28-29, Dec 9-10
      const fomc2026 = [
        new Date(Date.UTC(2026, 0, 29)),   // Jan 29
        new Date(Date.UTC(2026, 2, 19)),   // Mar 19
        new Date(Date.UTC(2026, 4, 7)),    // May 7
        new Date(Date.UTC(2026, 5, 11)),   // Jun 11
        new Date(Date.UTC(2026, 6, 29)),   // Jul 29
        new Date(Date.UTC(2026, 8, 17)),   // Sep 17
        new Date(Date.UTC(2026, 9, 29)),   // Oct 29
        new Date(Date.UTC(2026, 11, 10)),  // Dec 10
      ];
      const next = fomc2026.find((d) => d >= now);
      return next ?? null;
    },
  },
  {
    title: 'Fed Chair Speech',
    source: 'Federal Reserve',
    markets: ['crypto'],
    importance: 2,
    nextOccurrence: (now: Date) => {
      // Generic: next Thursday at 13:30 UTC (common Fed speaker time)
      const thursday = new Date(now);
      const dayOfWeek = thursday.getUTCDay();
      const daysToThursday = (4 - dayOfWeek + 7) % 7 || 7;
      thursday.setUTCDate(now.getUTCDate() + daysToThursday);
      thursday.setUTCHours(13, 30, 0, 0);
      if (thursday < now) {
        thursday.setUTCDate(thursday.getUTCDate() + 7);
      }
      return thursday;
    },
  },
  {
    title: 'EIA Crude Oil Inventories',
    source: 'US Energy Information Administration',
    markets: ['crude'],
    importance: 2,
    nextOccurrence: (now: Date) => {
      // EIA: typically Wednesday at 14:30 UTC
      const wednesday = new Date(now);
      const dayOfWeek = wednesday.getUTCDay();
      const daysToWednesday = (3 - dayOfWeek + 7) % 7 || 7;
      wednesday.setUTCDate(now.getUTCDate() + daysToWednesday);
      wednesday.setUTCHours(14, 30, 0, 0);
      if (wednesday < now) {
        wednesday.setUTCDate(wednesday.getUTCDate() + 7);
      }
      return wednesday;
    },
  },
];

/**
 * Generates economic calendar events for the next 30 days based on recurring patterns.
 */
export function generateEconomicCalendar(now: Date = new Date()): Array<{
  source: string;
  title: string;
  url: string;
  summary: string;
  markets: string[];
  lean: 'bullish' | 'bearish' | 'neutral';
  importance: number;
  published_at: string;
  event_time: string | null;
}> {
  const events: Array<{
    source: string;
    title: string;
    url: string;
    summary: string;
    markets: string[];
    lean: 'bullish' | 'bearish' | 'neutral';
    importance: number;
    published_at: string;
    event_time: string | null;
  }> = [];

  const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  for (const ev of RECURRING_EVENTS) {
    const eventTime = ev.nextOccurrence(now);
    if (!eventTime || eventTime > thirtyDaysFromNow) continue;

    events.push({
      source: ev.source,
      title: ev.title,
      url: 'https://www.forexfactory.com/calendar',
      summary: `High-impact ${ev.title} event. Expect increased volatility in ${ev.markets.join(', ')}.`,
      markets: ev.markets,
      lean: 'neutral',
      importance: ev.importance,
      published_at: now.toISOString(),
      event_time: eventTime.toISOString(),
    });
  }

  return events.sort((a, b) => {
    const at = a.event_time ? new Date(a.event_time).getTime() : 0;
    const bt = b.event_time ? new Date(b.event_time).getTime() : 0;
    return at - bt;
  });
}

/**
 * Market news from biquote (GET /api/news/market).
 * The docs do not publish the response shape, so common field names are accepted.
 */
export function parseBiquoteNews(data: unknown): Array<{ source: string; title: string; url: string; summary: string | null; published_at: string }> {
  const body = data as any;
  const list: any[] = Array.isArray(body) ? body : body?.items ?? body?.articles ?? body?.news ?? body?.results ?? [];
  return list.flatMap((row) => {
    const title = String(row?.title ?? row?.headline ?? '').trim();
    const url = String(row?.url ?? row?.link ?? '').trim();
    if (!title || !/^https?:\/\//.test(url)) return [];
    const date = new Date(row.publishedAt ?? row.published_at ?? row.published ?? row.pubDate ?? row.timestamp ?? row.time ?? Date.now());
    const summary = String(row.summary ?? row.description ?? '').replace(/<[^>]*>/g, '').trim();
    return [{
      source: String(row.source?.name ?? row.source ?? 'biquote'),
      title,
      url,
      summary: summary ? summary.slice(0, 500) : null,
      published_at: (Number.isNaN(date.getTime()) ? new Date() : date).toISOString(),
    }];
  });
}

export async function fetchBiquoteNews() {
  const res = await fetch('https://biquote.io/api/news/market?maxResults=50', {
    headers: { 'User-Agent': 'Arcametra/1.0' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`biquote news HTTP ${res.status}`);
  return parseBiquoteNews(await res.json());
}

/**
 * Strict JSON schema for a single tagged news item.
 */
const TAG_NEWS_ITEM_SCHEMA: Record<string, unknown> = {
  type: 'object',
  required: ['markets', 'lean', 'importance'],
  properties: {
    markets: { type: 'array' },
    lean: { type: 'string' },
    importance: { type: 'integer' },
  },
};

/**
 * Tags a batch of news items (up to ~10) with markets, lean, and importance
 * using a single LLM request. Returns null if the LLM is unavailable or
 * the daily cap is reached (caller should use keyword fallback).
 */
export async function tagNewsBatch(
  items: Array<{ title: string; summary: string; source: string }>,
): Promise<Array<{ markets: string[]; lean: 'bullish' | 'bearish' | 'neutral'; importance: number }> | null> {
  if (!env.nvidiaApiKeys.some(Boolean)) return null;

  const remaining = dailyCapRemaining();
  if (remaining <= 0) return null;

  // Cap batch size to ~10 items per request to keep prompts small.
  const batch = items.slice(0, 10);

  try {
    const result = await generateStrictJson({
      requireVision: false,
      timeoutMs: 12_000,
      strictJson: true,
      jsonSchema: {
        type: 'object',
        required: ['tags'],
        properties: {
          tags: { type: 'array' },
        },
      },
      contents: [{
        parts: [{
          text: [
            'Tag each financial news item for a trading dashboard. Respond ONLY with JSON:',
            `{ "tags": [ { "markets": ["crypto"|"crude"], "lean": "bullish"|"bearish"|"neutral", "importance": 1|2|3 }, ... ] }`,
            '',
            'Rules:',
            '- markets: which assets are affected (crypto = BTC/ETH/SOL, crude = oil)',
            '- lean: expected directional bias (bullish/bearish/neutral)',
            '- importance: 1=low, 2=medium, 3=high (market-moving)',
            '- Be conservative: if unsure, use ["neutral"] and importance 1',
            '- Return one tag object per input item, in the same order',
            '',
            ...batch.map((it, i) =>
              `${i + 1}. Source: ${it.source}\n   Title: ${it.title}\n   Summary: ${it.summary?.slice(0, 300) ?? ''}`,
            ),
          ].join('\n'),
        }],
      }],
    });

    const parsed = result.parsed as { tags?: unknown } | null;
    const tags = Array.isArray(parsed?.tags) ? parsed.tags : [];

    return batch.map((_it, i) => {
      const tag = tags[i] as Record<string, unknown> | undefined;
      const markets = Array.isArray(tag?.markets) ? tag.markets : ['neutral'];
      const leanVal = tag?.lean;
      const lean = ['bullish', 'bearish', 'neutral'].includes(String(leanVal)) ? (leanVal as 'bullish' | 'bearish' | 'neutral') : 'neutral';
      const impVal = tag?.importance;
      const importance = [1, 2, 3].includes(impVal as number) ? (impVal as 1 | 2 | 3) : 1;
      return { markets, lean, importance };
    });
  } catch {
    return null;
  }
}

/**
 * Tags a single news item with markets, lean, and importance using the LLM.
 * Returns null if the LLM is unavailable or fails (caller should use defaults).
 * Kept for backward compatibility; prefer tagNewsBatch in pollNews.
 */
export async function tagNewsItem(
  title: string,
  summary: string,
  source: string,
): Promise<{ markets: string[]; lean: 'bullish' | 'bearish' | 'neutral'; importance: number } | null> {
  const result = await tagNewsBatch([{ title, summary, source }]);
  return result ? result[0] : null;
}

/**
 * Interface for news item to insert into Supabase.
 */
export interface NewsItemInsert {
  source: string;
  title: string;
  url: string;
  summary: string | null;
  markets: string[];
  lean: 'bullish' | 'bearish' | 'neutral';
  importance: number;
  published_at: string;
  event_time: string | null;
}

/**
 * Polls news sources, tags items, and upserts them into Supabase.
 * Called by /api/cron/news (recommend hourly).
 *
 * Dedup uses batched queries instead of per-item SELECTs:
 * - One query fetches all existing (source, title, event_time) for calendar events
 * - One query per feed fetches all existing URLs for RSS items
 * This reduces Supabase reads from O(N) to O(1) per poll run.
 */
export async function pollNews(
  supabase: SupabaseClient,
): Promise<{ inserted: number; skipped: number; errors: string[] }> {
  let inserted = 0;
  let skipped = 0;
  const errors: string[] = [];

  // NOTE: Synthetic calendar events are no longer inserted by the news poller.
  // Economic calendar data comes exclusively from the calendar service
  // (biquote feed) via /api/calendar.
  // The generateEconomicCalendar() function is retained for reference but
  // no longer called here.

  try {
    const items = await fetchBiquoteNews();
    if (items.length === 0) return { inserted, skipped, errors: ['biquote news returned no items'] };

    const { data: existing, error: readErr } = await supabase
      .from('news_items')
      .select('url')
      .in('url', items.map((i) => i.url));
    if (readErr) errors.push(`dedup read failed: ${readErr.message}`);
    const seen = new Set((existing ?? []).map((r) => r.url));

    const fresh: typeof items = [];
    for (const item of items) {
      if (seen.has(item.url)) {
        skipped += 1;
        continue;
      }
      seen.add(item.url);
      fresh.push(item);
    }

    const tags = await tagNewsBatch(fresh.map((i) => ({ title: i.title, summary: i.summary ?? '', source: i.source })));
    const rows: NewsItemInsert[] = fresh.map((item, i) => ({
      ...item,
      markets: tags?.[i]?.markets ?? ['neutral'],
      lean: tags?.[i]?.lean ?? 'neutral',
      importance: tags?.[i]?.importance ?? 1,
      event_time: null,
    }));

    if (rows.length > 0) {
      const { error } = await supabase.from('news_items').insert(rows);
      if (error) errors.push(`insert failed: ${error.message}`);
      else inserted = rows.length;
    }
  } catch (err) {
    errors.push(`biquote news poll failed: ${err instanceof Error ? err.message : 'Unknown'}`);
  }

  return { inserted, skipped, errors };
}

/**
 * Fetches news items from Supabase with optional filtering.
 */
export async function getNewsItems(
  supabase: SupabaseClient,
  options: {
    markets?: string;
    lean?: 'bullish' | 'bearish' | 'neutral';
    importance?: number;
    limit?: number;
    offset?: number;
  } = {},
): Promise<{ items: unknown[]; total: number }> {
  let query = supabase
    .from('news_items')
    .select('id, source, title, url, summary, markets, lean, importance, published_at, event_time, created_at', { count: 'exact' })
    .order('published_at', { ascending: false });

  if (options.markets) {
    query = query.overlaps('markets', [options.markets]);
  }
  if (options.lean) {
    query = query.eq('lean', options.lean);
  }
  if (options.importance) {
    query = query.gte('importance', options.importance);
  }

  const limit = options.limit ?? 50;
  const offset = options.offset ?? 0;
  query = query.range(offset, offset + limit - 1);

  const { data, error, count } = await query;

  if (error) {
    throw new Error(`Failed to fetch news: ${error.message}`);
  }

  return { items: data ?? [], total: count ?? 0 };
}
