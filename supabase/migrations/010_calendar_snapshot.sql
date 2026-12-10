-- Arcametra migration 010: Calendar snapshot persistence
-- Run AFTER 009_admin_phase1.sql in Supabase SQL Editor.
--
-- Persists the last-good ForexFactory calendar snapshot in a single Supabase row
-- so it survives Render cold starts (free tier sleeps). Read only when in-memory
-- snapshot is empty; upsert at most once every 60 minutes.

-- 1. Create the calendar_snapshot table (single row)
create table if not exists public.calendar_snapshot (
  id int primary key check (id = 1),
  snapshot_json jsonb not null,
  last_refreshed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Enable RLS (service-role only; browsers never read this table)
alter table public.calendar_snapshot enable row level security;

-- 3. Policy: service role can do everything (server-side only)
drop policy if exists "Service role full access on calendar_snapshot" on public.calendar_snapshot;
create policy "Service role full access on calendar_snapshot"
  on public.calendar_snapshot
  for all
  to service_role
  using (true)
  with check (true);

-- 4. Policy: no access for authenticated or anon roles
drop policy if exists "No public access to calendar_snapshot" on public.calendar_snapshot;
create policy "No public access to calendar_snapshot"
  on public.calendar_snapshot
  for all
  to authenticated, anon
  using (false)
  with check (false);

-- 5. updated_at trigger
create or replace function public.set_calendar_snapshot_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists calendar_snapshot_updated_at on public.calendar_snapshot;
create trigger calendar_snapshot_updated_at
  before update on public.calendar_snapshot
  for each row execute function public.set_calendar_snapshot_updated_at();

-- 6. Insert initial empty row
insert into public.calendar_snapshot (id, snapshot_json, last_refreshed_at)
values (1, '{"events":[],"count":0}'::jsonb, now())
on conflict (id) do nothing;
