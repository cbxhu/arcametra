-- Arcametra migration 002: server-side profile trigger, backfill, and strict RLS
-- Paste and run in the Supabase SQL Editor (safe to re-run; does not modify 001_init.sql).

-- 1. Trigger function on auth.users AFTER INSERT to auto-create profiles with 30-day Pro trial
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, plan, plan_expires_at, trial_ends_at)
  values (
    new.id,
    coalesce(new.email, ''),
    'free',
    null,
    now() + interval '30 days'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Backfill profiles for any existing auth.users that do not yet have a profile row
insert into public.profiles (id, email, plan, plan_expires_at, trial_ends_at, created_at)
select
  u.id,
  coalesce(u.email, ''),
  'free',
  null,
  now() + interval '30 days',
  coalesce(u.created_at, now())
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

-- 3. Strengthen update protection so browser clients cannot alter plan, trial, or identity fields
create or replace function public.protect_profile_plan_fields()
returns trigger
language plpgsql
as $$
begin
  if current_user = 'authenticated'
     or current_setting('request.jwt.claim.role', true) = 'authenticated'
     or coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'authenticated'
  then
    new.id := old.id;
    new.email := old.email;
    new.plan := old.plan;
    new.plan_expires_at := old.plan_expires_at;
    new.trial_ends_at := old.trial_ends_at;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

drop trigger if exists before_profile_update_protect on public.profiles;
create trigger before_profile_update_protect
  before update on public.profiles
  for each row execute function public.protect_profile_plan_fields();

-- 4. Keep strict RLS: users can only SELECT their own row and UPDATE only harmless fields
alter table public.profiles enable row level security;

drop policy if exists profiles_insert_own on public.profiles;
drop policy if exists profiles_delete_own on public.profiles;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

revoke insert, update, delete on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (telegram_user_id) on public.profiles to authenticated;

-- Quota rows are read-only to browser clients; only server/service_role writes analysis_usage
alter table public.analysis_usage enable row level security;
revoke insert, update, delete on public.analysis_usage from anon, authenticated;
grant select on public.analysis_usage to authenticated;
