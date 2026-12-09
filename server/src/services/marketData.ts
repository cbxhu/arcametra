import { env } from '../config/env.js';
import type { SupportedSymbol, SupportedTimeframe } from '../config/markets.js';
import { analyzeIctSmc, type EngineCandle, type EngineOutput } from '../engine/ictSmc.js';
import { acquireTwelveDataSlot } from '../lib/twelveDataRateLimiter.js';
import { livePriceCache } from '../lib/livePriceCache.js';
import { getTwelveDataRateLimitStatus } from '../lib/twelveDataRateLimiter.js';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface RawCandle {
  ts: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandleRow {
  symbol: string;
  timeframe: string;
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  delayed?: boolean;
}

export interface FetchResult {
  candles: RawCandle[];
  delayed: boolean;
  error?: string;
}

/**
 * Per-symbol health snapshots updated by every tick. No Supabase queries —
 * populated purely from the tick's own results. Used by the admin data-health
 * panel. Reset on process restart.
 */
export interface SymbolHealth {
  symbol: string;
  lastTickAt: string | null;
  lastUpstreamStatus: 'ok' | 'delayed' | 'error' | 'closed';
  lastError: string | null;
  rowsFetched: number;
  rowsUpserted: number;
  newestCandleTime: string | null;
  newestCandleAgeMinutes: number | null;
  twelveDataCreditsUsedToday: number | null;
}

/** In-memory health snapshots, one per symbol. */
const tickHealth = new Map<string, SymbolHealth>();

export function getSymbolHealth(symbol: string): SymbolHealth | null {
  return tickHealth.get(symbol) ?? null;
}

export function getAllSymbolHealth(): SymbolHealth[] {
  return [...tickHealth.values()];
}

export function clearSymbolHealth(): void {
  tickHealth.clear();
}

/**
 * Returns true when a raw candle has sane OHLC values.
 * Invalid candles (stale / null provider data, zero-range prints) are skipped
 * so gaps stay empty instead of being drawn as flat zero-range candles.
 */
export function isValidCandle(c: RawCandle): boolean {
  const { open, high, low, close } = c;
  return (
    Number.isFinite(open) &&
    Number.isFinite(high) &&
    Number.isFinite(low) &&
    Number.isFinite(close) &&
    high >= low &&
    open >= low &&
    open <= high &&
    close >= low &&
    close <= high &&
    !(open === high && high === low && low === close)
  );
}

/**
 * Converts Binance klines to RawCandle format.
 * Binance klines: [openTime, open, high, low, close, volume, closeTime, ...]
 */
export function parseBinanceKlines(klines: unknown[][]): RawCandle[] {
  return klines
    .map((k) => ({
      ts: new Date(Number(k[0])),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
    }))
    .filter(isValidCandle);
}

/**
 * Converts Twelve Data response to RawCandle format.
 * Ensures UTC parsing: if datetime lacks Z/offset, append 'Z' to force UTC.
 */
export function parseTwelveDataResponse(data: unknown): RawCandle[] {
  const values = (data as { values?: unknown[] }).values;
  if (!Array.isArray(values)) return [];

  return values
    .map((v) => {
      const row = v as Record<string, unknown>;
      const dt = row.datetime as string;
      // Twelve Data with timezone=UTC may return "YYYY-MM-DD HH:MM:SS" without Z.
      // Append 'Z' to force UTC parsing instead of local time.
      const utcDt = dt.endsWith('Z') || dt.includes('+') || dt.endsWith('Z') ? dt : dt + 'Z';
      return {
        ts: new Date(utcDt),
        open: Number(row.open),
        high: Number(row.high),
        low: Number(row.low),
        close: Number(row.close),
        volume: Number(row.volume ?? 0),
      };
    })
    .filter(isValidCandle)
    .sort((a, b) => a.ts.getTime() - b.ts.getTime());
}

/**
 * Converts Coinbase Exchange candles ([timeSec, low, high, open, close, volume]) to RawCandle format.
 */
export function parseCoinbaseCandles(rows: unknown[][]): RawCandle[] {
  return rows
    .map((c) => ({
      ts: new Date(Number(c[0]) * 1000),
      low: Number(c[1]),
      high: Number(c[2]),
      open: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5] ?? 0),
    }))
    .filter(isValidCandle)
    .sort((a, b) => a.ts.getTime() - b.ts.getTime());
}

