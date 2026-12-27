-- =============================================================================
-- Mwalimu Hub — Wafula Public Library & Seller Wallet Backend (Supabase)
-- Incremental, backward-compatible migration. Does NOT drop or overwrite any
-- existing tables, users, schools, balances, or marketplace records.
--
-- Architecture:
--   Browser -> Cloudflare Workers API Gateway (worker/index.js)
--           -> Supabase PostgreSQL (this schema) + Private Storage Bucket
--
-- Security model:
--   * RLS is enabled on EVERY table.
--   * Only published, visible catalogue metadata is readable by anon/auth.
--   * Accounts, sessions, purchases, seller wallets, ledgers, payouts, config,
--     and analytics events are locked strictly to the server-side Worker
--     using SUPABASE_SERVICE_ROLE_KEY (never exposed to the browser).
--   * Files live in a PRIVATE Storage bucket (`public-library-files`) and are
--     streamed strictly inline by the Worker after access verification.
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Public Library Catalogue Resources
create table if not exists public.public_library_resources (
  id text primary key,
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
  audience text not null default 'both' check (audience in ('teaching', 'learning', 'both')),
  grade_level text not null default 'All Grades',
  learning_area text not null default 'General',
  term text not null default '',
  academic_year text not null default '',
  contents_summary text not null default '',
  learning_outcomes text not null default '',
  product_type text not null default 'digital_read' check (product_type in ('digital_download', 'online_course', 'digital_read')),
  format text not null default 'PDF',
  author_or_publisher text not null default 'Hart Technologies',
  copyright_holder text not null default 'Hart Technologies',
  license_type text not null default 'View-Only License',
  license_notes text not null default '',
  access_model text not null default 'free' check (access_model in ('free', 'free_preview_paid', 'paid_download', 'paid_read', 'open_external')),
  price_kes numeric(12, 2) not null default 0 check (price_kes >= 0),
  is_downloadable boolean not null default false check (is_downloadable = false),
  preview_text text not null default '',
  full_content_text text not null default '',
  file_storage_name text not null default '',
  file_name text not null default '',
  file_mime_type text not null default '',
  external_url text not null default '',
  thumbnail_url text not null default '',
  is_published boolean not null default false,
  is_featured boolean not null default false,
  verification_status text not null default 'unverified' check (verification_status in ('verified', 'pending', 'unverified', 'rejected')),
  verified_at timestamptz,
  kicd_approved boolean not null default false,
  kicd_approval_ref text not null default '',
  is_sponsored boolean not null default false,
  ad_type text not null default 'none' check (ad_type in ('none', 'sponsored', 'advertisement')),
  sponsor_label text not null default '',
  moderation_notes text not null default '',
  view_count integer not null default 0 check (view_count >= 0),
  download_count integer not null default 0 check (download_count >= 0),
  preview_count integer not null default 0 check (preview_count >= 0),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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

-- 2. Public Reader Accounts (strictly separate from school auth)
create table if not exists public.public_library_reader_accounts (
  id text primary key,
  email text not null unique,
  name text not null default '',
  password_salt text not null,
  password_hash text not null,
  password_algo text not null default 'pbkdf2-sha256',
  password_iters integer not null default 100000,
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

-- 3. Public Library Purchases (Daraja STK Push + Manual SMS Verification)
create table if not exists public.public_library_purchases (
  id text primary key,
  resource_id text not null,
  resource_title text not null,
  seller_user_id text,
  user_id text,
  buyer_email text,
  buyer_phone_masked text not null default '',
  amount_kes numeric(12, 2) not null check (amount_kes >= 0),
  tax_percent numeric(5, 2) not null default 15 check (tax_percent >= 0 and tax_percent <= 50),
  tax_amount_kes numeric(12, 2) not null default 0 check (tax_amount_kes >= 0),
  net_seller_amount_kes numeric(12, 2) not null default 0 check (net_seller_amount_kes >= 0),
  currency text not null default 'KES',
  payment_method text not null default 'stk_push' check (payment_method in ('stk_push', 'sms_code')),
  mpesa_receipt text not null default '',
  sms_excerpt text not null default '',
  checkout_request_id text not null default '',
  access_token_hash text not null,
  status text not null default 'pending' check (status in ('pending', 'pending_verification', 'verified', 'failed', 'rejected')),
  review_note text not null default '',
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

create index if not exists idx_pub_lib_purch_resource
  on public.public_library_purchases (resource_id, status);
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

-- 5. Seller Sales Ledger (1 row per verified purchase, idempotent on purchase_id)
create table if not exists public.public_library_sales_ledger (
  id text primary key,
  purchase_id text not null unique references public.public_library_purchases(id) on delete restrict,
  resource_id text not null,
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

-- 7. Public Library Config (tax percent, optional non-secret config)
create table if not exists public.public_library_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text not null default 'system'
);

insert into public.public_library_config (key, value, updated_by)
values ('tax_config', '{"taxPercent": 15}'::jsonb, 'system')
on conflict (key) do nothing;

-- 8. Privacy-safe Marketplace Discovery Events (zero PII / zero payment data)
create table if not exists public.public_library_events (
  id bigserial primary key,
  event_type text not null,
  category text,
  resource_id text,
  query_len integer,
  created_at timestamptz not null default now()
);
create index if not exists idx_pub_lib_events_created
  on public.public_library_events (created_at desc);

-- 9. Atomic RPC: Credit Seller Wallet once per verified purchase
create or replace function public.credit_public_library_sale_atomic(
  p_ledger_id text,
  p_purchase_id text,
  p_resource_id text,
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
  v_inserted integer;
begin
  insert into public.public_library_sales_ledger (
    id, purchase_id, resource_id, resource_title, seller_user_id,
    seller_name, buyer_phone_masked, gross_amount_kes, tax_percent,
    tax_amount_kes, net_seller_amount_kes
  ) values (
    p_ledger_id, p_purchase_id, p_resource_id, p_resource_title, p_seller_user_id,
    coalesce(nullif(p_seller_name, ''), 'Mwalimu Hub Educator'), coalesce(p_buyer_phone_masked, ''),
    greatest(0, round(p_gross_kes::numeric, 2)),
    greatest(0, least(50, round(p_tax_pct::numeric, 2))),
    greatest(0, round(p_tax_kes::numeric, 2)),
    greatest(0, round(p_net_kes::numeric, 2))
  )
  on conflict (purchase_id) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return false;
  end if;

  if p_seller_user_id is not null and p_seller_user_id <> '' then
    update public.public_library_seller_wallets
      set balance_kes = round((balance_kes + greatest(0, p_net_kes))::numeric, 2),
          gross_earnings_kes = round((gross_earnings_kes + greatest(0, p_gross_kes))::numeric, 2),
          tax_withheld_kes = round((tax_withheld_kes + greatest(0, p_tax_kes))::numeric, 2),
          net_earnings_kes = round((net_earnings_kes + greatest(0, p_net_kes))::numeric, 2),
          total_sales_count = total_sales_count + 1
      where user_id = p_seller_user_id;
  end if;

  return true;
end;
$$;

-- 10. Atomic RPC: Debit Seller Wallet balance on payout request (prevents overdraft)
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

-- Restrict atomic RPC execution to service_role only (never anon/authenticated)
revoke all on function public.credit_public_library_sale_atomic(
  text, text, text, text, text, text, text, numeric, numeric, numeric, numeric
) from public, anon, authenticated;
grant execute on function public.credit_public_library_sale_atomic(
  text, text, text, text, text, text, text, numeric, numeric, numeric, numeric
) to service_role;

revoke all on function public.request_seller_payout_atomic(
  text, text, numeric, text
) from public, anon, authenticated;
grant execute on function public.request_seller_payout_atomic(
  text, text, numeric, text
) to service_role;

-- 11. Row Level Security (strictly locked down)
alter table public.public_library_resources enable row level security;
alter table public.public_library_reader_accounts enable row level security;
alter table public.public_library_reader_sessions enable row level security;
alter table public.public_library_purchases enable row level security;
alter table public.public_library_seller_wallets enable row level security;
alter table public.public_library_sales_ledger enable row level security;
alter table public.public_library_payout_requests enable row level security;
alter table public.public_library_config enable row level security;
alter table public.public_library_events enable row level security;

-- Public catalogue read ONLY for visible resources (no moderation notes column exposed via API)
drop policy if exists pub_lib_resources_public_read on public.public_library_resources;
create policy pub_lib_resources_public_read on public.public_library_resources
  for select to anon, authenticated
  using (is_published = true and verification_status not in ('pending', 'rejected'));

-- All other tables have NO anon/authenticated policies:
-- Only the Cloudflare Worker (service_role key) can read or write them.

-- 12. Private Storage Bucket for View-Only Library Files (never public!)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'public-library-files',
  'public-library-files',
  false,
  12582912,
  array['application/pdf', 'text/plain', 'text/markdown', 'image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do nothing;
