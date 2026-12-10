# Arcametra — Project Progress Summary

Paste this into any new Claude conversation to get up to speed instantly.

---

## 1. Project Identity

**Arcametra** — an ICT/SMC (Inner Circle Trader / Smart Money Concepts) trading signal web app.
Users view live charts for free (20 crypto pairs, default BTCUSDT), pay monthly for analysis quota (Free 5/mo, Pro 15/mo, Max unlimited), get PNG chart exports, AI explanations, news, economic calendar, and an admin panel.

**Deploy:** Render (server) + Vercel (web) + Supabase (auth + DB).

**Stack:**
- **Server:** Node.js + TypeScript + Express, Supabase client (`server/`)
- **Web:** Vite + React + TypeScript, React Router, shadcn/ui + Tailwind CSS, lucide-react, WebLLM (`web/`)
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
- Forgot password → reset link → new password
- Session persistence: cached Supabase session auto-redirects logged-in users from `/login` to `/analysis`
- User profiles with `plan`, `is_super_admin`, `is_banned`, `banned_at`, `banned_reason`
- Banned users rejected from all `/api` routes

### Charts & Analysis
- Raw OHLCV candle fetch (Binance/Coinbase crypto) with weekend skipping + aggregation (15m → 1h/4h/1d)
- Candle cache: server 30s TTL, client 30s TTL, Refresh button forces fresh fetch (`?force=1`)
- ICT/SMC engine: fractal swings, BOS/CHoCH structure, FVG, Order Blocks, equal highs/lows, liquidity (PDH/PDL/PWH/PWL), entry model with RR ≥ 2
- **`GET /api/candles` returns raw candles only** — no engine output (prevents free analysis bypass)
- **`POST /api/analyze`** — quota-gated ICT/SMC analysis, saves record, returns explanation
- Canvas chart (TradingView dark theme), PNG export with watermark + disclaimer
- Bar window presets (80/150/300/All)
- Screenshot upload → vision → ICT/SMC analysis → markers overlaid directly on the user's screenshot image (zones as boxes, key levels as lines)
- Fullscreen chart mode (fixed to fill screen)
- Multi-timeframe engine: 15m→1h/4h/1d aggregation, HTF trend bias, typed markers (13 kinds: swing, bos, choch, fvg, ob, breaker, eqh, eql, liquidity_pool, sweep, session_level, pd_array, equilibrium), ETag/304, gzip
- Live engine for CRYPTO (BTCUSDT, ETHUSDT): Web Worker-based, confirmed marks on closed candles + provisional marks on forming candles, 4 state-machine models (ict2022, silverBullet, unicorn, turtleSoup)
- Vision model for screenshot analysis: provider-agnostic (Groq or NVIDIA), separate `GROQ_VISION_MODEL` env var
- Screenshot symbol detection: reads symbol from vision model output; defaults to `unknown` (not hardcoded BTCUSDT); accepts any non-empty symbol string

### Top-Down Liquidity Model (E1 add-on)
- Order of analysis: 1D → 4H → 1H → 15m. Each lower TF receives context from above.
- Liquidity pools from 1H/4H/1D swing highs/lows, equal highs/lows, PDH/PDL/PWH/PWL, session highs/lows (Asia, London, New York). 15m highs/lows are NOT pools — marked "internal" and used only as entry triggers.
- Weights: 1D=4, 4H=3, 1H=2, internal 15m=0.5 (in `liquidityConfig.ts`). Bonuses for equal highs/lows cluster and number of touches. Swept pools get weight 0.
- Pool status: untouched / swept / taken (decided on closed candles only).
- Top-down setup flow: 1D bias/dealing range → 4H POIs → 1H pool sweep → 15m CHoCH → entry at OB/FVG → TP at nearest opposing HTF pool → stop beyond sweep extreme → min 1:2 R:R.
- Setup flow output per setup: direction, entry, stop, target, RR, confidence, HTF alignment, swept pool, entry POI.
- Cap of 8 markers per view, ranked by weight and nearness to price.