export function toTwelveDataSymbol(symbol: string): string {
  return symbol === 'XAUUSD' ? 'XAU/USD' : symbol;
}

export function toCoinbaseProductId(symbol: string): string | null {
  if (symbol === 'BTCUSDT') return 'BTC-USD';
  if (symbol === 'ETHUSDT') return 'ETH-USD';
  return null;
}

/**
 * Fetches the latest 15m candles for a crypto symbol from Binance,
 * automatically falling back to Binance.US / Coinbase when Binance global returns HTTP 451 (US geo-block).
 */
export async function fetchBinance15m(
  symbol: string,
  limit = 300
): Promise<FetchResult> {
  // Binance REST klines endpoint caps at 1000 candles per request.
  limit = Math.min(limit, 1000);
  const binanceHosts = ['https://api.binance.com', 'https://api.binance.us'];
  let delayed = false;
  let error: string | undefined;

  for (const host of binanceHosts) {
    const url = new URL(`${host}/api/v3/klines`);
    url.searchParams.set('symbol', symbol);
    url.searchParams.set('interval', '15m');
    url.searchParams.set('limit', String(limit));

    let geoBlocked = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url.toString(), {
          headers: { 'User-Agent': 'Arcametra/1.0' },
        });

        if (res.status === 451 || res.status === 403) {
          error = `Binance (${host}) HTTP ${res.status}`;
          geoBlocked = true;
          break;
        }

        if (res.status === 429) {
          delayed = true;
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }

        if (!res.ok) {
          throw new Error(`Binance HTTP ${res.status}: ${res.statusText}`);
        }

        const data = (await res.json()) as unknown[][];
        return { candles: parseBinanceKlines(data), delayed, error: undefined };
      } catch (err) {
        error = err instanceof Error ? err.message : 'Unknown error';
        if (attempt === 0) {
          delayed = true;
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }

    if (geoBlocked) {
      continue;
    }
  }

  const productId = toCoinbaseProductId(symbol);
  if (productId) {
    try {
      const cbUrl = `https://api.exchange.coinbase.com/products/${productId}/candles?granularity=900`;
      const res = await fetch(cbUrl, {
        headers: { 'User-Agent': 'Arcametra/1.0' },
      });
      if (res.ok) {
        const data = (await res.json()) as unknown[][];
        const parsed = parseCoinbaseCandles(data);
        if (parsed.length > 0) {
          return { candles: parsed.slice(-limit), delayed, error: undefined };
        }
      } else {
        error = `Coinbase HTTP ${res.status}: ${res.statusText}`;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : error;
    }
  }

  return { candles: [], delayed: true, error };
}

/**
 * Fetches 15m candles from Twelve Data for XAUUSD in small, rate-limited batches.
 * Twelve Data free tier: 8 requests / minute, 800 requests / day.
 * Each batch asks for at most TWELVE_DATA_BATCH_SIZE candles; larger limits are
 * split across multiple calls separated by rate-limiter enforced delays.
 * Twelve Data time_series API: https://api.twelvedata.com/time_series
 *
 * Set to 200 to match LIVE_TICK_LIMIT — avoids wasting credits on unused candles.
 */
const TWELVE_DATA_BATCH_SIZE = 200;

