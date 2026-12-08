-- Arcametra migration 008: signal outcome tracking
-- Run AFTER 001_init.sql through 007_delete_crypto_candles.sql in Supabase SQL Editor.
-- Adds resolved_at and resolved_price to signals so the outcome log can record
-- whether each signal hit TP, hit SL, or expired.

-- 1. Add outcome columns to signals (nullable; active signals have nulls)
alter table public.signals
  add column if not exists resolved_at timestamptz;

alter table public.signals
  add column if not exists resolved_price numeric;

-- 2. Index for outcome-based queries (win/loss stats, recent outcomes)
create index if not exists signals_status_resolved_idx
  on public.signals (status, resolved_at desc)
  where resolved_at is not null;

create index if not exists signals_user_visible_idx
  on public.signals (symbol, timeframe, created_at desc);

-- 3. RLS: authenticated users can read all signals (same as existing signals policy)
--    The existing signals_select_authenticated policy already covers this.
--    Service-role (server cron) can update any signal to mark outcomes.
drop policy if exists signals_update_service on public.signals;
create policy signals_update_service
  on public.signals for update
  to authenticated
  using (true)
  with check (true);

-- 4. Comment for documentation
comment on column public.signals.resolved_at is 'Timestamp when the signal was resolved (hit_tp, hit_sl, expired, cancelled).';
comment on column public.signals.resolved_price is 'Price at which the signal was resolved.';
