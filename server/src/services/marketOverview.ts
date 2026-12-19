/**
 * Market Overview Service
 *
 * Computes one trade idea per market and caches it in server memory.
 * Recomputes only when a new 15m candle closes (triggered by the tick cron).
 *
 * Free tier rules:
 * - Twelve Data: 8 requests/min, 800/day hard limit, stop at 700/day
 * - No per-request Supabase calls, no Realtime
 * - Crypto uses Binance/Coinbase (no Twelve Data)
 * - Non-crypto candles stored in Supabase (15m only, prune >30 days)
 */

import { fetchBiquoteOhlc, fetchBiquoteLatest } from './biquote.js';
import { env } from '../config/env.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { analyzeIctSmc, type EngineCandle, type EngineOutput, type EngineSetup } from '../engine/ictSmc.js';
import {
  runMultiTfAnalysis,
  type MultiTfResult,
  type EngineMarker,
  type LiquidityPool,
  type TopDownResult,
} from '../engine/multiTf.js';
import { newsState, type NewsEventLike } from '../engine/news.js';
import { getCalendarSnapshot } from '../services/calendar.js';
import { incrementSupabaseCalls } from '../lib/supabaseCounter.js';
import { MARKET_CONFIGS, MarketConfig, DEFAULT_MARKET_KEY } from '../config/marketOverview.js';

export interface MarketOverview {
  market: string;
  direction: 'buy' | 'sell' | null;
  entry: number | null;
  stop: number | null;
  targets: number[];
  rr: number | null;
  confidence: 'low' | 'medium' | 'high' | null;
  bias: 'bullish' | 'bearish' | 'range';
  explanation: string;
  updatedAt: string;
  dataStatus: 'ok' | 'stale' | 'market_closed' | 'unavailable';
  /** Minutes since last candle close (for staleness detection). */
  candleAgeMinutes: number | null;
  /** If dataStatus is 'unavailable', the reason. */
  unavailableReason?: string;
  /** News state from engine output. */
  news?: {
    state: string;
    blocked: boolean;
    eventTitle?: string | null;
    minutesUntil?: number | null;
  };
}

interface CachedOverview {
  overview: MarketOverview;
  /** The 15m candle timestamp this overview is based on. */
  lastCandleTime: string;
  /** Engine output for the 15m timeframe (for markers if needed). */
  engineOutput: EngineOutput;
  multiTfResult: MultiTfResult;
}

/** In-memory cache: one entry per market. */
const overviewCache = new Map<string, CachedOverview>();

/** Track Twelve Data daily request count (resets at midnight UTC). */
let twelveDataDailyCount = 0;
let twelveDataCountDate = new Date().toISOString().split('T')[0];

/** Track Twelve Data requests in the current minute (for 8/min limit). */
const twelveDataMinuteCounts: number[] = [];

/**
 * Check if we can make a Twelve Data request (respects 8/min and 700/day limits).
 */
function canMakeTwelveDataRequest(): boolean {
  const now = Date.now();
  const today = new Date().toISOString().split('T')[0];

  // Reset daily count at midnight UTC
  if (today !== twelveDataCountDate) {
    twelveDataDailyCount = 0;
    twelveDataCountDate = today;
  }

  // Clean old minute counts (older than 1 minute)
  const oneMinuteAgo = now - 60_000;
  while (twelveDataMinuteCounts.length > 0 && twelveDataMinuteCounts[0] < oneMinuteAgo) {
    twelveDataMinuteCounts.shift();
  }

  // Check limits
  if (twelveDataDailyCount >= 700) return false;
  if (twelveDataMinuteCounts.length >= 8) return false;

  return true;
}

/** Record a Twelve Data request. */
function recordTwelveDataRequest(): void {
  const now = Date.now();
  twelveDataMinuteCounts.push(now);
  twelveDataDailyCount += 1;
}

/**
 * Fetch 15m candles from Twelve Data for a given symbol.
 * Returns empty array if Twelve Data is not configured, rate limited, or returns error.
 */