export async function fetchTwelveData15m(
  symbol: string,
  limit = 300
): Promise<FetchResult> {
  // Twelve Data time_series allows up to 5000 outputsize on the free tier.
  limit = Math.min(limit, 5000);
  if (!env.twelveDataApiKey) {
    return {
      candles: [],
      delayed: true,
      error: 'TWELVEDATA_API_KEY not configured',
    };
  }

  const allCandles = new Map<number, RawCandle>(); // dedup by timestamp
  let delayed = false;
  let lastError: string | undefined;
  let fetched = 0;

  while (fetched < limit) {
    const batchSize = Math.min(TWELVE_DATA_BATCH_SIZE, limit - fetched);

    // Reserve a rate-limit slot before every Twelve Data request.
    await acquireTwelveDataSlot();

    const url = new URL('https://api.twelvedata.com/time_series');
    url.searchParams.set('symbol', toTwelveDataSymbol(symbol));
    url.searchParams.set('interval', '15min');
    url.searchParams.set('outputsize', String(batchSize));
    url.searchParams.set('timezone', 'UTC');
    url.searchParams.set('apikey', env.twelveDataApiKey);
    url.searchParams.set('format', 'JSON');

    let batchOk = false;
    let parsed: RawCandle[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url.toString(), {
          headers: { 'User-Agent': 'Arcametra/1.0' },
        });

        if (res.status === 429) {
          delayed = true;
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }

        if (!res.ok) {
          throw new Error(`Twelve Data HTTP ${res.status}: ${res.statusText}`);
        }

        const data = (await res.json()) as Record<string, unknown>;

        const message = typeof data.message === 'string' ? data.message : '';
        if (data.code === 429 || message.includes('limit')) {
          delayed = true;
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }

        if (data.status === 'error') {
          throw new Error(message || 'Twelve Data API error');
        }

        parsed = parseTwelveDataResponse(data);
        for (const c of parsed) {
          allCandles.set(c.ts.getTime(), c);
        }
        fetched += parsed.length;
        batchOk = true;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Unknown error';
        if (attempt === 0) {
          delayed = true;
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }

    if (!batchOk) break;
    // Twelve Data returns the most recent N points; fewer than requested means
    // we've reached the end of available history.
    if (parsed.length < batchSize) break;
  }

  const candles = [...allCandles.values()]
    .sort((a, b) => a.ts.getTime() - b.ts.getTime())
    .slice(0, limit);

  return { candles, delayed, error: lastError };
}

/**
 * Checks if the gold market (XAUUSD) is closed.
 * Gold (forex) trades approximately Sunday 22:00 UTC → Friday 22:00 UTC.
 * Closed: Friday 22:00 UTC → Sunday 22:00 UTC.
 */
export function isGoldMarketClosed(now: Date = new Date()): boolean {
  const day = now.getUTCDay();
  const hours = now.getUTCHours();
  // Saturday all day: closed
  if (day === 6) return true;
  // Sunday before 22:00 UTC: closed (market opens at 22:00 UTC)
  if (day === 0 && hours < 22) return true;
  // Friday from 22:00 UTC: closed (market closes at 22:00 UTC)
  if (day === 5 && hours >= 22) return true;
  return false;
}

/**
 * Returns true when the gold market is open.
 */
export function isGoldMarketOpen(now: Date = new Date()): boolean {
  return !isGoldMarketClosed(now);
}

/**
 * Minutes until the next gold market open (from now).
 * Returns 0 if the market is currently open.
 */
export function minutesToGoldMarketOpen(now: Date = new Date()): number {
  if (isGoldMarketOpen(now)) return 0;

  const day = now.getUTCDay();
  const hours = now.getUTCHours();
  const minutes = now.getUTCMinutes();

  // Saturday: open Sunday 22:00 UTC
  if (day === 6) {
    const hoursToSunday22 = 24 - hours + 22;
    return hoursToSunday22 * 60 - minutes;
  }
  // Sunday before 22:00 UTC: open today at 22:00 UTC
  if (day === 0) {
    return (22 - hours) * 60 - minutes;
  }
  // Friday from 22:00 UTC: open Sunday 22:00 UTC
  if (day === 5) {
    // Saturday 24h + Sunday to 22:00
    return (24 - hours) * 60 - minutes + 22 * 60;
  }
  return 0;
}

