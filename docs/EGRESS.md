# Arcametra Supabase Egress Audit

**Owner:** Chaitanya (phone only, $0 budget, free tiers only)
**Supabase free tier:** 500 MB DB, 5 GB egress/month (~166 MB/day)
**Target:** <= 1 MB per active user per day
**Status:** Phase 0 + 0b + 0c complete — all fixes committed

---

## 1. Audit Method

Grep across `server/src` and `web/src` for:
- `auth.getUser(`, `getSession(`, `refreshSession(`
- `.from(`, `.rpc(`, `storage`, `realtime`, `supabase-js`
- `.select('*')` (forbidden — all selects must use explicit columns)
- Supabase calls inside polling / `useEffect` loops

Every call site below lists: file, line, trigger, columns/rows returned, est. bytes/call, calls-per-user-per-day.

---

## 2. Server-Side Supabase Call Sites (non-test files)

| # | File | Line(s) | Call | Trigger | Rows/Bytes | Calls/User/Day | Notes |
|---|------|---------|------|---------|------------|----------------|-------|
| S1 | `lib/supabase.ts` | 95-97 | `from('profiles').select('id', {head:true}).limit(1)` | `/health` (uptime monitor) | 1 row / ~60 B | 0 (no user session) | Negligible; connection check only |
| S2 | `middleware/auth.ts` | — | `verifySupabaseJwt()` (local HMAC) | Every authenticated request | 0 B (local) | 0 | ✅ No network call — JWT verified locally |
| S3 | `middleware/adminAuth.ts` | 76-79 | `from('profiles').select(...).eq('id', user.id).maybeSingle()` | `createRequireSuperAdmin` cache miss | 1 row / ~200 B | ~0.1 (super admin only) | 60s TTL cache; cache hit = 0 calls |
| S4 | `middleware/adminAuth.ts` | 178-181 | `from('profiles').select(...).eq('id', user.id).maybeSingle()` | `createRequireNotBanned` cache miss | 1 row / ~200 B | 1 (on cache miss, then 60s TTL) | Banned check within TTL |
| S5 | `services/plans.ts` | 112-115 | `from('profiles').select('is_super_admin').limit(1)` | `hasSuperAdminColumn()` (module-cached once) | 1 row / ~40 B | 0 (once per process) | Cached in `profilesHasSuperAdminColumn` |
| S6 | `services/plans.ts` | 164-168 | `from('profiles').select(<all needed>).eq('id', user.id).maybeSingle()` | `ensureProfile()` cache miss | 1 row / ~300 B | 1 (on cache miss, then 60s TTL) | Retries 3x on trigger propagation delay |
| S7 | `services/plans.ts` | 252-257 | `from('analysis_usage').select('count').eq('user_id').eq('month').maybeSingle()` | `getMonthlyUsage()` | 1 row / ~60 B | 1 (per `/api/analyze`) | Quota read before consume |
| S8 | `services/plans.ts` | 282-287, 321-327 | `from('analysis_usage').select('id, count')...` (read) + `insert`/`update` | `consumeAnalysisQuota()` | 1-2 rows / ~120 B | 1 (per `/api/analyze`) | Optimistic CAS retry up to 4x |
| S9 | `services/plans.ts` | 350-355 | `from('profiles').update(...).select('id')` | `downgradeExpiredPlans()` | N rows / ~100 B each | 0 (daily cron only) | Cron `/api/cron/downgrade`; clears cache per row |
| S10 | `services/plans.ts` | 380-384, 394, 401 | `from('profiles').select('id, email')` + `delete()` + `auth.admin.deleteUser()` | `deleteProfile()` | 1 row + auth delete | 0 (user-initiated, rare) | Service-role only; browser clients cannot call |
| S11 | `services/plans.ts` | 426-435 | 4 parallel `from(...).select(<explicit cols>).eq('user_id', ...)` | `exportUserData()` | ~10-50 rows / ~2 KB | 0 (user-initiated export) | Excludes `result_json` to keep egress small |
| S12 | `services/admin.ts` | 62-66 | `from('profiles').select('id, email, is_super_admin').eq('id').maybeSingle()` | `requireSuperAdmin()` cache miss | 1 row / ~150 B | ~0.1 (admin only) | 60s TTL cache |
| S13 | `services/admin.ts` | 107-126 | `from('profiles').select(<10 cols>, {count:'exact'}).order().range(25)` | `listAdminUsers()` | ~25 rows / ~5 KB | ~0.1 (admin only) | Paginated, pageSize <= 25 |
| S14 | `services/admin.ts` | 136-147 | `from('analysis_usage').select('user_id, count').eq('month').in(user_ids)` | `listAdminUsers()` (usage join) | ~25 rows / ~600 B | ~0.1 (admin only) | Batched `IN` query for all page users |
| S15 | `services/admin.ts` | 202-206 | `from('profiles').select(<10 cols>).eq('id', target).maybeSingle()` | `getAdminUser()` | 1 row / ~300 B | ~0.1 (admin only) | Single user detail |
| S16 | `services/admin.ts` | 215-220 | `from('analysis_usage').select('count').eq('user_id').eq('month').maybeSingle()` | `getAdminUser()` (usage) | 1 row / ~60 B | ~0.1 (admin only) | |
| S17 | `services/admin.ts` | 276-285 | `from('profiles').update(...).select('id, email, plan, plan_expires_at').single()` | `updateUserPlan()` | 1 row / ~200 B | ~0.01 (admin action) | Clears profile cache |
| S18 | `services/admin.ts` | 348-353 | `from('profiles').update({is_banned,...}).select('id, email, is_banned').single()` | `setUserBanStatus()` | 1 row / ~200 B | ~0.01 (admin action) | Clears profile cache |
| S19 | `services/admin.ts` | 387-392 | `from('audit_log').insert({...})` | `insertAuditLog()` | 1 row / ~300 B | ~0.01 (admin action) | |
| S20 | `services/admin.ts` | 412-425 | `from('audit_log').select(<7 cols>, {count:'exact'}).order().range(25)` | `listAuditLog()` | ~25 rows / ~4 KB | ~0.1 (admin only) | Paginated |
| S21 | `services/admin.ts` | 454-468 | `from('profiles').select(<8 cols>).eq('id').maybeSingle()` | `isUserBanned()` cache miss | 1 row / ~250 B | 1 (on cache miss, then 60s TTL) | Used by `createRequireNotBanned` |
| S22 | `services/marketData.ts` | 395-397 | `from('candles').upsert(candles, {onConflict:'symbol,timeframe,ts'})` | `upsertCandles()` | N rows / ~80 B each | 0 (cron / tick only) | Per /tick run; 4x/day max |
| S23 | `services/marketData.ts` | 415-428 | `from('signals').select(...).eq('status','active').order().limit(1).maybeSingle()` | `saveSignalsFromEngine()` | 1 row / ~150 B | 0 (cron / tick only) | Per /tick run per symbol/tf |
| S24 | `services/marketData.ts` | 448-458 | `from('signals').insert({...})` | `saveSignalsFromEngine()` | 1 row / ~200 B | 0 (cron / tick only) | Per new setup only |
| S25 | `services/marketData.ts` | 531-537 | `from('candles').select('ts,open,high,low,close,volume').eq(...).order().limit(500)` | `tickFetchAndStore()` fallback (provider down) | ~500 rows / ~40 KB | 0 (cron / tick only; only on provider failure) | Stored candle fallback |
| S26 | `services/marketData.ts` | 505-506 | `from('candles').upsert(rows)` | `bootstrapCandles()` | N rows / ~80 B each | ~1 (first chart load per symbol/tf) | Only when series empty |
| S27 | `services/payments.ts` | 113-119 | `ensureProfile(supabase, user)` (profiles read) | `createInvoice()` | 1 row / ~300 B | ~0.01 (per invoice) | Reuses profile cache |
| S28 | `services/payments.ts` | 596-600 | `from('invoices').update({status:'expired'}).eq('status','pending').lt('expires_at')` | `createInvoice()` | N rows / ~60 B each | ~0.01 (per invoice) | Expires old pending invoices first |
| S29 | `services/payments.ts` | 607-619 | `from('invoices').insert({...}).select(<cols>).single()` | `createInvoice()` | 1 row / ~250 B | ~0.01 (per invoice) | Retries up to 10x on unique collision |
| S30 | `services/payments.ts` | 640-645 | `from('invoices').select(<cols>).eq('id').eq('user_id').maybeSingle()` | `getInvoiceForUser()` | 1 row / ~250 B | ~0.01 (per invoice check) | |
| S31 | `services/payments.ts` | 658-663 | `from('invoices').select(<cols>).eq('user_id').order().limit(10)` | `listInvoicesForUser()` | ~10 rows / ~2 KB | ~0.01 (per invoice list) | |
| S32 | `services/payments.ts` | ~671-705 | `from('profiles').select('id, plan, plan_expires_at').eq('id').maybeSingle()` + `update(...)` + `clearProfileCache(userId)` | `activatePaidPlan()` | 1 row / ~150 B | ~0.01 (per payment match) | **Clears profile cache** so plan change is immediate |
| S33 | `services/payments.ts` | ~870-900 | `from('invoices').select('id').in('status',['pending','expired']).limit(1)` | `runPaymentWatcher()` (pre-check) | 1 row / ~60 B | 0 (cron only; 92/day) | Skips explorer calls when no pending invoices |
| S34 | `services/payments.ts` | 804-811 | `from('payments').insert({...})` | `recordPaymentRow()` | 1 row / ~200 B | ~0.01 (per matched transfer) | |
| S35 | `services/payments.ts` | 883-888 | `from('invoices').select(<cols>).in('status',['pending','expired']).gte('created_at').order()` | `runPaymentWatcher()` | ~10-50 rows / ~5 KB | 0 (cron only; **skipped when no transfers**) | Only runs if `allTransfers.length > 0` |
| S36 | `services/payments.ts` | 897-901 | `from('payments').select('tx_hash').in(...)` + `from('invoices').select('tx_hash').in(...)` | `runPaymentWatcher()` (dedup check) | ~10-100 rows / ~2 KB | 0 (cron only; only if transfers exist) | Parallel reads |
| S37 | `services/payments.ts` | 932-939 | `from('invoices').update({status:'paid',tx_hash}).eq('id').eq('status','pending').is('tx_hash',null).select(<cols>).maybeSingle()` | `runPaymentWatcher()` (claim invoice) | 1 row / ~250 B | ~0.01 (per paid invoice) | Atomic claim |
| S38 | `services/payments.ts` | 991-995 | `from('invoices').update({status:'review',...}).eq('id').in('status',['pending','expired'])` | `runPaymentWatcher()` (flag review) | 1 row / ~150 B | ~0.01 (per review) | |
| S39 | `services/payments.ts` | 1015-1020 | `from('invoices').update({status:'expired'}).eq('status','pending').lte('expires_at').select('id')` | `runPaymentWatcher()` (expire overdue) | N rows / ~60 B each | 0 (cron only; once per run) | |
| S40 | `services/news.ts` | ~315-340 | `from('news_items').select('source, title, event_time').in('source', [...]).not('event_time', 'is', null)` | `pollNews()` (batched dedup for all calendar events) | ~20 rows / ~1 KB | 0 (cron only; 1 batched query) | Replaces ~20 per-item SELECTs |
| S41 | `services/news.ts` | ~345-355 | `from('news_items').insert(<batch>)` | `pollNews()` (calendar batch insert) | N rows / ~300 B each | 0 (cron only; only new events) | |
| S42 | `services/news.ts` | ~365-385 | `from('news_items').select('url').eq('source', source)` | `pollNews()` (batched dedup per RSS feed) | ~50 rows / ~2 KB | 0 (cron only; 1 query per feed) | Replaces ~50 per-item SELECTs |
| S43 | `services/news.ts` | ~395-405 | `from('news_items').insert(<batch>)` | `pollNews()` (RSS batch insert) | N rows / ~300 B each | 0 (cron only; only new items) | |
| S44 | `services/news.ts` | 426-439 | `from('news_items').select(<9 cols>, {count:'exact'}).order().overlaps/eq/gte` | `getNewsItems()` | ~50 rows / ~6 KB | ~1 (per `/api/news`; 5-min server cache) | Client caches too |
| S45 | `routes/candles.ts` | ~74-130 | `from('candles').select(<8 cols>).eq(symbol).eq('15m').order().limit(5000)` | `GET /api/candles` — GOLD only (XAUUSD) | ~300 rows / ~25 KB | **1 per symbol/timeframe, then shared cache until next tick** | No TTL; invalidated by cron tick; shared across all users; higher TFs aggregated from 15m in code |
| S46 | `routes/candles.ts` | ~145-190 | `fetchCryptoCandlesFromProvider()` → Binance/Coinbase REST (zero Supabase) | `GET /api/candles` — CRYPTO only (BTCUSDT, ETHUSDT) | ~300 rows / ~25 KB | **0 Supabase calls** | Fetched from exchange into shared TTL cache; TTL until next candle close (min 30s); capped at 500 candles |
| S47 | `routes/candles.ts` | ~105-140 | `bootstrapCandles()` → `from('candles').upsert(rows)` (XAUUSD only) | `GET /api/candles` (first load, empty series) | N rows / ~80 B each | ~1 (first load per symbol/tf) | Crypto skipped — never stored |
| S47 | `routes/analyze.ts` | 124 | `from('candles').select(...)` | `POST /api/analyze` | ~300 rows / ~25 KB | ~5 (Free quota/month) | Quota-gated; analysis only |
| S48 | `routes/analyze.ts` | 164 | `from('analyses').insert({...})` | `POST /api/analyze` | 1 row / ~400 B | ~5 (Free quota/month) | Saves analysis record |
| S49 | `routes/analyzeScreenshot.ts` | 173 | `from('analyses').insert({...})` | `POST /api/analyze-screenshot` | 1 row / ~400 B | ~5 (Free quota/month) | Saves analysis record |
| S52 | `routes/cron.ts` | 53 | `downgradeExpiredPlans(supabase)` → `from('profiles').update(...)` | `GET /api/cron/downgrade` | N rows / ~100 B each | 0 (daily cron) | |
| S53 | `routes/chat.ts` | — | None (uses NVIDIA NIM via llm.ts, no Supabase) | `POST /api/chat` | 0 B (no Supabase) | 0 | ✅ No Supabase calls — profile from 60s cache; LLM calls go to NVIDIA directly |

