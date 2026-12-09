/**
 * Crypto market-data feed for the browser.
 *
 * Fetches BTCUSDT/ETHUSDT candles directly from public exchange endpoints
 * (zero Render/Supabase load for crypto chart data). Falls back through
 * Binance data-api → Binance main → Coinbase → our own /api/candles.
 *
 * Phase B3: also opens a Binance public websocket for live kline updates
 * (data-stream.binance.vision → stream.binance.com). On socket failure,
 * polls the exchange REST directly every 5s (never our server).
 *
 * Remembers the working source for the session so repeated requests skip
 * dead endpoints. No API keys are used — all endpoints are public.
 */

export interface Candle {
  ts: number; // epoch ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LiveCandle extends Candle {
  closed: boolean; // true when the kline closed (new candle starts)
}

export type FeedSource = 'binance-data-api' | 'binance' | 'coinbase' | 'server' | null;
export type FeedStatus = 'connecting' | 'live' | 'delayed' | 'error';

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

/** Validate a candle: finite numbers, high >= low, price > 0, not a zero-range print. */
export function isValidCandle(c: { open: number; high: number; low: number; close: number; volume: number }): boolean {
  const { open, high, low, close } = c;
  return (
    Number.isFinite(open) &&
    open > 0 &&
    Number.isFinite(high) &&
    high > 0 &&
    Number.isFinite(low) &&
    low > 0 &&
    Number.isFinite(close) &&
    close > 0 &&
    high >= low &&
    open >= low &&
    open <= high &&
    close >= low &&
    close <= high &&
    !(open === high && high === low && low === close)
  );
}

/** Sort candles by timestamp ascending and dedupe by ts (keep last). */
export function sortAndDedupeCandles(candles: Candle[]): Candle[] {
  const byTs = new Map<number, Candle>();
  for (const c of candles) {
    if (!isValidCandle(c)) continue;
    byTs.set(c.ts, c);
  }
  return [...byTs.values()].sort((a, b) => a.ts - b.ts);
}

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

/** Per-source fetch timeout in ms (~4s). A slow or dead exchange falls back
 *  quickly instead of leaving the chart stuck on "Loading..." forever. */
const FETCH_TIMEOUT_MS = 4000;

