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
    markets: ['gold', 'crypto', 'crude'],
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
    markets: ['gold', 'crude', 'crypto'],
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
    markets: ['gold', 'crypto', 'crude'],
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
    markets: ['gold', 'crypto'],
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
 * Parses an RSS feed URL into a list of news items.
 * Uses the browser/fetch-compatible RSS XML parsing.
 */
export async function fetchRSSFeed(url: string): Promise<Array<{
  title: string;
  url: string;
  summary: string;
  published_at: string;
}>> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Arcametra/1.0' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const xml = await res.text();

    // Simple RSS item extraction without external XML parser
    const items: Array<{ title: string; url: string; summary: string; published_at: string }> = [];
    const itemRegex = /<item[^>]*>([\s\S]*?)<\/item>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && items.length < 20) {
      const itemXml = match[1];
      const titleMatch = itemXml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const linkMatch = itemXml.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
      const descMatch = itemXml.match(/<description[^>]*>([\s\S]*?)<\/description>/i);
      const pubMatch = itemXml.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i);

      const title = titleMatch?.[1]?.replace(/<[^>]*>/g, '').trim() || '';
      const link = linkMatch?.[1]?.replace(/<[^>]*>/g, '').trim() || '';
      const summary = descMatch?.[1]?.replace(/<[^>]*>/g, '').trim() || '';
      const publishedAt = pubMatch?.[1] ? new Date(pubMatch[1]).toISOString() : new Date().toISOString();

      if (title && link) {
        items.push({ title, url: link, summary, published_at: publishedAt });
      }
    }
    return items;
  } catch {
    return [];
  }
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
  if (!env.nvidiaApiKey) return null;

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
            `{ "tags": [ { "markets": ["gold"|"crude"|"crypto"], "lean": "bullish"|"bearish"|"neutral", "importance": 1|2|3 }, ... ] }`,
            '',
            'Rules:',
            '- markets: which assets are affected (gold = XAUUSD, crude = oil, crypto = BTC/ETH)',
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

  // 1. Economic calendar events — batched dedup
  try {
    const calendarEvents = generateEconomicCalendar();

    // Fetch all existing calendar-event keys in one query
    const existingKeys: Set<string> = new Set();
    if (calendarEvents.length > 0) {
      const sources = Array.from(new Set(calendarEvents.map((e) => e.source)));
      const { data: existingRows, error: readErr } = await supabase
        .from('news_items')
        .select('source, title, event_time')
        .in('source', sources)
        .not('event_time', 'is', null);

      if (readErr) {
        errors.push(`Economic calendar dedup read failed: ${readErr.message}`);
      } else {
        for (const row of existingRows ?? []) {
          existingKeys.add(`${row.source}|||${row.title}|||${row.event_time}`);
        }
      }
    }

    const newEvents: NewsItemInsert[] = [];
    for (const ev of calendarEvents) {
      const key = `${ev.source}|||${ev.title}|||${ev.event_time}`;
      if (existingKeys.has(key)) {
        skipped += 1;
        continue;
      }
      newEvents.push({
        source: ev.source,
        title: ev.title,
        url: ev.url,
        summary: ev.summary,
        markets: ev.markets,
        lean: ev.lean,
        importance: ev.importance,
        published_at: ev.published_at,
        event_time: ev.event_time,
      });
    }

    // Batch insert new calendar events
    if (newEvents.length > 0) {
      const { error } = await supabase.from('news_items').insert(newEvents);
      if (error) {
        errors.push(`Economic calendar batch insert failed: ${error.message}`);
      } else {
        inserted += newEvents.length;
      }
    }
  } catch (err) {
    errors.push(`Economic calendar poll failed: ${err instanceof Error ? err.message : 'Unknown'}`);
  }

  // 2. RSS feeds (free, no API key)
  const rssFeeds = [
    'https://www.investing.com/rss/news.rss',
    'https://www.coindesk.com/arc/outboundfeeds/rss/',
  ];

  for (const feedUrl of rssFeeds) {
    try {
      const items = await fetchRSSFeed(feedUrl);
      const source = new URL(feedUrl).hostname.replace('www.', '');

      if (items.length === 0) continue;

      // Fetch all existing URLs for this source in one query
      const existingUrls: Set<string> = new Set();
      const { data: existingRows, error: readErr } = await supabase
        .from('news_items')
        .select('url')
        .eq('source', source);

      if (readErr) {
        errors.push(`RSS dedup read failed (${source}): ${readErr.message}`);
      } else {
        for (const row of existingRows ?? []) {
          if (row.url) existingUrls.add(row.url);
        }
      }

      const newItems: NewsItemInsert[] = [];
      for (const item of items) {
        if (existingUrls.has(item.url)) {
          skipped += 1;
          continue;
        }

        newItems.push({
          source,
          title: item.title,
          url: item.url,
          summary: item.summary?.slice(0, 500) ?? null,
          markets: ['neutral'],
          lean: 'neutral',
          importance: 1,
          published_at: item.published_at,
          event_time: null,
        });
      }

      // Tag in batches (up to 10 per LLM request) to reduce LLM calls.
      const taggable = newItems.map((item) => ({
        title: item.title,
        summary: item.summary ?? '',
        source,
      }));
      const batchTags = await tagNewsBatch(taggable);
      const useLlmTags = batchTags !== null;

      for (let i = 0; i < newItems.length; i += 1) {
        const tags = useLlmTags && batchTags ? batchTags[i] : null;

        newItems[i] = {
          ...newItems[i],
          markets: tags?.markets ?? ['neutral'],
          lean: tags?.lean ?? 'neutral',
          importance: tags?.importance ?? 1,
        };
      }

      // Batch insert new RSS items
      if (newItems.length > 0) {
        const { error } = await supabase.from('news_items').insert(newItems);
        if (error) {
          errors.push(`RSS batch insert failed (${source}): ${error.message}`);
        } else {
          inserted += newItems.length;
        }
      }
    } catch (err) {
      errors.push(`RSS poll failed (${feedUrl}): ${err instanceof Error ? err.message : 'Unknown'}`);
    }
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
