-- =============================================================================
-- Mwalimu Hub — Central Monetisation, Dual-Wallet, SMS Accounting & Theme Engine
-- Incremental backward-compatible migration for existing Supabase database.
--
-- How to apply:
--   1. Open Supabase Dashboard -> SQL Editor (or run `supabase db push`).
--   2. Paste and execute this migration file once.
--   3. All existing tables, users, schools, and balances remain intact.
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Central Pricing Configuration (no hardcoded frontend prices)
create table if not exists public.pricing_configurations (
  id uuid primary key default gen_random_uuid(),
  service_key text not null unique,
  label text not null,
  category text not null check (category in ('sms', 'teacher_tool', 'school_service', 'marketplace', 'tuition', 'branding')),
  charging_unit text not null,
  customer_price_kes numeric(12, 2) not null default 0 check (customer_price_kes >= 0),
  provider_cost_kes numeric(12, 2) not null default 0 check (provider_cost_kes >= 0),
  platform_fee_kes numeric(12, 2) not null default 0 check (platform_fee_kes >= 0),
  commission_pct numeric(5, 2) not null default 0 check (commission_pct >= 0 and commission_pct <= 100),
  creator_share_pct numeric(5, 2) not null default 0 check (creator_share_pct >= 0 and creator_share_pct <= 100),
  tax_pct numeric(5, 2) not null default 0 check (tax_pct >= 0 and tax_pct <= 100),
  promo_price_kes numeric(12, 2),
  promo_active boolean not null default false,
  min_wallet_balance_kes numeric(12, 2) not null default 0 check (min_wallet_balance_kes >= 0),
  wallet_type text not null check (wallet_type in ('school', 'teacher', 'either')),
  is_active boolean not null default true,
  is_free_forever boolean not null default false,
  is_platform_owned boolean not null default true,
  billing_cycle text,
  rules jsonb not null default '{}'::jsonb,
  updated_by uuid,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 2. Historical Pricing Audit Trail (completed transactions keep original prices)
create table if not exists public.pricing_history (
  id uuid primary key default gen_random_uuid(),
  service_key text not null,
  previous_values jsonb not null,
  new_values jsonb not null,
  changed_by uuid,
  changed_by_name text,
  change_reason text,
  changed_at timestamptz not null default now()
);
create index if not exists idx_pricing_history_service on public.pricing_history (service_key, changed_at desc);

-- 3. Independent Dual Wallet Accounts (School vs Teacher — never merged)
create table if not exists public.wallet_accounts (
  id uuid primary key default gen_random_uuid(),
  wallet_code text not null unique,
  owner_type text not null check (owner_type in ('school', 'teacher')),
  school_id text,
  user_id uuid,
  currency text not null default 'KES',
  balance_kes numeric(14, 2) not null default 0 check (balance_kes >= 0),
  reserved_kes numeric(14, 2) not null default 0 check (reserved_kes >= 0),
  status text not null default 'active' check (status in ('active', 'frozen', 'closed')),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint chk_wallet_owner check (
    (owner_type = 'school' and school_id is not null)
    or (owner_type = 'teacher' and user_id is not null)
  )
);
create unique index if not exists uq_school_wallet on public.wallet_accounts (school_id) where owner_type = 'school';
create unique index if not exists uq_teacher_wallet on public.wallet_accounts (user_id) where owner_type = 'teacher';

-- 4. Wallet Transactions (idempotent, atomic, auditable)
create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  wallet_account_id uuid not null references public.wallet_accounts(id) on delete restrict,
  idempotency_key text not null unique,
  txn_type text not null check (txn_type in ('deposit', 'debit', 'reserve', 'settlement', 'refund', 'coupon_transfer', 'commission_split')),
  service_key text,
  direction text not null check (direction in ('credit', 'debit')),
  gross_amount_kes numeric(14, 2) not null check (gross_amount_kes >= 0),
  provider_cost_kes numeric(14, 2) not null default 0 check (provider_cost_kes >= 0),
  platform_fee_kes numeric(14, 2) not null default 0 check (platform_fee_kes >= 0),
  tax_kes numeric(14, 2) not null default 0 check (tax_kes >= 0),
  net_balance_after_kes numeric(14, 2) not null check (net_balance_after_kes >= 0),
  quantity numeric(12, 2) not null default 1,
  unit_price_kes numeric(12, 2) not null default 0,
  origin_account text,
  destination_account text,
  channel text,
  external_ref text,
  status text not null default 'pending' check (status in ('pending', 'completed', 'failed', 'refunded', 'reserved')),
  description text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_by_name text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists idx_wallet_txns_account_created on public.wallet_transactions (wallet_account_id, created_at desc);
create index if not exists idx_wallet_txns_service on public.wallet_transactions (service_key, created_at desc);

-- 5. Immutable Financial Ledger (deposits are liabilities, NOT revenue)
create table if not exists public.financial_ledger (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid references public.wallet_transactions(id) on delete restrict,
  entry_kind text not null check (entry_kind in ('wallet_liability_credit', 'wallet_liability_debit', 'platform_fee_revenue', 'provider_expense_payable', 'creator_payable', 'refund_reversal', 'gateway_fee')),
  school_id text,
  user_id uuid,
  service_key text,
  amount_kes numeric(14, 2) not null,
  signed_direction text not null check (signed_direction in ('credit', 'debit')),
  narrative text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_fin_ledger_kind_created on public.financial_ledger (entry_kind, created_at desc);
create index if not exists idx_fin_ledger_school on public.financial_ledger (school_id, created_at desc);

-- Prevent accidental edits or deletes on immutable financial ledger rows
create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'financial_ledger is immutable; create a reversing entry instead.';
end;
$$;

drop trigger if exists trg_immutable_financial_ledger on public.financial_ledger;
create trigger trg_immutable_financial_ledger
before update or delete on public.financial_ledger
for each row execute function public.prevent_ledger_mutation();

-- 6. SMS Provider Configurations (secrets stored in server env vars only, NEVER in table)
create table if not exists public.sms_provider_configurations (
  id uuid primary key default gen_random_uuid(),
  provider_key text not null unique,
  display_name text not null,
  is_active boolean not null default false,
  sender_id text,
  default_tariff_kes numeric(10, 4) not null default 0.80,
  network_rates jsonb not null default '{"safaricom":0.80,"airtel":0.80,"telkom":0.80}'::jsonb,
  volume_tiers jsonb not null default '[]'::jsonb,
  secret_env_prefix text not null,
  supports_balance_api boolean not null default false,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 7. SMS Usage Records
create table if not exists public.sms_usage_records (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  wallet_account_id uuid references public.wallet_accounts(id) on delete set null,
  transaction_id uuid references public.wallet_transactions(id) on delete set null,
  provider_key text not null,
  idempotency_key text not null unique,
  audience text not null,
  recipients_requested integer not null default 0,
  recipients_accepted integer not null default 0,
  recipients_failed integer not null default 0,
  segments_per_msg integer not null default 1,
  total_segments_accepted integer not null default 0,
  customer_price_per_seg_kes numeric(10, 4) not null,
  provider_cost_per_seg_kes numeric(10, 4) not null,
  total_customer_charge_kes numeric(14, 2) not null,
  external_provider_cost_kes numeric(14, 2) not null,
  platform_fee_kes numeric(14, 2) not null,
  reserved_kes numeric(14, 2) not null,
  refunded_kes numeric(14, 2) not null default 0,
  delivery_status text not null default 'submitted',
  provider_response jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists idx_sms_usage_school on public.sms_usage_records (school_id, created_at desc);

-- 8. Platform Fees Records
create table if not exists public.platform_fee_records (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid references public.wallet_transactions(id) on delete restrict,
  school_id text,
  user_id uuid,
  service_key text not null,
  amount_kes numeric(14, 2) not null check (amount_kes >= 0),
  description text not null default '',
  recorded_at timestamptz not null default now()
);
create index if not exists idx_platform_fees_service on public.platform_fee_records (service_key, recorded_at desc);

-- 9. Marketplace & Tuition Commissions
create table if not exists public.marketplace_commissions (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid references public.wallet_transactions(id) on delete restrict,
  product_key text not null,
  product_title text not null,
  marketplace_type text not null check (marketplace_type in ('third_party', 'tuition', 'platform_owned')),
  buyer_user_id uuid,
  buyer_school_id text,
  creator_id text,
  creator_name text,
  gross_sale_kes numeric(14, 2) not null check (gross_sale_kes >= 0),
  commission_pct numeric(5, 2) not null,
  platform_fee_kes numeric(14, 2) not null,
  creator_payable_kes numeric(14, 2) not null,
  settlement_status text not null default 'pending' check (settlement_status in ('pending', 'settled', 'not_applicable')),
  created_at timestamptz not null default now()
);

-- 10. Verified Invoices (never created for failed/uncompleted transactions)
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  transaction_id uuid references public.wallet_transactions(id) on delete restrict,
  school_id text,
  user_id uuid,
  customer_name text not null,
  account_type text not null,
  service_key text not null,
  service_description text not null,
  quantity numeric(12, 2) not null default 1,
  unit_price_kes numeric(12, 2) not null default 0,
  total_service_charge_kes numeric(14, 2) not null,
  external_provider_cost_kes numeric(14, 2) not null default 0,
  platform_fee_kes numeric(14, 2) not null default 0,
  tax_kes numeric(14, 2) not null default 0,
  total_deducted_kes numeric(14, 2) not null,
  payment_method text not null default 'Wallet',
  status text not null check (status in ('completed', 'refunded')),
  issued_at timestamptz not null default now()
);
create index if not exists idx_invoices_school on public.invoices (school_id, issued_at desc);
create index if not exists idx_invoices_user on public.invoices (user_id, issued_at desc);

-- 11. Per-user & Per-school Theme Preferences (light mode default permanently)
create table if not exists public.user_theme_preferences (
  user_id uuid primary key,
  preset_id text not null default 'royal-blue',
  primary_hex text,
  accent_hex text,
  tile_style text not null default 'clean' check (tile_style in ('clean', 'tinted', 'bordered', 'solid-accent')),
  app_icon_mode text not null default 'mwalimu' check (app_icon_mode in ('mwalimu', 'school', 'custom')),
  updated_at timestamptz not null default now()
);

create table if not exists public.school_theme_preferences (
  school_id text primary key,
  preset_id text not null default 'royal-blue',
  primary_hex text,
  accent_hex text,
  tile_style text not null default 'clean' check (tile_style in ('clean', 'tinted', 'bordered', 'solid-accent')),
  app_icon_mode text not null default 'mwalimu' check (app_icon_mode in ('mwalimu', 'school', 'custom')),
  custom_icon_url text,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- 12. Payment Callback Deduplication Log (M-Pesa Daraja & Paystack)
create table if not exists public.payment_callback_logs (
  id uuid primary key default gen_random_uuid(),
  gateway text not null check (gateway in ('mpesa_daraja', 'paystack')),
  external_reference text not null,
  event_type text not null,
  verified boolean not null default false,
  amount_kes numeric(14, 2),
  gateway_fee_kes numeric(14, 2) not null default 0,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now(),
  unique (gateway, external_reference, event_type)
);

-- 13. Atomic Wallet Debit RPC (prevents race conditions & negative balances)
create or replace function public.debit_wallet_atomic(
  p_wallet_id uuid,
  p_idempotency_key text,
  p_service_key text,
  p_gross_kes numeric,
  p_provider_cost_kes numeric,
  p_platform_fee_kes numeric,
  p_tax_kes numeric,
  p_quantity numeric,
  p_unit_price_kes numeric,
  p_description text,
  p_created_by uuid
)
returns table (transaction_id uuid, balance_after_kes numeric, was_duplicate boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.wallet_transactions%rowtype;
  v_wallet public.wallet_accounts%rowtype;
  v_next_balance numeric(14, 2);
  v_tx_id uuid;
begin
  -- Idempotency check
  select * into v_existing from public.wallet_transactions where idempotency_key = p_idempotency_key;
  if found then
    return query select v_existing.id, v_existing.net_balance_after_kes, true;
    return;
  end if;

  if p_gross_kes < 0 or p_provider_cost_kes < 0 or p_platform_fee_kes < 0 or p_tax_kes < 0 then
    raise exception 'Negative amounts are not permitted';
  end if;

  -- Row lock prevents concurrent double-spend
  select * into v_wallet from public.wallet_accounts where id = p_wallet_id for update;
  if not found then
    raise exception 'Wallet account not found';
  end if;
  if v_wallet.status <> 'active' then
    raise exception 'Wallet account is not active';
  end if;
  if (v_wallet.balance_kes - v_wallet.reserved_kes) < p_gross_kes then
    raise exception 'Insufficient wallet balance';
  end if;

  v_next_balance := round((v_wallet.balance_kes - p_gross_kes)::numeric, 2);
  update public.wallet_accounts
    set balance_kes = v_next_balance, updated_at = now()
    where id = p_wallet_id;

  insert into public.wallet_transactions (
    wallet_account_id, idempotency_key, txn_type, service_key, direction,
    gross_amount_kes, provider_cost_kes, platform_fee_kes, tax_kes,
    net_balance_after_kes, quantity, unit_price_kes, status, description,
    created_by, completed_at
  ) values (
    p_wallet_id, p_idempotency_key, 'debit', p_service_key, 'debit',
    p_gross_kes, p_provider_cost_kes, p_platform_fee_kes, p_tax_kes,
    v_next_balance, p_quantity, p_unit_price_kes, 'completed', p_description,
    p_created_by, now()
  ) returning id into v_tx_id;

  if p_platform_fee_kes > 0 then
    insert into public.platform_fee_records (transaction_id, school_id, user_id, service_key, amount_kes, description)
    values (v_tx_id, v_wallet.school_id, v_wallet.user_id, p_service_key, p_platform_fee_kes, p_description);
  end if;

  insert into public.financial_ledger (transaction_id, entry_kind, school_id, user_id, service_key, amount_kes, signed_direction, narrative)
  values (v_tx_id, 'wallet_liability_debit', v_wallet.school_id, v_wallet.user_id, p_service_key, p_gross_kes, 'debit', p_description);

  if p_platform_fee_kes > 0 then
    insert into public.financial_ledger (transaction_id, entry_kind, school_id, user_id, service_key, amount_kes, signed_direction, narrative)
    values (v_tx_id, 'platform_fee_revenue', v_wallet.school_id, v_wallet.user_id, p_service_key, p_platform_fee_kes, 'credit', 'PLATFORM FEES: ' || p_description);
  end if;

  if p_provider_cost_kes > 0 then
    insert into public.financial_ledger (transaction_id, entry_kind, school_id, user_id, service_key, amount_kes, signed_direction, narrative)
    values (v_tx_id, 'provider_expense_payable', v_wallet.school_id, v_wallet.user_id, p_service_key, p_provider_cost_kes, 'credit', 'External provider cost: ' || p_description);
  end if;

  return query select v_tx_id, v_next_balance, false;
end;
$$;

-- 14. Seed Approved Initial Pricing Catalogue (idempotent)
insert into public.pricing_configurations (
  service_key, label, category, charging_unit, customer_price_kes, provider_cost_kes, platform_fee_kes,
  commission_pct, creator_share_pct, wallet_type, is_platform_owned, billing_cycle
) values
  ('sms_segment', 'SMS Messaging', 'sms', 'per SMS segment', 1.00, 0.80, 0.20, 0, 0, 'school', true, null),
  ('scheme_of_work', 'Scheme of Work', 'teacher_tool', 'per learning area', 20.00, 0.00, 20.00, 0, 0, 'teacher', true, null),
  ('timetable_generation', 'Timetable Generation', 'teacher_tool', 'per term', 50.00, 0.00, 50.00, 0, 0, 'teacher', true, 'term'),
  ('lesson_plan', 'Lesson Plan', 'teacher_tool', 'per lesson', 10.00, 0.00, 10.00, 0, 0, 'teacher', true, null),
  ('digital_record_of_work', 'Digital Record of Work', 'teacher_tool', 'per document', 25.00, 0.00, 25.00, 0, 0, 'teacher', true, null),
  ('admission_number_change', 'Admission Number Change', 'school_service', 'per session', 30.00, 0.00, 30.00, 0, 0, 'school', true, null),
  ('app_branding_replacement', 'App Branding Replacement', 'branding', 'per 6 months', 50.00, 0.00, 50.00, 0, 0, 'school', true, '6 months'),
  ('marketplace_ebook_mentor_physics', 'Mentor Physics e-book', 'marketplace', 'per purchase', 1500.00, 0.00, 300.00, 20.00, 80.00, 'teacher', false, null),
  ('marketplace_ebook_scouts_handbook', 'Scouts Handbook', 'marketplace', 'per purchase', 300.00, 0.00, 60.00, 20.00, 80.00, 'teacher', false, null),
  ('tuition_session', 'Tuition Marketplace Session', 'tuition', 'per session', 500.00, 0.00, 75.00, 15.00, 85.00, 'either', false, null)
on conflict (service_key) do nothing;

insert into public.sms_provider_configurations (
  provider_key, display_name, is_active, default_tariff_kes, secret_env_prefix, supports_balance_api
) values
  ('africas_talking', 'Africa''s Talking', true, 0.80, 'AT_', true)
on conflict (provider_key) do nothing;

-- 15. Enable Row Level Security (RLS)
alter table public.pricing_configurations enable row level security;
alter table public.pricing_history enable row level security;
alter table public.wallet_accounts enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.financial_ledger enable row level security;
alter table public.sms_provider_configurations enable row level security;
alter table public.sms_usage_records enable row level security;
alter table public.platform_fee_records enable row level security;
alter table public.marketplace_commissions enable row level security;
alter table public.invoices enable row level security;
alter table public.user_theme_preferences enable row level security;
alter table public.school_theme_preferences enable row level security;
alter table public.payment_callback_logs enable row level security;

-- Pricing read allowed for authenticated users; writes strictly Platform/Super Admin (school_id is null & role='admin')
drop policy if exists pricing_read_auth on public.pricing_configurations;
create policy pricing_read_auth on public.pricing_configurations
  for select to authenticated using (true);

drop policy if exists pricing_write_super_admin on public.pricing_configurations;
create policy pricing_write_super_admin on public.pricing_configurations
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));

-- User theme preferences scoped strictly to owner
drop policy if exists user_theme_own on public.user_theme_preferences;
create policy user_theme_own on public.user_theme_preferences
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- School theme preferences readable by school members, writable by school admin or platform admin
drop policy if exists school_theme_read on public.school_theme_preferences;
create policy school_theme_read on public.school_theme_preferences
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and (p.school_id::text = school_theme_preferences.school_id or (p.role = 'admin' and p.school_id is null))));

drop policy if exists school_theme_write on public.school_theme_preferences;
create policy school_theme_write on public.school_theme_preferences
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and (p.school_id::text = school_theme_preferences.school_id or p.school_id is null)))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and (p.school_id::text = school_theme_preferences.school_id or p.school_id is null)));