async function fetchJsonWithTimeout(url: string, ms = FETCH_TIMEOUT_MS): Promise<unknown> {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Arcametra/1.0' },
      signal: ctrl.signal,
      // No credentials — public endpoints only.
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchJson(url: string): Promise<unknown> {
  return fetchJsonWithTimeout(url);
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
        const candles = sortAndDedupeCandles(normalizeBinanceKlines(symbol, timeframe, data));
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
      let candles = sortAndDedupeCandles(normalizeCoinbaseCandles(symbol, timeframe, data));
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

// ============================================================================
// Phase B3 — Binance public websocket live feed (zero server/Supabase load)
// ============================================================================

const WS_HOSTS = [
  'wss://data-stream.binance.vision/ws',
  'wss://stream.binance.com:9443/ws',
  'wss://stream.binance.com/ws',
];

const INTERVAL_TO_BINANCE: Record<string, string> = {
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

interface BinanceKlineEvent {
  e: string;
  s: string;
  k: {
    t: number; // kline start time
    T: number; // kline close time
    s: string;
    i: string;
    o: string;
    h: string;
    l: string;
    c: string;
    v: string;
    n: number;
    x: boolean; // true = kline closed
    q: string;
    V: string;
    Q: string;
    B: number;
  };
}

/**
 * Live crypto candle feed via Binance public websocket with REST polling fallback.
 *
 * - Connects to Binance websocket (data-stream → stream.binance.com).
 * - On each kline update, calls onUpdate with the forming candle (closed=false).
 * - When a kline closes (x=true), calls onUpdate with closed=true; the next
 *   message starts the new candle.
 * - Auto-reconnects with exponential backoff on close/error.
 * - Pauses when the browser tab is hidden; reconnects + backfills via REST
 *   when it becomes visible again.
 * - If the websocket cannot connect or stays silent, falls back to polling
 *   the exchange REST directly every 5s for the latest candle only.
 * - Exposes status: 'connecting' | 'live' | 'delayed' | 'error'.
 *
 * No API keys — all endpoints are public. Never calls our own server.
 */
export class CryptoLiveFeed {
  private ws: WebSocket | null = null;
  private wsHostIndex = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 1000;
  private maxReconnectDelay = 30000;
  private subscribed = false;
  private _paused = false; // set true when tab hidden — prevents reconnect

  private symbol = '';
  private timeframe = '';
  private onUpdate: ((candle: LiveCandle, status: FeedStatus) => void) | null = null;
  private status: FeedStatus = 'connecting';
  private lastMessageTime = 0;
  private lastClosedTs = 0; // last closed candle start time (for backfill dedup)

  /** Current feed status. */
  getStatus(): FeedStatus {
    return this.status;
  }

  /** Is the feed currently live (websocket open and receiving)? */
  isLive(): boolean {
    return this.status === 'live';
  }

  /**
   * Subscribe to live kline updates for a symbol/timeframe.
   * Call unsubscribe() before subscribing to a different symbol/timeframe.
   */
  subscribe(
    symbol: string,
    timeframe: string,
    onUpdate: (candle: LiveCandle, status: FeedStatus) => void,
  ): void {
    this.unsubscribe();
    this.symbol = symbol;
    this.timeframe = timeframe;
    this.onUpdate = onUpdate;
    this.lastClosedTs = 0;
    this.status = 'connecting';
    this.subscribed = true;
    // Don't emit a zero candle — wait for real data from the socket or REST.
    this.connectWebSocket();
    this.scheduleReconnectIfNeeded();
    this.startVisibilityHandling();
  }

  /** Stop the feed and close all connections/timers. */
  unsubscribe(): void {
    this.stopVisibilityHandling();
    this.stopPolling();
    this.closeWebSocket();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.symbol = '';
    this.timeframe = '';
    this.onUpdate = null;
    this.status = 'connecting';
    this.lastMessageTime = 0;
    this.lastClosedTs = 0;
    this.reconnectDelay = 1000;
    this._paused = false;
  }

  // ---- WebSocket ----

  private connectWebSocket(): void {
    if (this._paused) return;
    if (typeof WebSocket === 'undefined') {
      this.status = 'error';
      this.notify();
      this.startPollingFallback();
      return;
    }
    if (this.ws?.readyState === WebSocket.OPEN) return;
    if (!this.symbol || !this.timeframe) return;

    const interval = INTERVAL_TO_BINANCE[this.timeframe];
    if (!interval) {
      this.status = 'error';
      this.notify();
      this.startPollingFallback();
      return;
    }

    const stream = `${this.symbol.toLowerCase()}@kline_${interval}`;
    const host = WS_HOSTS[this.wsHostIndex % WS_HOSTS.length];
    const url = `${host}/${stream}`;

    this.status = 'connecting';
    this.notify();

    try {
      this.ws = new WebSocket(url);
    } catch {
      this.handleWsError();
      return;
    }

    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => {
      this.wsHostIndex = 0; // reset host rotation on success
      this.status = 'live';
      this.lastMessageTime = Date.now();
      this.reconnectDelay = 1000;
      this.stopPolling();
      this.notify();
    };

    this.ws.onmessage = (event: MessageEvent) => {
      this.lastMessageTime = Date.now();
      if (this.status !== 'live') {
        this.status = 'live';
      }
      this.handleKlineMessage(event.data as string);
    };

    this.ws.onclose = () => {
      this.ws = null;
      if (this.subscribed && !this._paused) {
        this.status = 'connecting';
        this.notify();
        this.scheduleReconnect();
      } else if (this.subscribed && this._paused) {
        this.status = 'delayed';
        this.notify();
      }
    };

    this.ws.onerror = () => {
      // onclose will fire; handle reconnect there.
      this.handleWsError();
    };
  }

  private closeWebSocket(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        /* ignore */
      }
      this.ws = null;
    }
  }

  private scheduleReconnect(): void {
    if (this._paused) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = setTimeout(() => {
      if (this._paused) return;
      this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, this.maxReconnectDelay);
      this.wsHostIndex = (this.wsHostIndex + 1) % WS_HOSTS.length;
      this.connectWebSocket();
    }, this.reconnectDelay);
  }

  private handleWsError(): void {
    this.closeWebSocket();
    if (this.subscribed && !this._paused) {
      this.status = 'error';
      this.notify();
      this.scheduleReconnect();
      this.startPollingFallback();
    }
  }

  private scheduleReconnectIfNeeded(): void {
    // Kick off an immediate reconnect attempt on next tick if not yet connected.
    if (!this.ws && this.subscribed) {
      this.connectWebSocket();
    }
  }

  // ---- Kline message handling ----

  private handleKlineMessage(raw: string): void {
    let parsed: BinanceKlineEvent;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (parsed.e !== 'kline' || parsed.s !== this.symbol) return;

    const interval = INTERVAL_TO_BINANCE[this.timeframe];
    if (!interval || parsed.k.i !== interval) return;

    const k = parsed.k;
    const isClosed = k.x === true;
    const candle: LiveCandle = {
      ts: k.t,
      open: Number(k.o),
      high: Number(k.h),
      low: Number(k.l),
      close: Number(k.c),
      volume: Number(k.v),
      closed: isClosed,
    };

    // Validate the candle before passing it up.
    if (!isValidCandle(candle)) return;

    // Only emit closed candles newer than the last closed one (backfill dedup).
    // For forming candles (closed=false), always emit so the chart moves live.
    if (isClosed) {
      if (candle.ts <= this.lastClosedTs && this.lastClosedTs > 0) return;
      this.lastClosedTs = candle.ts;
    }
    if (this.onUpdate) this.onUpdate(candle, this.status);
  }

  /** No candle to show until we have real data — never emit a zero candle. */
  private currentCandle(): LiveCandle | null {
    return null;
  }

  // ---- Polling fallback (REST, every 5s, latest candle only) ----

  private startPollingFallback(): void {
    this.stopPolling();
    if (!this.subscribed) return;
    this.status = 'delayed';
    this.notify();
    this.pollOnce();
    this.pollTimer = setInterval(() => this.pollOnce(), 5000);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async pollOnce(): Promise<void> {
    if (!this.subscribed || !this.symbol || !this.timeframe) return;
    try {
      const result = await tryBinance(this.symbol, this.timeframe);
      if (result) {
        const latest = result.candles[result.candles.length - 1];
        if (this.onUpdate) {
          this.onUpdate({ ...latest, closed: true }, 'delayed');
        }
      }
    } catch {
      // Silently retry on next tick.
    }
  }

  // ---- Visibility handling ----

  private startVisibilityHandling(): void {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private stopVisibilityHandling(): void {
    if (typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  private readonly onVisibilityChange = (): void => {
    if (!this.subscribed) return;
    if (document.hidden) {
      // Tab hidden: pause the feed to save battery/data.
      this._paused = true;
      this.closeWebSocket();
      this.stopPolling();
      this.status = 'delayed';
      this.notify();
    } else {
      // Tab visible again: reconnect and backfill missed candles via REST.
      this._paused = false;
      this.stopPolling();
      this.connectWebSocket();
      void this.backfillMissedCandles();
    }
  };

  private async backfillMissedCandles(): Promise<void> {
    if (!this.subscribed || !this.symbol || !this.timeframe) return;
    try {
      const result = await tryBinance(this.symbol, this.timeframe);
      if (result && result.candles.length > 0) {
        // Emit the last few candles so the chart catches up.
        const recent = result.candles.slice(-5);
        for (const c of recent) {
          if (this.onUpdate) this.onUpdate({ ...c, closed: true }, 'live');
        }
      }
    } catch {
      // Fall back to polling if REST also fails.
      this.startPollingFallback();
    }
  }

  private notify(): void {
    if (this.onUpdate) {
      // Always propagate status (live/delayed/error/connecting) even when
      // we have no candle yet; callers use the status for the badge.
      const c = this.currentCandle();
      this.onUpdate(c ?? ({} as LiveCandle), this.status);
    }
  }
}

/** Shared singleton feed instance. */
const liveFeed = new CryptoLiveFeed();

/**
 * Get the shared live feed instance. Call subscribe()/unsubscribe() on it.
 */
export function getLiveFeed(): CryptoLiveFeed {
  return liveFeed;
}

// ============================================================================
// Order Flow (Delta / CVD) — Binance aggTrade stream
// ============================================================================

export interface Trade {
  price: number;
  quantity: number;
  side: 'buy' | 'sell'; // taker side: true = buyer is maker (so taker is seller)
  timestamp: number;
  tradeId: number;
}

export interface CandleDeltaCVD {
  candleTs: number;
  delta: number;        // buy volume - sell volume in this candle
  cvd: number;          // cumulative volume delta
  trades: number;
  buyVolume: number;
  sellVolume: number;
}

interface BinanceAggTradeEvent {
  e: string;    // Event type: 'aggTrade'
  E: number;    // Event time
  s: string;    // Symbol
  a: number;    // Aggregate trade ID
  p: string;    // Price
  q: string;    // Quantity
  f: number;    // First trade ID
  l: number;    // Last trade ID
  T: number;    // Trade time
  m: boolean;   // Is the buyer the market maker? (true = maker is buyer, so taker is seller)
  M: boolean;   // Ignore
}

const AGGTRADE_WS_HOSTS = [
  'wss://data-stream.binance.vision/ws',
  'wss://stream.binance.com:9443/ws',
  'wss://stream.binance.com/ws',
];

/**
 * Order Flow Feed — connects to Binance aggTrade stream for per-trade delta/CVD.
 * Aggregates trades into per-candle delta and CVD, throttled to max 2 UI updates/sec.
 * Only for crypto (BTCUSDT, ETHUSDT). Hidden for gold and if stream unavailable.
 */
export class OrderFlowFeed {
  private ws: WebSocket | null = null;
  private wsHostIndex = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 1000;
  private maxReconnectDelay = 30000;
  private subscribed = false;
  private _paused = false;

  private symbol = '';
  private timeframe = '';
  private candleIntervalMs = 15 * 60 * 1000;

  // Aggregation state
  private currentCandleKey = 0;
  private currentBuyVol = 0;
  private currentSellVol = 0;
  private currentTrades = 0;
  private cvd = 0;
  private completedCandles: CandleDeltaCVD[] = [];

  // Callbacks
  private onDeltaUpdate: ((delta: CandleDeltaCVD[]) => void) | null = null;
  private onTrade: ((trade: Trade) => void) | null = null;

  // Throttling
  private lastUiUpdate = 0;
  private readonly UI_UPDATE_INTERVAL = 500; // max 2 updates/sec

  constructor() {
    this.startVisibilityHandling();
  }

  /** Subscribe to aggTrade stream for a symbol/timeframe. */
  subscribe(
    symbol: string,
    timeframe: string,
    callbacks: {
      onDeltaUpdate?: (delta: CandleDeltaCVD[]) => void;
      onTrade?: (trade: Trade) => void;
    } = {},
  ): void {
    this.unsubscribe();
    this.symbol = symbol;
    this.timeframe = timeframe;
    this.onDeltaUpdate = callbacks.onDeltaUpdate ?? null;
    this.onTrade = callbacks.onTrade ?? null;

    const intervalMap: Record<string, number> = {
      '15m': 15 * 60 * 1000,
      '1h': 60 * 60 * 1000,
      '4h': 4 * 60 * 60 * 1000,
      '1d': 24 * 60 * 60 * 1000,
    };
    this.candleIntervalMs = intervalMap[timeframe] ?? 15 * 60 * 1000;

    this.subscribed = true;
    this.connectWebSocket();
  }

  /** Stop the feed. */
  unsubscribe(): void {
    this.stopVisibilityHandling();
    this.closeWebSocket();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.symbol = '';
    this.timeframe = '';
    this.subscribed = false;
    this.currentCandleKey = 0;
    this.currentBuyVol = 0;
    this.currentSellVol = 0;
    this.currentTrades = 0;
    this.cvd = 0;
    this.completedCandles = [];
    this.onDeltaUpdate = null;
    this.onTrade = null;
  }

  /** Get current CVD data (for initial render). */
  getDeltaCVD(): CandleDeltaCVD[] {
    // Return completed + current forming candle
    const forming: CandleDeltaCVD = {
      candleTs: this.currentCandleKey,
      delta: this.currentBuyVol - this.currentSellVol,
      cvd: this.cvd + (this.currentBuyVol - this.currentSellVol),
      trades: this.currentTrades,
      buyVolume: this.currentBuyVol,
      sellVolume: this.currentSellVol,
    };
    return [...this.completedCandles, forming];
  }

  /** Get current CVD value. */
  getCurrentCVD(): number {
    return this.cvd + (this.currentBuyVol - this.currentSellVol);
  }

  // ---- WebSocket ----

  private connectWebSocket(): void {
    if (this._paused) return;
    if (typeof WebSocket === 'undefined') {
      return; // No WebSocket support
    }
    if (this.ws?.readyState === WebSocket.OPEN) return;
    if (!this.symbol) return;

    const stream = `${this.symbol.toLowerCase()}@aggTrade`;
    const host = AGGTRADE_WS_HOSTS[this.wsHostIndex % AGGTRADE_WS_HOSTS.length];
    const url = `${host}/${stream}`;

    try {
      this.ws = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.binaryType = 'arraybuffer';
    this.ws.onopen = () => {
      this.wsHostIndex = 0;
      this.reconnectDelay = 1000;
    };

    this.ws.onmessage = (event: MessageEvent) => {
      this.handleAggTradeMessage(event.data as string);
    };

    this.ws.onclose = () => {
      this.ws = null;
      if (this.subscribed && !this._paused) {
        this.scheduleReconnect();
      }
    };

    this.ws.onerror = () => {
      this.closeWebSocket();
      if (this.subscribed && !this._paused) {
        this.scheduleReconnect();
      }
    };
  }

  private closeWebSocket(): void {
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
  }

  private scheduleReconnect(): void {
    if (this._paused) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      if (this._paused) return;
      this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, this.maxReconnectDelay);
      this.wsHostIndex = (this.wsHostIndex + 1) % AGGTRADE_WS_HOSTS.length;
      this.connectWebSocket();
    }, this.reconnectDelay);
  }

  // ---- Message handling ----

  private handleAggTradeMessage(raw: string): void {
    let parsed: BinanceAggTradeEvent;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (parsed.e !== 'aggTrade' || parsed.s !== this.symbol) return;

    // Binance aggTrade: m = true means buyer is maker (taker is seller)
    // So m=true => sell (aggressive seller), m=false => buy (aggressive buyer)
    const side = parsed.m ? 'sell' : 'buy';
    const price = Number(parsed.p);
    const quantity = Number(parsed.q);
    const timestamp = parsed.T; // Trade time (ms)

    const trade: Trade = {
      price,
      quantity,
      side,
      timestamp,
      tradeId: parsed.a,
    };

    // Emit raw trade if callback exists
    if (this.onTrade) this.onTrade(trade);

    // Aggregate into candle buckets
    const candleKey = Math.floor(timestamp / this.candleIntervalMs) * this.candleIntervalMs;

    // If new candle, finalize previous
    if (candleKey !== this.currentCandleKey && this.currentCandleKey > 0) {
      const delta = this.currentBuyVol - this.currentSellVol;
      this.cvd += delta;
      this.completedCandles.push({
        candleTs: this.currentCandleKey,
        delta,
        cvd: this.cvd,
        trades: this.currentTrades,
        buyVolume: this.currentBuyVol,
        sellVolume: this.currentSellVol,
      });
      // Keep last 500 candles
      if (this.completedCandles.length > 500) {
        this.completedCandles.shift();
      }
      // Reset for new candle
      this.currentCandleKey = candleKey;
      this.currentBuyVol = 0;
      this.currentSellVol = 0;
      this.currentTrades = 0;
    } else if (this.currentCandleKey === 0) {
      this.currentCandleKey = candleKey;
    }

    // Accumulate
    if (side === 'buy') {
      this.currentBuyVol += quantity;
    } else {
      this.currentSellVol += quantity;
    }
    this.currentTrades++;

    // Throttled UI update
    this.throttledEmitDelta();
  }

  private throttledEmitDelta(): void {
    const now = Date.now();
    if (now - this.lastUiUpdate >= this.UI_UPDATE_INTERVAL) {
      this.lastUiUpdate = now;
      if (this.onDeltaUpdate) {
        this.onDeltaUpdate(this.getDeltaCVD());
      }
    }
  }

  // ---- Visibility ----

  private startVisibilityHandling(): void {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private stopVisibilityHandling(): void {
    if (typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  private readonly onVisibilityChange = (): void => {
    if (!this.subscribed) return;
    if (document.hidden) {
      this._paused = true;
      this.closeWebSocket();
    } else {
      this._paused = false;
      this.connectWebSocket();
    }
  };
}

/** Shared singleton order flow instance. */
const orderFlowFeed = new OrderFlowFeed();

/**
 * Get the shared order flow feed instance.
 * Call subscribe()/unsubscribe() on it.
 */
export function getOrderFlowFeed(): OrderFlowFeed {
  return orderFlowFeed;
}
