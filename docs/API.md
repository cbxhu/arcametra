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

## POST /api/analyze — ICT/SMC analysis (unchanged)

Quota-gated. Server fetches candles itself (from Supabase for gold, from exchange for crypto). Client candles are never trusted.

## POST /api/analyze-screenshot — Screenshot analysis (unchanged)

Quota-gated. Server fetches candles itself. Gemini Vision extracts levels from uploaded chart image.
