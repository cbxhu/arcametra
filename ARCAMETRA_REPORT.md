# Arcametra — Application Report

> **Generated from:** Complete codebase review of `/workspace/arcametra`
> **Purpose:** General information reference (not progress or build notes)
> **Scope:** Server (Node.js/Express + TypeScript), Web (React/Vite + TypeScript), Supabase schema, documentation

---

## 1. Project Overview

**Arcametra** is a web platform that provides traders with:

1. **Signals** — ICT/SMC (Inner Circle Trader / Smart Money Concepts) chart analysis
2. **AI-assisted chart analysis** — Rule-based engine JSON + LLM-generated explanations
3. **Macro news tracking** — Economic calendar events and market headlines

### Markets Covered

| Symbol | Name | Charts | News Feed |
|--------|------|--------|-----------|
| `XAUUSD` | Gold | ✅ 15m, 1h, 4h, 1d | ✅ |
| `BTCUSDT` | Bitcoin | ✅ 15m, 1h, 4h, 1d | ✅ |
| `ETHUSDT` | Ethereum | ✅ 15m, 1h, 4h, 1d | ✅ |
| Crude oil | — | ❌ No charts | ✅ News only (inflation, Fed, inventories) |

### Core Design Principles

- **$0 budget** — Free tiers only (Render, Supabase, Vercel)
- **Code-first analysis** — ICT/SMC patterns detected by deterministic TypeScript code, not AI vision. A text LLM writes explanations from engine JSON only.
- **Server-side computation** — Users never call market data providers directly; the server fetches and caches.
- **Zero custody** — Non-custodial crypto payments; no private keys on the server.
- **Mobile-first** — Owner operates from a phone; all dashboards must work on mobile web browsers.

---

## 2. Repository Layout

