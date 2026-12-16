-- Migration 013: Telegram account linking
-- Creates table for single-use link codes and adds bot secret to env

-- 1. Table for single-use Telegram link codes
create table if not exists public.telegram_link_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null, -- SHA-256 hex of the random code
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (user_id) -- one active code per user at a time
);

create index if not exists telegram_link_codes_user_id_idx
  on public.telegram_link_codes (user_id);

create index if not exists telegram_link_codes_expires_at_idx
  on public.telegram_link_codes (expires_at)
  where expires_at > now();

-- 2. Enable RLS (service_role only - no authenticated policies)
alter table public.telegram_link_codes enable row level security;

-- No policies for authenticated users - only service_role can access

-- 3. Function to clean up expired codes (can be called by cron)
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

-- 4. Verify
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'telegram_link_codes'
order by ordinal_position;