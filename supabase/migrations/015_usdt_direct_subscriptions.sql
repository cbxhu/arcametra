-- Direct USDT subscriptions: BEP20, ERC20 and TRC20.
-- Replaces the abandoned Razorpay subscription schema from migration 011.
-- Legacy public.invoices and public.payments are intentionally retained:
-- invoices contains historical rows and the new checkout uses crypto_payment_*.

drop table if exists public.razorpay_invoices cascade;
drop table if exists public.subscriptions cascade;

create table if not exists public.crypto_payment_invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tier text not null check (tier in ('pro', 'max')),
  network text not null check (network in ('bep20', 'erc20', 'trc20')),
  amount_usdt numeric(24, 6) not null check (amount_usdt > 0),
  wallet text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create unique index if not exists crypto_payment_invoices_amount_idx
  on public.crypto_payment_invoices (network, amount_usdt);
create index if not exists crypto_payment_invoices_user_created_idx
  on public.crypto_payment_invoices (user_id, created_at desc);

create table if not exists public.crypto_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  invoice_id uuid not null references public.crypto_payment_invoices(id) on delete restrict,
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

create unique index if not exists crypto_payments_invoice_unique_idx
  on public.crypto_payments (invoice_id);
create index if not exists crypto_payments_user_created_idx
  on public.crypto_payments (user_id, created_at desc);
create index if not exists crypto_payments_status_idx
  on public.crypto_payments (status, created_at desc);

alter table public.crypto_payment_invoices enable row level security;
revoke all on public.crypto_payment_invoices from anon, authenticated;
grant select on public.crypto_payment_invoices to authenticated;
grant all on public.crypto_payment_invoices to service_role;

drop policy if exists crypto_payment_invoices_select_own on public.crypto_payment_invoices;
create policy crypto_payment_invoices_select_own
  on public.crypto_payment_invoices for select
  to authenticated
  using (auth.uid() = user_id);

alter table public.crypto_payments enable row level security;
revoke all on public.crypto_payments from anon, authenticated;
grant select on public.crypto_payments to authenticated;
grant all on public.crypto_payments to service_role;

drop policy if exists crypto_payments_select_own on public.crypto_payments;
create policy crypto_payments_select_own
  on public.crypto_payments for select
  to authenticated
  using (auth.uid() = user_id);

comment on table public.crypto_payment_invoices is
  'Short-lived, unique-amount USDT payment requests. The amount binds a chain transfer to the requesting account.';
comment on table public.crypto_payments is
  'On-chain USDT subscription payments. Rows are created only by the server after transaction verification.';
