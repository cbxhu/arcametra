-- Arcametra migration 011: Cleanup deprecated columns and tables
-- Run AFTER 010_calendar_snapshot.sql in Supabase SQL Editor.
--
-- This migration removes:
-- 1. Deprecated trial_ends_at column from profiles (trial system removed in 003)
-- 2. Deprecated admin_notes column from profiles (never used, always returns null)
-- 3. Crypto payment tables (invoices, payments) - replaced by Razorpay
-- 4. Adds missing columns that are referenced by current code but may be missing
--
-- Safe to re-run: uses IF NOT EXISTS / IF EXISTS patterns.

-- ============================================================================
-- 1. CLEANUP PROFILES TABLE
-- ============================================================================

-- Remove trial_ends_at (trial system removed, column is always NULL)
alter table public.profiles
  drop column if exists trial_ends_at;

-- Remove admin_notes (never used, always returns null in admin service)
alter table public.profiles
  drop column if exists admin_notes;

-- Ensure all columns referenced by current code exist
-- (These should already exist from previous migrations, but safe to add)
alter table public.profiles
  add column if not exists is_super_admin boolean not null default false;

alter table public.profiles
  add column if not exists is_banned boolean not null default false;

alter table public.profiles
  add column if not exists banned_at timestamptz;

alter table public.profiles
  add column if not exists banned_reason text;

alter table public.profiles
  add column if not exists updated_at timestamptz not null default now();

alter table public.profiles
  add column if not exists telegram_user_id bigint unique;

alter table public.profiles
  add column if not exists telegram_channel_link text;

alter table public.profiles
  add column if not exists telegram_channel_link_created_at timestamptz;

alter table public.profiles
  add column if not exists telegram_channel_link_expires_at timestamptz;

-- Indexes for the above columns
create index if not exists profiles_super_admin_idx on public.profiles (is_super_admin) where is_super_admin = true;
create index if not exists profiles_is_banned_idx on public.profiles (is_banned) where is_banned = true;
create index if not exists profiles_email_idx on public.profiles (email);
create index if not exists profiles_telegram_channel_link_idx
  on public.profiles (telegram_channel_link) where telegram_channel_link is not null;

-- ============================================================================
-- 2. REMOVE CRYPTO PAYMENT TABLES (replaced by Razorpay)
-- ============================================================================

-- Drop invoices table (crypto invoices)
drop table if exists public.invoices cascade;

-- Drop payments table (detected crypto payments)
drop table if exists public.payments cascade;

-- ============================================================================
-- 3. CLEANUP ANALYSIS_USAGE TABLE
-- ============================================================================

-- The analysis_usage table stores monthly counts. Current plan limits:
-- Free: 3 analyses/day (not monthly - daily quota tracked in-memory)
-- Pro: 350/month
-- Max: unlimited
--
-- Keep the table but the monthly limit check is now done in-memory for Free tier.
-- The table is still used for Pro/Max monthly tracking.

-- No changes needed to analysis_usage structure.

-- ============================================================================
-- 4. CLEANUP CANDLES TABLE
-- ============================================================================

-- Current timeframes: 1m, 15m, 1h, 4h, 1d
-- The constraint in 001_init.sql only allows 15m, 1h, 4h, 1d
-- Need to add '1m' to the constraint
alter table public.candles
  drop constraint if exists candles_timeframe_check;

alter table public.candles
  add constraint candles_timeframe_check
  check (timeframe in ('1m', '15m', '1h', '4h', '1d'));

-- ============================================================================
-- 5. CLEANUP SIGNALS TABLE
-- ============================================================================

-- Current timeframes: 1m, 15m, 1h, 4h, 1d
-- The constraint in 001_init.sql only allows 15m, 1h, 4h, 1d
-- Need to add '1m' to the constraint
alter table public.signals
  drop constraint if exists signals_timeframe_check;