/**
 * Fetches 15m candles for a symbol, routing to the correct provider.
 */
export async function fetch15mCandles(
  symbol: SupportedSymbol,
  limit = 300
): Promise<FetchResult> {
  if (symbol === 'XAUUSD') {
    if (isGoldMarketClosed()) {
      return { candles: [], delayed: true, error: 'Gold market closed (weekend)' };
    }
    return fetchTwelveData15m(symbol, limit);
  }

  // Crypto symbols on Binance
  return fetchBinance15m(symbol, limit);
}

/**
 * Aggregates 15m candles into higher timeframes (1h, 4h, 1d).
 * Input candles must be sorted by timestamp ascending.
 */
export function aggregateCandles(
  candles15m: RawCandle[],
  targetTimeframe: SupportedTimeframe
): RawCandle[] {
  const minutesPerCandle: Record<SupportedTimeframe, number> = {
    '15m': 15,
    '1h': 60,
    '4h': 240,
    '1d': 1440,
  };

  const sorted = [...candles15m]
    .sort((a, b) => a.ts.getTime() - b.ts.getTime())
    .filter(isValidCandle);
  if (sorted.length === 0) return [];

  if (targetTimeframe === '15m') return sorted;

  const bucketMs = minutesPerCandle[targetTimeframe] * 60 * 1000;
  const buckets = new Map<number, RawCandle[]>();

  for (const candle of sorted) {
    const bucketStart = Math.floor(candle.ts.getTime() / bucketMs) * bucketMs;
    const bucket = buckets.get(bucketStart) ?? [];
    bucket.push(candle);
    buckets.set(bucketStart, bucket);
  }

  return [...buckets.entries()].sort(([a], [b]) => a - b).map(([bucketStart, slice]) => ({
    ts: new Date(bucketStart),
    open: slice[0].open,
    high: Math.max(...slice.map((c) => c.high)),
    low: Math.min(...slice.map((c) => c.low)),
    close: slice[slice.length - 1].close,
    volume: slice.reduce((sum, c) => sum + c.volume, 0),
  }));
}

/**
 * How many 15m candles to fetch on a live tick (recent window only).
 * We only need the latest ~200 candles to detect new closes — fetching 5000
 * every tick wastes Twelve Data credits (800/day free tier) and accelerates
 * rate-limit exhaustion, which is the root cause of stale XAUUSD data.
 * Bootstrap/backfill still uses backfillLimitForTimeframe('1d') = 5000.
 */
const LIVE_TICK_LIMIT = 200;

/**
 * How many 15m candles to fetch so higher timeframes have enough history.
 * Capped by each provider (Binance 1000, Twelve Data 5000) inside the fetchers.
 * Used only by bootstrap/backfill, not by live ticks.
 */
function backfillLimitForTimeframe(tf: SupportedTimeframe): number {
  return { '15m': 500, '1h': 1000, '4h': 2500, '1d': 5000 }[tf];
}

/**
 * Upserts candles into the database.
 * Uses ON CONFLICT (symbol, timeframe, ts) DO UPDATE to handle duplicates.
 */
export async function upsertCandles(
  supabase: SupabaseClient,
  candles: CandleRow[]
): Promise<number> {
  if (candles.length === 0) return 0;

  const { error } = await supabase.from('candles').upsert(candles, {
    onConflict: 'symbol,timeframe,ts',
  });

  if (error) {
    throw new Error(`Failed to upsert candles: ${error.message}`);
  }

  return candles.length;
}

/**
 * Saves new qualified setups from engine output to `signals`, skipping duplicates of the active setup.
 */
