-- =============================================================================
-- Mwalimu Hub Kenya — Public Library M-Pesa STK Push & Ownership Hardening
--
-- Additive, idempotent, live-schema-safe migration.
-- Compatible with BOTH the live database (`text` PKs on public_library_resources
-- and public_library_purchases) and UUID-based schema clones.
-- Never drops tables, alters primary key types, or deletes existing rows.
-- =============================================================================

-- 1. Additive columns on public_library_purchases for idempotency, ownership,
--    Daraja callback verification, amount integrity, and reconciliation.
alter table if exists public.public_library_purchases
  add column if not exists reader_account_id text,
  add column if not exists idempotency_key text,
  add column if not exists merchant_request_id text not null default '',
  add column if not exists daraja_result_code integer,
  add column if not exists daraja_result_desc text not null default '',
  add column if not exists callback_received_at timestamptz,
  add column if not exists callback_verified boolean not null default false,
  add column if not exists expected_amount_kes numeric(12, 2),
  add column if not exists paid_amount_kes numeric(12, 2),
  add column if not exists updated_at timestamptz not null default now();

-- Backfill expected_amount_kes safely from existing authoritative amount_kes
update public.public_library_purchases
set expected_amount_kes = amount_kes
where expected_amount_kes is null
  and amount_kes is not null;

-- 2. Partial unique & lookup indexes (safe to re-run)
create unique index if not exists uq_pub_lib_purch_idempotency_key
  on public.public_library_purchases (idempotency_key)
  where idempotency_key is not null and btrim(idempotency_key) <> '';

create unique index if not exists uq_pub_lib_purch_checkout_req_id
  on public.public_library_purchases (checkout_request_id)
  where checkout_request_id is not null and btrim(checkout_request_id) <> '';

create index if not exists idx_pub_lib_purch_reader_acct
  on public.public_library_purchases (reader_account_id, created_at desc)
  where reader_account_id is not null and btrim(reader_account_id) <> '';

create index if not exists idx_pub_lib_purch_merchant_req
  on public.public_library_purchases (merchant_request_id)
  where merchant_request_id <> '';

create index if not exists idx_pub_lib_purch_pending_lookup
  on public.public_library_purchases (resource_id, buyer_phone_masked, status, created_at desc)
  where status = 'pending';

-- 3. Keep updated_at current automatically if shared trigger helper exists
do $$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'public_library_set_updated_at'
  ) then
    if not exists (
      select 1
      from pg_trigger
      where tgname = 'trg_pub_lib_purchases_updated_at'
        and tgrelid = 'public.public_library_purchases'::regclass
    ) then
      create trigger trg_pub_lib_purchases_updated_at
        before update on public.public_library_purchases
        for each row
        execute function public.public_library_set_updated_at();
    end if;
  end if;
end;
$$;

-- 4. Lock RLS & privileges strictly to service_role (additive hardening)
alter table if exists public.public_library_purchases enable row level security;
revoke all on table public.public_library_purchases from public, anon, authenticated;
grant select, insert, update, delete on table public.public_library_purchases to service_role;