### Economic Calendar
- `GET /api/calendar?from=&to=&impact=&currency=` — served from memory (zero Supabase calls), capped at ~200 events, gzip on, cache-age field
- Source: ForexFactory weekly JSON feed (`nfs.faireconomy.media/ff_calendar_thisweek.json`), refreshed via `/api/cron/tick` only if cache older than 2 hours
- On first request (snapshot empty/stale), `/api/calendar` triggers `refreshCalendar()` immediately so events return on first load after deploy
- FRED optional actuals for US releases (NFP, Unemployment Rate, CPI y/y/m/m, Core CPI, GDP, Retail Sales) with safety self-check against feed `previous`
- Returns ALL events (past, present, future) — no 24h filter
- UI: Calendar tab on News page (default tab), grouped by day in local timezone, compact cards (time, currency, title, impact colored dot, Previous/Forecast/Actual), filter chips (impact: All/High/Medium/Low; currency: All/USD/EUR), 5-min auto-refresh while visible
- High-impact USD event banner on chart header: "High-impact USD event in N min" when within 30 minutes

### Payments
- Non-custodial USDT crypto invoices (Pro $10, Max $50) on BEP20/TRC20/ERC20
- Payment watcher cron (`/api/cron/payments`) confirms on-chain transfers, activates plans for 30 days
- 30-minute invoice expiry, wrong/late transfers → `review` status

### Admin (Phase 1)
- Admin dashboard: Overview tab (users by plan, signups 24h/7d, active trials, trials ending 7d, analyses used this month, pending payment reviews, last /tick time, last payments-cron run), Users tab (search by email, filter by plan/banned/trial, paginated 20, detail view with plan/trial end/plan expiry/quota used/ban state/created/last seen/last 10 payments/admin notes 500 chars, actions: change plan, extend N days, reset quota, ban/unban, revoke sessions, add note — all with reason + audit), Audit tab (filter by admin/action/date, paginated, CSV export)
- Granular permissions: users.read, users.plan, users.ban, users.quota, payments.review, config.write, health.read, audit.read, admins.manage (super only). `requirePermission(x)` middleware on every route, default deny.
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
- `POST /api/backtest` — auth required, body: `{ symbol, timeframe, lookbackDays?, initialCapital?, riskPerTradePct? }`
- Returns: totalTrades, winRate, avgRR, profitFactor, maxDrawdownPct, trades array

### Engine Output Cache (C2)
- TTL in-memory cache (default 5 min) for ICT/SMC engine outputs, keyed by `symbol:timeframe:lastTs:lastClose:count`
- `clearEngineCache()`, `invalidateEngineCache(symbol, timeframe)`, `engineCacheSize()`

### News
- Economic calendar generator (NFP, CPI, FOMC, Fed speakers, EIA inventories) — replaced by real ForexFactory calendar (see Economic Calendar)
- RSS feed fetcher (Investing.com, CoinDesk) — no API keys
- Gemini tags each item (markets, lean, importance)
- `/api/news` auto-polls when `news_items` table is empty
- Card-based grid UI with importance badges, upcoming-event tags
- News page: Calendar tab is default, headlines as second tab

