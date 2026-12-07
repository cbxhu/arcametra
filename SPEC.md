# Arcametra Build Spec

## START HERE (instructions for the coding model)

You are building Arcametra from this spec. Several different models may work on this repo over time, so follow these rules:

1. First action: copy this file into the repo root as SPEC.md. Treat it as the source of truth. Do not change decisions in it without asking the owner.
2. Create PROGRESS.md in the repo root. After finishing each build step (Section 13), update it with: step number, what was done, what is next, and any open problems. Every model must read SPEC.md and PROGRESS.md before doing anything, then continue from the next unfinished step.
3. Work on ONE build step at a time. Do not start the next step until the current step's "done" check passes.
4. The owner works from a phone and can only do things in web dashboards. So:
   - Put the full database schema in supabase/migrations/001_init.sql, ready to paste into the Supabase SQL editor.
   - Create SETUP.md listing, in plain numbered steps, every account, key and dashboard setting the owner must do by hand (Supabase, Render, Vercel, Google sign-in, Gmail App Password in Supabase SMTP, Twelve Data, Etherscan, TronGrid, Telegram bot and group, LLM key, wallet addresses). Keep it updated as steps are added.
   - Provide .env.example files for server/ and web/ with every variable and no real values.
5. Commit in small pieces to the main branch. Render and Vercel auto-deploy from GitHub.
6. Free tiers only. Stop and ask before adding anything that costs money.
7. If something in this spec is unclear or impossible, ask the owner one short question instead of guessing.

Human-only tasks (the model cannot do these, so list them in SETUP.md and tell the owner when one blocks progress): creating accounts, getting API keys, running the SQL, setting env vars, connecting the repo to Render and Vercel, creating the Telegram bot, setting wallet addresses.

## 1. What Arcametra is

A web platform that gives traders (a) signals, (b) AI-assisted chart analysis using ICT and SMC concepts, and (c) a news feed of events affecting the markets.

- Markets with price charts and signals: XAUUSD (gold) and crypto only.
- Crude oil: NO price data or charts. Crude oil appears only in the news feed (inflation, Fed, inventories).
- Hard constraint: $0 budget. Free tiers only. Everything must work on Render free, Supabase free, Vercel free.
- Chart analysis is done by CODE (a rule-based engine), not by an AI vision model. A text LLM only writes the explanation from the engine's JSON output.

## 2. Stack and repo layout

One GitHub repo:

```
arcametra/
  server/     Node.js (Express or Fastify), deployed on Render (Web Service, Root Directory = server)
  web/        Frontend (React/Next.js or Vite), deployed on Vercel (Root Directory = web)
  README.md
```

- Database and auth: Supabase (Postgres + Auth + Row Level Security).
- Server listens on process.env.PORT, host 0.0.0.0. Route GET /health returns 200.
- Render free instances sleep when idle. An external cron (cron-job.org) calls the server every 15 minutes, which also keeps it awake.
- No persistent disk. Everything durable goes in Supabase.
- Secrets only in environment variables. Never commit secrets.

## 3. Environment variables

### Render (server)
- NODE_ENV
- PORT (set by Render)
- SUPABASE_URL
- SUPABASE_SERVICE_ROLE_KEY (server only, never to the browser)
- ALLOWED_ORIGIN (the Vercel frontend URL, for CORS)
- CRON_SECRET (required header on /tick and other cron endpoints)
- TWELVEDATA_API_KEY
- ETHERSCAN_API_KEY (Etherscan API V2 key; covers Ethereum and BNB Chain)
- TRONGRID_API_KEY
- WALLET_BEP20, WALLET_TRC20, WALLET_ERC20 (receiving wallet addresses)
- PRICE_PRO_USD=10, PRICE_MAX_USD=50
- TELEGRAM_BOT_TOKEN
- TELEGRAM_MAX_CHAT_ID (the private group)
- SUPER_ADMIN_EMAIL
- NEWS_API_KEY (only if a news API is chosen)
- LLM_API_KEY, LLM_BASE_URL and LLM_MODEL (free-tier hosted text model; any OpenAI-compatible provider, swappable by changing these three)

