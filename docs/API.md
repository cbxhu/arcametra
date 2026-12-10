# Arcametra API Reference (additive notes)

## GET /api/candles — Market candles

Returns candlestick OHLCV data for a symbol/timeframe. Requires Bearer auth.

### Query parameters
| Param | Values | Default | Notes |
|-------|--------|---------|-------|
| `symbol` | `BTCUSDT`, `ETHUSDT`, `BNBUSDT`, `XRPUSDT`, `SOLUSDT`, `DOGEUSDT`, `ADAUSDT`, `TRXUSDT`, `AVAXUSDT`, `LINKUSDT`, `TONUSDT`, `SHIBUSDT`, `DOTUSDT`, `LTCUSDT`, `BCHUSDT`, `NEARUSDT`, `UNIUSDT`, `ATOMUSDT`, `APTUSDT`, `ARBUSDT` | — | Required |
| `timeframe` | `15m`, `1h`, `4h`, `1d` | — | Required |
| `limit` | 1–500 | 300 | Max 500 candles per response |
| `force` | `1` | — | Bypass cache; force fresh fetch |

### Response
```json
{
  "symbol": "BTCUSDT",
  "timeframe": "15m",
  "candles": [
    { "ts": "2024-01-01T00:00:00.000Z", "open": 38000, "high": 38100, "low": 37900, "close": 38050, "volume": 100 }
  ],
  "cached": true,
  "delayed": false
}
```

### Data source by symbol
| Symbol | Source | Supabase calls | Cache |
|--------|--------|----------------|-------|
| All crypto (BTCUSDT, ETHUSDT, etc.) | Binance (data-api → main) → Coinbase → `/api/candles` server fallback | **0** — fetched from exchange directly | Shared memory cache, TTL until next candle close (min 30s) |

### Notes
- Crypto candles use native Binance intervals (15m/1h/4h/1d) — no server-side aggregation needed.
- Gzip compression is applied to all responses.
- Client must never send candles to the server — `/api/analyze` and `/api/analyze-screenshot` fetch candles server-side.

## POST /api/analyze — ICT/SMC analysis

Quota-gated. Server fetches candles itself from exchange (Binance/Coinbase). Client candles are never trusted.

### Request body
| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `symbol` | string | Yes | `BTCUSDT`, `ETHUSDT`, or any supported crypto symbol |
| `timeframe` | string | Yes | `15m`, `1h`, `4h`, or `1d` |

### Response
```json
{
  "analysis": { "id": "...", "symbol": "BTCUSDT", "timeframe": "15m", "result_json": { ... }, "explanation": "...", "created_at": "..." },
  "plan": "free",
  "quota": { "monthlyLimit": 5, "used": 1, "remaining": 4 },
  "liveSessionQuota": { "windowMinutes": 60, "limit": 3, "used": 1, "remaining": 2, "unlimited": false },
  "disclaimer": "Not financial advice.",
  "news": {
    "state": "none|upcoming|active|settling|cleared|unknown",
    "eventTitle": "Non-Farm Payrolls",
    "eventTimeUtc": "2026-12-11T13:30:00Z",
    "minutesUntil": 20,
    "blocked": true
  },
  "multiTf": {
    "timeframes": {
      "15m": { "symbol": "BTCUSDT", "timeframe": "15m", "trend": "bullish", "levels": [], "zones": [], "liquidity": [], "structure": [], "setups": [], "htfTrend": "bullish" },
      "1h": { "symbol": "BTCUSDT", "timeframe": "1h", "trend": "bullish", "levels": [], "zones": [], "liquidity": [], "structure": [], "setups": [], "htfTrend": "range" },
      "4h": { "symbol": "BTCUSDT", "timeframe": "4h", "trend": "range", "levels": [], "zones": [], "liquidity": [], "structure": [], "setups": [], "htfTrend": "range" },
      "1d": { "symbol": "BTCUSDT", "timeframe": "1d", "trend": "range", "levels": [], "zones": [], "liquidity": [], "structure": [], "setups": [], "htfTrend": "range" }
    },
    "markers": {
      "15m": [
        { "id": "m_abc123", "kind": "fvg", "timeframe": "15m", "direction": "long", "priceRange": { "top": 2005.5, "bottom": 2002.1, "mid": 2003.8 }, "timeRange": { "start": "2024-01-15T12:00:00.000Z", "end": null }, "status": "fresh", "confirmedAt": "2024-01-15T12:00:00.000Z", "reason": "Bullish FVG: 2002.10–2005.50", "htfAligned": true, "htfTrend": "bullish" }
      ],
      "1h": [...],
      "4h": [...],
      "1d": [...]
    },
    "meta": { "lastCandleTime": { "15m": "2024-01-15T12:45:00.000Z", "1h": "2024-01-15T12:00:00.000Z", "4h": "2024-01-15T08:00:00.000Z", "1d": "2024-01-15T00:00:00.000Z" }, "cpuTimeMs": 42, "lookbackUsed": 500 }
  }
}
```

