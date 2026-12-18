-- Arcametra migration 014: signup IP capture and user audit events
-- Server-only user lifecycle and subscription payment audit records.

alter table public.profiles
  add column if not exists signup_ip inet;

create table if not exists public.user_audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  user_email text not null,
  event_type text not null,
  plan text,
  amount_minor bigint,
  currency text,
  payment_id text,
  subscription_id text,
  status text,
  ip_address inet,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists user_audit_log_created_idx
  on public.user_audit_log (created_at desc);
create index if not exists user_audit_log_user_idx
  on public.user_audit_log (user_id, created_at desc);
create unique index if not exists user_audit_log_payment_id_idx
  on public.user_audit_log (payment_id)
  where payment_id is not null;

alter table public.user_audit_log enable row level security;
revoke all on public.user_audit_log from anon, authenticated;
grant all on public.user_audit_log to service_role;

comment on column public.profiles.signup_ip is
  'Client IP captured on the first authenticated API request shortly after account creation; historical IPs cannot be reconstructed.';
comment on table public.user_audit_log is
  'Server-only user lifecycle and subscription payment events for admin audit reporting.';