### Vercel (web)
Use the framework's public prefix (NEXT_PUBLIC_ or VITE_):
- SUPABASE_URL
- SUPABASE_ANON_KEY
- API_URL (the Render server URL)

### Configured elsewhere, not in env vars
- Gmail App Password: Supabase dashboard, Authentication, SMTP settings (smtp.gmail.com, port 465, sender = the Gmail address).
- Google OAuth client ID and secret: Supabase dashboard, Authentication, Providers, Google.

Never put the service role key, bot token, or API keys in Vercel or in frontend code.

## 4. Database schema (Supabase Postgres)

Enable Row Level Security on every table. The server uses the service role; browsers use the anon key under RLS.

- profiles: id (uuid, = auth.users.id), email, plan ('free'|'pro'|'max'), plan_expires_at, trial_ends_at, telegram_user_id (nullable), created_at
- candles: symbol, timeframe ('15m','1h','4h','1d'), ts (timestamptz), open, high, low, close, volume. Unique (symbol, timeframe, ts).
- analyses: id, user_id, symbol, timeframe, result_json, created_at
- analysis_usage: user_id, month ('YYYY-MM'), count. Unique (user_id, month).
- signals: id, symbol, timeframe, direction, entry, stop_loss, take_profit, rr, status, created_at
- news_items: id, source, title, url, summary, markets (text[]), lean ('bullish'|'bearish'|'neutral'), importance (1-3), published_at, event_time (nullable)
- invoices: id, user_id, plan, network ('bep20'|'trc20'|'erc20'), amount_usdt (numeric, unique among pending), wallet, status ('pending'|'paid'|'expired'|'review'), expires_at, tx_hash (unique, nullable), created_at
- payments: id, invoice_id, tx_hash (unique), network, amount, confirmations, detected_at
- admins: user_id, role ('super_admin'|'admin'), permissions (jsonb), created_by, created_at
- audit_log: id, admin_id, action, target, details (jsonb), created_at

RLS: users read/update only their own profile and analyses. candles, signals and news_items are readable by authenticated users (free-plan restrictions are enforced by the API, not RLS). Admin tables are service-role only.

## 5. Auth, plans, quotas

- Signup: email with a one-time numeric code (Supabase Auth, email OTP) and Google sign-in.
- New users: 30-day trial of Pro features, then they fall back to Free (never locked out).
- Plans:
  - Free: news feed, 5 chart analyses per month, WebLLM chat unlimited.
  - Pro ($10/month): news, 15 chart analyses per month, WebLLM chat unlimited.
  - Max ($50/month): news, unlimited chart analyses, WebLLM chat unlimited, private Telegram group access.
- Quotas are counted per calendar month in analysis_usage and enforced ONLY on the server. The API refuses analysis when the quota is used up and returns an upgrade message.
- A daily job downgrades expired plans to Free.
- WebLLM (in-browser model) runs on the user's device and costs the server nothing. If WebGPU is missing, hide the chat and show a notice.

## 6. Market data and candles

- Crypto: Binance public klines API (free, generous).
- XAUUSD: Twelve Data free plan (8 requests/min, 800/day). Verify its commercial-use terms before launch.
- Only the SERVER fetches market data. Users never call providers.
- GET /tick (header x-cron-secret = CRON_SECRET) is called every 15 minutes: fetch the newest 15m candle(s), upsert into candles, then run the engine and save signals.
- Build 1h, 4h and 1d candles from the 15m data in code. Do not fetch them separately.
- One-time backfill: a single large request (outputsize up to about 5000) to fill history.
- Skip gold fetches when the market is closed (weekends).
- On provider errors or HTTP 429: retry once after a delay, then serve stored candles flagged as delayed.
- GET /api/candles?symbol&timeframe returns the last ~300 candles plus the latest engine output. Cache in server memory and send cache headers to limit Supabase egress.

## 7. ICT/SMC engine (server/engine/)

Pure functions: candles in, JSON out. Must be unit tested.