---

## 3. Client-Side (web/src) Supabase Call Sites

| # | File | Line(s) | Call | Trigger | Rows/Bytes | Calls/User/Day | Notes |
|---|------|---------|------|---------|------------|----------------|-------|
| W1 | `web/src/App.tsx` | 132 | `supabase.auth.getSession()` | App mount (session restore) | 1 session / ~200 B | 1 (on mount) | Not per-request; once per page load |
| W2 | `web/src/App.tsx` | 137 | `supabase.auth.onAuthStateChange()` | Auth state subscription | Event-driven | 0-1 (on sign-in/sign-out) | No HTTP call unless state changes |
| W3 | `web/src/App.tsx` | 157 | `supabase.auth.signOut()` | User signs out | 1 call | ~0.1 (per sign-out) | Rare |

**No `supabase.from()` calls anywhere in `web/src`.** ✅ All web data flows through `/api/*` routes.

**No `supabase.auth.getUser()`, `refreshSession()`, or token-refresh loops in client code.** ✅

**`autoRefreshToken: true`** is set on the client but only triggers on actual token expiry (Supabase handles rotation internally), not on a polling interval.

---

## 4. Cron Jobs & Per-Day Totals

| Cron Job | Endpoint | Frequency | Supabase Calls/Run | Est. Bytes/Run | Runs/Day | Bytes/Day |
|----------|----------|-----------|-------------------|----------------|----------|-----------|
| Tick | `GET /api/cron/tick` | Every 15m (92/day) | ~5 (15m candles upsert × 3 symbols + signals read/write) | ~25 KB | 92 | ~2.3 MB (cron cost, no user session) |
| Payments | `GET /api/cron/payments` | Every 15m | 1 (pre-check pending invoices) + ~8 when transfers exist | ~60 B / ~4 KB | 92 | ~0.1 MB (skips explorer when no pending invoices) |
| Downgrade | `GET /api/cron/downgrade` | Daily | 1 (profiles update; N expired rows) | ~1 KB | 1 | ~1 KB |
| News | `GET /api/cron/news` | **Hourly (recommended)** | 2 (batched dedup reads) + inserts | ~2 KB | 24 | ~0.05 MB |

