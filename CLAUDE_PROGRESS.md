# Arcametra — Project Progress Summary

Paste this into any new Claude conversation to get up to speed instantly.

---

## 1. Project Identity

**Arcametra** — an ICT/SMC (Inner Circle Trader / Smart Money Concepts) trading signal web app.
Users view live charts for 7 markets (XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY), get AI-driven analysis with entry/stop/target/RR, real-time streaming charts, news/calendar, AI chat, and admin panel.

**Deploy:** Render (server) + Vercel (web) + Supabase (auth + DB).

**Stack:**
- **Server:** Node.js + TypeScript + Express, Supabase client (`server/`)
- **Web:** Vite + React + TypeScript, React Router, shadcn/ui + Tailwind CSS, lucide-react, Lightweight Charts (`web/`)
- **DB/Auth:** Supabase (PostgreSQL + Auth + RLS)

**Repo structure:**
```
server/src/   routes/  services/  engine/  middleware/  config/  lib/  scripts/
web/src/      pages/   components/ lib/   styles.css   workers/
supabase/migrations/
docs/         knowledge/
```

---

## 2. Completed Features (all verified, committed & pushed)

### Auth & Users
- Email + password sign-up/sign-in (primary — no verification code needed each login)
- OTP email code as alternative login method
- Google OAuth
- **Forgot password → email code → verify → new password screen** (`reset-password` mode in AuthCard.tsx)
- Session persistence: cached Supabase session auto-redirects logged-in users from `/login` to `/analysis`
- User profiles with `plan`, `is_super_admin`, `is_banned`, `banned_at`, `banned_reason`
- Banned users rejected from all `/api` routes

### Charts & Analysis
- Raw OHLCV candle fetch from **biquote.io** (all 7 markets: XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, GBPUSD, USDJPY) with weekend skipping + aggregation (1m → 15m → 1h/4h/1d)
- Candle cache: server 30s TTL, client 30s TTL, Refresh button forces fresh fetch (`?force=1`)
- ICT/SMC engine: fractal swings, BOS/CHoCH structure, FVG, Order Blocks, equal highs/lows, liquidity (PDH/PDL/PWH/PWL), entry model with **RR ≥ 1.5**
- **`GET /api/candles` returns raw candles only** — no engine output (prevents free analysis bypass)
- **`POST /api/analyze`** — quota-gated ICT/SMC analysis, saves record, returns explanation
- Canvas chart (**Lightweight Charts v5**), PNG export with watermark + disclaimer
- Bar window presets (80/150/300/All)
- Fullscreen chart mode (fixed to fill screen)
- Multi-timeframe engine: 15m→1h/4h/1d aggregation, HTF trend bias, typed markers (13 kinds: swing, bos, choch, fvg, ob, breaker, eqh, eql, liquidity_pool, sweep, session_level, pd_array, equilibrium), ETag/304, gzip
- Live engine for CRYPTO (BTCUSDT, ETHUSDT): Web Worker-based, confirmed marks on closed candles + provisional marks on forming candles, 4 state-machine models (ict2022, silverBullet, unicorn, turtleSoup)

### Top-Down Liquidity Model (E1 add-on)
- Order of analysis: 1D → 4H → 1H → 15m. Each lower TF receives context from above.
- Liquidity pools from 1H/4H/1D swing highs/lows, equal highs/lows, PDH/PDL/PWH/PWL, session highs/lows (Asia, London, New York). 15m highs/lows are NOT pools — marked "internal" and used only as entry triggers.
- Weights: 1D=4, 4H=3, 1H=2, internal 15m=0.5 (in `liquidityConfig.ts`). Bonuses for equal highs/lows cluster and number of touches. Swept pools get weight 0.
- Pool status: untouched / swept / taken (decided on closed candles only).
- Top-down setup flow: 1D bias/dealing range → 4H POIs → 1H pool sweep → 15m CHoCH → entry at OB/FVG → TP at nearest opposing HTF pool → stop beyond sweep extreme → min 1:1.5 R:R.
- Setup flow output per setup: direction, entry, stop, target, RR, confidence, HTF alignment, swept pool, entry POI.
- Cap of 8 markers per view, ranked by weight and nearness to price.

