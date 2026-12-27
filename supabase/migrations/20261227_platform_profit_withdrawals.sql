-- =============================================================================
-- Mwalimu Hub Public Library — Platform Profit Withdrawals & Code Lookup Index
-- Backward-compatible, additive migration. Safe to run multiple times.
-- Does NOT modify or delete any existing tables or records.
-- =============================================================================

-- 1. Platform Profit Withdrawals ledger (admin commission/tax withdrawals)
create table if not exists public.public_library_platform_payouts (
  id text primary key,
  admin_user_id text not null,
  admin_name text not null default '',
  amount_kes numeric(12, 2) not null check (amount_kes >= 50),
  phone_masked text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  mpesa_receipt text not null default '',
  note text not null default '',
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by text
);

create index if not exists idx_pub_lib_platform_payouts_requested
  on public.public_library_platform_payouts (requested_at desc);

create index if not exists idx_pub_lib_platform_payouts_status
  on public.public_library_platform_payouts (status);

-- 2. Fast lookup index for delayed payment search by M-Pesa transaction code
create index if not exists idx_pub_lib_purchases_receipt_upper
  on public.public_library_purchases (upper(mpesa_receipt))
  where mpesa_receipt <> '';

-- 3. Atomic RPC: Withdraw platform profit (commission/tax withheld from sales)
-- Uses public_library_config('tax_config') FOR UPDATE as a concurrency mutex
-- so concurrent requests can never overdraft available platform profit.
create or replace function public.request_platform_profit_payout_atomic(
  p_payout_id text,
  p_admin_user_id text,
  p_admin_name text,
  p_amount_kes numeric,
  p_phone_masked text,
  p_note text default ''
)
returns table (
  payout_id text,
  earned_kes numeric,
  withdrawn_kes numeric,
  available_kes numeric,
  ok boolean,
  error_message text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amt numeric(12, 2);
  v_earned numeric(14, 2);
  v_withdrawn numeric(14, 2);
  v_available numeric(14, 2);
  v_next_withdrawn numeric(14, 2);
  v_next_available numeric(14, 2);
begin
  if p_payout_id is null or trim(p_payout_id) = '' then
    return query select ''::text, 0::numeric, 0::numeric, 0::numeric, false,
      'Payout reference ID is required.'::text;
    return;
  end if;

  if p_amount_kes is null or p_amount_kes::text in ('NaN', 'Infinity', '-Infinity') then
    return query select ''::text, 0::numeric, 0::numeric, 0::numeric, false,
      'Enter a valid withdrawal amount in KSh.'::text;
    return;
  end if;

  v_amt := round(p_amount_kes::numeric, 2);
  if v_amt < 50 then
    return query select ''::text, 0::numeric, 0::numeric, 0::numeric, false,
      'Minimum platform profit withdrawal is KSh 50.'::text;
    return;
  end if;

  if coalesce(trim(p_admin_user_id), '') = '' then
    return query select ''::text, 0::numeric, 0::numeric, 0::numeric, false,
      'Administrator identity is required.'::text;
    return;
  end if;

  -- Ensure mutex row exists, then lock it exclusively for this transaction
  insert into public.public_library_config (key, value, updated_by)
  values ('tax_config', '{"taxPercent":15}'::jsonb, 'system')
  on conflict (key) do nothing;

  perform 1
    from public.public_library_config
    where key = 'tax_config'
    for update;

  select coalesce(sum(tax_amount_kes), 0)
    into v_earned
    from public.public_library_sales_ledger;

  select coalesce(sum(amount_kes), 0)
    into v_withdrawn
    from public.public_library_platform_payouts
    where status in ('pending', 'paid');

  v_earned := round(greatest(0, v_earned)::numeric, 2);
  v_withdrawn := round(greatest(0, v_withdrawn)::numeric, 2);
  v_available := round(greatest(0, v_earned - v_withdrawn)::numeric, 2);

  if v_amt > v_available then
    return query select ''::text, v_earned, v_withdrawn, v_available, false,
      ('Requested amount exceeds available platform profit (KSh ' || v_available::text || ').')::text;
    return;
  end if;

  insert into public.public_library_platform_payouts (
    id, admin_user_id, admin_name, amount_kes, phone_masked, status, note
  ) values (
    p_payout_id,
    p_admin_user_id,
    coalesce(nullif(trim(p_admin_name), ''), 'Platform Administrator'),
    v_amt,
    coalesce(p_phone_masked, ''),
    'pending',
    coalesce(trim(p_note), '')
  );

  v_next_withdrawn := round((v_withdrawn + v_amt)::numeric, 2);
  v_next_available := round(greatest(0, v_earned - v_next_withdrawn)::numeric, 2);

  return query select p_payout_id, v_earned, v_next_withdrawn, v_next_available, true, ''::text;
end;
$$;

-- Restrict atomic RPC execution strictly to service_role (never anon/authenticated)
revoke all on function public.request_platform_profit_payout_atomic(
  text, text, text, numeric, text, text
) from public, anon, authenticated;
grant execute on function public.request_platform_profit_payout_atomic(
  text, text, text, numeric, text, text
) to service_role;

-- 4. Lock down table with Row Level Security & revoke client grants (Worker uses service_role only)
alter table public.public_library_platform_payouts enable row level security;
revoke all on table public.public_library_platform_payouts from public, anon, authenticated;
grant all on table public.public_library_platform_payouts to service_role;
