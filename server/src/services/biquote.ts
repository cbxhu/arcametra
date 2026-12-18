import { env } from '../config/env.js';
import type { RawCandle, FetchResult } from './marketData.js';

const BIQUOTE_BASE_URL = 'https://biquote.io/api';

/** Map our internal symbols to biquote symbols */
export const BIQUOTE_SYMBOL_MAP: Record<string, string> = {
  'XAUUSD': 'XAUUSD',
  'USOIL': 'USOIL',
  'BTCUSD': 'BTCUSD',
  'ETHUSD': 'ETHUSD',
  'EURUSD': 'EURUSD',
  'GBPUSD': 'GBPUSD',
  'USDJPY': 'USDJPY',
};

/** Map our timeframes to biquote intervals */
export const BIQUOTE_INTERVAL_MAP: Record<string, string> = {
  '1m': '1m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

/** biquote OHLC response structure */
interface BiquoteOhlcBar {
  openTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  tickVolume: number;
  isOpen: boolean;
}

interface BiquoteOhlcResponse {
  symbol: string;
  interval: string;
  bars: BiquoteOhlcBar[];
}

/**
 * Fetches OHLC candles from biquote.io
 * @param symbol - Our internal symbol (e.g., 'XAUUSD')
 * @param timeframe - Our timeframe (e.g., '15m')
 * @param limit - Number of candles to fetch (max 1000)
 */
export async function fetchBiquoteOhlc(
  symbol: string,
  timeframe: string,
  limit = 300
): Promise<FetchResult> {
  const biquoteSymbol = BIQUOTE_SYMBOL_MAP[symbol];
  const interval = BIQUOTE_INTERVAL_MAP[timeframe];

  if (!biquoteSymbol || !interval) {
    return { candles: [], delayed: true, error: `Unsupported symbol/timeframe: ${symbol}/${timeframe}` };
  }

  // biquote caps at 1000 candles per request
  const fetchLimit = Math.min(limit, 1000);
  const url = `${BIQUOTE_BASE_URL}/${biquoteSymbol}/ohlc?interval=${interval}&limit=${fetchLimit}`;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Arcametra/1.0' },
    });

    if (res.status === 429) {
      // Rate limited - wait and retry once
      await new Promise((r) => setTimeout(r, 2000));
      const retryRes = await fetch(url, { headers: { 'User-Agent': 'Arcametra/1.0' } });
      if (!retryRes.ok) {
        return { candles: [], delayed: true, error: `biquote HTTP ${retryRes.status}: ${retryRes.statusText}` };
      }
      const data = (await retryRes.json()) as BiquoteOhlcResponse;
      return parseBiquoteOhlc(data, limit);
    }

    if (!res.ok) {
      if (res.status === 404) {
        return { candles: [], delayed: false, error: `No data for ${symbol} (${res.statusText})` };
      }
      return { candles: [], delayed: true, error: `biquote HTTP ${res.status}: ${res.statusText}` };
    }

    const data = (await res.json()) as BiquoteOhlcResponse;
    return parseBiquoteOhlc(data, limit);
  } catch (err) {
    return { candles: [], delayed: true, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

/**
 * Parses biquote OHLC response to our RawCandle format
 * Filters out the currently open (incomplete) candle
 */
function parseBiquoteOhlc(data: BiquoteOhlcResponse, limit: number): FetchResult {
  // biquote returns bars with isOpen: true for the current forming candle
  // We only want closed candles for analysis
  // Sort oldest -> newest: the API may return bars in descending order, which would
  // make slice(-limit) keep the OLDEST bars and the engine see reversed data.
  const closedBars = [...data.bars]
    .sort((a, b) => new Date(a.openTime).getTime() - new Date(b.openTime).getTime())
    .filter((bar) => !bar.isOpen)
    .slice(-limit) // Take the most recent closed candles
    .map((bar) => ({
      ts: new Date(bar.openTime),
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.tickVolume, // biquote uses tickVolume for forex/cfd
    }));

  return { candles: closedBars, delayed: false, error: undefined };
}

/**
 * Fetches latest tick prices for multiple symbols (for live price cache)
 */
export interface BiquoteLatestQuote {
  bid: number; ask: number; mid: number; timestamp: string;
  last: number | null; volume: number | null;
  stale?: boolean; quoteAgeSeconds?: number; marketState?: string;
}

export async function fetchBiquoteLatest(symbols: string[]): Promise<Record<string, BiquoteLatestQuote>> {
  if (symbols.length === 0) return {};

  // biquote /api/latest accepts repeated symbols parameter
  const params = new URLSearchParams();
  for (const symbol of symbols) {
    const biquoteSymbol = BIQUOTE_SYMBOL_MAP[symbol];
    if (biquoteSymbol) params.append('symbols', biquoteSymbol);
  }

  try {
    const res = await fetch(`${BIQUOTE_BASE_URL}/latest?${params.toString()}`, {
      headers: { 'User-Agent': 'Arcametra/1.0' },
    });

    if (!res.ok) {
      console.warn('[biquote] Failed to fetch latest:', res.status, res.statusText);
      return {};
    }

    type BiquoteLatestTick = {
      symbol?: string;
      bid: number;
      ask: number;
      mid: number;
      timestamp: string;
      last?: number; volume?: number; stale?: boolean;
      quoteAgeSeconds?: number; marketState?: string;
    };
    // The live endpoint currently returns an object keyed by symbol
    // (e.g. { XAUUSD: { symbol: 'XAUUSD', ... } }). Keep array support
    // for older/provider-compatible payloads.
    const data = (await res.json()) as
      | Record<string, BiquoteLatestTick>
      | BiquoteLatestTick[];
    const ticks: Array<{ key?: string; tick: BiquoteLatestTick }> = Array.isArray(data)
      ? data.map((tick) => ({ tick }))
      : Object.entries(data).map(([key, tick]) => ({ key, tick }));

    const result: Record<string, BiquoteLatestQuote> = {};
    for (const { key, tick } of ticks) {
      // Prefer the provider's symbol field; use the object key as fallback.
      const providerSymbol = tick.symbol ?? key;
      const internalSymbol = Object.entries(BIQUOTE_SYMBOL_MAP).find(([, v]) => v === providerSymbol)?.[0];
      if (internalSymbol) {
        result[internalSymbol] = {
          bid: tick.bid,
          ask: tick.ask,
          mid: tick.mid,
          timestamp: tick.timestamp,
          // Biquote uses zero as an unavailable sentinel for these fields.
          last: Number.isFinite(tick.last) && (tick.last ?? 0) > 0 ? tick.last! : null,
          volume: Number.isFinite(tick.volume) && (tick.volume ?? 0) > 0 ? tick.volume! : null,
          stale: typeof tick.stale === 'boolean' ? tick.stale : undefined,
          quoteAgeSeconds: Number.isFinite(tick.quoteAgeSeconds) && (tick.quoteAgeSeconds ?? -1) >= 0 ? tick.quoteAgeSeconds : undefined,
          marketState: typeof tick.marketState === 'string' ? tick.marketState : undefined,
        };
      }
    }
    return result;
  } catch (err) {
    console.warn('[biquote] Error fetching latest ticks:', err);
    return {};
  }
}

/**
 * Fetches economic calendar from biquote.io
 * Returns events in a normalized format
 */
export interface BiquoteCalendarEvent {
  id: string;
  eventId: string;
  time: string;
  period: string;
  countryCode: string;
  currency: string;
  name: string;
  importance: 'low' | 'medium' | 'high';
  type: 'event' | 'indicator' | 'holiday';
  sector: string;
  unit: string;
  multiplier: string;
  digits: number;
  actual: number | null;
  forecast: number | null;
  previous: number | null;
  revisedPrevious: number | null;
  revision: number;
  timeMode: 'exact' | 'date' | 'notime' | 'tentative';
  sourceUrl: string;
  source: string;
}

export async function fetchBiquoteCalendar(
  from?: string,
  to?: string,
  countries?: string,
  importance?: 'low' | 'medium' | 'high',
  limit = 200
): Promise<BiquoteCalendarEvent[]> {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (countries) params.set('countries', countries);
  if (importance) params.set('importance', importance);
  params.set('limit', String(limit));

  try {
    const res = await fetch(`${BIQUOTE_BASE_URL}/calendar?${params.toString()}`, {
      headers: { 'User-Agent': 'Arcametra/1.0' },
    });

    if (!res.ok) {
      console.warn('[biquote] Failed to fetch calendar:', res.status, res.statusText);
      return [];
    }

    return (await res.json()) as BiquoteCalendarEvent[];
  } catch (err) {
    console.warn('[biquote] Error fetching calendar:', err);
    return [];
  }
}

/**
 * Checks if biquote is healthy
 */
export async function checkBiquoteHealth(): Promise<boolean> {
  try {
    const res = await fetch('https://biquote.io/health', { headers: { 'User-Agent': 'Arcametra/1.0' } });
    return res.ok;
  } catch {
    return false;
  }
}