-- Wallet accounts & transactions: owners see only their own; super admin sees all
drop policy if exists wallet_accounts_select on public.wallet_accounts;
create policy wallet_accounts_select on public.wallet_accounts
  for select to authenticated
  using (
    (owner_type = 'teacher' and user_id = auth.uid())
    or (owner_type = 'school' and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id::text = wallet_accounts.school_id))
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null)
  );

drop policy if exists wallet_txns_select on public.wallet_transactions;
create policy wallet_txns_select on public.wallet_transactions
  for select to authenticated
  using (exists (select 1 from public.wallet_accounts w where w.id = wallet_transactions.wallet_account_id));

drop policy if exists invoices_select on public.invoices;
create policy invoices_select on public.invoices
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and (p.school_id::text = invoices.school_id or p.school_id is null))
  );

-- Super-admin-only visibility for sensitive platform financial tables
drop policy if exists super_admin_pricing_history on public.pricing_history;
create policy super_admin_pricing_history on public.pricing_history
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));

drop policy if exists super_admin_sms_providers on public.sms_provider_configurations;
create policy super_admin_sms_providers on public.sms_provider_configurations
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));

drop policy if exists super_admin_fin_ledger on public.financial_ledger;
create policy super_admin_fin_ledger on public.financial_ledger
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));

drop policy if exists super_admin_platform_fees on public.platform_fee_records;
create policy super_admin_platform_fees on public.platform_fee_records
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));

drop policy if exists super_admin_callbacks on public.payment_callback_logs;
create policy super_admin_callbacks on public.payment_callback_logs
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));