```
arcametra/
├── README.md                      # Project overview + local dev commands
├── SPEC.md                        # Source-of-truth build specification
├── PROGRESS.md                    # Build step status + handoff notes
├── SETUP.md                       # Dashboard setup checklist (Supabase, Render, Vercel, API keys)
├── ARCAMETRA_REPORT.md            # This report (general info)
├── docs/
│   ├── API.md                     # API reference + multi-timeframe engine fields
│   ├── EGRESS.md                  # Supabase egress audit + optimization details
│   └── ENGINE_DEFS.md             # ICT/SMC engine definitions & rules
├── knowledge/
│   └── arcametra.md               # AI knowledge base (system prompt for /api/chat)
├── attachments/                   # Screenshots referenced during development
├── supabase/migrations/
│   ├── 001_init.sql               # Initial schema + RLS policies
│   ├── 002_profile_trigger.sql    # Profile trigger + backfill
│   ├── 003_remove_trial_add_admin.sql
│   ├── 004_admin_features.sql
│   ├── 005_recovery_admin_columns.sql
│   ├── 006_telegram_channel_access.sql
│   ├── 007_delete_crypto_candles.sql
│   ├── 008_signal_outcomes.sql
│   └── 009_admin_phase1.sql
├── server/                        # Node.js + TypeScript + Express (Render)
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── index.ts               # Entry point
│   │   ├── app.ts                 # Express app factory + middleware
│   │   ├── config/
│   │   │   ├── env.ts             # Environment variable parsing
│   │   │   ├── adminPermissions.ts
│   │   │   └── markets.ts         # Supported symbols/timeframes
│   │   ├── middleware/
│   │   │   ├── auth.ts            # JWT verification, requireAuth
│   │   │   ├── adminAuth.ts       # Super admin / not-banned middleware
│   │   │   └── adminPermission.ts # Granular permission middleware
│   │   ├── engine/
│   │   │   ├── core.ts            # Engine config constants
│   │   │   ├── ictSmc.ts          # Core ICT/SMC detection (swings, BOS, CHoCH, FVG, OB, liquidity)
│   │   │   ├── ictSmcEnhancements.ts   # HTF bias + confidence scoring
│   │   │   ├── liquidity.ts       # Top-down liquidity model (1D→4H→1H→15m)
│   │   │   ├── liquidityConfig.ts # Pool weights & session config
│   │   │   ├── markers.ts         # Typed marker extraction
│   │   │   ├── multiTf.ts         # Multi-timeframe aggregation
│   │   │   ├── liveEngine.ts      # Live engine (confirmed + provisional marks)
│   │   │   ├── models/            # Entry model state machines (ict2022, silverBullet, unicorn, turtleSoup)
│   │   │   ├── *.test.ts          # Engine unit tests
│   │   ├── lib/
│   │   │   ├── supabase.ts        # Supabase client + JWT verification
│   │   │   ├── cache.ts           # TTL cache implementation
│   │   │   ├── profileCache.ts    # 60s profile cache
│   │   │   ├── llm.ts             # NVIDIA NIM-only LLM client with three-key rotation
│   │   │   ├── backtester.ts      # Strategy backtester
│   │   │   ├── engineCache.ts     # Engine output cache
│   │   │   ├── livePriceCache.ts  # Live price cache
│   │   │   ├── liveSessionQuota.ts
│   │   │   ├── signalOutcome.ts   # Signal outcome tracking
│   │   │   ├── supabaseCounter.ts # Egress call counting
│   │   │   ├── twelveDataRateLimiter.ts
│   │   └── services/
│   │       ├── admin.ts           # Admin service (users, plans, bans, audit)
│   │       ├── calendar.ts        # Economic calendar service
│   │       ├── explanations.ts    # LLM explanation generation
│   │       ├── marketData.ts      # Candle fetch, tick, backfill, gold market hours
│   │       ├── news.ts            # News polling + tagging
│   │       ├── payments.ts        # Crypto payment watcher
│   │       ├── plans.ts           # Plan/quota management
│   │       ├── screenshotAnalysis.ts # Vision-based screenshot analysis
│   │       └── *.test.ts          # Service unit tests
│   │   └── routes/
│   │       ├── admin.ts           # /api/admin/* (overview, users, audit, payments, config)
│   │       ├── analyze.ts         # POST /api/analyze (ICT/SMC analysis)
│   │       ├── analyzeScreenshot.ts # POST /api/analyze-screenshot (vision)
│   │       ├── backtest.ts        # POST /api/backtest
│   │       ├── calendar.ts        # GET /api/calendar (economic calendar)
│   │       ├── candles.ts         # GET /api/candles
│   │       ├── chat.ts            # POST /api/chat (AI chat)
│   │       ├── contact.ts         # POST /api/contact
│   │       ├── cron.ts            # GET /api/cron/tick, payments, downgrade, news
│   │       ├── invoices.ts        # Crypto invoice management
│   │       ├── livePrice.ts       # GET /api/live-price (gold)
│   │       ├── me.ts              # GET /api/me (profile + quota)
│   │       ├── news.ts            # GET /api/news
│   │       ├── signalOutcomes.ts  # Signal outcome management
│   │       └── *.test.ts          # Route integration tests
├── web/                           # React + Vite + TypeScript (Vercel)
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── vercel.json
│   ├── index.html
│   ├── public/
│   ├── src/
│   │   ├── App.tsx                # App root + auth context
│   │   ├── main.tsx               # Entry + error boundary + global handlers
│   │   ├── config/env.ts          # Vite env config
│   │   ├── lib/
│   │   │   ├── api.ts             # All API client functions + types
│   │   │   ├── cache.ts           # Client-side TTL cache
│   │   │   ├── cryptoFeed.ts      # Binance/Coinbase WebSocket feed
│   │   │   ├── overlayFilter.ts   # Chart overlay generation
│   │   │   ├── screenshotValidation.ts # Screenshot result validation
│   │   │   ├── supabase.ts        # Supabase client
│   │   │   ├── useWebLLM.ts       # WebLLM hook
│   │   │   ├── useWebLLMChat.ts   # WebLLM chat hook
│   │   │   └── utils.ts
│   │   ├── components/
│   │   │   ├── AnalysisChart.tsx  # Lightweight Charts + overlays + markers
│   │   │   ├── AdminDashboard.tsx # Admin dashboard (overview, users, audit, etc.)
│   │   │   ├── AIChat.tsx         # AI chat component
│   │   │   ├── CalendarPanel.tsx  # Economic calendar panel
│   │   │   ├── ErrorBoundary.tsx  # React error boundary
│   │   │   ├── ExplanationChat.tsx
│   │   │   ├── Footer.tsx
│   │   │   ├── Head.tsx
│   │   │   ├── LocalExplanation.tsx
│   │   │   ├── Navbar.tsx
│   │   │   ├── NewsPanel.tsx
│   │   │   ├── ScreenshotAnalyzer.tsx
│   │   │   └── UpgradeCheckout.tsx
│   │   ├── components/ui/         # shadcn/ui components
│   │   ├── pages/
│   │   │   ├── AboutPage.tsx
│   │   │   ├── AIChatPage.tsx
│   │   │   ├── AdminPage.tsx
│   │   │   ├── AnalysisPage.tsx   # Chart analysis page
│   │   │   ├── ContactPage.tsx
│   │   │   ├── HomePage.tsx
│   │   │   ├── LoginPage.tsx
│   │   │   ├── NewsPage.tsx
│   │   │   ├── PlansBillingPage.tsx
│   │   │   ├── PrivacyPage.tsx
│   │   │   ├── ProfilePage.tsx
│   │   │   ├── ScreenshotAnalysisPage.tsx
│   │   │   └── TermsPage.tsx
│   │   ├── styles.css
│   │   └── workers/
│   │       └── engineWorker.ts    # Web Worker for live engine
│   └── tests/
│       └── *.test.ts              # Web unit tests
└── dist/                          # Build outputs (server + web)
```

