# Arcametra

Trading signals, deterministic ICT/SMC chart analysis, and macro news tracking for **XAUUSD**, **BTCUSDT**, and **ETHUSDT** (with crude oil covered in the macro news feed only).

## Repo Layout

- `SPEC.md` — Source-of-truth build specification
- `PROGRESS.md` — Current build step status and handoff notes
- `SETUP.md` — Browser dashboard setup checklist (Supabase, Render, Vercel, API keys)
- `supabase/migrations/001_init.sql` — Postgres schema, triggers, and Row Level Security policies
- `server/` — Node.js + TypeScript + Express API server (deployed on Render)
- `web/` — Vite + React + TypeScript frontend (deployed on Vercel)

## Local Development

### Server
```bash
cd server
cp .env.example .env
npm install
npm run dev
```

### Web
```bash
cd web
cp .env.example .env
npm install
npm run dev
```

> **Disclaimer:** Arcametra provides technical market-structure tools and informational summaries only. Not financial advice.
