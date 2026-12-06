# Arcametra Build Progress

## Stack & Initial Scope Decisions (Confirmed with Owner)
- **Server (`server/`)**: Node.js + TypeScript + Express
- **Web (`web/`)**: Vite + React + TypeScript
- **Initial Chart/Signal Markets**: `XAUUSD`, `BTCUSDT`, `ETHUSDT` (Crude oil in news feed only)

---

## Current Status: Step 1 (Code Ready — Awaiting Human Setup Verification)

### Step 1: Repo skeleton, `/health`, Supabase connection, env handling
- **What was done:**
  - Copied the build specification verbatim to `SPEC.md`.
  - Created `supabase/migrations/001_init.sql` with all 10 tables (`profiles`, `candles`, `analyses`, `analysis_usage`, `signals`, `news_items`, `invoices`, `payments`, `admins`, `audit_log`), indexes, `handle_new_user` 30-day Pro trial trigger, `protect_profile_plan_fields` trigger, and RLS policies.
  - Scaffolded `server/` (TypeScript + Express, `0.0.0.0:$PORT`, CORS via `ALLOWED_ORIGIN`, `GET /health` checking Supabase connectivity, `.env.example`, and unit tests).
  - Scaffolded `web/` (Vite + React + TypeScript, `.env.example`, mobile-first shell checking `/health`, disclaimer footer).
  - Created `SETUP.md`, `README.md`, `.gitignore`, and `PROGRESS.md`.
- **What is next:**
  - Owner runs human-only setup steps 1–4 in `SETUP.md` (push to GitHub, run `001_init.sql` in Supabase, deploy `server/` on Render and `web/` on Vercel) and confirms Step 1's done check: `GET /health` returns HTTP `200` on the deployed Render URL with `"supabase":"connected"`.
  - Once Step 1's done check passes, begin **Step 2: Auth (email code, Google), profiles, plan and quota checks**.
- **Open problems / blockers:**
  - Step 1's "done" check requires live Supabase and Render deployment (human-only dashboard tasks).