### Economic Calendar
- `GET /api/calendar?from=&to=&impact=&currency=` — served from memory (zero Supabase calls), capped at ~200 events, gzip on, cache-age field
- **Source: biquote.io economic calendar** — 54 countries, normalized schema, CORS open, no API key
- Returns ALL events (past, present, future) — no 24h filter
- UI: Calendar tab on News page (default tab), grouped by day in local timezone, compact cards (time, currency, title, impact colored dot, Previous/Forecast/Actual), filter chips (impact: All/High/Medium/Low; currency: All/USD/EUR), 5-min auto-refresh while visible
- High-impact USD event banner on chart header: "High-impact USD event in N min" when within 30 minutes

### NEWS Layer on ICT/SMC Engine
- Pure `newsState(nowOrCandleTime, events)` function returning: `none`, `upcoming` (minutes until), `active` (first 15 min after release), `settling` (first 15m candle after release not closed), `cleared`, `unknown`
- Only HIGH-impact USD events count by default (configurable impacts/currencies/windows)
- Engine behavior:
  - `upcoming` (within 30 min), `active`, `settling`: no new entry setups, `newsBlocked: true` with event name/time
  - `cleared`: allow setup only if liquidity sweep + CHoCH after release candle, tagged "post-news", stop recalculated beyond news wick, RR recomputed, drop if RR < 1.5
  - Reduce confidence ~30% for setups within 60 min of high-impact event
- If calendar unavailable/empty: `newsState = "unknown"` — no blocking, shows "News data unavailable"
- API: adds `news` object to analysis response (state, event title, event time UTC, minutes, blocked)
- UI: small banner on chart/analysis results ("High-impact USD event in 20 min. New setups paused."), trade idea shows "Paused for news" when blocked
- Backtester: flag to run with/without news layer using historical FRED dates (CPI, Employment, GDP) + FOMC dates

### Payments
- **Razorpay integration planned** (test keys first) — Pro/Max monthly subscriptions with webhooks
- No crypto payments (removed previous USDT BEP20/TRC20/ERC20 invoices)

### Admin (Phase 1)
- Admin dashboard: Overview tab (users by plan, signups 24h/7d, active trials, trials ending 7d, analyses used this month, pending payment reviews, last /tick time, last payments-cron run), Users tab (search by email, filter by plan/banned/trial, paginated 20, detail view with plan/trial end/plan expiry/quota used/ban state/created/last seen/last 10 payments/admin notes 500 chars, actions: change plan, extend N days, reset quota, ban/unban, revoke sessions, add note — all with reason + audit), Audit tab (filter by admin/action/date, paginated, CSV export)
- Granular permissions: users.read, users.plan, users.ban, users.quota, payments.review, config.write, health.read, audit.read, admins.manage (super only). `requirePermission(x)` middleware on every route, default deny.
- **Blanket super-admin middleware** on all `/api/admin` routes (applied in `app.ts`)
- Every write needs a reason (min 5 chars) and writes audit_log (who, action, target, before/after, reason, time, ip).
- Dangerous actions need confirm step in UI. Plan grants capped at 365 days unless super admin. Rate-limited admin writes.
- No impersonation. Super admin = verified email equals `SUPER_ADMIN_EMAIL`. Nobody can edit, ban, demote, or delete super admin.
- New migration `009_admin_phase1.sql` (never edit earlier ones). Admin tables not readable/writable with anon key.
- Mobile layout: horizontally scrollable tab bar, members as card list on small screens, Sign out in header

### Super Admin / Admin
- `POST /api/admin/admins` — create new admins (email, role, permissions, reason)
- `GET /api/admin/users`, `GET /api/admin/users/:id` — user list + detail
- `PUT /api/admin/users/:id/plan`, `PUT /api/admin/users/:id/ban` — plan change / ban-unban with reason
- `GET /api/admin/audit-log` — audit log with CSV export
- `GET /api/admin/data-health` — per-symbol tick health (last candle, last tick, rows fetched/upserted, age, status, errors)

### Signal Outcome Log
- Signal outcome checking: open signals checked against current price on each `/tick`
- Outcomes: hit TP / hit SL / expired / still open
- API: `GET /api/signal-outcomes`, `GET /api/signal-outcomes/stats`, `POST /api/signal-outcomes/:id/check`
- Migration `008_signal_outcomes.sql`

