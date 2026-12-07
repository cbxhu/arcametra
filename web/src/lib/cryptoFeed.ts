/**
 * Crypto market-data feed for the browser.
 *
 * Fetches BTCUSDT/ETHUSDT candles directly from public exchange endpoints
 * (zero Render/Supabase load for crypto chart data). Falls back through
 * Binance data-api → Binance main → Coinbase → our own /api/candles.
 *
 * Remembers the working source for the session so repeated requests skip
 * dead endpoints. Designed so the Phase B3 Binance websocket can be added
 * here later; no websocket is used in this phase.
 *
 * No API keys are used — all endpoints are public.
 */

export interface Candle {
  ts: number; // epoch ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type FeedSource = 'binance-data-api' | 'binance' | 'coinbase' | 'server' | null;

const BINANCE_HOSTS = [
  'https://data-api.binance.vision',
  'https://api.binance.com',
];
const BINANCE_INTERVAL: Record<string, string> = {
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};
const COINBASE_GRANULARITY: Record<string, number> = {
  '15m': 900,
  '1h': 3600,
  '4h': 3600, // Coinbase has no 4h; we aggregate 1h→4h below
  '1d': 86400,
};

let sessionSource: FeedSource = null;

/** The last successfully used feed source (null if none yet). */
export function getSessionSource(): FeedSource {
  return sessionSource;
}

function setSessionSource(src: FeedSource): void {
  sessionSource = src;
}

function normalizeBinanceKlines(
  symbol: string,
  timeframe: string,
  klines: unknown[][],
): Candle[] {
  return klines
    .map((k) => ({
      ts: new Date(Number(k[0])).getTime(),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
    }))
    .filter(
      (c) =>
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.high >= c.low &&
        !(c.open === c.high && c.high === c.low && c.low === c.close),
    );
}

function normalizeCoinbaseCandles(
  symbol: string,
  timeframe: string,
  rows: unknown[][],
): Candle[] {
  return rows
    .map((c) => ({
      ts: new Date(Number(c[0]) * 1000).getTime(),
      low: Number(c[1]),
      high: Number(c[2]),
      open: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5] ?? 0),
    }))
    .filter(
      (c) =>
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.high >= c.low &&
        !(c.open === c.high && c.high === c.low && c.low === c.close),
    )
    .sort((a, b) => a.ts - b.ts);
}

/** Aggregate 1h Coinbase candles into 4h (Coinbase has no native 4h). */
function aggregate1hTo4h(candles: Candle[]): Candle[] {
  if (candles.length === 0) return [];
  const buckets = new Map<number, Candle[]>();
  for (const c of candles) {
    const bucketStart = Math.floor(c.ts / (4 * 60 * 60 * 1000)) * (4 * 60 * 60 * 1000);
    const b = buckets.get(bucketStart) ?? [];
    b.push(c);
    buckets.set(bucketStart, b);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, slice]) => ({
      ts: slice[0].ts,
      open: slice[0].open,
      high: Math.max(...slice.map((c) => c.high)),
      low: Math.min(...slice.map((c) => c.low)),
      close: slice[slice.length - 1].close,
      volume: slice.reduce((sum, c) => sum + c.volume, 0),
    }));
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Arcametra/1.0' },
    // No credentials — public endpoints only.
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

async function tryBinance(
  symbol: string,
  timeframe: string,
): Promise<{ candles: Candle[]; source: FeedSource } | null> {
  const interval = BINANCE_INTERVAL[timeframe];
  if (!interval) return null;

  for (const host of BINANCE_HOSTS) {
    const url = new URL(`${host}/api/v3/klines`);
    url.searchParams.set('symbol', symbol);
    url.searchParams.set('interval', interval);
    url.searchParams.set('limit', '500');

    try {
      const data = (await fetchJson(url.toString())) as unknown[][];
      if (Array.isArray(data) && data.length > 0) {
        const candles = normalizeBinanceKlines(symbol, timeframe, data);
        if (candles.length > 0) {
          const src = host.includes('data-api') ? 'binance-data-api' : 'binance';
          setSessionSource(src);
          return { candles, source: src };
        }
      }
    } catch {
      // Region block (451/403) or network error — try next host.
      continue;
    }
  }
  return null;
}

async function tryCoinbase(
  symbol: string,
  timeframe: string,
): Promise<{ candles: Candle[]; source: FeedSource } | null> {
  const productId =
    symbol === 'BTCUSDT' ? 'BTC-USD' : symbol === 'ETHUSDT' ? 'ETH-USD' : null;
  if (!productId) return null;

  const granularity = COINBASE_GRANULARITY[timeframe];
  if (!granularity) return null;

  try {
    const url = `https://api.exchange.coinbase.com/products/${productId}/candles?granularity=${granularity}`;
    const data = (await fetchJson(url)) as unknown[][];
    if (Array.isArray(data) && data.length > 0) {
      let candles = normalizeCoinbaseCandles(symbol, timeframe, data);
      // Coinbase has no native 4h; aggregate from 1h.
      if (timeframe === '4h') {
        candles = aggregate1hTo4h(candles);
      }
      if (candles.length > 0) {
        setSessionSource('coinbase');
        return { candles, source: 'coinbase' };
      }
    }
  } catch {
    // Fall through to server fallback.
  }
  return null;
}

/**
 * Fetch crypto candles for a symbol/timeframe.
 * Source order: Binance data-api → Binance main → Coinbase → /api/candles (server).
 * Remembers the first working source for the session.
 * Throws if every source fails.
 */
export async function getCandles(
  symbol: string,
  timeframe: string,
  limit = 500,
): Promise<{ candles: Candle[]; source: FeedSource }> {
  // If a source already worked this session, try it first.
  if (sessionSource === 'binance-data-api' || sessionSource === 'binance') {
    const result = await tryBinance(symbol, timeframe);
    if (result) return result;
    // Source died — forget it and fall through.
    setSessionSource(null);
  }
  if (sessionSource === 'coinbase') {
    const result = await tryCoinbase(symbol, timeframe);
    if (result) return result;
    setSessionSource(null);
  }

  // Binance → Coinbase → server
  const binance = await tryBinance(symbol, timeframe);
  if (binance) return binance;

  const coinbase = await tryCoinbase(symbol, timeframe);
  if (coinbase) return coinbase;

  // Final fallback: our own /api/candles (server memory cache, fetched from provider).
  const apiUrl = (() => {
    try {
      return import.meta.env.VITE_API_URL ?? '';
    } catch {
      return '';
    }
  })();
  if (!apiUrl) {
    throw new Error('No crypto market-data source available');
  }

  const params = new URLSearchParams({ symbol, timeframe, limit: String(Math.min(limit, 500)) });
  const res = await fetch(`${apiUrl}/api/candles?${params}`, {
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (!res.ok) {
    throw new Error(`Server candles HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    candles: Array<{ ts: string; open: number; high: number; low: number; close: number; volume: number }>;
  };
  const candles = data.candles
    .map((c) => ({
      ts: new Date(c.ts).getTime(),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
    }))
    .slice(-limit);
  setSessionSource('server');
  return { candles, source: 'server' };
}