export async function saveSignalsFromEngine(
  supabase: SupabaseClient,
  output: EngineOutput,
): Promise<number> {
  if (output.setups.length === 0) return 0;

  const { data: latestActive, error: readError } = await supabase
    .from('signals')
    .select('direction, entry, stop_loss, take_profit')
    .eq('symbol', output.symbol)
    .eq('timeframe', output.timeframe)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{
      direction: string;
      entry: number;
      stop_loss: number;
      take_profit: number;
    }>();

  if (readError) {
    throw new Error(`Failed to check existing signals: ${readError.message}`);
  }

  let created = 0;
  for (const setup of output.setups) {
    const takeProfit = setup.targets[0];
    if (takeProfit === undefined) continue;

    const isDuplicate =
      latestActive &&
      latestActive.direction === setup.direction &&
      Number(latestActive.entry) === setup.entry &&
      Number(latestActive.stop_loss) === setup.stop &&
      Number(latestActive.take_profit) === takeProfit;

    if (isDuplicate) continue;

    const { error: insertError } = await supabase.from('signals').insert({
      symbol: output.symbol,
      timeframe: output.timeframe,
      direction: setup.direction,
      entry: setup.entry,
      stop_loss: setup.stop,
      take_profit: takeProfit,
      targets: setup.targets,
      rr: setup.rr,
      status: 'active',
    });

    if (insertError) {
      throw new Error(`Failed to save signal: ${insertError.message}`);
    }
    created += 1;
  }

  return created;
}

/**
 * Fetches and stores candles for all symbols/timeframes, then runs the ICT/SMC engine.
 * Called by the /tick cron job.
 */
/**
 * Bootstraps one requested market when the scheduled tick has not populated the
 * database yet. This is deliberately only used when the requested series is
 * empty; normal reads remain Supabase-backed and cheap.
 */
export async function bootstrapCandles(
  supabase: SupabaseClient,
  symbol: SupportedSymbol,
  timeframe: SupportedTimeframe,
  limit = 300,
): Promise<CandleRow[]> {
  // Always fetch enough 15m source candles for the highest timeframe (1d) so
  // aggregation to 1h/4h/1d has sufficient history. Fetching only for the
  // requested timeframe (e.g. 500 for 15m) leaves 1d with ~5 candles.
  const sourceLimit = backfillLimitForTimeframe('1d');
  const result = await fetch15mCandles(symbol, sourceLimit);
  if (result.candles.length === 0) {
    // Provider unavailable (e.g. invalid/expired API key, rate limit). Return empty
    // instead of throwing so the caller can serve cached/stale data or a friendly message.
    return [];
  }

  // Use all fetched candles as the aggregation source so higher timeframes
  // get enough history (weekends/gaps stay empty, they are not forward-filled).
  const source = result.candles;
  const candles = timeframe === '15m' ? source : aggregateCandles(source, timeframe);
  const rows = candles.slice(-limit).map((c) => ({
    symbol,
    timeframe,
    ts: c.ts.toISOString(),
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
    delayed: result.delayed,
  }));

  // Crypto candles are never stored in Supabase — only gold (XAUUSD) is persisted.
  if (symbol !== 'XAUUSD') {
    return rows;
  }

  await upsertCandles(supabase, rows);
  return rows;
}

/**
 * Fetches and stores candles for all symbols/timeframes, then runs the ICT/SMC engine.
 * Called by the /tick cron job.
 *
 * Per-symbol logging: upstream status, rows fetched, newest candle time,
 * rows upserted, and any error text. Health snapshots are recorded for the
 * admin data-health panel (no extra Supabase queries).
 */
