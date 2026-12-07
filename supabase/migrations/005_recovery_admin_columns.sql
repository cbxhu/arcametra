-- Arcametra migration 005: recovery - ensure admin/ban columns exist (safe to re-run)
-- Run in Supabase SQL Editor if you were locked out after the admin dashboard changes.
-- All statements use IF NOT EXISTS / add column if not exists so re-running is safe.

-- 1. Ensure super_admin and ban columns exist on profiles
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

-- 2. Indexes
create index if not exists profiles_super_admin_idx on public.profiles (is_super_admin) where is_super_admin = true;
create index if not exists profiles_is_banned_idx on public.profiles (is_banned) where is_banned = true;
create index if not exists profiles_email_idx on public.profiles (email);

-- 3. RLS: service-role/admin can read all profiles (browser clients still only see their own)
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

-- 4. Admins table policies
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

-- 5. Audit log policies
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

-- 6. updated_at trigger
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
