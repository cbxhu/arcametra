-- Migration 013 (fixed): Telegram account linking
-- Single-use link codes. Safe to re-run.

-- 1. Table for single-use Telegram link codes
create table if not exists public.telegram_link_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,                 -- SHA-256 hex of the random code
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (user_id)                         -- one active code per user at a time
);

-- The bot endpoint looks codes up by hash, so make that lookup fast and unique.
create unique index if not exists telegram_link_codes_code_hash_idx
  on public.telegram_link_codes (code_hash);

-- Plain index (a partial index with "where expires_at > now()" is rejected by
-- Postgres because now() is not immutable).
create index if not exists telegram_link_codes_expires_at_idx
  on public.telegram_link_codes (expires_at);

-- 2. RLS: service_role only (no policies for anon/authenticated)
alter table public.telegram_link_codes enable row level security;

-- 3. Cleanup function (call from a cron or the server)
create or replace function public.cleanup_expired_telegram_link_codes()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count integer;
begin
  delete from public.telegram_link_codes
  where expires_at < now();
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

-- Lock the function down so it can't be called through the public API.
revoke all on function public.cleanup_expired_telegram_link_codes() from public, anon, authenticated;
grant execute on function public.cleanup_expired_telegram_link_codes() to service_role;

-- 4. Verify
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'telegram_link_codes'
order by ordinal_position;
