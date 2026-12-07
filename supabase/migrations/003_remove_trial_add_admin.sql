-- Arcametra migration 003: remove free trial, add super_admin, cleanup non-profile data
-- Run AFTER 001_init.sql and 002_profile_trigger.sql in Supabase SQL Editor.

-- 0. Allow trial_ends_at to be NULL (free users have no trial end)
alter table public.profiles
  alter column trial_ends_at drop not null,
  alter column trial_ends_at drop default;

-- 1. Update handle_new_user trigger to NOT give a free trial (plan = 'free', trial_ends_at = NULL)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, plan, trial_ends_at)
  values (
    new.id,
    coalesce(new.email, ''),
    'free',
    null
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 2. Remove trial_ends_at from existing profiles (keep plan and plan_expires_at)
update public.profiles
set trial_ends_at = null
where trial_ends_at is not null;

-- 3. Add is_super_admin flag to profiles (set on the specific email)
alter table public.profiles add column if not exists is_super_admin boolean not null default false;

update public.profiles
set is_super_admin = true
where lower(email) = 'accemulatorgaming@gmail.com';

-- Also populate the existing admin table when that auth user already exists.
insert into public.admins (user_id, role, permissions)
select p.id, 'super_admin', '[]'::jsonb
from public.profiles p
where p.is_super_admin = true
on conflict (user_id) do update
set role = excluded.role,
    permissions = excluded.permissions;

-- 4. Create a view for admin checks (service-role uses this)
create or replace view public.v_admin_users as
select id, email, is_super_admin
from public.profiles
where is_super_admin = true;

-- 5. Cleanup non-profile data (candles, analyses, usage, signals, news, invoices, payments)
-- Keep profiles table intact.
truncate table public.candles, public.analyses, public.analysis_usage, public.signals,
  public.news_items, public.invoices, public.payments
restart identity cascade;

-- 6. Add index for admin checks
create index if not exists profiles_super_admin_idx on public.profiles (is_super_admin) where is_super_admin = true;