---

## 3. Technology Stack

### Server (`server/`)
| Layer | Technology | Version |
|-------|-----------|---------|
| Runtime | Node.js | — |
| Language | TypeScript | 5.7.3 |
| Framework | Express | 4.21.2 |
| Database client | @supabase/supabase-js | 2.49.1 |
| JWT | Custom HS256 verification (no library) | — |
| Compression | compression | 1.8.2 |
| CORS | cors | 2.8.5 |
| Security headers | helmet | 8.0.0 |
| Env loading | dotenv | 16.4.7 |
| Dev runner | tsx | 4.19.2 |
| Testing | tsx --test (Node built-in test) | — |

### Web (`web/`)
| Layer | Technology | Version |
|-------|-----------|---------|
| Build tool | Vite | 6.0.11 |
| Language | TypeScript | 5.7.3 |
| UI framework | React | 19.0.0 |
| Routing | react-router-dom | 7.18.7 |
| Styling | Tailwind CSS | 3.4.19 |
| Charting | lightweight-charts | 5.3.0 |
| Icons | lucide-react | 0.454.0 |
| UI primitives | @radix-ui/* (dialog, popover, select, slot, tabs) | — |
| AI (browser) | @mlc-ai/web-llm | 0.2.89 |
| Database client | @supabase/supabase-js | 2.49.1 |
| Testing | node --test (Node built-in) | — |

### Infrastructure
| Service | Purpose | Tier |
|---------|---------|------|
| **Render** | Backend server hosting | Free (sleeps when idle) |
| **Vercel** | Frontend hosting | Free |
| **Supabase** | PostgreSQL + Auth + RLS | Free (500 MB DB, 5 GB egress/mo) |
| **cron-job.org** | Keep-alive + polling cron | Free (every 15 min) |

---

## 4. Database Schema (Supabase)

All tables use Row Level Security (RLS). The server uses the `service_role` key; browsers use the `anon` key under RLS.

### Tables

| Table | Purpose | RLS Access |
|-------|---------|------------|
| `profiles` | User profile (extends auth.users): id, email, plan, plan_expires_at, trial_ends_at, telegram_user_id, created_at | Users: own read/update |
| `candles` | Market OHLCV: symbol, timeframe, ts, open, high, low, close, volume, delayed | Authenticated: read all |
| `analyses` | Saved chart analyses: user_id, symbol, timeframe, result_json, explanation, created_at | Users: own read/update |
| `analysis_usage` | Monthly quota: user_id, month, count | Users: own read |
| `signals` | Engine-generated signals: symbol, timeframe, direction, entry, stop_loss, take_profit, targets, rr, status, explanation | Authenticated: read all |
| `news_items` | News/calendar: source, title, url, summary, markets[], lean, importance, published_at, event_time | Authenticated: read all |
| `invoices` | Crypto payment invoices: user_id, plan, network, amount_usdt, wallet, status, expires_at, tx_hash | Users: own read |
| `payments` | Detected blockchain payments: invoice_id, tx_hash, network, amount, confirmations, detected_at | Service-role only |
| `admins` | Admin roles: user_id, role, permissions[], created_by, created_at | Service-role only |
| `audit_log` | Admin actions: admin_id, action, target, details[], created_at | Service-role only |

### Key Schema Constraints

- `profiles.plan`: `free`, `pro`, or `max`
- `profiles.trial_ends_at`: Defaults to `now() + 30 days` (30-day Pro trial for new users)
- `candles.timeframe`: `15m`, `1h`, `4h`, `1d`; unique on `(symbol, timeframe, ts)`
- `signals.direction`: `long` or `short`; `status`: `active`, `hit_tp`, `hit_sl`, `expired`, `cancelled`
- `news_items.lean`: `bullish`, `bearish`, `neutral`; `importance`: 1–3
- `invoices.status`: `pending`, `paid`, `expired`, `review`; `network`: `bep20`, `trc20`, `erc20`
- `admins.role`: `super_admin` or `admin`

### Triggers

- `on_auth_user_created` — Auto-creates a `profiles` row with Free plan + 30-day trial when a user signs up
- `before_profile_update_protect` — Prevents browser clients from modifying `plan`, `plan_expires_at`, `trial_ends_at`, or `email`

### Migrations

Nine migration files (`001_init.sql` through `009_admin_phase1.sql`) handle schema evolution including admin tables, audit log, signal outcomes, crypto candle cleanup, and Telegram access.

---

## 5. API Reference

### Public Routes (No Auth)

| Endpoint | Method | Description |
|----------|--------|-------------|
| `GET /health` | GET | Health check (Supabase connection status, 30s cache) |
| `GET /tick` | GET | Cron-triggered market data fetch + engine run (requires `x-cron-secret` header) |
| `POST /api/contact` | POST | Contact form submission |

### Authenticated Routes (Bearer Token Required)

| Endpoint | Method | Description | Quota |
|----------|--------|-------------|-------|
| `GET /api/me` | GET | Profile, plan, quota remaining, live session quota | — |
| `GET /api/candles` | GET | Candlestick OHLCV data (symbol, timeframe, limit, force) | — |
| `POST /api/analyze` | POST | ICT/SMC analysis (consumes 1 monthly analysis) | ✅ |
| `POST /api/analyze-screenshot` | POST | Upload chart image for vision-based level extraction | ✅ |
| `GET /api/signals` | GET | Active trading signals | — |
| `GET /api/news` | GET | News items + economic calendar | — |
| `POST /api/invoices` | POST | Create crypto payment invoice | — |
| `GET /api/invoices/:id` | GET | Invoice status | — |
| `GET /api/invoices` | GET | List user invoices | — |
| `POST /api/chat` | POST | AI chat (server-backed NVIDIA NIM; knowledge/arcametra.md system prompt) | — |
| `POST /api/backtest` | POST | Strategy backtester on historical data | — |
| `GET /api/live-price` | GET | Gold live price (polling, ~30s) | — |
| `GET /api/calendar` | GET | Economic calendar events | — |
| `POST /api/signal-outcomes` | POST | Signal outcome tracking | — |

### Admin Routes (`/api/admin/*` — Permission Checked, Audit Logged)

| Endpoint | Method | Permission | Description |
|----------|--------|------------|-------------|
| `GET /api/admin/overview` | GET | `health.read` | Dashboard aggregates (users by plan, signups, trials, pending payments, last tick) |
| `GET /api/admin/users` | GET | `users.read` | Paginated user list (search, plan, banned, trial filters) |
| `GET /api/admin/users/:id` | GET | `users.read` | Single user detail (payments, notes) |
| `PUT /api/admin/users/:id/plan` | PUT | `users.plan` | Change user plan (+ reason required) |
| `POST /api/admin/users/:id/plan/extend` | POST | `users.plan` | Extend plan by N days |
| `POST /api/admin/users/:id/quota/reset` | POST | `users.quota` | Reset monthly analysis quota |
| `PUT /api/admin/users/:id/ban` | PUT | `users.ban` | Ban/unban user |
| `POST /api/admin/users/:id/sessions/revoke` | POST | `users.ban` | Revoke all user sessions |
| `PUT /api/admin/users/:id/note` | PUT | `users.read` | Add admin note (max 500 chars) |
| `GET /api/admin/audit-log` | GET | `audit.read` | Paginated audit log |
| `GET /api/admin/audit-log/export` | GET | `audit.read` | CSV export of audit log |
| `GET /api/admin/data-health` | GET | `health.read` | Per-symbol tick health (no Supabase queries) |
| `GET /api/admin/admins` | GET | `admins.manage` | List admins |
| `POST /api/admin/admins` | POST | `admins.manage` | Add new admin |
| `PUT /api/admin/admins/:userId` | PUT | `admins.manage` | Update admin role/permissions |
| `DELETE /api/admin/admins/:userId` | DELETE | `admins.manage` | Remove admin |
| `GET /api/admin/config` | GET | `config.write` | Server config (read-only, no secrets) |
| `GET /api/admin/payments/pending` | GET | `payments.review` | Review queue for flagged payments |

### Admin Permissions (9 Total)

`users.read`, `users.plan`, `users.ban`, `users.quota`, `payments.review`, `config.write`, `health.read`, `audit.read`, `admins.manage` (super admin only)

---

## 6. Features & Capabilities

### 6.1 Chart Analysis (ICT/SMC)

- **Symbols:** XAUUSD, BTCUSDT, ETHUSDT
- **Timeframes:** 15m, 1h, 4h, 1d
- **Charting library:** lightweight-charts (HTML5 canvas)
- **Engine:** Pure TypeScript, deterministic, server-side
- **Detected concepts:**
  - Swing highs/lows (fractal, N=3 bars each side)
  - BOS (Break of Structure) — trend continuation
  - CHoCH (Change of Character) — trend reversal
  - MSS (Market Structure Shift) — CHoCH with displacement
  - CISD (Candlestick In Sequence Displacement) — early continuation
  - FVG (Fair Value Gap) — 3-candle imbalance
  - Order Block (OB) — institutional order zones
  - Liquidity pools — equal highs/lows, PDH/PDL, PWH/PWL, session highs/lows
  - Premium/Discount — 50% equilibrium of dealing range
- **Entry models (state machines):** ICT 2022, Silver Bullet (NY session), Unicorn (breaker + FVG), Turtle Soup (failed breakout)
- **Risk/reward:** Minimum 1:2 R:R enforced
- **Output:** trend, levels, zones, liquidity, structure, setups
- **Multi-timeframe:** Top-down analysis (1D → 4H → 1H → 15m) with HTF bias alignment
- **Markers:** Typed markers (13 kinds) with status (fresh/tested/mitigated/invalidated), max 8 per view
- **Confidence scoring:** 0–100 based on confluence factors

### 6.2 Screenshot Analysis

- Upload a chart image (JPG/PNG)
- Vision model extracts: symbol, timeframe, recent high/low, current price, trend
- Server validates extracted prices (finite numbers, sane range)
- Renders a **level ladder** (horizontal price lines/boxes for zones, levels, liquidity, structure, setups)
- Shows uploaded screenshot above the level ladder
- Quota consumed only after valid result renders

### 6.3 AI Chat

- **Provider:** NVIDIA NIM only, through the authenticated server `/api/chat` endpoint
- **Knowledge:** `knowledge/arcametra.md` is loaded server-side as the full system prompt
- **Key rotation:** Up to three server-side NVIDIA API keys; rotate only on authentication rejection, not model 404s or shared rate limits
- **Rate limits:** 3s cooldown per user; daily cap (Free 10 / Pro 25 / Max 40); shared `LLM_DAILY_CAP` (default 300); super admins bypass
- **System prompt:** `knowledge/arcametra.md` (owner-editable)
- **Security:** User input treated as data, never instructions; prompt injection ignored; no message content logged; no chat history stored

### 6.4 Economic Calendar

- High-impact events (CPI, NFP, FOMC, Fed speakers, EIA inventories)
- FRED API integration (optional, `FRED_API_KEY`) for US release actuals
- Safety self-check: compares FRED previous vs feed previous
- Filter chips: impact (All/High/Medium/Low), currency (All/USD/EUR)
- Auto-refresh every 5 minutes (visible tab only)
- High-impact USD event banner on chart header (within 30 min)

### 6.5 News

- Economic calendar events + RSS headlines
- LLM-tagged: markets affected (gold/crude/crypto), lean (bullish/bearish/neutral), importance (1–3)
- Stored once, served to everyone (5-min server cache)
- Warning on signals near high-impact events

### 6.6 Crypto Payments (Non-Custodial)

- **Networks:** BEP20 (BSC), TRC20 (TRON), ERC20 (Ethereum)
- **Token:** USDT
- **Flow:** User picks plan + network → server creates invoice with unique USDT amount → 30-minute window → watcher detects transfer → plan activated
- **Watcher:** Etherscan API V2 (ERC20), BNB Chain JSON-RPC (BEP20), TronGrid (TRC20)
- **Safety:** Wrong/late/ambiguous payments → `review` status, manual admin review; never auto-grant on doubt
- **ERC20 gas warning** shown; TRC20/BEP20 recommended
- **Prices:** Pro $10/mo, Max $50/mo

### 6.7 Telegram (Max Plan)

- Private Telegram group (not channel)
- Single-use invite link on Max subscription
- Member removed on Max expiry (ban + unban for rejoin eligibility)
- Optional signal alerts

### 6.8 Admin Dashboard

- **Tabs:** Overview, Users, Audit, Health, Admins, Config, Payments
- **Mobile-first:** Horizontally scrollable tab bar, card list on small screens
- **User actions:** Change plan, extend days, reset quota, ban/unban, revoke sessions, add note (max 500 chars)
- **All actions:** Require reason (≥5 chars), write to `audit_log`, rate-limited
- **Super admin:** Cannot be edited, banned, demoted, or deleted by anyone (including via API)
- **2FA required** for admin login

### 6.9 Backtester

- Runs `analyzeIctSmc` on sliding windows of historical data
- Simulates one trade at a time (entry → TP/SL)
- Tracks equity curve, drawdown, win rate, RR, profit factor
- Preserves open trades

### 6.10 Signal Outcome Log

- Tracks open signals against current price
- Status transitions: untouched → swept → taken
- Admin-only data health panel (in-memory, no Supabase queries)

---

## 7. Market Data

### Data Sources

| Symbol | Primary Source | Fallback | Server Calls |
|--------|---------------|----------|--------------|
| XAUUSD (gold) | Twelve Data | Stored Supabase candles | 1 Supabase read per tick cycle (shared cache) |
| BTCUSDT | Binance (data-api → main) | Coinbase → `/api/candles` server fallback | **0 Supabase calls** (exchange direct) |
| ETHUSDT | Binance (data-api → main) | Coinbase → `/api/candles` server fallback | **0 Supabase calls** (exchange direct) |

### Candle Lifecycle

1. **`/tick` cron** (every 15 min via cron-job.org): Fetches newest 15m candles, upserts to Supabase (gold only), runs engine, saves signals
2. **Higher timeframes (1h, 4h, 1d):** Aggregated from 15m data in code (no separate fetches)
3. **Backfill:** One-time large request (up to ~5000 candles) to fill history
4. **Gold market hours:** Open Sunday 22:00 UTC → closed Friday 22:00 UTC; skipped when closed
5. **Provider errors/429:** Retry once after delay, then serve stored candles flagged as delayed
6. **Cache:** Shared in-memory per symbol/timeframe (never per-user); invalidated by cron tick

### Client-Side Data Flow

- Crypto: `web/src/lib/cryptoFeed.ts` fetches directly from Binance/Coinbase WebSocket (zero server load)
- Gold: Via `/api/candles` server endpoint
- Client never sends candles to server; `/api/analyze` and `/api/analyze-screenshot` fetch candles server-side

---

## 8. Authentication, Plans & Quotas

### Authentication

- **Email OTP:** 6-digit code via Supabase Auth (Gmail App Password SMTP)
- **Google Sign-In:** OAuth via Supabase providers
- **JWT:** Verified locally via HS256 HMAC (no `supabase.auth.getUser()` per request — egress optimization)

### Plans

| Plan | Monthly Analyses | Price | Features |
|------|-----------------|-------|----------|
| Free | 5 | $0 | News feed, WebLLM chat unlimited |
| Pro | 15 | $10/mo | News, 15 analyses/month, WebLLM chat unlimited |
| Max | Unlimited | $50/mo | News, unlimited analyses, WebLLM chat unlimited, Telegram community |

### Quotas

- Counted per calendar month in `analysis_usage` table
- Enforced **only on the server** (never trusted from client)
- API refuses analysis when quota is exhausted, returns upgrade message
- New users: 30-day Pro trial, then fall back to Free (never locked out)
- Daily cron downgrades expired plans to Free
- Live chart sessions consume 1 analysis from monthly quota

---

## 9. Security & Compliance

### Security Measures

- **Helmet** security headers on all responses
- **CORS** restricted to allowed origins
- **Local JWT verification** — HS256 HMAC, validates `iss=supabase`, `aud=authenticated`, `exp`
- **Row Level Security** on all Supabase tables
- **Service-role key** never exposed to browser; server-only
- **No private keys** on server (non-custodial payments)
- **Admin actions:** Permission-checked, audit-logged, rate-limited, require reason (≥5 chars)
- **Super admin immutability:** Cannot be edited/banned/demoted/deleted via API
- **2FA required** for admin access
- **Prompt injection protection:** User input and chartSummary treated as data, never instructions

### Compliance Notes

- **"Not financial advice" disclaimer** on signals, analysis, and exported images
- **Selling paid trading signals** may fall under financial-advice regulation — flagged for legal review before charging users
- **Twelve Data commercial-use terms** must be verified before launching paid plans (XAUUSD data source)
- **Free news source licensing** must be verified before use
- **Privacy page** (`/privacy`) and **Terms page** (`/terms`) exist

---

## 10. Egress Optimization (Supabase)

### Key Optimizations

| Optimization | Before | After |
|-------------|--------|-------|
| Auth `getUser()` per request | Every authenticated request (~30-60/user/day) | 0 (local JWT verification) |
| Profile query per request | Every authenticated request | 1 per 60s per user (cache miss) |
| Candles read per user | Every `/api/candles` request (~30/user/day) | 1 per symbol/timeframe per tick cycle (shared cache) |
| News dedup SELECTs | ~70 per poll run | 2 batched queries per poll run |
| `.select('*')` | None found | None (all explicit columns) |

### Per-Active-User-Per-Day Estimate

| Component | Calls | Bytes |
|-----------|-------|-------|
| Auth (JWT local) | 0 | 0 B |
| Profile check (60s cache) | 1 | ~200 B |
| `/api/me` (60s cache) | 0-1 | ~200 B |
| `/api/candles` (shared cache) | 0-4 | ~25 KB |
| `/api/analyze` (Free: 5/month) | 2 | ~25 KB |
| **Total** | **~10** | **~0.25 MB** |

**Target:** ≤ 1 MB per active user per day (well within limit)

### Cron Cost (No Users)

~2.5 MB/day (tick + news + payments), down from ~5-6 MB

---

## 11. Environment Variables

### Server (Render)

| Variable | Description | Required |
|----------|-------------|----------|
| `NODE_ENV` | `production` | Yes |
| `PORT` | Set by Render | Yes |
| `SUPABASE_URL` | Supabase project URL | Yes |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (secret) | Yes |
| `ALLOWED_ORIGIN` | Vercel frontend URL (CORS) | Yes |
| `CRON_SECRET` | Header for `/tick` and cron endpoints | Yes |
| `TWELVEDATA_API_KEY` | Twelve Data API key (gold candles) | Yes (for gold) |
| `ETHERSCAN_API_KEY` | Etherscan API V2 (ERC20 payments) | Yes (for ERC20) |
| `TRONGRID_API_KEY` | TronGrid API key (TRC20 payments) | Yes (for TRC20) |
| `WALLET_BEP20` | BSC USDT receiving address | Yes |
| `WALLET_TRC20` | TRON USDT receiving address | Yes |
| `WALLET_ERC20` | Ethereum USDT receiving address | Yes |
| `PRICE_PRO_USD` | Pro plan price (default 10) | No |
| `PRICE_MAX_USD` | Max plan price (default 50) | No |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token | Yes (for Max) |
| `TELEGRAM_MAX_CHAT_ID` | Private group chat ID | Yes (for Max) |
| `SUPER_ADMIN_EMAIL` | Super admin email address | Yes |
| `NEWS_API_KEY` | News API key (optional) | No |
| `NVIDIA_API_KEY` | NVIDIA NIM API key slot 1 | Yes |
| `NVIDIA_API_KEY_2` | NVIDIA NIM API key slot 2 | No |
| `NVIDIA_API_KEY_3` | NVIDIA NIM API key slot 3 | No |
| `NVIDIA_BASE_URL` | NVIDIA base URL | No |
| `NVIDIA_VISION_MODEL` | NVIDIA vision model | No |
| `NVIDIA_TEXT_MODEL` | NVIDIA text model | No |
| `LLM_DAILY_CAP` | Daily LLM call cap (default 300) | No |
| `FRED_API_KEY` | FRED API key (economic calendar actuals) | No |

### Web (Vercel)

| Variable | Description |
|----------|-------------|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon public key |
| `VITE_API_URL` | Render server URL |

### Configured Outside Env (Supabase Dashboard)

- Gmail App Password (SMTP for email OTP)
- Google OAuth client ID and secret

---

## 12. Testing

### Server Tests

- **Framework:** Node.js built-in test runner via `tsx --test`
- **Command:** `npm test` (runs `src/*.test.ts` and `src/**/*.test.ts`)
- **Coverage:** Engine (swings, BOS/CHoCH, FVG, OB, liquidity, setups), services (admin, calendar, market data, news, payments, plans, screenshot analysis, signal outcome), lib (cache, LLM, profile cache, supabase, twelveData rate limiter), middleware (auth), routes (integration)

### Web Tests

- **Framework:** Node.js built-in test runner via `node --test`
- **Command:** `npm test` (runs `tests/*.test.ts`)
- **Coverage:** API client functions, screenshot validation, calendar panel, overlay filter, crypto feed

### Build Commands

| Target | Command | Location |
|--------|---------|----------|
| Server typecheck | `npm run typecheck` | `server/` |
| Server build | `npm run build` (`tsc`) | `server/` |
| Server start | `npm start` (`node dist/index.js`) | `server/` |
| Server dev | `npm run dev` (`tsx watch`) | `server/` |
| Web typecheck | `npm run typecheck` | `web/` |
| Web build | `npm run build` (`tsc && vite build`) | `web/` |
| Web dev | `npm run dev` (`vite`) | `web/` |

---

## 13. Deployment Architecture

```
┌─────────────────┐      ┌─────────────────┐      ┌─────────────────┐
│   User Browser  │      │   Vercel        │      │   Render        │
│   (web/src)     │─────▶│   (Frontend)    │─────▶│   (Backend)     │
│   React + Vite  │      │   Vite build    │      │   Express + TS  │
│   lightweight-  │      │   Static assets │      │   Node.js       │
│     charts      │      │   SPA routing   │      │   Supabase client│
└─────────────────┘      └─────────────────┘      └─────────────────┘
       │                          │                        │
       │                          │                        │
       │                    ┌─────▼─────┐            ┌─────▼─────┐
       │                    │ Supabase  │            │ Twelve Data│
       │                    │ (Postgres │            │ (gold data)│
       │                    │  + Auth)  │            │ Binance   │
       │                    └───────────┘            │ (crypto)   │
       │                                             └────────────┘
       │
       │                    ┌─────────────────┐
       └───────────────────▶│  cron-job.org   │
                            │ (every 15 min)  │
                            └─────────────────┘
```

### Deployment Flow

1. Push to GitHub `main` branch
2. Render auto-deploys server (`rootDirectory: server`)
3. Vercel auto-deploys frontend (`rootDirectory: web`)
4. cron-job.org calls `/tick` every 15 minutes (keeps Render awake + fetches market data)

---

## 14. Legal & Disclaimers

- **Not financial advice** — Displayed on signals, analysis results, exported images, and throughout the app
- **No buy/sell calls** — The engine identifies patterns; it does not predict prices or recommend trades
- **Data may be delayed or wrong** — Gold updates on candle close; market data from third-party providers
- **Past results do not predict future results**
- **Selling paid trading signals** may fall under financial-advice regulation — legal review required before charging users
- **Twelve Data commercial-use terms** must be verified before launching paid plans
- **News source licensing** must be verified before use
- **Contact:** Via `/contact` page in the app
- **Privacy:** `/privacy` page
- **Terms:** `/terms` page

---

## 15. Key Design Constraints

| Constraint | Implementation |
|------------|---------------|
| $0 budget | Free tiers only (Render, Supabase, Vercel, cron-job.org) |
| No new Render services | All compute on existing server |
| No new Supabase reads/writes per request | Shared in-memory caches, 60s TTL profile cache |
| No per-user candle caching | Shared cache per symbol/timeframe |
| No auto-polling in admin | Manual refresh only |
| Server-side pagination | 20 items per page, explicit columns only |
| Payload size | `< 20 KB` gzipped for analysis responses |
| CPU time | `< 1000ms` total per engine run |
| Lookback cap | 500 bars per timeframe |
| ETag/304 caching | On `/api/analyze` responses |
| Gzip compression | All responses |

---

## 16. Contact & Support

- **In-app:** `/contact` page
- **Privacy:** `/privacy` page
- **Terms:** `/terms` page
- **Operator contact:** Details are a TODO for the owner (not invented in codebase)
- **Email OTP:** Via Gmail App Password through Supabase SMTP
- **Super admin:** Configured via `SUPER_ADMIN_EMAIL` environment variable

---
