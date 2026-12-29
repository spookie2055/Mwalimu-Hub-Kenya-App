-- =============================================================================
-- Mwalimu Hub — Wafula Public Library & Seller Wallet Backend (Supabase)
--
-- IMPORTANT LIVE-DB NOTE:
-- The live Supabase project (ljibrxmcxmnlpxvcwoxv.supabase.co) already has
-- all public_library_* tables with `text` PKs (resources/purchases), `bigint`
-- PK (events), and column `file_storage_name` (NOT `file_storage_path`).
-- Do NOT re-run this UUID-based script on the live database — run the
-- live-schema-safe additive migration instead:
--   supabase/migrations/20261228_public_library_security_hardening.sql
--
-- Reconciles the existing UUID-based tables created by
-- 20261221_wafula_ecosystem_upgrade.sql (public_library_resources,
-- public_library_purchases, public_library_events) and adds the remaining
-- Public Library / Seller Wallet tables, safe public catalogue view, private
-- Storage bucket enforcement, and hardened service_role-only RPCs.
--
-- Preserves all existing records. Safe to run on both the existing live
-- schema and a fresh empty schema clone.
--
-- Architecture:
--   Browser -> Cloudflare Workers API Gateway (worker/index.js)
--           -> Supabase PostgreSQL (service_role only on base tables)
--           -> Private Supabase Storage bucket (`public-library-files`)
--
-- Security model:
--   * RLS is enabled on EVERY public_library_* table.
--   * Old permissive anon/authenticated policies from 20261221 are explicitly
--     dropped and table privileges are REVOKED from PUBLIC, anon, and
--     authenticated so sensitive columns (moderation_notes, full_content_text,
--     file_storage_path, external_url, buyer_email, access_token_hash,
--     password hashes) can never be read directly through the Data API.
--   * public.public_library_catalog exposes ONLY public-safe metadata for
--     published, non-pending, non-rejected resources.
--   * All writes, purchases, wallets, ledgers, payouts, reader accounts,
--     private files, and atomic RPCs are restricted strictly to service_role.
-- =============================================================================

create extension if not exists pgcrypto;

-- 0. Shared updated_at trigger helper
create or replace function public.public_library_set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 1. Public Library Catalogue Resources (UUID PK — matches 20261221 schema)
create table if not exists public.public_library_resources (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  previous_slugs text[] not null default '{}'::text[],
  source_school_doc_path text,
  seller_user_id text,
  seller_name text not null default 'Mwalimu Hub Educator',
  seller_school_id text,
  title text not null,
  short_description text not null default '',
  full_description text not null default '',
  category text not null default 'general_education',
  audience text not null default 'both',
  grade_level text not null default 'All Grades',
  learning_area text not null default 'General',
  term text not null default '',
  academic_year text not null default '',
  contents_summary text not null default '',
  learning_outcomes text not null default '',
  product_type text not null default 'digital_read',
  format text not null default 'PDF',
  author_or_publisher text not null default 'Hart Technologies',
  copyright_holder text not null default 'Hart Technologies',
  license_type text not null default 'View-Only License',
  license_notes text not null default '',
  access_model text not null default 'free',
  price_kes numeric(12, 2) not null default 0 check (price_kes >= 0),
  is_downloadable boolean not null default false,
  preview_text text not null default '',
  full_content_text text not null default '',
  file_storage_path text not null default '',
  file_name text not null default '',
  file_mime_type text not null default '',
  external_url text not null default '',
  thumbnail_url text not null default '',
  is_published boolean not null default false,
  is_featured boolean not null default false,
  verification_status text not null default 'unverified',
  verified_at timestamptz,
  kicd_approved boolean not null default false,
  kicd_approval_ref text not null default '',
  is_sponsored boolean not null default false,
  ad_type text not null default 'none',
  sponsor_label text not null default '',
  moderation_notes text not null default '',
  view_count integer not null default 0 check (view_count >= 0),
  download_count integer not null default 0 check (download_count >= 0),
  preview_count integer not null default 0 check (preview_count >= 0),
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Deliberately reconcile existing 20261221 table without dropping data
alter table public.public_library_resources
  add column if not exists previous_slugs text[] not null default '{}'::text[],
  add column if not exists source_school_doc_path text,
  add column if not exists seller_user_id text,
  add column if not exists seller_name text not null default 'Mwalimu Hub Educator',
  add column if not exists seller_school_id text,
  add column if not exists audience text not null default 'both',
  add column if not exists term text not null default '',
  add column if not exists academic_year text not null default '',
  add column if not exists contents_summary text not null default '',
  add column if not exists learning_outcomes text not null default '',
  add column if not exists product_type text not null default 'digital_read',
  add column if not exists is_downloadable boolean not null default false,
  add column if not exists full_content_text text not null default '',
  add column if not exists file_storage_path text not null default '',
  add column if not exists file_mime_type text not null default '',
  add column if not exists verification_status text not null default 'unverified',
  add column if not exists verified_at timestamptz,
  add column if not exists kicd_approved boolean not null default false,
  add column if not exists kicd_approval_ref text not null default '',
  add column if not exists is_sponsored boolean not null default false,
  add column if not exists ad_type text not null default 'none',
  add column if not exists sponsor_label text not null default '',
  add column if not exists moderation_notes text not null default '',
  add column if not exists preview_count integer not null default 0;

-- Widen price_kes safely from numeric(10,2) -> numeric(12,2) if needed
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'public_library_resources'
      and column_name = 'price_kes'
      and numeric_precision < 12
  ) then
    alter table public.public_library_resources
      alter column price_kes type numeric(12, 2);
  end if;