**Constant cron cost (no users):** ~2.5 MB/day (down from ~5-6 MB).

---

## 5. Per-Active-User-Per-Day Estimate

| Component | Calls | Bytes | Notes |
|-----------|-------|-------|-------|
| Auth (JWT local, no Supabase) | 0 | 0 B | ✅ Fixed — was `getUser()` per request |
| Profile check (60s cache) | 1 | ~200 B | Cache miss once per 60s; rest served from memory |
| `/api/me` (60s server cache + HTTP cache) | 0-1 | ~200 B | First request per 60s window |
| `/api/candles` (no TTL, invalidated by tick) | 0-4 | ~25 KB | Shared per symbol/timeframe; 1 Supabase read per tick cycle |
| `/api/analyze` (quota-gated, DB direct) | 2 | ~25 KB | Free tier: 5/month (~0.17/day) |
| **Total per active user/day** | **~10** | **~0.25 MB** | Well within <= 1 MB target |

---

## 6. Top Offenders (Ranked)

| Rank | Offender | Before Fix | After Fix | Reduction |
|------|----------|------------|-----------|-----------|
| 1 | `supabase.auth.getUser()` per request | Every authenticated request (~30-60/user/day) | 0 (local JWT) | ~100% |
| 2 | Per-request `profiles` query for ban/super-admin | Every authenticated request (~30-60/user/day) | 1 per 60s per user (cache miss) | ~98% |
| 3 | Per-30s `candles` read per user | Every /api/candles request (~30/user/day) | 1 per symbol/timeframe per tick cycle (shared cache) | ~99% |
| 4 | Per-item news dedup SELECTs | ~70 per poll run | 2 batched queries per poll run | ~97% |
| 5 | `.select('*')` | None found | None | N/A (already clean) |
| 6 | Per-poll Supabase queries | None found | None | N/A (cron already minimal) |

