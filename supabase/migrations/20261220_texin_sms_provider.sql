-- =============================================================================
-- Mwalimu Hub — Texin BulkSMS Provider, Safe Failover & System SMS Ledger
-- Incremental, backward-compatible migration for existing Supabase database.
--
-- IMPORTANT:
--   - API keys (TEXIN_API_KEY, AT_API_KEY, BEEP_API_KEY) are NEVER stored in DB.
--   - Existing wallets, balances, invoices, and sms_usage_records stay intact.
-- =============================================================================

create extension if not exists pgcrypto;

-- Ensure prerequisite table from 20261219_monetisation_engine.sql exists
do $$
begin
  if to_regclass('public.sms_provider_configurations') is null then
    raise exception 'Run supabase/migrations/20261219_monetisation_engine.sql first before running 20261220_texin_sms_provider.sql.';
  end if;
end $$;

-- Ensure immutable ledger trigger helper exists even if re-run standalone
create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ledger table is immutable; create a reversing entry instead.';
end;
$$;

-- 1. Upgrade sms_provider_configurations with routing, health, balance & live-test metadata
alter table public.sms_provider_configurations
  add column if not exists priority integer not null default 10,
  add column if not exists failover_enabled boolean not null default false,
  add column if not exists supported_networks jsonb not null default '["safaricom","airtel","telkom"]'::jsonb,
  add column if not exists api_health text not null default 'unknown',
  add column if not exists connection_status text not null default 'untested',
  add column if not exists last_balance_kes numeric(14, 2),
  add column if not exists last_balance_at timestamptz,
  add column if not exists last_test_at timestamptz,
  add column if not exists last_test_ok boolean,
  add column if not exists last_error text,
  add column if not exists live_test_passed boolean not null default false,
  add column if not exists live_test_passed_at timestamptz,
  add column if not exists live_test_message_id text,
  add column if not exists production_approved boolean not null default false,
  add column if not exists is_test_target boolean not null default false,
  add column if not exists simulation_mode_detected boolean not null default false,
  add column if not exists available_sender_ids jsonb not null default '[]'::jsonb;

-- 2. Upgrade sms_usage_records for provider message IDs, actual units, exemptions & uncertainty tracking
alter table public.sms_usage_records
  add column if not exists provider_message_id text,
  add column if not exists units_reported integer,
  add column if not exists billing_category text not null default 'bulk_school_sms',
  add column if not exists is_exempt boolean not null default false,
  add column if not exists simulation_mode boolean not null default false,
  add column if not exists acceptance_uncertain boolean not null default false,
  add column if not exists error_class text,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_sms_usage_provider_msg on public.sms_usage_records (provider_key, provider_message_id);
create index if not exists idx_sms_usage_delivery_status on public.sms_usage_records (delivery_status, created_at desc);

-- 3. Exempt SMS Categories & Mandatory Audit Trail
create table if not exists public.sms_exempt_categories (
  category_key text primary key,
  label text not null,
  description text not null default '',
  is_exempt boolean not null default true,
  max_per_recipient_15m integer not null default 5 check (max_per_recipient_15m >= 1),
  max_per_recipient_hour integer not null default 10 check (max_per_recipient_hour >= 1),
  max_global_hour integer not null default 500 check (max_global_hour >= 1),
  updated_by uuid,
  updated_by_name text,
  updated_at timestamptz not null default now()
);

create table if not exists public.sms_exemption_audit (
  id uuid primary key default gen_random_uuid(),
  category_key text not null references public.sms_exempt_categories(category_key) on delete restrict,
  previous_values jsonb not null,
  new_values jsonb not null,
  changed_by uuid,
  changed_by_name text not null,
  change_reason text not null check (length(trim(change_reason)) > 0),
  changed_at timestamptz not null default now()
);
create index if not exists idx_sms_exemption_audit_cat on public.sms_exemption_audit (category_key, changed_at desc);

-- 4. Separate Platform-Funded System SMS Ledger (immutable; never charged to customers)
create table if not exists public.system_sms_ledger (
  id uuid primary key default gen_random_uuid(),
  tx_id text not null,
  reference text not null,
  category_key text not null references public.sms_exempt_categories(category_key) on delete restrict,
  recipient_masked text not null,
  provider_key text not null,
  provider_message_id text,
  segments integer not null default 1 check (segments >= 0),
  provider_unit_cost_kes numeric(10, 4) not null default 0 check (provider_unit_cost_kes >= 0),
  provider_cost_kes numeric(14, 2) not null default 0 check (provider_cost_kes >= 0),
  funding_source text not null default 'platform_funded' check (funding_source = 'platform_funded'),
  delivery_status text not null default 'submitted',
  simulation_mode boolean not null default false,
  failure_reason text,
  created_at timestamptz not null default now()
);
create index if not exists idx_system_sms_ledger_cat on public.system_sms_ledger (category_key, created_at desc);
create index if not exists idx_system_sms_ledger_provider on public.system_sms_ledger (provider_key, created_at desc);