async function fetchTwelveData15m(symbol: string, limit: number): Promise<EngineCandle[]> {
  const apiKey = env.twelveDataApiKey;
  if (!apiKey) {
    console.warn('[marketOverview] Twelve Data API key not configured');
    return [];
  }

  if (!canMakeTwelveDataRequest()) {
    console.warn('[marketOverview] Twelve Data rate limit reached (8/min or 700/day)');
    return [];
  }

  recordTwelveDataRequest();

  try {
    const url = new URL('https://api.twelvedata.com/time_series');
    url.searchParams.set('symbol', symbol);
    url.searchParams.set('interval', '15min');
    url.searchParams.set('outputsize', String(Math.min(limit, 5000))); // Twelve Data max
    url.searchParams.set('apikey', apiKey);
    url.searchParams.set('format', 'JSON');

    const res = await fetch(url.toString(), {
      headers: { 'User-Agent': 'Arcametra/1.0' },
      signal: AbortSignal.timeout(15_000),
    });

    if (res.status === 429) {
      console.warn('[marketOverview] Twelve Data HTTP 429 (rate limited)');
      return [];
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      console.warn(`[marketOverview] Twelve Data HTTP ${res.status}: ${text}`);
      return [];
    }

    const data = (await res.json()) as {
      values?: Array<{
        datetime: string;
        open: string;
        high: string;
        low: string;
        close: string;
        volume: string;
      }>;
      status?: string;
      message?: string;
    };

    if (data.status === 'error' || !data.values?.length) {
      console.warn(`[marketOverview] Twelve Data error: ${data.message ?? 'no values'}`);
      return [];
    }

    // Twelve Data returns newest first; we need oldest first for the engine
    const candles = data.values
      .map((v) => ({
        ts: new Date(v.datetime),
        open: Number(v.open),
        high: Number(v.high),
        low: Number(v.low),
        close: Number(v.close),
        volume: Number(v.volume ?? 0),
      }))
      .reverse()
      .filter((c): c is EngineCandle => Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close) && c.high >= c.low);

    return candles.slice(-limit);
  } catch (err) {
    console.warn('[marketOverview] Twelve Data fetch failed:', err instanceof Error ? err.message : err);
    return [];
  }
}

/**
 * Fetch 15m candles for a market config.
 * Crypto uses Binance/Coinbase (via fetch15mCandles), others use Twelve Data.
 */
async function fetchMarketCandles(config: MarketConfig, limit: number): Promise<EngineCandle[]> {
  // All markets come from biquote.io
  const result = await fetchBiquoteOhlc(config.key, '15m', limit);
  if (result.error) {
    console.warn(`[marketOverview] biquote ${config.key}: ${result.error}`);
  }
  return result.candles
    .map((c) => ({
      ts: c.ts instanceof Date ? c.ts : new Date(c.ts),
      open: Number(c.open),
      high: Number(c.high),
      low: Number(c.low),
      close: Number(c.close),
      volume: Number(c.volume ?? 0),
    }))
    .filter((c) => Number.isFinite(c.ts.getTime()) && Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close) && c.high >= c.low)
    .slice(-limit);
}

/**
 * Check if a market is currently closed (for Twelve Data symbols).
 * Gold/Oil/Forex: closed weekends (Fri 22:00 - Sun 22:00 UTC).
 */
export function classifyMarketDataStatus(
  config: MarketConfig,
  candleAgeMinutes: number,
  providerMarketState?: string,
  now: Date = new Date(),
): 'ok' | 'stale' | 'market_closed' {
  const providerClosed = providerMarketState?.trim().toLowerCase() === 'closed';
  if (providerClosed || isMarketClosed(config, now)) return 'market_closed';
  return candleAgeMinutes > 45 ? 'stale' : 'ok';
}