### Backtester (C1)
- `POST /api/backtest` — auth required, body: `{ symbol, timeframe, lookbackDays?, initialCapital?, riskPerTradePct?, useNewsLayer? }`
- Returns: totalTrades, winRate, avgRR, profitFactor, maxDrawdownPct, trades array
- News layer flag for comparing performance with/without news filtering

### Engine Output Cache (C2)
- TTL in-memory cache (default 5 min) for ICT/SMC engine outputs, keyed by `symbol:timeframe:lastTs:lastClose:count`
- `clearEngineCache()`, `invalidateEngineCache(symbol, timeframe)`, `engineCacheSize()`

### News
- Economic calendar from biquote.io (replaced ForexFactory)
- RSS feed fetcher (Investing.com, CoinDesk) — no API keys
- Gemini tags each item (markets, lean, importance)
- `/api/news` auto-polls when `news_items` table is empty
- Card-based grid UI with importance badges, upcoming-event tags
- News page: Calendar tab is default, headlines as second tab

### Market Overview (7-market)
- **Custom Lightweight Charts** — replaced TradingView iframe
- **Real-time streaming** via biquote SignalR → Server WebSocket → Clients (multiplexed)
- **Timeframes:** 1m, 15m, 1h, 4h, 1d
- **Overlays:** Trade setups (entry/stop/targets), S/R levels, OB/FVG zones, liquidity pools, markers
- Analysis page: 7-market chips with URL persistence (`?market=XAUUSD`)
- Trade Idea card: direction, entry, stop, targets, RR, confidence, bias, updated time (local)
- Explanation card: template-generated from engine fields only (max 6 sentences, no free-form AI)
- Deep Analysis page: `/analysis/deep` with full-screen chart + collapsible sections (Market Structure, Liquidity, Order Flow, Risk Management)
- Footer disclaimer: "Not financial advice. Chart powered by market data providers. Trade ideas use separate market data and can differ slightly from the chart prices. This is a scenario outlook, not a prediction or financial advice. Markets can move either way."
- **Server:** `GET /api/market-overview?market=XAUUSD` — NOT quota-gated, auth required, ETag/304, gzip
- **`POST /api/market-overview/analyze-chart`** — auth required, quota-gated, returns `{ overview, quota, liveSessionQuota }`
- Recompute only on 15m candle close via existing cron tick (`/api/cron/tick`)
- All markets use biquote.io (free, no API key, 15,000 req/min per IP, CORS open)
- Rate limiting protection: single SignalR connection per symbol/timeframe on server (max 35 connections for 7 markets × 5 timeframes), clients multiplexed via WebSocket
- No Supabase egress for candles — all data streamed directly from biquote.io
- **Market overview now fetches all 7 markets directly from biquote.io** (replaces Twelve Data + Binance/Coinbase fetchers)

### AI Chat
- **Groq (default provider)** — Qwen models (text: `qwen-2.5-32b`, vision: `qwen-2.5-vl`), provider-agnostic `llm.ts` with Groq primary + NVIDIA fallback
- **Tier-based daily message caps:** Free 10/day, Pro 20/day, Max 40/day
- Short safe error codes: `model_not_found`, `rate_limited`, `daily_cap`, `upstream_error`
- Cloud chat path: uses `${apiUrl}/api/chat` with Bearer token from Supabase session
- Server-side system prompt: ignores client `system` role, builds prompt server-side, sends real `messages` array to LLM
- Strips `</think>` tags from replies; raises max tokens for reasoning models
- Knowledge base loaded from root `knowledge/arcametra.md` with inline fallback; invalid `\Z` regex fixed
- CORS error handler returns JSON 403, logs rejected origin only
- **WebLLM removed** — all chat now server-backed
- Dedicated page at `/ai-chat`
- Error boundary around app; window error/unhandledrejection handlers

### Legal Pages
- **Privacy Policy** (`/privacy`) — updated to current model (biquote.io, 7 markets, no WebLLM)
- **Terms of Service** (`/terms`) — updated tier structure, Razorpay instead of crypto
- **Refund Policy** (`/refund-policy`) — no refunds on any payments; all Pro/Max payments final