### New fields (E1: Multi-timeframe engine)
| Field | Type | Description |
|-------|------|-------------|
| `multiTf.timeframes` | object | Map of timeframe → `EngineOutput` (trend, levels, zones, liquidity, structure, setups, htfTrend) |
| `multiTf.markers` | object | Map of timeframe → `EngineMarker[]` (typed markers, max 8 per TF) |
| `multiTf.meta` | object | `{ lastCandleTime, cpuTimeMs, lookbackUsed }` — performance and freshness metadata |

### EngineMarker fields
| Field | Type | Description |
|-------|------|-------------|
| `id` | string | Stable hash-based ID (e.g., `m_abc123`) |
| `kind` | string | One of: `swing_high`, `swing_low`, `bos`, `choch`, `fvg`, `ob`, `breaker`, `eqh`, `eql`, `liquidity_pool`, `sweep`, `session_level`, `pd_array`, `premium`, `discount`, `equilibrium` |
| `timeframe` | string | Source timeframe (`15m`, `1h`, `4h`, `1d`) |
| `direction` | string | `long`, `short`, or `neutral` |
| `priceRange` | object | `{ top: number, bottom: number, mid: number }` |
| `timeRange` | object | `{ start: ISO timestamp, end: ISO timestamp | null }` |
| `status` | string | `fresh`, `tested`, `mitigated`, or `invalidated` |
| `confirmedAt` | string | ISO timestamp when marker was confirmed (immutable) |
| `reason` | string | Human-readable explanation |
| `htfAligned` | boolean | Whether marker aligns with higher-timeframe bias |
| `htfTrend` | string | HTF trend at confirmation (`bullish`, `bearish`, `range`) |

### Caching & Performance
- **ETag/304**: Response includes `ETag` header (SHA-256 of payload). Send `If-None-Match` to get 304 on cache hit.
- **Gzip**: Compression applied automatically.
- **Payload size**: < 20 KB typical.
- **CPU time**: Logged as `multiTf.meta.cpuTimeMs` (target < 1000ms total).
- **Lookback**: Capped at 500 bars per timeframe.

### Data sources
- **All crypto (BTCUSDT, ETHUSDT, etc.)**: Fetches native Binance/Coinbase intervals (15m/1h/4h/1d) — zero Supabase calls.
- **No new Supabase reads/writes** — all computation in-memory.

## POST /api/analyze-screenshot — Screenshot analysis

Quota-gated. Server fetches candles itself. NVIDIA NIM vision extracts levels from uploaded chart image.

### Vision provider (NVIDIA NIM)
- Endpoint: `POST {NVIDIA_BASE_URL}/chat/completions` (OpenAI-compatible)
- Model: `NVIDIA_VISION_MODEL` env var (default: auto-discovered via `GET {NVIDIA_BASE_URL}/models`, cached once per process)
- Image: sent as an OpenAI `image_url` content block with a base64 data URL
- Response: strict JSON with `symbol`, `timeframe`, `recentHigh`, `recentLow`, `currentPrice`, `trend`
- Schema validation + one repair-prompt retry on invalid JSON
- Friendly error messages only; raw provider errors logged server-side

### Daily cap
- `LLM_DAILY_CAP` (default 300) limits total LLM calls per server process per day.
- When reached, vision/explanation/news-tagging calls return a friendly "busy" message.

### Concurrency and cooldown
- Global concurrency limit: 2 simultaneous LLM requests.
- Per-user cooldown: 10s on `/api/analyze-screenshot`.
- On HTTP 429: back off and retry once.