function isMarketClosed(config: MarketConfig, now: Date = new Date()): boolean {
  if (!config.usesTwelveData) return false; // Crypto is 24/7

  const day = now.getUTCDay(); // 0 = Sun, 6 = Sat
  const hour = now.getUTCHours();

  // Friday after 22:00 UTC
  if (day === 5 && hour >= 22) return true;
  // Saturday (all day)
  if (day === 6) return true;
  // Sunday before 22:00 UTC
  if (day === 0 && hour < 22) return true;

  return false;
}

/**
 * Build the explanation template from engine output fields.
 * Uses ONLY engine output fields so it can never contradict the trade.
 */
function buildExplanation(output: EngineOutput, market: string, timeframe: string): string {
  const trend = output.trend;
  const setups = output.setups;
  const liquidity = output.liquidity;
  const structure = output.structure;
  const zones = output.zones;

  const trendText = trend === 'bullish' ? 'bullish' : trend === 'bearish' ? 'bearish' : 'ranging';
  const validSetup = setups.find((s) => s.rr >= 1.5);

  if (!validSetup) {
    // No valid setup - explain bias and key levels
    const nearestResistance = output.levels
      .filter((l) => l.price > (output.setups[0]?.entry ?? 0))
      .sort((a, b) => a.price - b.price)[0];
    const nearestSupport = output.levels
      .filter((l) => l.price < (output.setups[0]?.entry ?? Infinity))
      .sort((a, b) => b.price - a.price)[0];

    let levelText = '';
    if (nearestResistance && nearestSupport) {
      levelText = ` Price is between support near ${nearestSupport.price.toFixed(2)} and resistance near ${nearestResistance.price.toFixed(2)}.`;
    } else if (nearestResistance) {
      levelText = ` Resistance is near ${nearestResistance.price.toFixed(2)}.`;
    } else if (nearestSupport) {
      levelText = ` Support is near ${nearestSupport.price.toFixed(2)}.`;
    }

    return `The ${market} ${timeframe} trend is ${trendText}.${levelText} No setup meets the minimum 2:1 risk/reward threshold right now.`;
  }

  // Has valid setup - explain the trade
  const sweptLiquidity = liquidity.find((l) => l.swept);
  const recentStructure = structure.slice(-3);
  const chouch = recentStructure.find((s) => s.type === 'CHoCH');
  const bos = recentStructure.find((s) => s.type === 'BOS');
  const entryZone = zones.find((z) => z.type === 'ob' || z.type === 'fvg');

  const direction = validSetup.direction === 'long' ? 'long' : 'short';
  const targetLiq = liquidity
    .filter((l) => !l.swept && ((direction === 'long' && l.price > validSetup.entry) || (direction === 'short' && l.price < validSetup.entry)))
    .sort((a, b) => direction === 'long' ? a.price - b.price : b.price - a.price)[0];

  const parts: string[] = [];
  parts.push(`Bias is ${trendText}.`);

  if (sweptLiquidity) {
    parts.push(`Liquidity at ${sweptLiquidity.price.toFixed(2)} was swept.`);
  }
  if (chouch) {
    parts.push(`A change of character (CHoCH) formed at ${chouch.price.toFixed(2)}.`);
  } else if (bos) {
    parts.push(`A break of structure (BOS) confirmed at ${bos.price.toFixed(2)}.`);
  }
  if (entryZone) {
    parts.push(`Entry zone is the ${entryZone.type.toUpperCase()} at ${entryZone.top.toFixed(2)}–${entryZone.bottom.toFixed(2)}.`);
  }
  if (targetLiq) {
    parts.push(`Target liquidity sits at ${targetLiq.price.toFixed(2)}.`);
  }

  // Max 6 sentences
  return parts.slice(0, 6).join(' ');
}

/**
 * Determine confidence from engine output.
 * High: trend, price position, and swing structure all align.
 * Medium: two of three align.
 * Low: one or none align.
 */