- Swing highs/lows: fractal with N bars each side (default N=3).
- Market structure: Break of Structure (BOS) when price closes beyond the last swing in trend direction; Change of Character (CHoCH) when it closes beyond the last opposing swing.
- Fair Value Gap (FVG): three-candle imbalance (candle 1 high < candle 3 low for bullish, reverse for bearish). Track whether each FVG is filled.
- Order Block (OB): last opposite-colour candle before an impulsive move that causes BOS or CHoCH. Mark as mitigated once price trades back through its body.
- Liquidity: equal highs/lows (within a tolerance of a fraction of ATR), previous day/week high and low. Detect sweeps (wick beyond the level, close back inside).
- Premium/discount: 50% equilibrium of the current dealing range.
- Support/resistance: clustered swing levels.
- Entry model: liquidity sweep, then CHoCH, then entry at the retracement into an unmitigated FVG or OB in the discount (long) or premium (short) half. Stop beyond the swing that started the move. Take profit at the next opposing liquidity. Reject setups below 1:2 risk/reward.
- Output JSON: { symbol, timeframe, trend, levels: [{type, price}], zones: [{type: 'fvg'|'ob', top, bottom, direction, mitigated, startTs}], liquidity: [{price, swept}], structure: [{type: 'BOS'|'CHoCH', price, ts}], setups: [{direction, entry, stop, targets, rr}] }
- A text LLM (free-tier API, swappable) receives only this JSON and writes the explanation. It must never invent price levels.

## 8. Frontend chart (browser canvas)

- Draw candlesticks from /api/candles on an HTML canvas (lightweight-charts or plain canvas).
- Overlay the engine JSON: horizontal level lines, shaded FVG/OB zones, liquidity lines, BOS/CHoCH labels, entry, stop-loss and take-profit markers.
- Button to export the canvas as a PNG ("Download analysis").
- Add an "Arcametra" watermark and a "not financial advice" footer on exported images.
- Mobile first. Keep labels inside the chart area, away from the edges.

## 9. Crypto payments (non-custodial)

- No private keys on the server, ever. Only public receiving addresses.
- Flow: user picks plan and network (BEP20, TRC20, ERC20). The server creates an invoice with a UNIQUE amount, for example 10.0137 USDT, valid for 30 minutes. The UI shows address, network and exact amount.
- Watcher (cron-driven or webhook): look for incoming USDT transfers to the wallet.
  - ERC20: Etherscan API V2 token-transfer endpoint (chain id 1 for Ethereum).
  - BEP20: BNB Smart Chain public JSON-RPC (`eth_getLogs` on `Transfer` events, $0 free tier without paid Etherscan BSC plan).
  - TRC20: TronGrid TRC20 transfers.
- Match when ALL are true: correct token contract, destination = our wallet, amount equals a pending invoice exactly, transfer time inside the invoice window, enough confirmations. Then set the invoice to paid, activate the plan for 30 days, and save tx_hash (unique, so one transaction never pays twice).
- Token contracts (USDT, verify against official sources before use): BEP20 0x55d398326f99059fF775485246999027B3197955 (18 decimals); ERC20 0xdAC17F958D2ee523a2206206994597C13D831ec7 (6 decimals); TRC20 TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t (6 decimals).
- Late payment, wrong amount or ambiguous match: set invoice status to 'review' and show it in the admin dashboard. Never auto-grant on doubt.
- ERC20 gas is expensive: show a fee warning and recommend TRC20 or BEP20.

## 10. Admin dashboard

- Roles: one super_admin (from SUPER_ADMIN_EMAIL) and admins with a permissions jsonb (for example manage_users, manage_payments, manage_news, manage_admins).
- Super admin can add, edit and remove admins and change their permissions. The super admin cannot be edited or removed by anyone else.
- Admin sections: users and plans (manual grant/revoke), invoices and payments review queue, news moderation, signals, audit log.
- Every admin action is written to audit_log.
- Admin login requires 2FA.
- Admin checks are enforced on the server for every admin route.

## 11. Telegram (Max plan)

- A private Telegram GROUP (not a channel, so experts and users can talk both ways). The bot is an admin of it.
- When a user becomes Max, the bot creates a single-use invite link (createChatInviteLink with member_limit=1 and a short expiry) and shows it only to that user.
- When Max expires, the bot removes the member (banChatMember, then unban so they can rejoin later).
- Optional: the same bot sends signal alerts to subscribers.

## 12. News

