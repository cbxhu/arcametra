-- Arcametra migration 004: admin user management fields and RLS policies
-- Run AFTER 001_init.sql, 002_profile_trigger.sql, and 003_remove_trial_add_admin.sql in Supabase SQL Editor.

-- 1. Add ban fields to profiles (nullable by default; no trial leftovers)
alter table public.profiles add column if not exists is_banned boolean not null default false;
alter table public.profiles add column if not exists banned_at timestamptz;
alter table public.profiles add column if not exists banned_reason text;

create index if not exists profiles_is_banned_idx on public.profiles (is_banned) where is_banned = true;
create index if not exists profiles_email_idx on public.profiles (email);

-- 2. Allow service-role (and admin checks) to read all profiles
--    Browser clients still only SELECT their own row via profiles_select_own.
drop policy if exists admins_select_all on public.profiles;
create policy admins_select_all
  on public.profiles for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p2
      where p2.id = auth.uid() and p2.is_super_admin = true
    )
  );

drop policy if exists admins_update_all on public.profiles;
create policy admins_update_all
  on public.profiles for update
  to authenticated
  using (
    exists (
      select 1 from public.profiles p2
      where p2.id = auth.uid() and p2.is_super_admin = true
    )
  )
  with check (
    exists (
      select 1 from public.profiles p2
      where p2.id = auth.uid() and p2.is_super_admin = true
    )
  );

-- 3. Admin roles table: super admins can manage admins, audit log readable by admins
drop policy if exists admins_manage_own on public.admins;
create policy admins_manage_own
  on public.admins for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p2
      where p2.id = auth.uid() and p2.is_super_admin = true
    )
  )
  with check (
    exists (
      select 1 from public.profiles p2
      where p2.id = auth.uid() and p2.is_super_admin = true
    )
  );

drop policy if exists audit_log_select_admin on public.audit_log;
create policy audit_log_select_admin
  on public.audit_log for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p2
      where p2.id = auth.uid() and p2.is_super_admin = true
    )
  );

-- 4. Super admins can insert audit log entries
drop policy if exists audit_log_insert_admin on public.audit_log;
create policy audit_log_insert_admin
  on public.audit_log for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p2
      where p2.id = auth.uid() and p2.is_super_admin = true
    )
  );

-- 5. Add updated_at trigger support on profiles (optional convenience)
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_profiles_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_profiles_updated_at();