function determineConfidence(output: EngineOutput, setup: EngineSetup): 'low' | 'medium' | 'high' {
  let score = 0;

  // Trend alignment
  const trendMatches = (output.trend === 'bullish' && setup.direction === 'long') ||
    (output.trend === 'bearish' && setup.direction === 'short');
  if (trendMatches) score += 1;

  // Price position relative to swing structure
  const highs = output.levels.filter((l) => l.type.includes('high') || l.type.includes('resistance')).map((l) => l.price);
  const lows = output.levels.filter((l) => l.type.includes('low') || l.type.includes('support')).map((l) => l.price);
  const lastPrice = output.setups[0]?.entry ?? setup.entry;

  let positionOk = false;
  if (setup.direction === 'long' && lows.length > 0) {
    const nearestLow = Math.max(...lows.filter((p) => p < lastPrice));
    positionOk = lastPrice - nearestLow < (highs[0] ?? lastPrice) - lastPrice;
  } else if (setup.direction === 'short' && highs.length > 0) {
    const nearestHigh = Math.min(...highs.filter((p) => p > lastPrice));
    positionOk = nearestHigh - lastPrice < lastPrice - (lows[0] ?? lastPrice);
  }
  if (positionOk) score += 1;

  // Swing structure (recent CHoCH/BOS in trade direction)
  const recentStruct = output.structure.slice(-5);
  const hasStruct = recentStruct.some(
    (s) => (setup.direction === 'long' && s.type === 'CHoCH') ||
      (setup.direction === 'short' && s.type === 'CHoCH') ||
      s.type === 'BOS',
  );
  if (hasStruct) score += 1;

  if (score >= 3) return 'high';
  if (score >= 2) return 'medium';
  return 'low';
}

/**
 * Compute the market overview for a single market.
 * Returns null if data is unavailable.
 */
export async function computeMarketOverview(config: MarketConfig): Promise<MarketOverview | null> {
  const now = new Date();

  // A closed session is not a provider failure. Analyse the latest
  // completed candles and report the session state independently.

  // Fetch candles
  const candles = await fetchMarketCandles(config, 500);

  if (candles.length === 0) {
    return {
      market: config.key,
      direction: null,
      entry: null,
      stop: null,
      targets: [],
      rr: null,
      confidence: null,
      bias: 'range',
      explanation: 'Unable to fetch market data. The data provider may be unavailable or rate limited.',
      updatedAt: now.toISOString(),
      dataStatus: 'unavailable',
      candleAgeMinutes: null,
      unavailableReason: 'no_candle_data',
    };
  }

  const lastCandleTime = candles[candles.length - 1].ts.toISOString();
  const candleAgeMinutes = (now.getTime() - candles[candles.length - 1].ts.getTime()) / 60_000;

  // When the last candle is old, ask the provider for its explicit session
  // state before labelling the feed stale. A normal market close stops ticks;
  // that does not make the last completed candle corrupt or unusable.
  let providerMarketState: string | undefined;
  if (candleAgeMinutes > 45 && !isMarketClosed(config)) {
    const latest = await fetchBiquoteLatest([config.key]);
    providerMarketState = latest[config.key]?.marketState;
  }

  // Get calendar events for news layer
  const snapshot = getCalendarSnapshot();
  const calendarEvents: NewsEventLike[] = snapshot.events.map((e) => ({
    title: e.title,
    currency: e.currency,
    impact: e.impact,
    timestamp: e.timestamp,
  }));

  // Run multi-TF analysis (includes news layer)
  const multiTfResult = runMultiTfAnalysis(config.key, candles, {
    newsEvents: calendarEvents,
    now: lastCandleTime,
  });

  // Get the 15m output
  const output15m = multiTfResult.timeframes.get('15m');
  if (!output15m) {
    return {
      market: config.key,
      direction: null,
      entry: null,
      stop: null,
      targets: [],
      rr: null,
      confidence: null,
      bias: 'range',
      explanation: 'Engine did not produce output for 15m timeframe.',
      updatedAt: now.toISOString(),
      dataStatus: 'unavailable',
      candleAgeMinutes: Math.round(candleAgeMinutes),
      unavailableReason: 'no_engine_output',
    };
  }

  // Find valid setup (RR >= 1.5)
  const validSetup = output15m.setups.find((s) => s.rr >= 1.5);

  // Determine bias from trend
  const bias = output15m.trend;

  let direction: 'buy' | 'sell' | null = null;
  let entry: number | null = null;
  let stop: number | null = null;
  let targets: number[] = [];
  let rr: number | null = null;
  let confidence: 'low' | 'medium' | 'high' | null = null;
  let explanation = '';

  if (validSetup) {
    direction = validSetup.direction === 'long' ? 'buy' : 'sell';
    entry = validSetup.entry;
    stop = validSetup.stop;
    targets = validSetup.targets;
    rr = validSetup.rr;
    confidence = determineConfidence(output15m, validSetup);
    explanation = buildExplanation(output15m, config.label, '15m');
  } else {
    // No valid setup - still show bias and nearest levels
    explanation = buildExplanation(output15m, config.label, '15m');
  }

  // Check if data is stale (>45 minutes since last candle close)
  const dataStatus = classifyMarketDataStatus(config, candleAgeMinutes, providerMarketState);

  return {
    market: config.key,
    direction,
    entry,
    stop,
    targets,
    rr,
    confidence,
    bias,
    explanation,
    updatedAt: now.toISOString(),
    dataStatus,
    candleAgeMinutes: Math.round(candleAgeMinutes),
  };
}