### Market Overview (7-market)
- New `/analysis` page restructured as 7-market overview: XAUUSD, USOIL, BTCUSD, ETHUSD, EURUSD, USDJPY, GBPUSD
- Horizontal scrollable market chips with URL persistence (`?market=XAUUSD`)
- TradingView widget embed per market (dark theme, 420px) — one widget at a time, torn down on switch
- Trade Idea card: direction, entry, stop, targets, RR, confidence, bias, updated time (local)
- Explanation card: template-generated from engine fields only (max 6 sentences, no free-form AI)
- "Deep Analysis" button (placeholder)
- Footer disclaimer: "Not financial advice. Chart by TradingView. Trade ideas use separate market data and can differ slightly from the chart prices. This is a scenario outlook, not a prediction or financial advice. Markets can move either way."
- **Server:** `GET /api/market-overview?market=XAUUSD` — NOT quota-gated, auth required, ETag/304, gzip
- Recompute only on 15m candle close via existing cron tick (`/api/cron/tick`)
- Crypto (BTC/ETH): Binance/Coinbase candles; Non-crypto (Gold, Crude, FX): Twelve Data with strict budget (8 req/min, 800/day, max 700 daily, skip closed markets, max 4/min, spread 15s)
- Twelve Data: returns `dataStatus: 'unavailable'` for unsupported markets (e.g., Crude Oil on free plan) — shows "Trade idea not available" but chart still works
- `dataStatus: 'stale'` if candle > 45 min old — never shows old trade idea as current
- Candle storage in Supabase for 5 non-crypto symbols (15m only, prune >30 days); crypto stays unstored
- Reuses existing engine, multi-TF aggregation, top-down liquidity model

### AI Chat
- **Groq (default provider)** — Qwen models (text: `qwen-2.5-32b`, vision: `qwen-2.5-vl`), provider-agnostic `llm.ts` with Groq primary + NVIDIA fallback
- Flat **10 messages/day cap for all users** (super admin bypass)
- Short safe error codes: `model_not_found`, `rate_limited`, `daily_cap`, `upstream_error`
- Cloud chat path: uses `${apiUrl}/api/chat` with Bearer token from Supabase session (not relative URL, not missing auth header)
- Server-side system prompt: ignores client `system` role, builds prompt server-side, sends real `messages` array to LLM
- Strips `<think>...</think>` tags from replies; raises max tokens for reasoning models
- Knowledge base loaded from root `knowledge/arcametra.md` with inline fallback; invalid `\Z` regex fixed
- CORS error handler returns JSON 403, logs rejected origin only
- WebLLM (`Llama-3.2-1B-Instruct-q4f16_1-MLC`, ~500 MB one-time browser install) — local, unlimited free chats
- Trading-scoped system prompt, context-aware (symbol/timeframe/trend), no financial advice
- Dedicated page at `/ai-chat`
- Error boundary around app + screenshot analysis result; window error/unhandledrejection handlers