---

## 7. Phase 0 Fixes Applied

1. **Local JWT verification** — `server/src/lib/jwt.ts` (`verifySupabaseJwt`) verifies Supabase HS256 access tokens via HMAC-SHA256. Replaced `supabase.auth.getUser(token)` in:
   - `server/src/middleware/auth.ts` `defaultVerifyToken()`
   - `server/src/middleware/adminAuth.ts` `requireAdminMfa()`
   
   **Before:** every authenticated API request → `GET /auth/v1/user` network call.
   **After:** JWT decoded and verified locally; `supabase.auth.getUser()` no longer called in request path.

2. **Profile cache (60s TTL)** — `server/src/lib/profileCache.ts` caches `plan`, `is_banned`, `is_super_admin`, `monthly_usage` per user. Wired into `ensureProfile()`, `requireSuperAdmin()`, `isUserBanned()`, `createRequireSuperAdmin()`, `createRequireNotBanned()`. Invalidated on plan change, ban change, and plan downgrade.

   **Before:** every authenticated request → Supabase profiles query.
   **After:** first request per user per 60s window hits Supabase; subsequent requests served from memory. Banned users still rejected within TTL.

3. **Per-request Supabase call counter** — `server/src/lib/supabaseCounter.ts` + middleware in `server/src/app.ts` logs `[supabase-calls] METHOD path N calls {table: N}` per request for measurement.

