# Arcametra API Reference (additive notes)

## GET /api/candles — Market candles

Returns candlestick OHLCV data for a symbol/timeframe. Requires Bearer auth.

### Query parameters
| Param | Values | Default | Notes |
|-------|--------|---------|-------|
| `symbol` | `XAUUSD`, `BTCUSDT`, `ETHUSDT` | — | Required |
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
| `XAUUSD` (gold) | Twelve Data → stored in Supabase | 1 per symbol/timeframe, then shared memory cache until next tick | Shared, no TTL (invalidated by cron tick) |
| `BTCUSDT`, `ETHUSDT` (crypto) | Binance (data-api → main) → Coinbase → `/api/candles` server fallback | **0** — fetched from exchange directly | Shared memory cache, TTL until next candle close (min 30s) |

### Notes
- Crypto candles use native Binance intervals (15m/1h/4h/1d) — no server-side aggregation needed.
- Higher timeframes for gold (1h/4h/1d) are aggregated from stored 15m candles in code.
- Gzip compression is applied to all responses.
- Client must never send candles to the server — `/api/analyze` and `/api/analyze-screenshot` fetch candles server-side.

## POST /api/analyze — ICT/SMC analysis

Quota-gated. Server fetches candles itself (from Supabase for gold, from exchange for crypto). Client candles are never trusted.

### Request body
| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `symbol` | string | Yes | `XAUUSD`, `BTCUSDT`, or `ETHUSDT` |
| `timeframe` | string | Yes | `15m`, `1h`, `4h`, or `1d` |

### Response
```json
{
  "analysis": { "id": "...", "symbol": "XAUUSD", "timeframe": "15m", "result_json": { ... }, "explanation": "...", "created_at": "..." },
  "plan": "free",
  "quota": { "monthlyLimit": 5, "used": 1, "remaining": 4 },
  "liveSessionQuota": { "windowMinutes": 60, "limit": 3, "used": 1, "remaining": 2, "unlimited": false },
  "disclaimer": "Not financial advice.",
  "multiTf": {
    "timeframes": {
      "15m": { "symbol": "XAUUSD", "timeframe": "15m", "trend": "bullish", "levels": [], "zones": [], "liquidity": [], "structure": [], "setups": [], "htfTrend": "bullish" },
      "1h": { "symbol": "XAUUSD", "timeframe": "1h", "trend": "bullish", "levels": [], "zones": [], "liquidity": [], "structure": [], "setups": [], "htfTrend": "range" },
      "4h": { "symbol": "XAUUSD", "timeframe": "4h", "trend": "range", "levels": [], "zones": [], "liquidity": [], "structure": [], "setups": [], "htfTrend": "range" },
      "1d": { "symbol": "XAUUSD", "timeframe": "1d", "trend": "range", "levels": [], "zones": [], "liquidity": [], "structure": [], "setups": [], "htfTrend": "range" }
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
- **XAUUSD (gold)**: Aggregates 15m candles from Supabase (Twelve Data) → 1h/4h/1d.
- **BTCUSDT, ETHUSDT (crypto)**: Fetches native Binance/Coinbase intervals (15m/1h/4h/1d) — zero Supabase calls.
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

