-- =============================================================================
-- Mwalimu Hub Refer & Earn — Safe, Additive, Idempotent Production Migration
-- Product Owner: Hart Technologies Kenya
-- Platform: Mwalimu Hub (https://mwalimuhubtool.online)
-- =============================================================================
-- Design guarantees:
--   1. Strictly UUID/TEXT type-safe (never compares uuid = text implicitly).
--   2. Logically separate two-wallet model:
--        - reward_credits_kes  (non-withdrawable platform service credits)
--        - cash_*_kes          (withdrawable cash commissions via M-Pesa B2C)
--   3. Immutable financial ledger triggers on events, rewards, commissions, audit logs.
--   4. Atomic SECURITY DEFINER RPCs with FOR UPDATE locks and unique idempotency keys.
--   5. Strict RLS: users read only their own records; platform admins (role='admin'
--      AND school_id IS NULL) oversee programme tables; NO direct client writes to
--      financial balances, commissions, rewards, or withdrawals.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Helper: Platform Super Admin check (matches 20261219_monetisation_engine.sql)
-- -----------------------------------------------------------------------------
create or replace function public.is_referral_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.school_id is null
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Immutable ledger trigger function
-- -----------------------------------------------------------------------------
create or replace function public.prevent_referral_ledger_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Referral financial ledger records are immutable. Insert a reversal entry instead.';
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Programme Configuration (Singleton Row id = 1)
-- -----------------------------------------------------------------------------
create table if not exists public.referral_config (
  id integer primary key check (id = 1),
  programme_enabled boolean not null default true,
  teacher_registration_credit_kes numeric(12,2) not null default 10.00 check (teacher_registration_credit_kes >= 0),
  teacher_first_activity_credit_kes numeric(12,2) not null default 10.00 check (teacher_first_activity_credit_kes >= 0),
  teacher_first_purchase_credit_kes numeric(12,2) not null default 30.00 check (teacher_first_purchase_credit_kes >= 0),
  teacher_first_purchase_commission_pct numeric(6,2) not null default 10.00 check (teacher_first_purchase_commission_pct >= 0 and teacher_first_purchase_commission_pct <= 50),
  school_activation_bonus_kes numeric(12,2) not null default 300.00 check (school_activation_bonus_kes >= 0),
  school_first_purchase_commission_pct numeric(6,2) not null default 10.00 check (school_first_purchase_commission_pct >= 0 and school_first_purchase_commission_pct <= 50),
  attribution_window_days integer not null default 30 check (attribution_window_days between 1 and 365),
  settlement_hold_days integer not null default 7 check (settlement_hold_days between 0 and 90),
  min_withdrawal_kes numeric(12,2) not null default 500.00 check (min_withdrawal_kes >= 50),
  max_daily_visits_per_ip integer not null default 60 check (max_daily_visits_per_ip between 1 and 1000),
  max_referrals_per_day integer not null default 25 check (max_referrals_per_day between 1 and 500),
  auto_approve_withdrawals boolean not null default false,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.referral_config (id)
values (1)
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- 4. Referral Profiles (1 per registered user)
-- -----------------------------------------------------------------------------
create table if not exists public.referral_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  referral_code text not null unique check (referral_code ~ '^[A-Z0-9]{6,14}$'),
  role text not null default 'teacher',
  school_id text,
  display_name_masked text not null default 'Mwalimu User',
  phone_hash text,
  -- Two logically separate wallets:
  reward_credits_total_kes numeric(14,2) not null default 0.00 check (reward_credits_total_kes >= 0),
  reward_credits_available_kes numeric(14,2) not null default 0.00 check (reward_credits_available_kes >= 0),
  reward_credits_spent_kes numeric(14,2) not null default 0.00 check (reward_credits_spent_kes >= 0),
  cash_pending_kes numeric(14,2) not null default 0.00 check (cash_pending_kes >= 0),
  cash_available_kes numeric(14,2) not null default 0.00 check (cash_available_kes >= 0),
  cash_reserved_kes numeric(14,2) not null default 0.00 check (cash_reserved_kes >= 0),
  cash_withdrawn_kes numeric(14,2) not null default 0.00 check (cash_withdrawn_kes >= 0),
  cash_total_earned_kes numeric(14,2) not null default 0.00 check (cash_total_earned_kes >= 0),
  -- Aggregate counters:
  link_visits_count integer not null default 0 check (link_visits_count >= 0),
  registered_count integer not null default 0 check (registered_count >= 0),
  verified_count integer not null default 0 check (verified_count >= 0),
  active_count integer not null default 0 check (active_count >= 0),
  first_purchases_count integer not null default 0 check (first_purchases_count >= 0),
  school_activations_count integer not null default 0 check (school_activations_count >= 0),
  -- Preferences & trust state:
  leaderboard_opt_in boolean not null default true,
  is_frozen boolean not null default false,
  freeze_reason text,
  frozen_at timestamptz,
  frozen_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_referral_profiles_code on public.referral_profiles (referral_code);
create index if not exists idx_referral_profiles_school on public.referral_profiles (school_id);
create index if not exists idx_referral_profiles_active_desc on public.referral_profiles (verified_count desc, first_purchases_count desc);

-- -----------------------------------------------------------------------------
-- 5. Referral Attributions (Locked 1 referrer per referred user)
-- -----------------------------------------------------------------------------
create table if not exists public.referral_attributions (
  id uuid primary key default gen_random_uuid(),
  referred_user_id uuid not null unique references auth.users(id) on delete cascade,
  referrer_user_id uuid not null references auth.users(id) on delete restrict,
  referral_code text not null,
  source text not null default 'link' check (source in ('link', 'manual_code', 'admin_verified')),
  school_id text,
  referred_role text not null default 'teacher',
  referred_name_masked text not null default 'User',
  referred_phone_hash text,
  device_fingerprint_hash text,
  attribution_expires_at timestamptz not null,
  status text not null default 'registered' check (status in ('registered', 'verified', 'active', 'converted', 'flagged', 'blocked')),
  is_suspicious boolean not null default false,
  suspicious_reason text,
  verified_at timestamptz,
  first_activity_at timestamptz,
  first_activity_type text,
  first_purchase_at timestamptz,
  first_purchase_tx_id text,
  school_verified_at timestamptz,
  school_activated_at timestamptz,
  locked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint chk_no_self_referral check (referred_user_id <> referrer_user_id)
);

create index if not exists idx_referral_attr_referrer on public.referral_attributions (referrer_user_id, created_at desc);
create index if not exists idx_referral_attr_school on public.referral_attributions (school_id);
create index if not exists idx_referral_attr_suspicious on public.referral_attributions (is_suspicious) where is_suspicious = true;

-- Prevent retrospective referrer reassignment at the database level
create or replace function public.prevent_attribution_reassignment()
returns trigger
language plpgsql
as $$
begin
  if new.referrer_user_id <> old.referrer_user_id or new.referred_user_id <> old.referred_user_id then
    raise exception 'Referral attribution ownership is permanently locked and cannot be reassigned.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_lock_referral_attribution on public.referral_attributions;
create trigger trg_lock_referral_attribution
  before update on public.referral_attributions
  for each row execute function public.prevent_attribution_reassignment();

-- -----------------------------------------------------------------------------
-- 6. Referral Events (Immutable Idempotent Event Log)
-- -----------------------------------------------------------------------------
create table if not exists public.referral_events (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  event_type text not null check (event_type in (
    'USER_REGISTERED',
    'USER_VERIFIED',
    'FIRST_MEANINGFUL_ACTIVITY',
    'FIRST_QUALIFYING_PURCHASE',
    'SCHOOL_VERIFIED',
    'SCHOOL_ACTIVATED',
    'REFERRAL_REWARD_ISSUED',
    'REFERRAL_COMMISSION_APPROVED',
    'REFERRAL_COMMISSION_REVERSED',
    'WITHDRAWAL_REQUESTED',
    'WITHDRAWAL_APPROVED',
    'WITHDRAWAL_COMPLETED',
    'WITHDRAWAL_FAILED'
  )),
  referrer_user_id uuid references auth.users(id) on delete set null,
  referred_user_id uuid references auth.users(id) on delete set null,
  school_id text,
  reference_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_referral_events_referrer on public.referral_events (referrer_user_id, created_at desc);
create index if not exists idx_referral_events_type on public.referral_events (event_type, created_at desc);

drop trigger if exists trg_immutable_referral_events on public.referral_events;
create trigger trg_immutable_referral_events
  before update or delete on public.referral_events
  for each row execute function public.prevent_referral_ledger_mutation();

-- -----------------------------------------------------------------------------
-- 7. Referral Rewards (Non-Withdrawable Wallet Credits Ledger — Immutable)
-- -----------------------------------------------------------------------------
create table if not exists public.referral_rewards (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  referrer_user_id uuid not null references auth.users(id) on delete restrict,
  referred_user_id uuid references auth.users(id) on delete set null,
  reward_type text not null check (reward_type in (
    'teacher_registration',
    'teacher_first_activity',
    'teacher_first_purchase',
    'campaign_bonus',
    'reversal',
    'credit_spend'
  )),
  direction text not null check (direction in ('credit', 'debit')),
  amount_kes numeric(12,2) not null check (amount_kes > 0),
  description text not null,
  source_event_id uuid references public.referral_events(id) on delete set null,
  reversal_of_reward_id uuid references public.referral_rewards(id) on delete restrict,
  status text not null default 'issued' check (status in ('issued', 'reversed', 'spent')),
  created_at timestamptz not null default now()
);

create index if not exists idx_referral_rewards_referrer on public.referral_rewards (referrer_user_id, created_at desc);

drop trigger if exists trg_immutable_referral_rewards on public.referral_rewards;
create trigger trg_immutable_referral_rewards
  before update or delete on public.referral_rewards
  for each row execute function public.prevent_referral_ledger_mutation();

-- -----------------------------------------------------------------------------
-- 8. Referral Commissions (Withdrawable Cash Commission Ledger — Immutable Entries)
-- -----------------------------------------------------------------------------
create table if not exists public.referral_commissions (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  referrer_user_id uuid not null references auth.users(id) on delete restrict,
  referred_user_id uuid references auth.users(id) on delete set null,
  school_id text,
  commission_type text not null check (commission_type in (
    'teacher_first_purchase_pct',
    'school_activation_bonus',
    'school_first_purchase_pct',
    'reversal'
  )),
  purchase_tx_id text,
  gross_purchase_kes numeric(14,2) not null default 0.00 check (gross_purchase_kes >= 0),
  excluded_provider_cost_kes numeric(14,2) not null default 0.00 check (excluded_provider_cost_kes >= 0),
  excluded_tax_kes numeric(14,2) not null default 0.00 check (excluded_tax_kes >= 0),
  excluded_passthrough_kes numeric(14,2) not null default 0.00 check (excluded_passthrough_kes >= 0),
  eligible_net_revenue_kes numeric(14,2) not null default 0.00 check (eligible_net_revenue_kes >= 0),
  commission_pct numeric(6,2) not null default 0.00 check (commission_pct >= 0 and commission_pct <= 50),
  amount_kes numeric(14,2) not null check (amount_kes > 0),
  direction text not null check (direction in ('credit', 'debit')),
  -- State transition stored in companion table or append-only status rows;
  -- here we allow immutable amounts while tracking lifecycle via reversal_of_commission_id
  -- and dedicated status projection.
  initial_status text not null default 'pending' check (initial_status in ('pending', 'available', 'reversed', 'flagged_reconciliation')),
  matures_at timestamptz not null,
  reversal_of_commission_id uuid references public.referral_commissions(id) on delete restrict,
  narrative text not null,
  created_at timestamptz not null default now()
);

-- Enforce first-purchase commission ONCE per referred user
create unique index if not exists uq_referral_teacher_first_purchase_comm
  on public.referral_commissions (referred_user_id)
  where commission_type = 'teacher_first_purchase_pct' and referred_user_id is not null;

-- Enforce school activation bonus & first-purchase commission ONCE per school
create unique index if not exists uq_referral_school_activation_bonus
  on public.referral_commissions (school_id)
  where commission_type = 'school_activation_bonus' and school_id is not null;

create unique index if not exists uq_referral_school_first_purchase_comm
  on public.referral_commissions (school_id)
  where commission_type = 'school_first_purchase_pct' and school_id is not null;

create index if not exists idx_referral_commissions_referrer on public.referral_commissions (referrer_user_id, created_at desc);

drop trigger if exists trg_immutable_referral_commissions on public.referral_commissions;
create trigger trg_immutable_referral_commissions
  before update or delete on public.referral_commissions
  for each row execute function public.prevent_referral_ledger_mutation();

-- Status projection table so commission ledger rows remain 100% immutable
create table if not exists public.referral_commission_states (
  commission_id uuid primary key references public.referral_commissions(id) on delete cascade,
  status text not null check (status in ('pending', 'available', 'reversed', 'flagged_reconciliation')),
  reason text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 9. Referral Withdrawals (M-Pesa B2C Only, Min KSh 500)
-- -----------------------------------------------------------------------------
create table if not exists public.referral_withdrawals (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  user_id uuid not null references auth.users(id) on delete restrict,
  channel text not null default 'mpesa' check (channel = 'mpesa'),
  mpesa_phone_masked text not null,
  mpesa_phone_hash text not null,
  gross_amount_kes numeric(12,2) not null check (gross_amount_kes >= 500.00),
  fee_kes numeric(12,2) not null default 0.00 check (fee_kes >= 0),
  net_payout_kes numeric(12,2) not null check (net_payout_kes > 0),
  status text not null default 'requested' check (status in (
    'requested',
    'approved',
    'processing_b2c',
    'pending_manual_payout',
    'completed',
    'failed',
    'rejected',
    'cancelled'
  )),
  daraja_conversation_id text unique,
  daraja_originator_id text unique,
  mpesa_receipt text,
  result_code text,
  result_desc text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_referral_withdrawals_user on public.referral_withdrawals (user_id, created_at desc);
create index if not exists idx_referral_withdrawals_status on public.referral_withdrawals (status, created_at desc);

-- -----------------------------------------------------------------------------
-- 10. Referral Campaigns, Disputes, Audit Logs & Link Visits
-- -----------------------------------------------------------------------------
create table if not exists public.referral_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  bonus_credit_kes numeric(12,2) not null default 0.00 check (bonus_credit_kes >= 0),
  commission_pct_override numeric(6,2) check (commission_pct_override is null or (commission_pct_override >= 0 and commission_pct_override <= 50)),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table if not exists public.referral_disputes (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid references auth.users(id) on delete set null,
  referred_user_id uuid references auth.users(id) on delete set null,
  subject text not null,
  details text not null,
  status text not null default 'open' check (status in ('open', 'investigating', 'resolved', 'dismissed')),
  resolution_note text,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.referral_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_label text not null,
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_referral_audit_created on public.referral_audit_logs (created_at desc);

drop trigger if exists trg_immutable_referral_audit on public.referral_audit_logs;
create trigger trg_immutable_referral_audit
  before update or delete on public.referral_audit_logs
  for each row execute function public.prevent_referral_ledger_mutation();

create table if not exists public.referral_link_visits (
  id uuid primary key default gen_random_uuid(),
  referral_code text not null,
  referrer_user_id uuid references auth.users(id) on delete set null,
  ip_hash text,
  user_agent_group text,
  visited_at timestamptz not null default now()
);

create index if not exists idx_referral_visits_code_time on public.referral_link_visits (referral_code, visited_at desc);

create table if not exists public.referral_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  category text not null default 'referral',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_referral_notifications_user on public.referral_notifications (user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 11. Atomic SECURITY DEFINER RPCs (Concurrency-Safe with FOR UPDATE)
-- -----------------------------------------------------------------------------
create or replace function public.credit_referral_reward_atomic(
  p_idempotency_key text,
  p_referrer_user_id uuid,
  p_referred_user_id uuid,
  p_reward_type text,
  p_amount_kes numeric,
  p_description text,
  p_source_event_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.referral_rewards%rowtype;
  v_profile public.referral_profiles%rowtype;
  v_reward_id uuid;
begin
  if p_amount_kes is null or p_amount_kes <= 0 then
    raise exception 'Reward amount must be positive.';
  end if;

  select * into v_existing from public.referral_rewards where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('duplicate', true, 'reward_id', v_existing.id);
  end if;

  select * into v_profile
  from public.referral_profiles
  where user_id = p_referrer_user_id
  for update;

  if not found then
    raise exception 'Referrer profile not found.';
  end if;

  if v_profile.is_frozen then
    raise exception 'Referrer account is frozen.';
  end if;

  insert into public.referral_rewards (
    idempotency_key, referrer_user_id, referred_user_id,
    reward_type, direction, amount_kes, description, source_event_id, status
  ) values (
    p_idempotency_key, p_referrer_user_id, p_referred_user_id,
    p_reward_type, 'credit', round(p_amount_kes, 2), p_description, p_source_event_id, 'issued'
  ) returning id into v_reward_id;

  update public.referral_profiles
  set reward_credits_total_kes = reward_credits_total_kes + round(p_amount_kes, 2),
      reward_credits_available_kes = reward_credits_available_kes + round(p_amount_kes, 2),
      updated_at = now()
  where user_id = p_referrer_user_id;

  return jsonb_build_object('duplicate', false, 'reward_id', v_reward_id);
end;
$$;

create or replace function public.award_referral_commission_atomic(
  p_idempotency_key text,
  p_referrer_user_id uuid,
  p_referred_user_id uuid,
  p_school_id text,
  p_commission_type text,
  p_purchase_tx_id text,
  p_gross_purchase_kes numeric,
  p_excluded_provider_cost_kes numeric,
  p_excluded_tax_kes numeric,
  p_excluded_passthrough_kes numeric,
  p_eligible_net_revenue_kes numeric,
  p_commission_pct numeric,
  p_amount_kes numeric,
  p_hold_days integer,
  p_narrative text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.referral_commissions%rowtype;
  v_profile public.referral_profiles%rowtype;
  v_comm_id uuid;
  v_status text;
  v_matures_at timestamptz;
begin
  if p_amount_kes is null or p_amount_kes <= 0 then
    raise exception 'Commission amount must be positive.';
  end if;

  select * into v_existing from public.referral_commissions where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('duplicate', true, 'commission_id', v_existing.id);
  end if;

  select * into v_profile
  from public.referral_profiles
  where user_id = p_referrer_user_id
  for update;

  if not found then
    raise exception 'Referrer profile not found.';
  end if;
  if v_profile.is_frozen then
    raise exception 'Referrer account is frozen.';
  end if;

  v_status := case when coalesce(p_hold_days, 7) <= 0 then 'available' else 'pending' end;
  v_matures_at := now() + make_interval(days => greatest(0, coalesce(p_hold_days, 7)));

  insert into public.referral_commissions (
    idempotency_key, referrer_user_id, referred_user_id, school_id,
    commission_type, purchase_tx_id, gross_purchase_kes,
    excluded_provider_cost_kes, excluded_tax_kes, excluded_passthrough_kes,
    eligible_net_revenue_kes, commission_pct, amount_kes, direction,
    initial_status, matures_at, narrative
  ) values (
    p_idempotency_key, p_referrer_user_id, p_referred_user_id, p_school_id,
    p_commission_type, p_purchase_tx_id, greatest(0, round(coalesce(p_gross_purchase_kes, 0), 2)),
    greatest(0, round(coalesce(p_excluded_provider_cost_kes, 0), 2)),
    greatest(0, round(coalesce(p_excluded_tax_kes, 0), 2)),
    greatest(0, round(coalesce(p_excluded_passthrough_kes, 0), 2)),
    greatest(0, round(coalesce(p_eligible_net_revenue_kes, 0), 2)),
    greatest(0, round(coalesce(p_commission_pct, 0), 2)),
    round(p_amount_kes, 2), 'credit', v_status, v_matures_at, p_narrative
  ) returning id into v_comm_id;

  insert into public.referral_commission_states (commission_id, status)
  values (v_comm_id, v_status);

  update public.referral_profiles
  set cash_pending_kes = cash_pending_kes + case when v_status = 'pending' then round(p_amount_kes, 2) else 0 end,
      cash_available_kes = cash_available_kes + case when v_status = 'available' then round(p_amount_kes, 2) else 0 end,
      cash_total_earned_kes = cash_total_earned_kes + round(p_amount_kes, 2),
      updated_at = now()
  where user_id = p_referrer_user_id;

  return jsonb_build_object('duplicate', false, 'commission_id', v_comm_id, 'status', v_status);
end;
$$;

create or replace function public.request_referral_withdrawal_atomic(
  p_idempotency_key text,
  p_user_id uuid,
  p_mpesa_phone_masked text,
  p_mpesa_phone_hash text,
  p_gross_amount_kes numeric,
  p_fee_kes numeric,
  p_initial_status text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cfg public.referral_config%rowtype;
  v_profile public.referral_profiles%rowtype;
  v_existing public.referral_withdrawals%rowtype;
  v_wd_id uuid;
  v_net numeric(12,2);
begin
  select * into v_existing from public.referral_withdrawals where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('duplicate', true, 'withdrawal_id', v_existing.id, 'status', v_existing.status);
  end if;

  select * into v_cfg from public.referral_config where id = 1;
  if not v_cfg.programme_enabled then
    raise exception 'Referral withdrawals are temporarily paused.';
  end if;

  if p_gross_amount_kes < v_cfg.min_withdrawal_kes then
    raise exception 'Minimum withdrawal is KSh %.', v_cfg.min_withdrawal_kes;
  end if;

  v_net := round(p_gross_amount_kes - coalesce(p_fee_kes, 0), 2);
  if v_net <= 0 then
    raise exception 'Net payout after fees must be positive.';
  end if;

  select * into v_profile
  from public.referral_profiles
  where user_id = p_user_id
  for update;

  if not found then
    raise exception 'Referral profile not found.';
  end if;
  if v_profile.is_frozen then
    raise exception 'Account is frozen pending review.';
  end if;
  if v_profile.cash_available_kes < round(p_gross_amount_kes, 2) then
    raise exception 'Insufficient available cash commission balance.';
  end if;

  update public.referral_profiles
  set cash_available_kes = cash_available_kes - round(p_gross_amount_kes, 2),
      cash_reserved_kes = cash_reserved_kes + round(p_gross_amount_kes, 2),
      updated_at = now()
  where user_id = p_user_id;

  insert into public.referral_withdrawals (
    idempotency_key, user_id, channel, mpesa_phone_masked, mpesa_phone_hash,
    gross_amount_kes, fee_kes, net_payout_kes, status
  ) values (
    p_idempotency_key, p_user_id, 'mpesa', p_mpesa_phone_masked, p_mpesa_phone_hash,
    round(p_gross_amount_kes, 2), round(coalesce(p_fee_kes, 0), 2), v_net,
    coalesce(p_initial_status, 'requested')
  ) returning id into v_wd_id;

  return jsonb_build_object(
    'duplicate', false,
    'withdrawal_id', v_wd_id,
    'gross_amount_kes', round(p_gross_amount_kes, 2),
    'fee_kes', round(coalesce(p_fee_kes, 0), 2),
    'net_payout_kes', v_net
  );
end;
$$;

-- Lock down SECURITY DEFINER RPC execution to service_role only (no direct anon/authenticated calls)
revoke execute on function public.credit_referral_reward_atomic(text, uuid, uuid, text, numeric, text, uuid) from public, anon, authenticated;
revoke execute on function public.award_referral_commission_atomic(text, uuid, uuid, text, text, text, numeric, numeric, numeric, numeric, numeric, numeric, numeric, integer, text) from public, anon, authenticated;
revoke execute on function public.request_referral_withdrawal_atomic(text, uuid, text, text, numeric, numeric, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 12. Row Level Security (Strict Least Privilege)
-- -----------------------------------------------------------------------------
alter table public.referral_config enable row level security;
alter table public.referral_profiles enable row level security;
alter table public.referral_attributions enable row level security;
alter table public.referral_events enable row level security;
alter table public.referral_rewards enable row level security;
alter table public.referral_commissions enable row level security;
alter table public.referral_commission_states enable row level security;
alter table public.referral_withdrawals enable row level security;
alter table public.referral_campaigns enable row level security;
alter table public.referral_disputes enable row level security;
alter table public.referral_audit_logs enable row level security;
alter table public.referral_link_visits enable row level security;
alter table public.referral_notifications enable row level security;

-- Config: readable by authenticated users, writable by platform admin (service_role bypasses)
drop policy if exists referral_config_read on public.referral_config;
create policy referral_config_read on public.referral_config
  for select to authenticated using (true);

drop policy if exists referral_config_admin_write on public.referral_config;
create policy referral_config_admin_write on public.referral_config
  for update to authenticated using (public.is_referral_platform_admin())
  with check (public.is_referral_platform_admin());

-- Profiles: owner reads own; platform admin reads all. No direct client write.
drop policy if exists referral_profiles_read on public.referral_profiles;
create policy referral_profiles_read on public.referral_profiles
  for select to authenticated using (user_id = auth.uid() or public.is_referral_platform_admin());

-- Attributions: referrer reads own referrals (server strips PII); platform admin reads all.
drop policy if exists referral_attributions_read on public.referral_attributions;
create policy referral_attributions_read on public.referral_attributions
  for select to authenticated using (referrer_user_id = auth.uid() or referred_user_id = auth.uid() or public.is_referral_platform_admin());

-- Events: referrer reads own events; platform admin reads all.
drop policy if exists referral_events_read on public.referral_events;
create policy referral_events_read on public.referral_events
  for select to authenticated using (referrer_user_id = auth.uid() or public.is_referral_platform_admin());

-- Rewards: referrer reads own; platform admin reads all.
drop policy if exists referral_rewards_read on public.referral_rewards;
create policy referral_rewards_read on public.referral_rewards
  for select to authenticated using (referrer_user_id = auth.uid() or public.is_referral_platform_admin());

-- Commissions & states: referrer reads own; platform admin reads all.
drop policy if exists referral_commissions_read on public.referral_commissions;
create policy referral_commissions_read on public.referral_commissions
  for select to authenticated using (referrer_user_id = auth.uid() or public.is_referral_platform_admin());

drop policy if exists referral_commission_states_read on public.referral_commission_states;
create policy referral_commission_states_read on public.referral_commission_states
  for select to authenticated using (
    exists (
      select 1 from public.referral_commissions c
      where c.id = commission_id and (c.referrer_user_id = auth.uid() or public.is_referral_platform_admin())
    )
  );

-- Withdrawals: owner reads own; platform admin reads all.
drop policy if exists referral_withdrawals_read on public.referral_withdrawals;
create policy referral_withdrawals_read on public.referral_withdrawals
  for select to authenticated using (user_id = auth.uid() or public.is_referral_platform_admin());

-- Campaigns: readable by authenticated users; managed by platform admin.
drop policy if exists referral_campaigns_read on public.referral_campaigns;
create policy referral_campaigns_read on public.referral_campaigns
  for select to authenticated using (is_active = true or public.is_referral_platform_admin());

drop policy if exists referral_campaigns_admin_write on public.referral_campaigns;
create policy referral_campaigns_admin_write on public.referral_campaigns
  for all to authenticated using (public.is_referral_platform_admin())
  with check (public.is_referral_platform_admin());

-- Disputes: owner or platform admin read; owner can insert their own dispute.
drop policy if exists referral_disputes_read on public.referral_disputes;
create policy referral_disputes_read on public.referral_disputes
  for select to authenticated using (referrer_user_id = auth.uid() or public.is_referral_platform_admin());

drop policy if exists referral_disputes_insert on public.referral_disputes;
create policy referral_disputes_insert on public.referral_disputes
  for insert to authenticated with check (referrer_user_id = auth.uid());

-- Audit logs: platform admin read only.
drop policy if exists referral_audit_read on public.referral_audit_logs;
create policy referral_audit_read on public.referral_audit_logs
  for select to authenticated using (public.is_referral_platform_admin());

-- Notifications: owner reads & marks own read.
drop policy if exists referral_notifications_read on public.referral_notifications;
create policy referral_notifications_read on public.referral_notifications
  for select to authenticated using (user_id = auth.uid());

drop policy if exists referral_notifications_update on public.referral_notifications;
create policy referral_notifications_update on public.referral_notifications
  for update to authenticated using (user_id = auth.uid())
  with check (user_id = auth.uid());