end;
$$;

-- Reconcile CHECK constraints on public_library_resources cleanly
do $$
declare
  v_con record;
  v_has_legacy_paid_download boolean;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.public_library_resources'::regclass
      and contype = 'c'
      and (
        pg_get_constraintdef(oid) ~* '\b(category|audience|product_type|is_downloadable|verification_status|ad_type|access_model|preview_count)\b'
      )
  loop
    execute format('alter table public.public_library_resources drop constraint if exists %I', v_con.conname);
  end loop;

  -- Backfill seller_user_id from created_by on existing rows if empty (non-destructive)
  update public.public_library_resources
    set seller_user_id = created_by::text
    where seller_user_id is null and created_by is not null;

  -- Ensure view-only invariant before adding check
  update public.public_library_resources
    set is_downloadable = false
    where is_downloadable is distinct from false;

  update public.public_library_resources
    set product_type = 'digital_read'
    where product_type = 'digital_download';

  alter table public.public_library_resources
    add constraint chk_pub_lib_res_category check (category in (
      'schemes_of_work',
      'lesson_plans',
      'teaching_notes',
      'records_of_work',
      'teaching_aids',
      'cbc_curriculum',
      'teacher_development',
      'teacher_courses',
      'online_courses',
      'teacher_resources',
      'digital_textbooks',
      'set_books',
      'past_papers',
      'examinations',
      'learner_revision',
      'marking_schemes',
      'study_notes',
      'ebooks',
      'learner_courses',
      'interactive_learning',
      'general_education'
    )),
    add constraint chk_pub_lib_res_audience check (audience in ('teaching', 'learning', 'both')),
    add constraint chk_pub_lib_res_product_type check (product_type in ('digital_read', 'online_course')),
    add constraint chk_pub_lib_res_view_only check (is_downloadable = false),
    add constraint chk_pub_lib_res_verification check (verification_status in ('verified', 'pending', 'unverified', 'rejected')),
    add constraint chk_pub_lib_res_ad_type check (ad_type in ('none', 'sponsored', 'advertisement')),
    add constraint chk_pub_lib_res_preview_count check (preview_count >= 0);

  select exists (
    select 1 from public.public_library_resources where access_model = 'paid_download'
  ) into v_has_legacy_paid_download;

  if v_has_legacy_paid_download then
    raise notice 'Legacy paid_download rows detected; retaining paid_download in access_model CHECK for backward compatibility.';
    alter table public.public_library_resources
      add constraint chk_pub_lib_res_access_model check (access_model in ('free', 'free_preview_paid', 'paid_download', 'paid_read', 'open_external'));
  else
    alter table public.public_library_resources
      add constraint chk_pub_lib_res_access_model check (access_model in ('free', 'free_preview_paid', 'paid_read', 'open_external'));
  end if;
end;
$$;

create index if not exists idx_pub_lib_res_visibility
  on public.public_library_resources (is_published, verification_status, published_at desc);
create index if not exists idx_pub_lib_res_category
  on public.public_library_resources (category, audience);
create index if not exists idx_pub_lib_res_seller
  on public.public_library_resources (seller_user_id);
