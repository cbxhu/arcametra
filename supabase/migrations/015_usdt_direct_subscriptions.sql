-- Direct USDT subscriptions: BEP20, ERC20 and TRC20.
-- Replaces the abandoned Razorpay subscription schema from migration 011.

drop table if exists public.razorpay_invoices cascade;
drop table if exists public.subscriptions cascade;
drop table if exists public.invoices cascade;
drop table if exists public.payments cascade;

create table if not exists public.crypto_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  user_email text not null,
  tier text not null check (tier in ('pro', 'max')),
  network text not null check (network in ('bep20', 'erc20', 'trc20')),
  tx_hash text not null unique,
  amount_usdt numeric(24, 8) not null check (amount_usdt > 0),
  recipient_wallet text not null,
  confirmations integer not null default 0 check (confirmations >= 0),
  status text not null default 'confirmed' check (status in ('confirmed', 'activation_pending', 'rejected')),
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists crypto_payments_user_created_idx
  on public.crypto_payments (user_id, created_at desc);
create index if not exists crypto_payments_status_idx
  on public.crypto_payments (status, created_at desc);

alter table public.crypto_payments enable row level security;
revoke all on public.crypto_payments from anon, authenticated;
grant select on public.crypto_payments to authenticated;
grant all on public.crypto_payments to service_role;

drop policy if exists crypto_payments_select_own on public.crypto_payments;
create policy crypto_payments_select_own
  on public.crypto_payments for select
  to authenticated
  using (auth.uid() = user_id);

comment on table public.crypto_payments is
  'On-chain USDT subscription payments. Rows are created only by the server after transaction verification.';