alter table public.signals
  add constraint signals_timeframe_check
  check (timeframe in ('1m', '15m', '1h', '4h', '1d'));

-- ============================================================================
-- 6. CLEANUP ANALYSES TABLE
-- ============================================================================

-- Current timeframes: 1m, 15m, 1h, 4h, 1d
-- The constraint in 001_init.sql only allows 15m, 1h, 4h, 1d
-- Need to add '1m' to the constraint
alter table public.analyses
  drop constraint if exists analyses_timeframe_check;

alter table public.analyses
  add constraint analyses_timeframe_check
  check (timeframe in ('1m', '15m', '1h', '4h', '1d'));

-- ============================================================================
-- 7. RAZORPAY SUBSCRIPTION TABLES (NEW)
-- ============================================================================

-- Subscriptions table for Razorpay subscription management
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  razorpay_subscription_id text unique not null,
  razorpay_plan_id text not null,           -- 'pro_monthly' or 'max_monthly'
  tier text not null check (tier in ('pro', 'max')),
  status text not null default 'created' check (status in ('created', 'authenticated', 'active', 'cancelled', 'expired', 'halted', 'paused')),
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  cancel_at_period_end boolean default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists subscriptions_user_idx on public.subscriptions (user_id);
create index if not exists subscriptions_razorpay_id_idx on public.subscriptions (razorpay_subscription_id);
create index if not exists subscriptions_status_idx on public.subscriptions (status);

-- Invoices table for Razorpay invoices (downloadable by users and admins)
create table if not exists public.razorpay_invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  razorpay_invoice_id text unique not null,
  razorpay_payment_id text,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  amount integer not null,                  -- in paise
  currency text not null default 'INR',
  status text not null check (status in ('paid', 'failed', 'pending', 'expired')),
  invoice_url text,                         -- Razorpay hosted invoice PDF
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists razorpay_invoices_user_idx on public.razorpay_invoices (user_id, created_at desc);
create index if not exists razorpay_invoices_razorpay_id_idx on public.razorpay_invoices (razorpay_invoice_id);

-- ============================================================================
-- 8. RLS FOR NEW TABLES
-- ============================================================================

-- Subscriptions: users can read their own, service-role manages writes
alter table public.subscriptions enable row level security;

drop policy if exists subscriptions_select_own on public.subscriptions;
create policy subscriptions_select_own
  on public.subscriptions for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists subscriptions_service_role on public.subscriptions;
create policy subscriptions_service_role
  on public.subscriptions for all
  to service_role
  using (true)
  with check (true);

-- Razorpay invoices: users can read their own, service-role manages writes
alter table public.razorpay_invoices enable row level security;

drop policy if exists razorpay_invoices_select_own on public.razorpay_invoices;
create policy razorpay_invoices_select_own
  on public.razorpay_invoices for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists razorpay_invoices_service_role on public.razorpay_invoices;
create policy razorpay_invoices_service_role
  on public.razorpay_invoices for all
  to service_role
  using (true)
  with check (true);

-- ============================================================================
-- 8. UPDATED_AT TRIGGERS FOR NEW TABLES
-- ============================================================================

create or replace function public.set_subscriptions_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists subscriptions_updated_at on public.subscriptions;
create trigger subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function public.set_subscriptions_updated_at();

create or replace function public.set_razorpay_invoices_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists razorpay_invoices_updated_at on public.razorpay_invoices;
create trigger razorpay_invoices_updated_at
  before update on public.razorpay_invoices
  for each row execute function public.set_razorpay_invoices_updated_at();

-- ============================================================================
-- 9. VERIFY FINAL SCHEMA
-- ============================================================================

-- Verify profiles columns
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'profiles'
order by ordinal_position;

-- Verify new tables exist
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in ('subscriptions', 'razorpay_invoices', 'calendar_snapshot')
order by table_name;

-- Verify dropped tables are gone
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in ('invoices', 'payments');