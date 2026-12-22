-- Make verified USDT payment activation atomic and safely retryable.
-- The payment row is durable before activation; this function applies the
-- profile entitlement, invoice state and payment state in one transaction.

alter table public.crypto_payments
  drop constraint if exists crypto_payments_status_check;

alter table public.crypto_payments
  add constraint crypto_payments_status_check
  check (status in ('confirmed', 'activation_pending', 'activated', 'rejected'));

create or replace function public.activate_crypto_subscription(p_payment_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_payment public.crypto_payments%rowtype;
  v_profile public.profiles%rowtype;
  v_now timestamptz := now();
  v_starts_at timestamptz;
  v_expires_at timestamptz;
begin
  select *
    into v_payment
    from public.crypto_payments
   where id = p_payment_id
   for update;

  if not found then
    raise exception 'payment_not_found';
  end if;

  -- Idempotency: a repeated call must never extend the subscription twice.
  if v_payment.status = 'activated' then
    select *
      into v_profile
      from public.profiles
     where id = v_payment.user_id;

    if not found then
      raise exception 'profile_not_found_for_activated_payment';
    end if;

    return jsonb_build_object(
      'status', 'activated',
      'expires_at', v_profile.plan_expires_at
    );
  end if;

  if v_payment.status not in ('confirmed', 'activation_pending') then
    raise exception 'payment_not_eligible_for_activation';
  end if;

  -- Serialize different payments for the same account. This prevents
  -- simultaneous purchases from overwriting each other's expiry extension.
  select *
    into v_profile
    from public.profiles
   where id = v_payment.user_id
   for update;

  if not found then
    raise exception 'profile_not_found';
  end if;

  if v_profile.plan = v_payment.tier
     and v_profile.plan_expires_at is not null
     and v_profile.plan_expires_at > v_now then
    v_starts_at := v_profile.plan_expires_at;
  else
    v_starts_at := v_now;
  end if;

  v_expires_at := v_starts_at + interval '30 days';

  update public.profiles
     set plan = v_payment.tier,
         plan_expires_at = v_expires_at
   where id = v_payment.user_id;

  update public.crypto_payment_invoices
     set status = 'paid'
   where id = v_payment.invoice_id
     and status in ('pending', 'expired');

  update public.crypto_payments
     set status = 'activated'
   where id = v_payment.id;

  return jsonb_build_object(
    'status', 'activated',
    'expires_at', v_expires_at
  );
end;
$$;

revoke all on function public.activate_crypto_subscription(uuid) from public, anon, authenticated;
grant execute on function public.activate_crypto_subscription(uuid) to service_role;