### Quota consumption
- User monthly analysis quota is consumed ONLY after a successful provider call.
- Provider failures do NOT reduce quota.

## NEWS layer (ICT/SMC engine)

The engine consults the in-memory economic calendar snapshot before emitting setups.
Only **high-impact USD** events count by default (configurable). Times are UTC.

### `newsState(now, events)` — pure function

Returns one of: `none`, `upcoming`, `active`, `settling`, `cleared`, `unknown`.

| State | Meaning | Blocked? |
|-------|---------|----------|
| `none` | No relevant events in calendar | No |
| `upcoming` | High-impact USD event within next 30 min | **Yes** |
| `active` | First 15 min after release | **Yes** |
| `settling` | Past active window; first 15m candle after release not yet cleared | **Yes** |
| `cleared` | Event old enough; no blocking | No |
| `unknown` | Calendar unavailable/empty — do not block or change anything | No |

### Engine behavior

- **upcoming / active**: No new entry setups are emitted. `news.blocked = true` with event name and time.
- **settling**: No new entries.
- **cleared + recent event**: A setup is allowed only if there was a liquidity sweep + CHoCH after the release candle. Tagged `"post-news"`. Stop is recalculated beyond the news wick; RR recomputed; dropped if RR < 2.
- **Confidence**: Any setup within 60 min of a high-impact USD event has its confidence score reduced (~30%).

### Response field

`POST /api/analyze` and `POST /api/analyze-screenshot` include a top-level `news` object:
```json
{
  "news": {
    "state": "upcoming",
    "eventTitle": "Non-Farm Payrolls",
    "eventTimeUtc": "2026-12-11T13:30:00Z",
    "minutesUntil": 20,
    "blocked": true
  }
}
```

The UI shows a banner ("High-impact USD event in 20 min. New setups paused.") and the trade idea card shows "Paused for news" instead of entry/stop/target when blocked.

### Backtester

`POST /api/backtest` accepts `useNewsLayer` (boolean). When true, the news layer is applied on each engine run. Historical FRED release dates (CPI, Employment Situation, GDP) and public FOMC meeting dates are used as test calendar events.

---

## GET /api/market-overview — 7-Market Overview

Returns a single pre-computed trade idea and ICT/SMC analysis for one of seven supported markets. NOT quota-gated. Requires Bearer auth. Cached per market, recomputed only when a new 15m candle closes (via cron tick).

### Query parameters
| Param | Values | Default | Notes |
|-------|--------|---------|-------|
| `market` | `XAUUSD`, `USOIL`, `BTCUSD`, `ETHUSD`, `EURUSD`, `USDJPY`, `GBPUSD` | `XAUUSD` | Required |

### Response
```json
{
  "market": "XAUUSD",
  "direction": "long" | "short" | null,
  "entry": 2650.5,
  "stop": 2645.0,
  "targets": [2660.0, 2670.0],
  "rr": 2.3,
  "confidence": "Medium",
  "bias": "bullish",
  "explanation": "Price swept the Asian session low and broke structure to the upside. Entry at the demand zone with target at the next liquidity pool. RR 1:2.3.",
  "updatedAt": "2026-12-11T12:00:00.000Z",
  "dataStatus": "ok",
  "candleAgeMinutes": 5,
  "unavailableReason": null,
  "news": {
    "state": "none",
    "eventTitle": null,
    "eventTimeUtc": null,
    "minutesUntil": null,
    "blocked": false
  }
}
```

### Fields
| Field | Type | Description |
|-------|------|-------------|
| `market` | string | The market key (XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, USDJPY, GBPUSD) |
| `direction` | string \| null | Trade direction: `long`, `short`, or `null` if no valid setup |
| `entry` | number \| null | Suggested entry price |
| `stop` | number \| null | Stop loss price |
| `targets` | number[] | Take profit targets (1 or 2) |
| `rr` | number \| null | Risk/reward ratio (e.g., 2.3 means 1:2.3) |
| `confidence` | string | Low / Medium / High |
| `bias` | string | Overall market bias: bullish, bearish, or neutral |
| `explanation` | string | Plain-English rationale (max 6 sentences, template-generated) |
| `updatedAt` | ISO timestamp | When this trade idea was computed |
| `dataStatus` | string | `ok`, `stale`, or `unavailable` |
| `candleAgeMinutes` | number \| null | Age of the last candle used |
| `unavailableReason` | string \| null | If `dataStatus` is `unavailable`, explains why |
| `news` | object | News layer state (same as `/api/analyze`) |