-- 5. Provider Transaction Audit Log (sanitized — zero secrets stored)
create table if not exists public.sms_provider_transactions (
  id uuid primary key default gen_random_uuid(),
  provider_key text not null,
  operation text not null check (operation in ('test_connection', 'get_balance', 'get_sender_ids', 'send_sms', 'send_bulk_sms', 'check_status', 'live_test', 'topup', 'check_topup_status')),
  tx_id text,
  provider_message_id text,
  ok boolean not null default false,
  simulation_mode boolean not null default false,
  acceptance_uncertain boolean not null default false,
  units_used integer,
  cost_kes numeric(14, 2),
  balance_after_kes numeric(14, 2),
  error_class text,
  summary text not null default '',
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists idx_sms_provider_txns_key on public.sms_provider_transactions (provider_key, created_at desc);

-- Prevent accidental edits/deletes on immutable exemption audit and system SMS ledger
drop trigger if exists trg_immutable_sms_exemption_audit on public.sms_exemption_audit;
create trigger trg_immutable_sms_exemption_audit
before update or delete on public.sms_exemption_audit
for each row execute function public.prevent_ledger_mutation();

drop trigger if exists trg_immutable_system_sms_ledger on public.system_sms_ledger;
create trigger trg_immutable_system_sms_ledger
before update or delete on public.system_sms_ledger
for each row execute function public.prevent_ledger_mutation();

-- 6. Enable RLS (strict platform-admin scoping for provider & platform-funded tables)
alter table public.sms_exempt_categories enable row level security;
alter table public.sms_exemption_audit enable row level security;
alter table public.system_sms_ledger enable row level security;
alter table public.sms_provider_transactions enable row level security;
alter table public.sms_usage_records enable row level security;

drop policy if exists super_admin_sms_exempt_categories on public.sms_exempt_categories;
create policy super_admin_sms_exempt_categories on public.sms_exempt_categories
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));

drop policy if exists super_admin_sms_exemption_audit on public.sms_exemption_audit;
create policy super_admin_sms_exemption_audit on public.sms_exemption_audit
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));

drop policy if exists super_admin_system_sms_ledger on public.system_sms_ledger;
create policy super_admin_system_sms_ledger on public.system_sms_ledger
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));

drop policy if exists super_admin_sms_provider_txns on public.sms_provider_transactions;
create policy super_admin_sms_provider_txns on public.sms_provider_transactions
  for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.school_id is null));

-- School users can only view their own school's SMS usage records; super admin sees all
drop policy if exists sms_usage_select_scoped on public.sms_usage_records;
create policy sms_usage_select_scoped on public.sms_usage_records
  for select to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          (p.role = 'admin' and p.school_id is null)
          or p.school_id::text = sms_usage_records.school_id
        )
    )
  );

-- 7. Seed Providers (Africa's Talking remains active & approved; Texin is next to test; Beep disabled)
update public.sms_provider_configurations
  set production_approved = true,
      priority = 1,
      failover_enabled = true
  where provider_key = 'africas_talking';

insert into public.sms_provider_configurations (
  provider_key, display_name, is_active, sender_id, default_tariff_kes,
  network_rates, secret_env_prefix, supports_balance_api,
  priority, failover_enabled, supported_networks,
  production_approved, is_test_target
) values
  (
    'texin', 'Texin', false, 'Texin', 0.29,
    '{"safaricom":0.29,"airtel":0.29,"telkom":0.29,"other":0.29}'::jsonb,
    'TEXIN_', true, 2, false, '["safaricom","airtel","telkom"]'::jsonb,
    false, true
  ),
  (
    'beep_africa', 'Beep Africa', false, '', 0.35,
    '{"safaricom":0.35,"airtel":0.35,"telkom":0.35,"other":0.35}'::jsonb,
    'BEEP_', false, 3, false, '["safaricom","airtel","telkom"]'::jsonb,
    false, false
  )
on conflict (provider_key) do nothing;

-- 8. Seed the 6 platform-funded exempt SMS categories (idempotent)
insert into public.sms_exempt_categories (
  category_key, label, description, is_exempt,
  max_per_recipient_15m, max_per_recipient_hour, max_global_hour
) values
  ('otp_verification', 'OTP verification', 'One-time verification codes for account onboarding and identity checks.', true, 5, 10, 500),
  ('password_reset_otp', 'Password reset OTP', 'One-time recovery codes sent during password reset requests.', true, 4, 8, 400),
  ('account_security_alert', 'Account security alerts', 'Suspicious sign-in, password change, and account lock security alerts.', true, 6, 15, 500),
  ('system_operational_notification', 'System-generated operational notifications', 'Platform-generated maintenance, outage, and essential operational notices.', true, 5, 12, 1000),
  ('internal_admin_alert', 'Internal administrator alerts', 'Internal platform alerts routed to authorised system administrators.', true, 10, 30, 500),
  ('system_verification', 'System verification messages', 'Automated phone ownership and gateway delivery verification checks.', true, 4, 8, 300)
on conflict (category_key) do nothing;

-- 9. Upgrade unedited default sms_segment pricing to KSh 0.80 (leaves admin-customized prices intact)
update public.pricing_configurations
  set customer_price_kes = 0.80,
      min_wallet_balance_kes = 0.80,
      platform_fee_kes = greatest(0, round((0.80 - provider_cost_kes)::numeric, 2)),
      updated_at = now()
  where service_key = 'sms_segment'
    and updated_by is null
    and customer_price_kes = 1.00;