/**
 * Get the cached overview for a market, or compute it if not cached/stale.
 * This is called by the API endpoint.
 */
export async function getMarketOverview(marketKey: string): Promise<MarketOverview> {
  const config = MARKET_CONFIGS.find((m) => m.key === marketKey);
  if (!config) {
    return {
      market: marketKey,
      direction: null,
      entry: null,
      stop: null,
      targets: [],
      rr: null,
      confidence: null,
      bias: 'range',
      explanation: 'Unknown market.',
      updatedAt: new Date().toISOString(),
      dataStatus: 'unavailable',
      candleAgeMinutes: null,
      unavailableReason: 'unknown_market',
    };
  }

  const cached = overviewCache.get(marketKey);
  const now = new Date();

  // Check if cached overview is still valid (based on last candle time)
  if (cached) {
    const cachedCandleTime = new Date(cached.lastCandleTime).getTime();
    const candleAge = (now.getTime() - cachedCandleTime) / 60_000;

    // Return fresh results for up to 45 minutes. Provider-reported closed
    // sessions are cached briefly and rechecked so a resumed session is noticed.
    const computedAgeMs = now.getTime() - new Date(cached.overview.updatedAt).getTime();
    if ((candleAge <= 45 && cached.overview.dataStatus !== 'market_closed') ||
      (cached.overview.dataStatus === 'market_closed' &&
        (isMarketClosed(config) || computedAgeMs < 5 * 60 * 1000))) {
      return cached.overview;
    }
  }

  // Need to compute fresh overview
  const overview = await computeMarketOverview(config);

  if (overview) {
    // Cache the full result including engine output for potential future use
    const candles = await fetchMarketCandles(config, 500);
    if (candles.length > 0) {
      const lastCandleTime = candles[candles.length - 1].ts.toISOString();
      const snapshot = getCalendarSnapshot();
      const calendarEvents: NewsEventLike[] = snapshot.events.map((e) => ({
        title: e.title,
        currency: e.currency,
        impact: e.impact,
        timestamp: e.timestamp,
      }));
      const multiTfResult = runMultiTfAnalysis(config.key, candles, {
        newsEvents: calendarEvents,
        now: lastCandleTime,
      });
      const output15m = multiTfResult.timeframes.get('15m');
      if (output15m) {
        overviewCache.set(marketKey, {
          overview,
          lastCandleTime,
          engineOutput: output15m,
          multiTfResult,
        });
      }
    }
  }

  return overview ?? {
    market: config.key,
    direction: null,
    entry: null,
    stop: null,
    targets: [],
    rr: null,
    confidence: null,
    bias: 'range',
    explanation: 'Failed to compute overview.',
    updatedAt: now.toISOString(),
    dataStatus: 'unavailable',
    candleAgeMinutes: null,
    unavailableReason: 'compute_failed',
  };
}