export async function tickFetchAndStore(
  supabase: SupabaseClient
): Promise<{ stored: number; signalsCreated: number; delayed: string[]; errors: string[] }> {
  const symbols: SupportedSymbol[] = ['XAUUSD', 'BTCUSDT', 'ETHUSDT'];

  let totalStored = 0;
  let signalsCreated = 0;
  const delayed: string[] = [];
  const errors: string[] = [];

  for (const symbol of symbols) {
    const tickStart = Date.now();
    const health: SymbolHealth = {
      symbol,
      lastTickAt: new Date().toISOString(),
      lastUpstreamStatus: 'error',
      lastError: null,
      rowsFetched: 0,
      rowsUpserted: 0,
      newestCandleTime: null,
      newestCandleAgeMinutes: null,
      twelveDataCreditsUsedToday: symbol === 'XAUUSD' ? getTwelveDataRateLimitStatus().dailyUsed : null,
    };

    try {
      // Live tick: fetch only the recent window (~200 candles). Bootstrap
      // (first load, empty series) still fetches 5000 via bootstrapCandles.
      const result = await fetch15mCandles(symbol, LIVE_TICK_LIMIT);

      if (result.error) {
        errors.push(`${symbol}: ${result.error}`);
        health.lastError = result.error;
      }

      let candles = result.candles;
      health.rowsFetched = candles.length;
      // Detect closed market separately from delayed/error.
      if (result.error?.includes('Gold market closed')) {
        health.lastUpstreamStatus = 'closed';
      } else {
        health.lastUpstreamStatus = candles.length > 0 ? 'ok' : (result.delayed ? 'delayed' : 'error');
      }

      if (candles.length > 0) {
        const latest = candles[candles.length - 1];
        health.newestCandleTime = latest.ts.toISOString();
        health.newestCandleAgeMinutes = Math.max(0, (Date.now() - latest.ts.getTime()) / 60000);

        // Update the live price cache with the latest close price.
        livePriceCache.set(symbol, {
          symbol,
          price: latest.close,
          ts: latest.ts.toISOString(),
          timeframe: '15m',
          source: result.delayed ? 'stale' : symbol === 'XAUUSD' ? 'twelve-data' : 'binance',
        });

        // Gap detection & backfill for XAUUSD: if newest stored candle is > 30 min
        // older than newest fetched candle, backfill the missing range.
        if (symbol === 'XAUUSD') {
          try {
            const { data: lastStored, error: gapError } = await supabase
              .from('candles')
              .select('ts')
              .eq('symbol', 'XAUUSD')
              .eq('timeframe', '15m')
              .order('ts', { ascending: false })
              .limit(1)
              .maybeSingle<{ ts: string }>();

            if (!gapError && lastStored) {
              const lastStoredTime = new Date(lastStored.ts).getTime();
              const newestFetchedTime = latest.ts.getTime();
              const gapMinutes = (newestFetchedTime - lastStoredTime) / 60000;

              // If gap > 30 minutes (2 candles), backfill the missing range
              if (gapMinutes > 30) {
                console.log(`[tick] XAUUSD: detected gap of ${gapMinutes.toFixed(1)} min, backfilling...`);
                // Backfill: fetch candles from lastStoredTime to latest.ts
                // We'll fetch a slightly larger window to cover the gap
                const backfillLimit = Math.min(Math.ceil(gapMinutes / 15) + 5, 500);
                const backfillResult = await fetchTwelveData15m('XAUUSD', backfillLimit);
                if (backfillResult.candles.length > 0) {
                  // Filter to only candles newer than lastStoredTime
                  const newCandles = backfillResult.candles.filter(
                    (c) => c.ts.getTime() > lastStoredTime
                  );
                  if (newCandles.length > 0) {
                    const backfillRows: CandleRow[] = newCandles.map((c) => ({
                      symbol: 'XAUUSD',
                      timeframe: '15m',
                      ts: c.ts.toISOString(),
                      open: c.open,
                      high: c.high,
                      low: c.low,
                      close: c.close,
                      volume: c.volume,
                      delayed: backfillResult.delayed,
                    }));
                    const upserted = await upsertCandles(supabase, backfillRows);
                    health.rowsUpserted += upserted;
                    totalStored += upserted;
                    console.log(`[tick] XAUUSD: backfilled ${upserted} candles`);
                  }
                }
              }
            }
          } catch (gapErr) {
            console.warn(`[tick] XAUUSD: gap detection failed: ${gapErr instanceof Error ? gapErr.message : 'unknown'}`);
          }
        }
      }

      // If no candles and it's gold, fall back to Supabase stored candles.
      if (candles.length === 0 && symbol === 'XAUUSD') {
        health.lastUpstreamStatus = 'delayed';
        const { data, error } = await supabase
          .from('candles')
          .select('ts, open, high, low, close, volume')
          .eq('symbol', symbol)
          .eq('timeframe', '15m')
          .order('ts', { ascending: false })
          .limit(LIVE_TICK_LIMIT);

        if (error) {
          errors.push(`${symbol} fallback: ${error.message}`);
          health.lastError = error.message;
          tickHealth.set(symbol, health);
          continue;
        }

        candles = (data ?? []).map((row) => ({
          ts: new Date(row.ts),
          open: Number(row.open),
          high: Number(row.high),
          low: Number(row.low),
          close: Number(row.close),
          volume: Number(row.volume),
        })).reverse();

        if (candles.length > 0) {
          delayed.push(symbol);
          health.newestCandleTime = candles[candles.length - 1].ts.toISOString();
          health.newestCandleAgeMinutes = Math.max(0, (Date.now() - candles[candles.length - 1].ts.getTime()) / 60000);
        }
      }

      if (candles.length === 0) {
        tickHealth.set(symbol, health);
        continue;
      }

      const storedDelayed = result.delayed || result.candles.length === 0;

      // Store only gold 15m candles in Supabase. Crypto candles live only in
      // the server memory cache (see /api/candles crypto path).
      if (symbol === 'XAUUSD') {
        const candles15m: CandleRow[] = candles.map((c) => ({
          symbol,
          timeframe: '15m',
          ts: c.ts.toISOString(),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume,
          delayed: storedDelayed,
        }));

        try {
          const upserted = await upsertCandles(supabase, candles15m);
          health.rowsUpserted = upserted;
          totalStored += upserted;
        } catch (err) {
          errors.push(`${symbol} 15m: ${err instanceof Error ? err.message : 'Unknown error'}`);
          health.lastError = err instanceof Error ? err.message : 'Unknown error';
        }
      }

      // Run ICT/SMC engine on 15m series for all symbols.
      try {
        const output = analyzeIctSmc(symbol, '15m', candles);
        signalsCreated += await saveSignalsFromEngine(supabase, output);
      } catch (err) {
        errors.push(`${symbol} 15m engine: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }

      if (result.delayed && !delayed.includes(symbol)) {
        delayed.push(symbol);
      }

      const tickMs = Date.now() - tickStart;
      console.log(
        `[tick] ${symbol}: status=${health.lastUpstreamStatus} rowsFetched=${health.rowsFetched} `
        + `rowsUpserted=${health.rowsUpserted} newest=${health.newestCandleTime ?? 'none'} `
        + `ageMin=${health.newestCandleAgeMinutes?.toFixed(1) ?? 'n/a'} delayMs=${tickMs} `
        + `${health.lastError ? 'error=' + health.lastError : ''}`
      );

      // Alert if Twelve Data credits near daily limit (800/day free tier)
      if (symbol === 'XAUUSD' && health.twelveDataCreditsUsedToday !== null) {
        const creditsUsed = health.twelveDataCreditsUsedToday;
        if (creditsUsed >= 700) {
          console.warn(`[TWELVE DATA ALERT] Credits used today: ${creditsUsed}/800 (${Math.round(creditsUsed / 8) * 100}%)`);
        } else if (creditsUsed >= 600) {
          console.log(`[TWELVE DATA INFO] Credits used today: ${creditsUsed}/800`);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      errors.push(`${symbol}: ${message}`);
      health.lastError = message;
      console.error(`[tick] ${symbol}: FATAL ${message}`);
    } finally {
      tickHealth.set(symbol, health);
    }
  }

  return { stored: totalStored, signalsCreated, delayed, errors };
}