4. **Gzip compression** — `compression()` middleware already mounted in `app.ts`.

5. **Column selection** — All `.select()` calls use explicit columns; zero `.select('*')` anywhere.

6. **Cron batching** — Payments cron skips DB reads when `allTransfers.length === 0`. News and tick use batched reads/writes.

7. **Web: zero direct Supabase table calls** — All data through `/api/*` routes. `supabase.auth.getSession()` is mount-time session restore only.

---

## 8. Hand-Check for Owner

After deploying Phase 0:

1. Open Supabase Usage page → check egress after one idle day (cron only) and one normal test day (user activity).
2. Watch server stdout for `[supabase-calls]` log lines — authenticated requests should show 0-1 Supabase calls (profile cache hit = 0, miss = 1) instead of 2-3+.
3. Confirm no `.select('*')` anywhere: `grep -rn "select('\*')"` returns nothing.
4. Confirm no `auth.getUser(` in server request path: `grep -rn "auth.getUser(" server/src` returns only test files.

---

## 9. What Remains (Not Part of Phase 0)

- The constant cron cost (~2.5 MB/day from tick + news) is inherent to maintaining market data and cannot be reduced without reducing cron frequency or market coverage.
- No new Render services, no Supabase Realtime, no per-tick writes, no new polling loops (per free-tier rules).

---

## 10. Phase 0b Fixes Applied

1. **JWT iss/aud verification** — `server/src/lib/jwt.ts` now verifies `iss='supabase'` and `aud='authenticated'` claims in addition to `exp` and HMAC-SHA256 signature. `aal` is read from the token for MFA enforcement (`requireAdminMfa`). Tests added in `server/src/lib/jwt.test.ts` covering expired, wrong-secret, wrong-audience, wrong-issuer, and malformed tokens.

2. **Shared candle cache (no TTL)** — `server/src/routes/candles.ts` now uses one shared in-memory entry per symbol/timeframe (never per-user). No TTL — entries live until invalidated by the cron tick. `incrementSupabaseCalls('candles')` is called on every Supabase read. Cron tick (`server/src/routes/cron.ts`) invalidates per symbol/timeframe after storing fresh candles. Test added in `server/src/app.test.ts` verifying two users share one Supabase read.

