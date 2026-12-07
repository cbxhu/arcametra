# Arcametra — Project Progress Summary

Paste this into any new Claude conversation to get up to speed instantly.

---

## 1. Project Identity

**Arcametra** — an ICT/SMC (Inner Circle Trader / Smart Money Concepts) trading signal web app.
Users view live charts for free (XAUUSD, BTCUSDT, ETHUSDT), pay monthly for analysis quota (Free 5/mo, Pro 15/mo, Max unlimited), get PNG chart exports, AI explanations, news, and an admin panel.

**Deploy:** Render (server) + Vercel (web) + Supabase (auth + DB).

**Stack:**
- **Server:** Node.js + TypeScript + Express, Supabase client (`server/`)
- **Web:** Vite + React + TypeScript, React Router, shadcn/ui + Tailwind CSS, lucide-react, WebLLM (`web/`)
- **DB/Auth:** Supabase (PostgreSQL + Auth + RLS)

**Repo structure:**
```
server/src/   routes/  services/  engine/  middleware/  config/  lib/
web/src/      pages/   components/ lib/   styles.css
supabase/migrations/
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
- Raw OHLCV candle fetch (Binance/Coinbase crypto, Twelve Data XAUUSD) with weekend skipping + aggregation (15m → 1h/4h/1d)
- Candle cache: server 30s TTL, client 30s TTL, Refresh button forces fresh fetch (`?force=1`)
- ICT/SMC engine: fractal swings, BOS/CHoCH structure, FVG, Order Blocks, equal highs/lows, liquidity (PDH/PDL/PWH/PWL), entry model with RR ≥ 2
- **`GET /api/candles` returns raw candles only** — no engine output (prevents free analysis bypass)
- **`POST /api/analyze`** — quota-gated ICT/SMC analysis, saves record, returns explanation
- Canvas chart (TradingView dark theme), PNG export with watermark + disclaimer
- Bar window presets (80/150/300/All)
- Screenshot upload → Gemini Vision → synthesized candles → ICT/SMC analysis → download
- Fullscreen chart mode (fixed to fill screen)

### Payments
- Non-custodial USDT crypto invoices (Pro $10, Max $50) on BEP20/TRC20/ERC20
- Payment watcher cron (`/api/cron/payments`) confirms on-chain transfers, activates plans for 30 days
- 30-minute invoice expiry, wrong/late transfers → `review` status

### Admin
- Admin dashboard: members table (email, plan dropdown, usage bar, ban status, join date), search/filters, pagination, Ban/Unban with audit log
- Super admins bypass analysis quota entirely
- `is_super_admin` flag on profiles

### News
- Economic calendar generator (NFP, CPI, FOMC, Fed speakers, EIA inventories)
- RSS feed fetcher (Investing.com, CoinDesk) — no API keys
- Gemini tags each item (markets, lean, importance)
- `/api/news` auto-polls when `news_items` table is empty (works before cron configured)
- Card-based grid UI with importance badges, upcoming-event tags

### AI Chat
- WebLLM only (`Llama-3.2-1B-Instruct-q4f16_1-MLC`, ~500 MB one-time browser install)
- Download once per browser (persisted in `localStorage`), then unlimited free local chats
- Trading-scoped system prompt, context-aware (symbol/timeframe/trend), no financial advice
- Dedicated page at `/ai-chat`

### Telegram
- Contact form → Telegram bot (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CONTACT_CHAT_ID`)
- Max plan subscribers get permanent channel link `https://t.me/ARCAMETRA` with Copy/Join buttons

### Pages (React Router)
`/login`, `/analysis`, `/screenshot-analysis`, `/news`, `/profile`, `/plans`, `/ai-chat`, `/about`, `/contact`, `/admin` (super admin only)

---

## 3. API Inventory

**Public:**
- `GET /health`
- `POST /api/contact` (Telegram forward)
- `GET /api/cron/tick`, `GET /api/cron/payments`, `GET /api/cron/news`, `GET /api/cron/downgrade` (x-cron-secret)

**Auth required:**
- `GET /api/me`
- `POST /api/analyze` (quota-gated)
- `GET /api/candles`
- `POST /api/analyze-screenshot` (quota-gated)
- `GET /api/invoices`, `GET /api/invoices/:id`
- `GET /api/news`
- `GET /api/telegram/channel-link`

**Super admin only:**
- `GET /api/admin/users`, `GET /api/admin/users/:id`
- `PUT /api/admin/users/:id/plan`, `PUT /api/admin/users/:id/ban`
- `GET /api/admin/audit-log`

---

## 4. Env Vars Required (Render / Vercel)

**Server (Render):**
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`
- `JWT_SECRET`, `CRON_SECRET`
- `GEMINI_API_KEY` (optional — for screenshot vision + news tagging + explanation fallback)
- `TWELVEDATA_API_KEY` (optional — XAUUSD candles; crypto works without it)
- `ETHERSCAN_API_KEY`, `TRONGRID_API_KEY`, `WALLET_BEP20`, `WALLET_TRC20`, `WALLET_ERC20` (payments)
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CONTACT_CHAT_ID` (contact form)

**Web (Vercel):** none required beyond build

---

## 5. Current State (HEAD = `d611f00`)

- **Server:** typecheck ✅, build ✅, **82/86 tests pass** (4 pre-existing `telegram.test.ts` failures unrelated to recent work)
- **Web:** typecheck ✅, build ✅, **22/22 actual test cases pass** (2 "failed suites" are pre-existing empty files with no test cases)
- **Deploy:** pushed to `main`; Render + Vercel auto-deploy

**`PROGRESS.md`** has one unstaged modification documenting the auth session persistence fix — everything else is committed.

---

## 6. Pending / Next Steps (per PROGRESS.md Step 10)
- Public landing/pricing page explaining Free/Pro/Max tiers
- Consistent "Not financial advice" disclaimers
- Finalize `SETUP.md` with every key and dashboard setting
- Owner verification of live flows (sign up, pay, analyze, screenshot, admin actions)