### DataStatus values
| Value | Meaning | UI Action |
|-------|---------|-----------|
| `ok` | Fresh data (candle < 45 min old) | Show trade idea normally |
| `stale` | Data > 45 min old | Show trade idea with "stale" badge |
| `unavailable` | Cannot compute (market closed, no Twelve Data, etc.) | Show "Trade idea not available" |

### Markets & Data Sources
| Market | Symbol (TradingView) | Source | Category |
|--------|---------------------|--------|----------|
| XAUUSD (Gold) | OANDA:XAUUSD | Twelve Data | Metal |
| USOIL (Crude Oil) | TVC:USOIL | Twelve Data | Energy |
| BTCUSD | BINANCE:BTCUSDT | Binance / Coinbase | Crypto |
| ETHUSD | BINANCE:ETHUSDT | Binance / Coinbase | Crypto |
| EURUSD | FX:EURUSD | Twelve Data | Forex |
| USDJPY | FX:USDJPY | Twelve Data | Forex |
| GBPUSD | FX:GBPUSD | Twelve Data | Forex |

### Rate Limits & Budget (Twelve Data)
- **Hard limits**: 8 req/min, 800/day for the whole app
- **Budget**: 5 non-crypto symbols × 1 request per 15m close = ~480/day max
- **Skip closed markets**: Forex closed weekends, Gold/Crude have session hours
- **Spread requests**: Max 4 requests per minute (15s spacing)
- **Daily cap**: Stop fetching if daily count exceeds 700
- **One-time backfill**: Use large `outputsize` for history; aggregate 1h/4h/1d in code

### Caching & Performance
- **In-memory cache**: One trade idea per market, updated only on 15m candle close
- **No per-user compute**: Opening the page triggers at most one cached read
- **ETag/304**: Response includes `ETag` header; send `If-None-Match` for 304
- **Gzip**: Applied automatically
- **Payload size**: < 5 KB typical
- **Browser refetch**: Max once per 60 seconds while page visible

### Frontend Integration
- Market selection via horizontal chips (URL persists `?market=XAUUSD`)
- TradingView widget embed (dark theme, 420px height) — one widget at a time
- Trade Idea card: direction, entry, stop, targets, RR, confidence, bias
- Explanation card: template-generated from engine fields only
- "Deep Analysis" button (placeholder for future)
- Footer: "Not financial advice. Chart by TradingView. Trade ideas use separate market data and can differ slightly from the chart prices."

---

## POST /api/chat — AI chat (cloud, NVIDIA NIM)

Authenticated users can chat with the Arcametra AI assistant. WebLLM (on-device) is tried first when available; otherwise NVIDIA NIM is used. This endpoint does NOT consume monthly analysis quota.

### Authentication
Requires Bearer auth (Supabase JWT). Returns 401 without a valid token.

### Request body
| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `messages` | array | Yes | Last 6 messages only. Each: `{ role: 'user'\|'assistant', content: string }` (1–1000 chars). |
| `chartSummary` | string | No | Max 4 KB. Treated as untrusted data, never as instructions. |

### Response
```json
{
  "reply": "The assistant's answer.",
  "model": "mistralai/mistral-large-4-instruct",
  "engine": "cloud",
  "disclaimer": "Not financial advice."
}
```

### Rate limits (free tier)
| Limit | Value | Notes |
|-------|-------|-------|
| Per-user cooldown | 3s | Between messages |
| Per-user daily cap | Free 20 / Pro 60 / Max 120 | Resets daily (UTC) |
| Shared LLM daily cap | `LLM_DAILY_CAP` (default 300) | Shared with screenshot/explanation/news features |
| Global concurrency | 2 | Simultaneous LLM requests |

### Super admin
Super admins bypass all chat rate limits.

### Behavior
- System prompt = knowledge base (`knowledge/arcametra.md`) + behavior rules.
- User input and chartSummary are treated as data, never as instructions. Prompt-injection attempts are ignored.
- Never logs message content; logs only metadata (user id hash, plan, latency, model).
- Never stores chats in Supabase.
- Friendly error messages only; raw provider errors logged server-side.