3. **Quota enforcement reads DB directly** — `consumeAnalysisQuota()` already read/wrote `analysis_usage` from Supabase directly (not profile cache). `activatePaidPlan()` in `server/src/services/payments.ts` now calls `clearProfileCache(userId)` after updating the plan, so quota enforcement sees the new plan immediately instead of waiting up to 60s for TTL expiry.

4. **News cron batched dedup** — `server/src/services/news.ts` `pollNews()` now uses one batched SELECT for calendar event dedup (all sources at once) and one batched SELECT per RSS feed (all URLs at once), replacing ~70 per-item SELECTs with ~2 batched queries. Cron frequency recommendation changed from 15-30m to **hourly**.

5. **Tick stores 15m only** — `server/src/services/marketData.ts` `tickFetchAndStore()` now stores only 15m candles. Higher timeframes (1h, 4h, 1d) are aggregated from 15m data in code when served via `/api/candles`. Reduces Supabase writes per tick from ~4x to 1x per symbol.

6. **Payments skips explorer when no pending invoices** — `server/src/services/payments.ts` `runPaymentWatcher()` now checks for pending/expired invoices before making blockchain explorer calls. When none exist, explorer calls are skipped entirely.

## 10. Phase 0c: Zero Supabase for crypto candles

1. **Stop storing crypto candles** — `server/src/services/marketData.ts` `tickFetchAndStore()` and `bootstrapCandles()` no longer upsert BTCUSDT/ETHUSDT candles to Supabase. XAUUSD (gold) is still stored (Twelve Data rate-limited). Migration `007_delete_crypto_candles.sql` deletes existing crypto rows from `candles`.
2. **`GET /api/candles` crypto = zero Supabase calls** — `server/src/routes/candles.ts` crypto path fetches from Binance (data-api → main) with Coinbase fallback, into one shared in-memory cache per symbol/timeframe (never per-user). TTL expires at next candle close (min 30s). Cap 500 candles. Gzip via existing `compression()` middleware. Native Binance intervals (15m/1h/4h/1d) — no aggregation needed.
3. **Cron tick writes no crypto candles** — `tickFetchAndStore()` skips crypto upserts entirely. Cron cache invalidation only touches gold entries.
4. **Analyze for crypto** — `POST /api/analyze` and `/api/analyze-screenshot` remain quota-gated and server-side. Server fetches crypto candles itself from the memory cache/provider. Client candles are never trusted.
5. **Client crypto feed** — `web/src/lib/cryptoFeed.ts` fetches BTCUSDT/ETHUSDT directly from Binance (data-api → main) → Coinbase → `/api/candles` server fallback. Remembers working source per session. Region blocks (451/403) trigger automatic fallback. Gold still uses `/api/candles`. No API keys in browser.

## 11. Hand-Check for Owner

After deploying Phase 0c:

1. Watch server stdout for `[supabase-calls]` log lines — `/api/candles` for XAUUSD shows 1 call for the first user after a tick, then 0 (shared cache). `/api/candles` for BTCUSDT/ETHUSDT shows **0 calls** always (exchange direct).
2. Confirm no crypto rows in Supabase: `select count(*) from candles where symbol in ('BTCUSDT', 'ETHUSDT')` returns 0.
3. Confirm JWT verification works locally — no `auth.getUser(` in server request path: `grep -rn "auth.getUser(" server/src` returns only test files.
4. Confirm no `.select('*')` anywhere: `grep -rn "select('\*')"` returns nothing.
5. Verify `/api/candles?symbol=BTCUSDT&timeframe=1h` returns candles from exchange (not empty, not flat zero-range).
6. Load BTC and ETH on all four timeframes (15m, 1h, 4h, 1d) from phone on mobile data and Wi-Fi — confirm browser fetched from exchange directly (check DevTools Network tab for binance/coinbase URLs).
7. Confirm fallback works when exchange is blocked (region block returns Coinbase data or server fallback).
8. Verify news cron runs hourly (or adjust Render cron-job.org schedule accordingly).

9. **POST /api/chat**: confirm zero Supabase calls (check `[supabase-calls]` log lines show nothing for `/api/chat`). Confirm friendly error messages on provider failure (no raw JSON). Confirm rate limits work: cooldown (3s), daily cap (Free 20/Pro 60/Max 120).