create index if not exists idx_pub_lib_res_prev_slugs
  on public.public_library_resources using gin (previous_slugs);
create index if not exists idx_pub_lib_res_source_doc
  on public.public_library_resources (source_school_doc_path, seller_user_id)
  where source_school_doc_path is not null;

drop trigger if exists trg_pub_lib_resources_updated_at on public.public_library_resources;
create trigger trg_pub_lib_resources_updated_at
  before update on public.public_library_resources
  for each row execute function public.public_library_set_updated_at();

-- 2. Public Reader Accounts (strictly separate from school auth)
create table if not exists public.public_library_reader_accounts (
  id text primary key,
  email text not null unique,
  name text not null default '',
  password_salt text not null,
  password_hash text not null,
  password_algo text not null default 'pbkdf2-sha256',
  password_iters integer not null default 100000 check (password_iters >= 10000),
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now()
);

create table if not exists public.public_library_reader_sessions (
  token_hash text primary key,
  account_id text not null references public.public_library_reader_accounts(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists idx_pub_lib_sess_expires
  on public.public_library_reader_sessions (expires_at);

-- 3. Public Library Purchases (UUID PK — matches 20261221 schema)
create table if not exists public.public_library_purchases (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.public_library_resources(id) on delete restrict,
  resource_title text not null default '',
  seller_user_id text,
  user_id uuid references auth.users(id) on delete set null,
  buyer_email text,
  buyer_phone_masked text not null default '',
  amount_kes numeric(12, 2) not null check (amount_kes >= 0),
  tax_percent numeric(5, 2) not null default 15 check (tax_percent >= 0 and tax_percent <= 50),
  tax_amount_kes numeric(12, 2) not null default 0 check (tax_amount_kes >= 0),
  net_seller_amount_kes numeric(12, 2) not null default 0 check (net_seller_amount_kes >= 0),
  currency text not null default 'KES',
  payment_method text not null default 'stk_push',
  mpesa_receipt text not null default '',
  sms_excerpt text not null default '',
  checkout_request_id text not null default '',
  access_token_hash text not null default '',
  status text not null default 'pending',
  review_note text not null default '',
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

alter table public.public_library_purchases
  add column if not exists resource_title text not null default '',
  add column if not exists seller_user_id text,
  add column if not exists buyer_email text,
  add column if not exists tax_percent numeric(5, 2) not null default 15,
  add column if not exists tax_amount_kes numeric(12, 2) not null default 0,
  add column if not exists net_seller_amount_kes numeric(12, 2) not null default 0,
  add column if not exists payment_method text not null default 'stk_push',
  add column if not exists sms_excerpt text not null default '',
  add column if not exists review_note text not null default '';

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'public_library_purchases'
      and column_name = 'amount_kes'
      and numeric_precision < 12
  ) then
    alter table public.public_library_purchases
      alter column amount_kes type numeric(12, 2);
  end if;
end;
$$;

do $$
declare
  v_con record;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.public_library_purchases'::regclass
      and contype = 'c'
      and (
        pg_get_constraintdef(oid) ~* '\b(status|payment_method|tax_percent|tax_amount_kes|net_seller_amount_kes)\b'
      )
  loop
    execute format('alter table public.public_library_purchases drop constraint if exists %I', v_con.conname);
  end loop;

  alter table public.public_library_purchases
    add constraint chk_pub_lib_purch_status check (status in ('pending', 'pending_verification', 'verified', 'failed', 'rejected')),
    add constraint chk_pub_lib_purch_method check (payment_method in ('stk_push', 'sms_code')),
    add constraint chk_pub_lib_purch_tax_pct check (tax_percent >= 0 and tax_percent <= 50),
    add constraint chk_pub_lib_purch_tax_amt check (tax_amount_kes >= 0),
    add constraint chk_pub_lib_purch_net_amt check (net_seller_amount_kes >= 0);
end;
$$;

create index if not exists idx_pub_lib_purch_resource
  on public.public_library_purchases (resource_id, status, created_at desc);
create index if not exists idx_pub_lib_purch_email
  on public.public_library_purchases (lower(buyer_email))
  where buyer_email is not null and buyer_email <> '';
create unique index if not exists uq_pub_lib_purch_checkout
  on public.public_library_purchases (checkout_request_id)
  where checkout_request_id <> '';
create unique index if not exists uq_pub_lib_purch_receipt
  on public.public_library_purchases (upper(mpesa_receipt))
  where mpesa_receipt <> '';

-- 4. Seller Wallets (Teachers & Admins inside Mwalimu Hub)
create table if not exists public.public_library_seller_wallets (
  user_id text primary key,
  display_name text not null,
  school_id text,
  phone_masked text not null default '',
  bio text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  balance_kes numeric(14, 2) not null default 0 check (balance_kes >= 0),
  gross_earnings_kes numeric(14, 2) not null default 0 check (gross_earnings_kes >= 0),
  tax_withheld_kes numeric(14, 2) not null default 0 check (tax_withheld_kes >= 0),
  net_earnings_kes numeric(14, 2) not null default 0 check (net_earnings_kes >= 0),
  total_sales_count integer not null default 0 check (total_sales_count >= 0),
  applied_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text,
  review_note text not null default ''
);

-- 5. Seller Sales Ledger (UUID FKs match public_library_purchases & resources)
create table if not exists public.public_library_sales_ledger (
  id text primary key,
  purchase_id uuid not null unique references public.public_library_purchases(id) on delete restrict,
  resource_id uuid not null references public.public_library_resources(id) on delete restrict,
  resource_title text not null,
  seller_user_id text,
  seller_name text not null default 'Mwalimu Hub Educator',
  buyer_phone_masked text not null default '',
  gross_amount_kes numeric(12, 2) not null check (gross_amount_kes >= 0),
  tax_percent numeric(5, 2) not null check (tax_percent >= 0 and tax_percent <= 50),
  tax_amount_kes numeric(12, 2) not null check (tax_amount_kes >= 0),
  net_seller_amount_kes numeric(12, 2) not null check (net_seller_amount_kes >= 0),
  created_at timestamptz not null default now()
);
create index if not exists idx_pub_lib_sales_seller
  on public.public_library_sales_ledger (seller_user_id, created_at desc);

-- 6. Seller Payout Requests
create table if not exists public.public_library_payout_requests (
  id text primary key,
  seller_user_id text not null references public.public_library_seller_wallets(user_id) on delete restrict,
  seller_name text not null,
  amount_kes numeric(12, 2) not null check (amount_kes >= 50),
  phone_masked text not null default '',
  status text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  requested_at timestamptz not null default now(),
  processed_at timestamptz,
  processed_by text
);
create index if not exists idx_pub_lib_payouts_seller
  on public.public_library_payout_requests (seller_user_id, requested_at desc);

-- 7. Public Library Config (tax percent, concurrency mutex row)
create table if not exists public.public_library_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text not null default 'system'
);

insert into public.public_library_config (key, value, updated_by)
values ('tax_config', '{"taxPercent": 15}'::jsonb, 'system')
on conflict (key) do nothing;

drop trigger if exists trg_pub_lib_config_updated_at on public.public_library_config;
create trigger trg_pub_lib_config_updated_at
  before update on public.public_library_config
  for each row execute function public.public_library_set_updated_at();

-- 8. Privacy-safe Marketplace Discovery Events (UUID PK — matches 20261221 schema)
create table if not exists public.public_library_events (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid references public.public_library_resources(id) on delete cascade,
  event_type text not null,
  category text,
  query_len integer,
  created_at timestamptz not null default now()
);

alter table public.public_library_events
  alter column resource_id drop not null,
  add column if not exists category text,
  add column if not exists query_len integer;

do $$
declare
  v_con record;
begin
  for v_con in
    select conname
    from pg_constraint
    where conrelid = 'public.public_library_events'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ~* '\bevent_type\b'
  loop
    execute format('alter table public.public_library_events drop constraint if exists %I', v_con.conname);
  end loop;

  alter table public.public_library_events
    add constraint chk_pub_lib_events_type check (event_type in (
      'view',
      'preview',
      'download',
      'free_access',
      'checkout_initiated',
      'enrol_initiated',
      'purchase_completed',
      'sponsored_impression',
      'sponsored_click',
      'ad_impression',
      'ad_click',
      'search',
      'category_filter',
      'share'
    ));
end;
$$;

create index if not exists idx_pub_lib_events_created
  on public.public_library_events (created_at desc);

-- 9. Public-safe Catalogue View (strict column projection; base table stays revoked)
-- Intentionally executes with view-owner privileges because direct SELECT on
-- public.public_library_resources is revoked from anon/authenticated so private
-- columns (moderation_notes, full_content_text, file_storage_path, external_url,
-- seller_school_id, source_school_doc_path, created_by) can never leak.
drop view if exists public.public_library_catalog;
create view public.public_library_catalog as
select
  id,
  slug,
  seller_name,
  title,
  short_description,
  full_description,
  category,
  audience,
  grade_level,
  learning_area,
  term,
  academic_year,
  contents_summary,
  learning_outcomes,
  product_type,
  format,
  author_or_publisher,
  copyright_holder,
  license_type,
  license_notes,
  access_model,
  price_kes,
  is_downloadable,
  preview_text,
  (file_storage_path <> '') as has_file,
  (full_content_text <> '') as has_text_content,
  (external_url <> '') as has_video_or_link,
  file_name,
  file_mime_type,
  thumbnail_url,
  is_featured,
  verification_status,
  case when verification_status = 'verified' then coalesce(verified_at, published_at) else null end as verified_at,
  (kicd_approved and kicd_approval_ref <> '') as kicd_approved,
  case when kicd_approved and kicd_approval_ref <> '' then kicd_approval_ref else '' end as kicd_approval_ref,
  is_sponsored,
  ad_type,
  case when ad_type <> 'none' then sponsor_label else '' end as sponsor_label,
  view_count,
  preview_count,
  published_at,
  updated_at
from public.public_library_resources
where is_published = true
  and verification_status not in ('pending', 'rejected');

-- 10. Atomic RPC: Credit Seller Wallet once per verified purchase
-- Drop any old text-parameter overload so signatures remain unambiguous.
drop function if exists public.credit_public_library_sale_atomic(
  text, text, text, text, text, text, text, numeric, numeric, numeric, numeric
);

create or replace function public.credit_public_library_sale_atomic(
  p_ledger_id text,
  p_purchase_id uuid,
  p_resource_id uuid,
  p_resource_title text,
  p_seller_user_id text,
  p_seller_name text,
  p_buyer_phone_masked text,
  p_gross_kes numeric,
  p_tax_pct numeric,
  p_tax_kes numeric,
  p_net_kes numeric
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase public.public_library_purchases%rowtype;
  v_seller_id text;
  v_gross numeric(12, 2);
  v_tax_pct numeric(5, 2);
  v_tax numeric(12, 2);
  v_net numeric(12, 2);
  v_inserted integer;
begin
  if p_ledger_id is null or trim(p_ledger_id) = ''
     or p_purchase_id is null
     or p_resource_id is null
     or p_gross_kes is null
     or p_tax_pct is null
     or p_tax_kes is null
     or p_net_kes is null then
    raise exception 'Missing required sale settlement inputs.' using errcode = '22004';
  end if;

  if p_gross_kes::text in ('NaN', 'Infinity', '-Infinity')
     or p_tax_pct::text in ('NaN', 'Infinity', '-Infinity')
     or p_tax_kes::text in ('NaN', 'Infinity', '-Infinity')
     or p_net_kes::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Sale settlement amounts must be finite numbers.' using errcode = '22P02';
  end if;

  -- Lock authoritative purchase row and verify state inside the transaction
  select * into v_purchase
    from public.public_library_purchases
    where id = p_purchase_id
    for update;

  if not found then
    raise exception 'Purchase % not found.', p_purchase_id using errcode = 'P0002';
  end if;

  if v_purchase.status <> 'verified' then
    raise exception 'Purchase % is not verified (status: %).', p_purchase_id, v_purchase.status using errcode = 'P0001';
  end if;

  if v_purchase.resource_id <> p_resource_id then
    raise exception 'Resource ID mismatch for purchase %.', p_purchase_id using errcode = 'P0001';
  end if;

  -- Use authoritative amounts from the verified purchase record
  v_gross := round(greatest(0, v_purchase.amount_kes)::numeric, 2);
  v_tax_pct := round(greatest(0, least(50, v_purchase.tax_percent))::numeric, 2);

  if v_gross > 0 and coalesce(v_purchase.tax_amount_kes, 0) = 0 and coalesce(v_purchase.net_seller_amount_kes, 0) = 0 then
    v_tax := round((v_gross * v_tax_pct / 100.0)::numeric, 2);
    v_net := round(greatest(0, v_gross - v_tax)::numeric, 2);
  else
    v_tax := round(greatest(0, v_purchase.tax_amount_kes)::numeric, 2);
    v_net := round(greatest(0, v_purchase.net_seller_amount_kes)::numeric, 2);
  end if;

  if abs(round(p_gross_kes::numeric, 2) - v_gross) > 0.01
     or abs(round(p_tax_kes::numeric, 2) - v_tax) > 0.01
     or abs(round(p_net_kes::numeric, 2) - v_net) > 0.01 then
    raise exception 'Settlement amounts do not match verified purchase %.', p_purchase_id using errcode = 'P0001';
  end if;

  -- Require ledger consistency before writing
  if abs((v_tax + v_net) - v_gross) > 0.02 then
    raise exception 'Invalid tax/net split for purchase %.', p_purchase_id using errcode = 'P0001';
  end if;

  v_seller_id := nullif(trim(coalesce(v_purchase.seller_user_id, p_seller_user_id, '')), '');

  -- Fast idempotency check
  if exists (select 1 from public.public_library_sales_ledger where purchase_id = p_purchase_id) then
    return false;
  end if;

  -- Lock & verify seller wallet BEFORE inserting the ledger row
  if v_seller_id is not null then
    perform 1
      from public.public_library_seller_wallets
      where user_id = v_seller_id
      for update;

    if not found then
      raise exception 'Seller wallet not found for user %.', v_seller_id using errcode = 'P0002';
    end if;
  end if;

  insert into public.public_library_sales_ledger (
    id, purchase_id, resource_id, resource_title, seller_user_id,
    seller_name, buyer_phone_masked, gross_amount_kes, tax_percent,
    tax_amount_kes, net_seller_amount_kes
  ) values (
    p_ledger_id,
    v_purchase.id,
    v_purchase.resource_id,
    coalesce(nullif(trim(v_purchase.resource_title), ''), nullif(trim(p_resource_title), ''), 'Public Library Resource'),
    v_seller_id,
    coalesce(nullif(trim(p_seller_name), ''), 'Mwalimu Hub Educator'),
    coalesce(v_purchase.buyer_phone_masked, p_buyer_phone_masked, ''),
    v_gross,
    v_tax_pct,
    v_tax,
    v_net
  )
  on conflict (purchase_id) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return false;
  end if;

  if v_seller_id is not null then
    update public.public_library_seller_wallets
      set balance_kes = round((balance_kes + v_net)::numeric, 2),
          gross_earnings_kes = round((gross_earnings_kes + v_gross)::numeric, 2),
          tax_withheld_kes = round((tax_withheld_kes + v_tax)::numeric, 2),
          net_earnings_kes = round((net_earnings_kes + v_net)::numeric, 2),
          total_sales_count = total_sales_count + 1
      where user_id = v_seller_id;
  end if;

  return true;
end;
$$;

-- 11. Atomic RPC: Debit Seller Wallet balance on payout request (NULL-safe)
create or replace function public.request_seller_payout_atomic(
  p_payout_id text,
  p_seller_user_id text,
  p_amount_kes numeric,
  p_phone_masked text
)
returns table (
  payout_id text,
  new_balance_kes numeric,
  seller_name text,
  ok boolean,
  error_message text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wallet public.public_library_seller_wallets%rowtype;
  v_amt numeric(12, 2);
  v_next numeric(14, 2);
begin
  if p_payout_id is null or trim(p_payout_id) = '' then
    return query select ''::text, 0::numeric, ''::text, false, 'Payout reference ID is required.'::text;
    return;
  end if;

  if p_seller_user_id is null or trim(p_seller_user_id) = '' then
    return query select ''::text, 0::numeric, ''::text, false, 'Seller account ID is required.'::text;
    return;
  end if;

  if p_amount_kes is null or p_amount_kes::text in ('NaN', 'Infinity', '-Infinity') then
    return query select ''::text, 0::numeric, ''::text, false, 'Enter a valid payout amount in KSh.'::text;
    return;
  end if;

  v_amt := round(p_amount_kes::numeric, 2);
  if v_amt < 50 then
    return query select ''::text, 0::numeric, ''::text, false, 'Minimum payout request is KSh 50.'::text;
    return;
  end if;

  select * into v_wallet
    from public.public_library_seller_wallets
    where user_id = p_seller_user_id
    for update;

  if not found or v_wallet.status <> 'approved' then
    return query select ''::text, 0::numeric, ''::text, false, 'An approved Seller Wallet is required to request a payout.'::text;
    return;
  end if;

  if v_amt > v_wallet.balance_kes then
    return query select ''::text, v_wallet.balance_kes, v_wallet.display_name, false,
      ('Requested amount exceeds your available balance (KSh ' || v_wallet.balance_kes::text || ').')::text;
    return;
  end if;

  v_next := round((v_wallet.balance_kes - v_amt)::numeric, 2);
  update public.public_library_seller_wallets
    set balance_kes = v_next
    where user_id = p_seller_user_id;

  insert into public.public_library_payout_requests (
    id, seller_user_id, seller_name, amount_kes, phone_masked, status
  ) values (
    p_payout_id, v_wallet.user_id, v_wallet.display_name, v_amt, coalesce(p_phone_masked, ''), 'pending'
  );

  return query select p_payout_id, v_next, v_wallet.display_name, true, ''::text;
end;
$$;

-- Restrict atomic RPC execution strictly to service_role (never anon/authenticated)
revoke all on function public.public_library_set_updated_at() from public, anon, authenticated;

revoke all on function public.credit_public_library_sale_atomic(
  text, uuid, uuid, text, text, text, text, numeric, numeric, numeric, numeric
) from public, anon, authenticated;
grant execute on function public.credit_public_library_sale_atomic(
  text, uuid, uuid, text, text, text, text, numeric, numeric, numeric, numeric
) to service_role;

revoke all on function public.request_seller_payout_atomic(
  text, text, numeric, text
) from public, anon, authenticated;
grant execute on function public.request_seller_payout_atomic(
  text, text, numeric, text
) to service_role;

-- 12. Reconcile ALL legacy policies, enable RLS, and REVOKE base-table grants
alter table public.public_library_resources enable row level security;
alter table public.public_library_reader_accounts enable row level security;
alter table public.public_library_reader_sessions enable row level security;
alter table public.public_library_purchases enable row level security;
alter table public.public_library_seller_wallets enable row level security;
alter table public.public_library_sales_ledger enable row level security;
alter table public.public_library_payout_requests enable row level security;
alter table public.public_library_config enable row level security;
alter table public.public_library_events enable row level security;

-- Explicitly drop old permissive policies from 20261221 so OR semantics cannot widen access
drop policy if exists "pub_lib_anon_select_published" on public.public_library_resources;
drop policy if exists "pub_lib_admin_all" on public.public_library_resources;
drop policy if exists pub_lib_resources_public_read on public.public_library_resources;
drop policy if exists "pub_lib_purchases_buyer_or_admin" on public.public_library_purchases;
drop policy if exists "pub_lib_events_admin_read" on public.public_library_events;

-- Revoke ALL direct Data API privileges from PUBLIC, anon, and authenticated on base tables
revoke all on table
  public.public_library_resources,
  public.public_library_reader_accounts,
  public.public_library_reader_sessions,
  public.public_library_purchases,
  public.public_library_seller_wallets,
  public.public_library_sales_ledger,
  public.public_library_payout_requests,
  public.public_library_config,
  public.public_library_events
from public, anon, authenticated;

-- Explicitly grant full access to service_role (used strictly by the Worker)
grant all on table
  public.public_library_resources,
  public.public_library_reader_accounts,
  public.public_library_reader_sessions,
  public.public_library_purchases,
  public.public_library_seller_wallets,
  public.public_library_sales_ledger,
  public.public_library_payout_requests,
  public.public_library_config,
  public.public_library_events
to service_role;

-- Safe public catalogue view grants (strictly read-only, safe columns only)
revoke all on public.public_library_catalog from public;
grant select on public.public_library_catalog to anon, authenticated, service_role;

-- Lock down platform payouts table too if already created by 20261227_platform_profit_withdrawals
do $$
begin
  if to_regclass('public.public_library_platform_payouts') is not null then
    alter table public.public_library_platform_payouts enable row level security;
    revoke all on table public.public_library_platform_payouts from public, anon, authenticated;
    grant all on table public.public_library_platform_payouts to service_role;
  end if;
end;
$$;

-- 13. Private Storage Bucket for View-Only Library Files (enforced on retries)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'public-library-files',
  'public-library-files',
  false,
  12582912,
  array['application/pdf', 'text/plain', 'text/markdown', 'image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
