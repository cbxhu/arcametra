-- Arcametra Telegram channel access for Max plan subscribers
-- Paste and run in the Supabase SQL Editor.
-- Safe to re-run: uses IF NOT EXISTS / IF EXISTS patterns.

-- 1. Add Telegram channel access columns to profiles
alter table public.profiles
  add column if not exists telegram_channel_link text;

alter table public.profiles
  add column if not exists telegram_channel_link_created_at timestamptz;

alter table public.profiles
  add column if not exists telegram_channel_link_expires_at timestamptz;

-- 2. Allow authenticated users to read their own channel link (already covered by profiles_select_own)
--    Service-role (server) manages writes; no browser-write policy needed.

-- 3. Index for lookups by channel link (optional, helps admin audit)
create index if not exists profiles_telegram_channel_link_idx
  on public.profiles (telegram_channel_link)
  where telegram_channel_link is not null;

-- 4. Verify
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'profiles'
  and column_name in ('telegram_user_id', 'telegram_channel_link', 'telegram_channel_link_created_at', 'telegram_channel_link_expires_at')
order by ordinal_position;
