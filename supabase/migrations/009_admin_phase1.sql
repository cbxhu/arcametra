-- Arcametra migration 009: Admin Phase 1 - foundation, permissions, audit enhancements
-- Run AFTER 008_signal_outcomes.sql in Supabase SQL Editor.

-- 1. Add admin-specific columns to profiles for trial tracking and admin notes
alter table public.profiles add column if not exists trial_ends_at timestamptz;
alter table public.profiles add column if not exists admin_notes text;

-- 2. Add updated_at to admins table if not exists
alter table public.admins add column if not exists updated_at timestamptz not null default now();

-- 3. Create updated_at trigger for admins
create or replace function public.set_admins_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists admins_updated_at on public.admins;
create trigger admins_updated_at
  before update on public.admins
  for each row execute function public.set_admins_updated_at();

-- 4. Add columns to audit_log for enhanced tracking
alter table public.audit_log add column if not exists ip_address inet;
alter table public.audit_log add column if not exists reason text;

-- 5. Add index for audit_log filtering
create index if not exists audit_log_admin_idx on public.audit_log (admin_id);
create index if not exists audit_log_action_idx on public.audit_log (action);
create index if not exists audit_log_created_idx on public.audit_log (created_at desc);

-- 6. Create view for admin user lookup with permissions
create or replace view public.v_admin_permissions as
select
  a.user_id,
  a.role,
  a.permissions,
  p.email,
  p.is_super_admin
from public.admins a
join public.profiles p on p.id = a.user_id;

-- 7. RLS Policies for admin tables (service-role only - no anon/authenticated access)
-- admins table: only super admins can manage
drop policy if exists admins_manage_super on public.admins;
create policy admins_manage_super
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

-- audit_log: only super admins can select/insert
drop policy if exists audit_log_select_super on public.audit_log;
create policy audit_log_select_super
  on public.audit_log for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p2
      where p2.id = auth.uid() and p2.is_super_admin = true
    )
  );

drop policy if exists audit_log_insert_super on public.audit_log;
create policy audit_log_insert_super
  on public.audit_log for insert
  to authenticated
  with check (
    exists (
      select 1 from public.profiles p2
      where p2.id = auth.uid() and p2.is_super_admin = true
    )
  );

-- 8. Function to check if a user has a specific admin permission
create or replace function public.has_admin_permission(
  p_user_id uuid,
  p_permission text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_permissions jsonb;
  v_is_super_admin boolean;
begin
  -- Check if super admin
  select is_super_admin into v_is_super_admin
  from public.profiles
  where id = p_user_id;
  
  if v_is_super_admin then
    return true;
  end if;
  
  -- Check admin permissions
  select permissions into v_permissions
  from public.admins
  where user_id = p_user_id;
  
  if v_permissions is null then
    return false;
  end if;
  
  return v_permissions ? p_permission;
end;
$$;

-- 9. Function to check super admin by email (for SUPER_ADMIN_EMAIL env var)
create or replace function public.is_super_admin_email(p_email text)
returns boolean
language sql
security definer
as $$
  select exists (
    select 1 from public.profiles
    where lower(email) = lower(p_email)
    and is_super_admin = true
  );
$$;

-- 10. Create a view for admin overview stats (cached aggregate)
create or replace view public.v_admin_overview as
select
  (select count(*) from public.profiles where plan = 'free') as users_free,
  (select count(*) from public.profiles where plan = 'pro') as users_pro,
  (select count(*) from public.profiles where plan = 'max') as users_max,
  (select count(*) from public.profiles where created_at >= now() - interval '24 hours') as signups_24h,
  (select count(*) from public.profiles where created_at >= now() - interval '7 days') as signups_7d,
  (select count(*) from public.profiles 
   where trial_ends_at is not null and trial_ends_at > now()) as active_trials,
  (select count(*) from public.profiles 
   where trial_ends_at is not null and trial_ends_at > now() and trial_ends_at <= now() + interval '7 days') as trials_ending_7d,
  (select coalesce(sum(count), 0) from public.analysis_usage 
   where month = to_char(now(), 'YYYY-MM')) as analyses_this_month,
  (select count(*) from public.invoices where status = 'review') as pending_payment_reviews;