- Economic calendar: high-impact events (CPI, NFP, FOMC, Fed speakers, EIA inventories). Prefer free official sources. Verify licensing before using any third-party calendar.
- Headlines and geopolitics: RSS feeds from news outlets plus a free news API tier. Store title, link and a short summary only, never full articles.
- Tweets: later feature. X's API is paid or very limited, so use RSS or Telegram alternatives.
- A free text model tags each item with markets affected (gold, crude, crypto), lean (bullish/bearish/neutral) and importance.
- Show a warning on signals near high-impact events.
- Poll every 15-30 minutes on the server, store once, serve to everyone.

## 12b. AI models and API routes

Two separate AI jobs:

1. Server text model (LLM_API_KEY, LLM_BASE_URL, LLM_MODEL): writes the explanation from the engine JSON and tags news items. Use the OpenAI-compatible chat completions format so the provider can be swapped. Cache every result in Supabase. Never call it per page view. Handle rate limits (429) by serving the cached or a plain-template explanation.
2. WebLLM (browser chat, no keys, no env vars): runs on the user's device using the @mlc-ai/web-llm package. Rules:
   - Load a small model only when the user opens the chat. Pick the model name from WebLLM's current model list. Prefer a small one (roughly 300 MB to 1 GB download; the browser caches it after the first load).
   - Before downloading, ask the user to confirm (mobile data warning) and show a progress bar.
   - Check for WebGPU support. If missing, hide the chat and show a notice.
   - Chat is unlimited on all plans because it costs the server nothing. Chat history stays in the browser.
   - Small models are weak at trading analysis. Use it for casual chat only. Explanations come from the server model.

Server API routes (all except /health, /tick and webhooks require a Supabase auth token):
- GET /health
- GET /tick (x-cron-secret)
- GET /api/candles?symbol&timeframe
- POST /api/analyze (checks quota, runs engine, saves analysis, increments usage)
- GET /api/signals
- GET /api/news
- GET /api/me (profile, plan, quota left)
- POST /api/invoices (create crypto invoice), GET /api/invoices/:id (status)
- GET /api/cron/payments (x-cron-secret, runs payment watcher)
- POST /api/telegram/invite (Max only)
- /api/admin/* (admin only, permission-checked, audit-logged)

## 13. Build order

1. Repo skeleton, /health, Supabase connection, env handling.
2. Auth (email code, Google), profiles, plan and quota checks.
3. Candle fetch, /tick, caching, /api/candles.
4. ICT/SMC engine with unit tests.
5. Frontend canvas chart, overlays, PNG export.
6. Crypto invoices and payment watcher.
7. Admin dashboard.
8. Telegram bot for Max.
9. News feeds and tagging.
10. Landing page, disclaimers, polish.

"Done" checks (a step is finished only when its check passes):
1. GET /health returns 200 on the deployed Render URL, and the server can read from Supabase. SETUP.md and migration SQL exist.
2. A user can sign up by email code and by Google, and GET /api/me returns the correct plan and quota. Quota refusal works at the limit.
3. After /tick runs, candles for XAUUSD and one crypto pair are stored with no duplicates, and /api/candles returns them quickly from cache.
4. Engine unit tests pass on sample candle data for swings, BOS/CHoCH, FVG, OB, liquidity sweeps and setups with RR >= 2.
5. The browser draws candles with all overlays and exports a PNG that includes the watermark and disclaimer.
6. A test invoice with a unique amount is detected from a real small USDT transfer on TRC20 or BEP20 and activates the plan once only. Wrong or late payments land in the review queue.
7. A super admin can add, edit and remove admins and permissions, cannot be removed by others, and every action appears in the audit log.
8. Subscribing to Max gives a single-use Telegram invite link; expiry removes the user from the group.
9. News items are fetched, tagged and shown; high-impact events show a warning on signals.
10. Disclaimers appear everywhere required, and SETUP.md is complete and accurate.

## 14. Rules for the coding model

- Free tiers only. Warn me before adding anything that costs money.
- Keep Supabase egress low: select only needed columns, paginate, cache.
- Validate every input. Never trust the client for plan or quota.
- No private keys, no custody of funds.
- Show "Not financial advice" on signals, analysis and exported images.
- Selling paid trading signals may fall under financial-advice regulation. Flag this for legal review before charging users.
- Ask me before changing anything in this spec.