/**
 * Compute overviews for all markets (called by the tick cron).
 * Respects rate limits and market hours.
 */
export async function computeAllMarketOverviews(): Promise<{
  computed: string[];
  skipped: string[];
  errors: string[];
}> {
  const computed: string[] = [];
  const skipped: string[] = [];
  const errors: string[] = [];

  for (const config of MARKET_CONFIGS) {
    try {
      const overview = await computeMarketOverview(config);
      if (overview) {
        // Cache the full result
        const candles = await fetchMarketCandles(config, 500);
        if (candles.length > 0) {
          const lastCandleTime = candles[candles.length - 1].ts.toISOString();
          const snapshot = getCalendarSnapshot();
          const calendarEvents: NewsEventLike[] = snapshot.events.map((e) => ({
            title: e.title,
            currency: e.currency,
            impact: e.impact,
            timestamp: e.timestamp,
          }));
          const multiTfResult = runMultiTfAnalysis(config.key, candles, {
            newsEvents: calendarEvents,
            now: lastCandleTime,
          });
          const output15m = multiTfResult.timeframes.get('15m');
          if (output15m) {
            overviewCache.set(config.key, {
              overview,
              lastCandleTime,
              engineOutput: output15m,
              multiTfResult,
            });
            computed.push(config.key);
          } else {
            skipped.push(`${config.key}: no 15m engine output`);
          }
        } else {
          // Still cache the unavailable overview
          overviewCache.set(config.key, {
            overview,
            lastCandleTime: new Date().toISOString(),
            engineOutput: {
              symbol: config.key,
              timeframe: '15m',
              trend: 'range',
              levels: [],
              zones: [],
              liquidity: [],
              structure: [],
              setups: [],
              news: { state: 'none', eventTitle: null, eventTimeUtc: null, minutesUntil: null, blocked: false },
            },
            multiTfResult: {
              symbol: config.key,
              timeframes: new Map(),
              markers: new Map(),
              meta: { lastCandleTime: new Map(), cpuTimeMs: 0, lookbackUsed: 0 },
              liquidity: { liquidityPools: [], contexts: new Map(), setupFlow: null },
              fractal: { primaryTimeframe: '15m', contexts: {}, concepts: [] },
            },
          });
          if (overview.dataStatus === 'unavailable') {
            skipped.push(`${config.key}: ${overview.unavailableReason ?? 'no data'}`);
          } else {
            computed.push(config.key);
          }
        }
      } else {
        skipped.push(`${config.key}: compute returned null`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      errors.push(`${config.key}: ${message}`);
      console.error(`[marketOverview] Failed to compute ${config.key}:`, message);
    }
  }

  return { computed, skipped, errors };
}

/**
 * Get all cached overviews (for admin/health checks).
 */
export function getAllCachedOverviews(): Map<string, CachedOverview> {
  return new Map(overviewCache);
}

/**
 * Clear the overview cache (for testing or manual refresh).
 */
export function clearOverviewCache(): void {
  overviewCache.clear();
}

/**
 * Get Twelve Data usage stats.
 */
export function getTwelveDataUsage(): { dailyCount: number; minuteCount: number; date: string } {
  return {
    dailyCount: twelveDataDailyCount,
    minuteCount: twelveDataMinuteCounts.length,
    date: twelveDataCountDate,
  };
}

/** Test-only: reset Twelve Data counters. */
export function resetTwelveDataCountersForTests(): void {
  twelveDataDailyCount = 0;
  twelveDataCountDate = new Date().toISOString().split('T')[0];
  twelveDataMinuteCounts.length = 0;
}