### Telegram
- Contact form → Telegram bot (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CONTACT_CHAT_ID`)
- **Pro and Max** plan subscribers get permanent channel link `https://t.me/ARCAMETRA` with Copy/Join buttons (Profile page + Upgrade checkout)
- Migration 006 (telegram channel access columns) reversed — columns dropped from `profiles`, code references removed

### Pages (React Router)
`/login`, `/analysis`, `/screenshot-analysis`, `/news`, `/profile`, `/plans`, `/ai-chat`, `/about`, `/contact`, `/admin` (super admin only), `/` (home), `/privacy`, `/terms`

---

## 3. API Inventory

**Public:**
- `GET /health`
- `POST /api/contact` (Telegram forward)
- `GET /api/cron/tick`, `GET /api/cron/payments`, `GET /api/cron/news`, `GET /api/cron/downgrade` (x-cron-secret)
- `GET /api/calendar` (economic calendar, no auth required)

**Auth required:**
- `GET /api/me`
- `POST /api/analyze` (quota-gated ICT/SMC analysis)
- `GET /api/candles` (raw OHLCV only)
- `POST /api/analyze-screenshot` (quota-gated, shares same monthly counter as `/api/analyze`)
- `GET /api/live-price` (crypto live price)
- `POST /api/backtest` (quota-gated)
- `GET /api/invoices`, `GET /api/invoices/:id`
- `GET /api/news`
- `GET /api/telegram/channel-link`
- `GET /api/signal-outcomes`, `GET /api/signal-outcomes/stats`, `POST /api/signal-outcomes/:id/check`
- `POST /api/chat` (10 msgs/day)
- `GET /api/market-overview` (7-market overview, NOT quota-gated)

**Admin (permission-gated):**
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
| `GROQ_VISION_MODEL` | No | Default: `qwen-2.5-vl` (screenshot vision) |
| `GROQ_BASE_URL` | No | Default: `https://api.groq.com/openai/v1` |
| `LLM_PROVIDER` | No | `groq` or `nvidia` (auto-detected) |
| `NVIDIA_API_KEY` | No | NVIDIA NIM fallback |
| `NVIDIA_TEXT_MODEL` | No | NVIDIA text model |
| `NVIDIA_VISION_MODEL` | No | NVIDIA vision model |
| `LLM_DAILY_CAP` | No | Default: 300 |
| `FRED_API_KEY` | No | Economic calendar actuals (optional) |
| `ETHERSCAN_API_KEY` | No | Payments (ETH) |
| `TRONGRID_API_KEY` | No | Payments (TRX) |
| `WALLET_BEP20`, `WALLET_TRC20`, `WALLET_ERC20` | No | Payment receiving wallets |
| `PRICE_PRO_USD` | No | Default: 10 |
| `PRICE_MAX_USD` | No | Default: 50 |
| `TELEGRAM_BOT_TOKEN` | No | Contact form |
| `TELEGRAM_CONTACT_CHAT_ID` | No | Contact form |
| `SUPER_ADMIN_EMAIL` | No | Super admin email |
| `NEWS_API_KEY` | No | News API |
| `ALLOWED_ORIGIN` | No | CORS origins |

*If `GROQ_API_KEY` is not set, falls back to NVIDIA NIM.

**Web (Vercel):** none required beyond build

---

## 5. Key Source Files (post-Areas A-F + hotfixes)

**Server:**
- `server/src/config/env.ts` — env parsing (Groq, FRED, vision models added)
- `server/src/routes/analyze.ts` — multi-TF engine, markers, ETag/304, gzip; candles fetched from Binance/Coinbase (not empty Supabase table)
- `server/src/routes/analyzeScreenshot.ts` — screenshot analysis (vision provider-agnostic); quota shared with `/api/analyze`
- `server/src/routes/calendar.ts` — economic calendar endpoint; triggers refresh on empty/stale snapshot
- `server/src/routes/chat.ts` — AI chat (Groq, 10 msgs/day cap, error codes, server-side system prompt)
- `server/src/routes/admin.ts` — admin routes with granular permissions
- `server/src/routes/cron.ts` — tick/payments/news/downgrade; calls `refreshCalendar()` on tick
- `server/src/routes/signalOutcomes.ts` — signal outcome API
- `server/src/routes/backtest.ts` — backtester endpoint
- `server/src/routes/marketOverview.ts` — 7-market overview endpoint (not quota-gated)
- `server/src/services/marketOverview.ts` — trade idea computation per market, caching, Twelve Data budget
- `server/src/engine/core.ts` — pure deterministic engine core (no Node deps)
- `server/src/engine/liveEngine.ts` — live engine wrapper (confirmed + provisional marks)
- `server/src/engine/markers.ts` — typed marker extraction (13 kinds)
- `server/src/engine/multiTf.ts` — multi-TF aggregation, HTF bias
- `server/src/engine/liquidity.ts` — top-down liquidity model (1D→4H→1H→15m)
- `server/src/engine/liquidityConfig.ts` — weights, tolerances, session definitions
- `server/src/engine/models/ict2022.ts` — sweep → MSS → FVG/OB retrace state machine
- `server/src/engine/models/silverBullet.ts` — NY session model
- `server/src/engine/models/unicorn.ts` — breaker + FVG model
- `server/src/engine/models/turtleSoup.ts` — fakeout model
- `server/src/engine/models/utils.ts` — shared helpers
- `server/src/services/marketData.ts` — candle fetch, tick, gap backfill
- `server/src/services/calendar.ts` — ForexFactory feed + FRED actuals; no 24h filter
- `server/src/services/screenshotAnalysis.ts` — screenshot vision analysis; symbol detected from model output, not hardcoded
- `server/src/services/signalOutcome.ts` — signal outcome checking
- `server/src/lib/llm.ts` — provider-agnostic LLM client (Groq + NVIDIA)
- `server/lib/adminPermissions.ts` — permission list, role→permission map
- `server/lib/adminPermission.ts` — `requirePermission(x)` middleware

**Web:**
- `web/src/components/AnalysisChart.tsx` — Lightweight Charts, marker boxes/zones, screenshot level ladder, debug panel, mobile fixes
- `web/src/components/ScreenshotAnalyzer.tsx` — screenshot upload, `ScreenshotMarkerOverlay` component (zones as boxes, levels as lines; no dots/triangles/setup markers)
- `web/src/components/ScreenshotAnalysisPage.tsx` — screenshot analysis page with error boundary; renders screenshot image + overlay, not a separate chart
- `web/src/components/ErrorBoundary.tsx` — React error boundary + global error handlers
- `web/src/components/AdminDashboard.tsx` — Overview/Users/Audit tabs, mobile card list, error display
- `web/src/components/CalendarPanel.tsx` — economic calendar UI
- `web/src/components/AIChat.tsx` — Groq AI chat with error codes
- `web/src/components/UpgradeCheckout.tsx` — crypto checkout (Telegram link for Pro+Max)
- `web/src/components/ProfilePage.tsx` — user profile (Telegram link for Pro+Max)
- `web/src/components/TradingViewChart.tsx` — TradingView widget embed (lifecycle, dark theme)
- `web/src/components/TradeIdeaCard.tsx` — trade idea display (direction, entry, stop, targets, RR, confidence)
- `web/src/components/ExplanationCard.tsx` — template-generated explanation
- `web/src/components/MarketChips.tsx` — horizontal scrollable market selector
- `web/src/pages/NewsPage.tsx` — news + calendar tab (Calendar default)
- `web/src/pages/ScreenshotAnalysisPage.tsx` — screenshot analysis page
- `web/src/pages/AnalysisPage.tsx` — 7-market overview with TradingView, trade idea, explanation
- `web/src/workers/engineWorker.ts` — Web Worker for live engine
- `web/src/lib/api.ts` — all API client functions with snake_case→camelCase transforms (includes `fetchMarketOverview`)
- `web/src/lib/useWebLLMChat.ts` — cloud chat with `${apiUrl}/api/chat` + Bearer auth
- `web/src/config/markets.ts` / `web/src/config/marketOverview.ts` — 7-market config & TradingView symbols

**Docs:**
- `docs/API.md` — full API reference
- `docs/EGRESS.md` — Supabase egress optimization
- `docs/ENGINE_DEFS.md` — deterministic engine definitions (BOS, CHoCH, MSS, CISD, liquidity pools, entry models)
- `knowledge/arcametra.md` — organization info, user manual, ICT/SMC concepts

---

## 6. Current State (HEAD = `431a5ce`)

- **Server:** typecheck ✅, build ✅, **277/277 tests pass**
- **Web:** typecheck ✅, build ✅, **119/120 tests pass** (1 pre-existing `livePrice.test.ts` isolation issue, passes in isolation)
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

---

## 8. Pending / Next Steps

- Public landing/pricing page explaining Free/Pro/Max tiers
- Consistent "Not financial advice" disclaimers
- Finalize `SETUP.md` with every key and dashboard setting
- Owner verification of live flows (sign up, pay, analyze, screenshot, admin actions)
- Legal review before charging real users (refund policy, payment flow, disclaimers)
- Error tracking / monitoring (Sentry)
- Security headers hardening (CSP, HSTS)
- Performance optimization (code-splitting, bundle analysis)
- Brand assets: `icon-512.png`, `og-image.png`