### Telegram (by plan)
- **Free:** separate Telegram bot link for agent requests + channel access
- **Pro:** Telegram support bot (`t.me/detritech_connectsbot`) + channel access
- **Max:** Premium Telegram channel (`t.me/ARCAMETRA`) + channel access
- **Telegram linking:** single-use code via `/api/me/telegram/link-code`, redeem via `/api/telegram/link` (bot secret), entitlement via `/api/telegram/entitlement` (bot secret)
- Bot routers mounted before auth middleware; user routers mounted after auth middleware
- Rate limits: link-code 3/hr per user; bot endpoints 60/min per IP
- Contact form → Telegram bot (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CONTACT_CHAT_ID`)

### Pages (React Router)
`/login`, `/analysis`, `/analysis/deep`, `/news`, `/profile`, `/plans`, `/ai-chat`, `/about`, `/contact`, `/admin` (super admin only), `/` (home), `/privacy`, `/terms`, `/refund-policy`

### SEO / AI SEO
- Canonical domain: `https://arcametra.vercel.app`
- `sitemap.xml` — 8 public pages (`/`, `/about`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/learn/ict-smc-basics`, `/learn/how-arcametra-analyses`)
- `robots.txt` — AI bot allow rules, Disallow for private routes
- `llms.txt` — AI-friendly description + page links + Refund Policy
- JSON-LD: Organization, WebSite, SoftwareApplication, FAQPage, Article (learn pages)
- Per-page metadata via `Head` component (title, description, canonical, OG, Twitter; noindex for private routes)
- Learn pages: `/learn/ict-smc-basics`, `/learn/how-arcametra-analyses`
- Home page FAQ section (5 Q&As matching FAQ JSON-LD)

---

## 3. API Inventory

**Public:**
- `GET /health`
- `POST /api/contact` (Telegram forward)
- `GET /api/cron/tick`, `GET /api/cron/payments`, `GET /api/cron/news`, `GET /api/cron/downgrade` (x-cron-secret)
- `GET /api/calendar` (economic calendar, no auth required)
- `GET /api/telegram/entitlement?telegramUserId=` (bot secret header)

**Auth required:**
- `GET /api/me`
- `POST /api/analyze` (quota-gated ICT/SMC analysis)
- `GET /api/candles` (raw OHLCV only)
- `GET /api/live-price` (crypto live price)
- `POST /api/backtest` (quota-gated)
- `GET /api/invoices`, `GET /api/invoices/:id`
- `GET /api/news`
- `GET /api/telegram/channel-link`
- `GET /api/signal-outcomes`, `GET /api/signal-outcomes/stats`, `POST /api/signal-outcomes/:id/check`
- `POST /api/chat` (tier-based daily caps: Free 10, Pro 20, Max 40)
- `GET /api/market-overview` (7-market overview, NOT quota-gated)
- `POST /api/market-overview/analyze-chart` (quota-gated analyze-chart)
- `POST /api/me/telegram/link-code` (create single-use link code)
- `DELETE /api/me/telegram` (unlink Telegram)
- `GET /api/realtime` (WebSocket for real-time candle streaming)

**Bot secret protected (x-bot-secret):**
- `POST /api/telegram/link` (redeem code, link Telegram user ID)
- `GET /api/telegram/entitlement` (plan + entitlement for Telegram user ID)

**Admin (permission-gated, super-admin required on all routes):**
- `GET /api/admin/admins`, `POST /api/admin/admins` (admins.manage)
- `GET /api/admin/users`, `GET /api/admin/users/:id` (users.read)
- `PUT /api/admin/users/:id/plan` (users.plan)
- `PUT /api/admin/users/:id/ban` (users.ban)
- `PUT /api/admin/users/:id/quota` (users.quota)
- `GET /api/admin/audit-log` (audit.read)
- `GET /api/admin/overview` (health.read)
- `GET /api/admin/data-health` (health.read)

---

## 4. Env Vars Required (Render / Vercel)

**Server (Render):**
| Var | Required | Description |
|-----|----------|-------------|
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Service role key (server only) |
| `SUPABASE_ANON_KEY` | Yes | Anon key |
| `JWT_SECRET` | Yes | JWT secret |
| `CRON_SECRET` | Yes | Cron job secret |
| `GROQ_API_KEY` | Yes* | Groq API key (primary LLM provider) |
| `GROQ_TEXT_MODEL` | No | Default: `qwen-2.5-32b` |
| `GROQ_BASE_URL` | No | Default: `https://api.groq.com/openai/v1` |
| `LLM_PROVIDER` | No | `groq` or `nvidia` (auto-detected) |
| `NVIDIA_API_KEY` | No | NVIDIA NIM fallback |
| `NVIDIA_TEXT_MODEL` | No | NVIDIA text model |
| `LLM_DAILY_CAP` | No | Default: 300 |
| `FRED_API_KEY` | No | Economic calendar actuals (optional) |
| `TELEGRAM_BOT_TOKEN` | No | Contact form |
| `TELEGRAM_CONTACT_CHAT_ID` | No | Contact form |
| `TELEGRAM_BOT_SECRET` | Yes | Bot secret for Telegram link/entitlement endpoints |
| `SUPER_ADMIN_EMAIL` | No | Super admin email |
| `NEWS_API_KEY` | No | News API |
| `ALLOWED_ORIGIN` | No | CORS origins |

*If `GROQ_API_KEY` is not set, falls back to NVIDIA NIM.

**Removed env vars (no longer used):**
- `ETHERSCAN_API_KEY`, `TRONGRID_API_KEY` (crypto payments removed)
- `WALLET_BEP20`, `WALLET_TRC20`, `WALLET_ERC20` (crypto payments removed)
- `PRICE_PRO_USD`, `PRICE_MAX_USD` (Razorpay pricing TBD)

**Web (Vercel):**
| Var | Required | Description |
|-----|----------|-------------|
| `VITE_TELEGRAM_CHANNEL_URL` | No | Telegram channel link (must start with https://t.me/) |
| `VITE_TELEGRAM_FREE_BOT_URL` | No | Free bot link (must start with https://t.me/) |
| `VITE_TELEGRAM_PRO_BOT_URL` | No | Pro bot link (must start with https://t.me/) |

---

## 5. Key Source Files (post-latest-refactor)

**Server:**
- `server/src/config/env.ts` — env parsing
- `server/src/routes/analyze.ts` — multi-TF engine, markers, ETag/304, gzip; candles from biquote.io
- `server/src/routes/calendar.ts` — biquote.io economic calendar endpoint
- `server/src/routes/chat.ts` — AI chat (Groq/NVIDIA, tier-based caps)
- `server/src/routes/admin.ts` — admin routes with granular permissions
- `server/src/routes/cron.ts` — tick/payments/news/downgrade; calls calendar refresh + market overview compute
- `server/src/routes/signalOutcomes.ts` — signal outcome API
- `server/src/routes/backtest.ts` — backtester endpoint (with `useNewsLayer` flag)
- `server/src/routes/marketOverview.ts` — 7-market overview endpoint (not quota-gated) + POST analyze-chart
- `server/src/routes/telegram.ts` — Telegram bot link + entitlement endpoints
- `server/src/routes/candles.ts` — candle endpoints (1m, 15m, 1h, 4h, 1d)
- `server/src/services/marketOverview.ts` — trade idea computation per market, caching
- `server/src/services/biquote.ts` — biquote.io REST client (candles, live ticks, calendar)
- `server/src/services/biquoteSignalR.ts` — SignalR connection manager (single conn per symbol/timeframe)
- `server/src/services/realtimeBroadcaster.ts` — WebSocket server for real-time streaming
- `server/src/services/marketData.ts` — candle fetch, aggregation, cache
- `server/src/services/calendar.ts` — biquote calendar + FRED actuals
- `server/src/services/signalOutcome.ts` — signal outcome checking
- `server/src/lib/llm.ts` — provider-agnostic LLM client (Groq + NVIDIA)
- `server/src/engine/core.ts` — pure deterministic engine core (no Node deps)
- `server/src/engine/liveEngine.ts` — live engine wrapper
- `server/src/engine/markers.ts` — typed marker extraction (13 kinds)
- `server/src/engine/multiTf.ts` — multi-TF aggregation, HTF bias
- `server/src/engine/liquidity.ts` — top-down liquidity model (1D→4H→1H→15m)
- `server/src/engine/liquidityConfig.ts` — weights, tolerances, session definitions
- `server/src/engine/models/ict2022.ts` — sweep → MSS → FVG/OB retrace state machine
- `server/src/engine/models/silverBullet.ts` — NY session model
- `server/src/engine/models/unicorn.ts` — breaker + FVG model
- `server/src/engine/models/turtleSoup.ts` — fakeout model
- `server/src/engine/models/utils.ts` — shared helpers
- `server/src/engine/news.ts` — pure `newsState()` function
- `server/lib/adminPermissions.ts` — permission list, role→permission map
- `server/lib/adminPermission.ts` — `requirePermission(x)` middleware
- `server/lib/liveSessionQuota.ts` — hourly caps aligned with plan quotas

**Web:**
- `web/src/config/telegram.ts` — Telegram URLs from env, `getBotUrlForPlan(plan)`
- `web/src/components/MarketChart.tsx` — Lightweight Charts v5 with real-time WebSocket updates, overlays, normalizeSymbol helper, autoScale reset on switch
- `web/src/components/MarketChips.tsx` — horizontal scrollable market selector
- `web/src/components/TradeIdeaCard.tsx` — trade idea display
- `web/src/components/ExplanationCard.tsx` — template-generated explanation
- `web/src/components/AuthCard.tsx` — auth: sign in, sign up, forgot password, verify-reset-code, reset-password (new password screen)
- `web/src/components/ErrorBoundary.tsx` — React error boundary + global error handlers
- `web/src/components/AdminDashboard.tsx` — Overview/Users/Audit tabs
- `web/src/components/CalendarPanel.tsx` — economic calendar UI
- `web/src/components/AIChat.tsx` — Groq/NVIDIA AI chat with tier caps
- `web/src/components/ui/collapsible.tsx` — collapsible sections for Deep Analysis
- `web/src/components/BottomNav.tsx` — mobile bottom navigation (lg:hidden)
- `web/src/pages/NewsPage.tsx` — news + calendar tab (Calendar default)
- `web/src/pages/AnalysisPage.tsx` — 7-market overview with custom chart, trade idea, explanation, analyze-chart button
- `web/src/pages/DeepAnalysisPage.tsx` — full-screen chart + deep dive sections
- `web/src/pages/AIChatPage.tsx` — AI chat page
- `web/src/pages/ProfilePage.tsx` — profile, Telegram card with link/unlink
- `web/src/workers/engineWorker.ts` — Web Worker for live engine
- `web/src/lib/api.ts` — all API client functions with transforms
- `web/src/lib/useWebLLMChat.ts` — cloud chat with Bearer auth
- `web/src/components/Head.tsx` — per-page metadata (title, description, canonical, OG, Twitter, JSON-LD, noindex)
- `web/src/config/markets.ts` / `web/src/config/marketOverview.ts` — 7-market config & biquote symbols
- `web/src/types/engine.ts` — engine types for web

**Docs:**
- `docs/API.md` — full API reference
- `docs/EGRESS.md` — Supabase egress optimization
- `docs/ENGINE_DEFS.md` — deterministic engine definitions
- `knowledge/arcametra.md` — organization info, user manual, ICT/SMC concepts

---

## 6. Current State (HEAD = `166c1f0`)

- **Server:** typecheck ✅, build ✅, **265/265 tests pass**
- **Web:** typecheck ✅, build ✅, **67/68 tests pass** (1 pre-existing `livePrice.test.ts` isolation issue)
- **Deploy:** on `main`; Render + Vercel auto-deploy from `main`
- **Working tree:** clean

---

## 7. Migrations (in order, never edit earlier ones)

| File | Purpose |
|------|---------|
| `001_init.sql` | Core schema, triggers, RLS |
| `002_profile_trigger.sql` | Profile trigger, backfill, strict RLS |
| `003_remove_trial_add_admin.sql` | Remove trials, add admin columns |
| `004_admin_features.sql` | Ban columns, admins/audit_log RLS |
| `005_recovery_admin_columns.sql` | Recovery + admin columns |
| `006_telegram_channel_access.sql` | Telegram channel access — **REVERSED** (columns dropped from `profiles`, code references removed) |
| `007_delete_crypto_candles.sql` | Delete crypto candles from Supabase |
| `008_signal_outcomes.sql` | Signal outcomes table |
| `009_admin_phase1.sql` | admins + audit_log tables with RLS |
| `010_downgrade_analysis_usage_period.sql` | Downgrade analysis_usage to period column |
| `011_cleanup_deprecated.sql` | Remove trial_ends_at/admin_notes columns; drop invoices/payments (crypto); add `1m` timeframe constraints; add Razorpay tables |
| `012_fix_admin_security.sql` | Protect is_super_admin, admin_notes, is_banned, banned_reason in profile trigger |
| `013_telegram_linking.sql` | telegram_link_codes table (user_id, code_hash, expires_at, unique user_id), RLS service_role only, cleanup function |

---

## 8. Removed / Deprecated Features

| Feature | Status | Replacement |
|---------|--------|-------------|
| WebLLM (on-device AI) | ✅ Removed | Server-backed Groq/NVIDIA AI chat |
| Screenshot analysis (upload → Analyze → result) | ✅ Removed | N/A |
| tesseract.js | ✅ Removed | N/A |
| TradingView iframe widget | ✅ Replaced | Custom Lightweight Charts |
| Binance/Coinbase/Twelve Data | ✅ Replaced | biquote.io (all 7 markets) |
| Crypto USDT invoices | ✅ Removed | Razorpay subscriptions (planned) |
| ForexFactory calendar | ✅ Replaced | biquote.io calendar |
| MT5 candle bot | ✅ Not needed | biquote.io provides all data |

---

## 9. Pending / Next Steps

- **Fix live candles for all 7 symbols and all timeframes (biquote)** — currently chart updates only on reload; BTC 15m has a gap
  1. Trace biquote SignalR → server → /api/realtime → MarketChart. Log where ticks stop. Check biquote docs, don't guess.
  2. Web must open wss:// directly to Render (Vercel rewrites may not carry WebSockets).
  3. Auto-reconnect and resubscribe on both hops.
  4. On load/reconnect/tab focus, refetch candles (force=1) and backfill gaps.
  5. Update the forming candle on every tick.
  6. Show "Live" only if a tick arrived recently.
  Test every symbol, then commit.
- Razorpay subscription integration (test keys → production)
- Public landing/pricing page explaining Free/Pro/Max tiers
- Consistent "Not financial advice" disclaimers
- Finalize `SETUP.md` with every key and dashboard setting
- Owner verification of live flows (sign up, pay, analyze, admin actions)
- Legal review before charging real users (refund policy, payment flow, disclaimers)
- Error tracking / monitoring (Sentry)
- Security headers hardening (CSP, HSTS)
- Performance optimization (code-splitting, bundle analysis)
- Brand assets: `icon-512.png`, `og-image.png`

---

## 10. Known Issues / Debugging

### Live Candles Not Updating (Current Focus)
**Symptom:** Chart updates only on reload; BTC 15m has a gap; "Live" indicator may show but no real-time updates.

**Root Cause Investigation:**
The flow is: biquote SignalR (`biquote.io/hubs/tick`) → Server (`biquoteSignalR.ts`) → EventEmitter → `realtimeBroadcaster.ts` (WebSocket at `/api/realtime`) → Client `MarketChart.tsx` WebSocket connection → `applyTick()` → Lightweight Charts `update()`.

**Potential failure points to trace:**
1. **SignalR connection** (`biquoteSignalR.ts`): Uses `@microsoft/signalr` HubConnection to `https://biquote.io/hubs/tick`, subscribes to all symbols via `Subscribe(BIQUOTE_SYMBOL_MAP values)`. Emits `'tick'` events via `EventEmitter`.
2. **WebSocket broadcast** (`realtimeBroadcaster.ts`): Listens to `'tick'` events, broadcasts to clients subscribed to that symbol prefix. WebSocket at `/api/realtime` on same HTTP server as Express.
3. **Client WebSocket** (`MarketChart.tsx`): Connects to `webEnv.apiUrl.replace(/^http/, 'ws')/api/realtime?token=...`. Subscribes to `symbol:timeframe`. On `'tick'` message, calls `applyTick()` and `candleSeries.update()`.

**Key checks:**
- SignalR `ReceiveTick` event payload structure matches `parseTick()` expectations
- WebSocket `/api/realtime` is accessible from Vercel (Render hostname, not Vercel rewrites)
- Auto-reconnect logic on both SignalR (server) and WebSocket (client)
- `applyTick()` correctly updates forming candle
- Tab focus visibility handler triggers `force=1` refetch

**biquote.io docs reference:** https://biquote.io/docs/

---