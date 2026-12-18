# Arcametra Setup Guide (Dashboard Steps Only)

Follow these steps in order from any web browser. Every service below uses a **free tier**.

---

## 1. GitHub Repository
1. Create a new repository on GitHub (e.g., `arcametra`).
2. Push this codebase to the `main` branch. Render and Vercel will auto-deploy whenever `main` is updated.

---

## 2. Supabase (Database + Auth)
1. Go to [supabase.com](https://supabase.com), create a free account, and create a new project (choose a strong database password).
2. Open **SQL Editor** in the Supabase dashboard, click **New query**, paste the entire contents of `supabase/migrations/001_init.sql`, and click **Run**. Then run `supabase/migrations/002_profile_trigger.sql` in a new query to ensure the `auth.users` profile trigger, existing-user backfill, and strict `profiles`/`analysis_usage` RLS grants are applied.
3. Go to **Project Settings → API** (or **API Keys**) and copy:
   - **Project URL** → `SUPABASE_URL` / `VITE_SUPABASE_URL`
   - **anon public** / **Publishable** key → `VITE_SUPABASE_ANON_KEY`
   - **service_role** (click **Reveal**) / **Secret** key → `SUPABASE_SERVICE_ROLE_KEY` (keep secret; Render server only — do **not** paste the `anon` / publishable key here or profile writes will fail with a row-level security error)

### 2a. Gmail App Password (for Email OTP Signup)
1. In your Google Account (**Security → 2-Step Verification → App passwords**), generate an App Password for "Mail".
2. In Supabase Dashboard → **Project Settings → Authentication → SMTP Settings**, enable **Custom SMTP**:
   - **Sender email**: your Gmail address
   - **Host**: `smtp.gmail.com`
   - **Port**: `465`
   - **Username**: your Gmail address
   - **Password**: the 16-character Gmail App Password
3. In Supabase Dashboard → **Authentication → Email Templates**, make sure these three templates include `{{ .Token }}`:
   - **Confirm signup** — used when a new email+password account needs email confirmation before first sign-in.
   - **Magic Link** — used for email OTP sign-in/sign-up (6-digit code).
   - **Reset password** — used for the forgot-password flow (sends a reset link so the user can set a new password).
   Example body: `Your Arcametra code is: {{ .Token }}` or `Reset your password: {{ .ConfirmationURL }}`.
4. In Supabase Dashboard → **Authentication → Sign In / Providers** (and **User Signups**), ensure **Email** provider and **Allow new users to sign up** are enabled.
5. **(Required) Under Authentication → URL Configuration**, set **Site URL** to your Vercel URL (e.g., `https://<your-vercel-app>.vercel.app`) and add these **Additional Redirect URLs**:
   - `https://<your-vercel-app>.vercel.app/login`
   - `https://<your-vercel-app>.vercel.app/analysis`
   - `https://<your-vercel-app>.vercel.app/profile`
   - `https://<your-vercel-app>.vercel.app/news`
   - `https://<your-vercel-app>.vercel.app/plans`
   - `https://<your-vercel-app>.vercel.app/admin`
   
   Without this, password reset links and OAuth callbacks will redirect to `localhost` instead of your production app.
6. **(Optional) Under Authentication → Email Templates → Reset password**, set the **Redirect URL** to your Vercel login page (e.g., `https://<your-vercel-app>.vercel.app/login`) so users return to sign-in after resetting their password.

### 2b. Google Sign-In
1. Go to [console.cloud.google.com](https://console.cloud.google.com) → **APIs & Services → Credentials → Create Credentials → OAuth client ID** (Web application).
2. Under **Authorized redirect URIs**, add the callback URL shown in Supabase (**Authentication → Providers → Google**), e.g.:
   `https://<your-project-ref>.supabase.co/auth/v1/callback`
3. Copy the **Client ID** and **Client Secret** into Supabase **Authentication → Providers → Google** and toggle it **Enabled**.
4. In Supabase **Authentication → URL Configuration**, set **Site URL** to your Vercel URL (once deployed) and add `http://localhost:5173` for local testing.

---

## 3. Render (Backend Server)
1. Go to [render.com](https://render.com) → **New + → Web Service** and connect your GitHub repo.
2. Configure:
   - **Root Directory**: `server`
   - **Region**: Choose a **non-US region** (e.g., **Frankfurt** or **Singapore**) so Binance public market-data requests are not geo-blocked.
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm start`
   - **Instance Type**: **Free**
3. Under **Environment Variables**, start by setting these for Step 1:
   - `NODE_ENV` = `production`
   - `SUPABASE_URL` = your Supabase Project URL
   - `SUPABASE_SERVICE_ROLE_KEY` = your Supabase `service_role` key
   - `ALLOWED_ORIGIN` = your Vercel frontend URL (you can add it right after step 4, e.g., `https://arcametra.vercel.app`)
   - `CRON_SECRET` = any long random string (generate one with at least 32 characters; paste only the raw value with no quotes or `CRON_SECRET=` prefix, and click **Save, rebuild, and deploy** after editing Render env vars)
4. Deploy and test `https://<your-render-service>.onrender.com/health` in your browser. It should return HTTP `200` with `"supabase":"connected"`.

---

## 4. Vercel (Frontend Web App)
1. Go to [vercel.com](https://vercel.com) → **Add New → Project** and import your GitHub repo.
2. Configure:
   - **Root Directory**: `web`
   - **Framework Preset**: `Vite`
3. Add **Environment Variables** (only public values):
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase `anon public` key
   - `VITE_API_URL` = your Render URL (e.g., `https://arcametra-server.onrender.com`, no trailing slash)
4. Deploy, then copy the live Vercel URL back into Render's `ALLOWED_ORIGIN` and Supabase's **Site URL**.

---

## 5. External Keys & Services (Needed for Steps 3–9)
Add these to **Render → Environment Variables** as we reach each build step:

1. **Twelve Data (Step 3 — XAUUSD candles)**
   - Sign up at [twelvedata.com](https://twelvedata.com) (Free plan: 8 req/min, 800/day). Copy API key → `TWELVEDATA_API_KEY`.
   - Crypto candles (`BTCUSDT` and `ETHUSDT`) use public Binance data with Coinbase fallback and do not need a market-data API key.
   - If the database has no candles yet, the first authenticated crypto chart request bootstraps that selected series; cron `/tick` should still be configured to keep all markets fresh.
   - Note: Verify Twelve Data's commercial-use terms before launching paid plans.
2. **cron-job.org (Steps 3 & 6 — Keep-alive & polling)**
   - Create a free account at [cron-job.org](https://cron-job.org).
   - Add a job every **15 minutes** calling `GET https://<your-render-url>/tick` with header `x-cron-secret: <CRON_SECRET>`.
3. **Super Admin (Step 7)**
   - `SUPER_ADMIN_EMAIL` = your admin login email address.
   - Enable 2FA (TOTP) on your admin account in Supabase Auth when Step 7 is ready.
4. **Telegram Bot & Max Group (Step 8)**
   - Message `@BotFather` on Telegram, run `/newbot`, and copy the token → `TELEGRAM_BOT_TOKEN`.
   - Create a **private Telegram Group** (not a channel), add your bot as an **Administrator** (with permission to invite and ban users), obtain the group chat ID (starts with `-100...`), and set → `TELEGRAM_MAX_CHAT_ID`.
5. **LLM configuration (NVIDIA NIM only)**
    - In **Render → your server service → Environment**, configure:
      - `NVIDIA_API_KEY` = first NVIDIA NIM key
      - `NVIDIA_API_KEY_2` = second NVIDIA NIM key
      - `NVIDIA_API_KEY_3` = third NVIDIA NIM key
      - `NVIDIA_BASE_URL` = https://integrate.api.nvidia.com/v1
      - `NVIDIA_TEXT_MODEL` = nvidia/nemotron-3-ultra-550b-a55b
      - `NVIDIA_VISION_MODEL` = your enabled NVIDIA vision model (currently meta/llama-3.2-90b-vision-instruct)
      - `LLM_DAILY_CAP` = 300 (optional; shared across server-side AI features)
    - Keep all keys on Render. Never put them in Vercel, `web/.env`, `VITE_*` variables, the browser, or git.
    - The server rotates to the next NVIDIA key only when NVIDIA rejects a key for authentication. A 404 is a model/endpoint configuration error; a 429 is treated as a rate limit and does not trigger key rotation.
    - AI Chat calls the authenticated server `/api/chat` endpoint. The server loads the full `knowledge/arcametra.md` file as its system prompt; update that file to change the assistant's product knowledge and ICT/SMC educational reference.
    - Deep Analysis uses the deterministic engine's supplied output and multi-timeframe evidence. The language model explains the evidence; it must not create or change a trade setup or invent missing prices/patterns.
    - Chat limits: Free 10/day, Pro 25/day, Max 40/day. Super admins bypass chat caps; a shared `LLM_DAILY_CAP` also applies.
6. **News API (Step 9 — Optional)**
   - If a free news API tier is chosen alongside RSS feeds, set `NEWS_API_KEY`.
