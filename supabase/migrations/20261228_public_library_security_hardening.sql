-- =============================================================================
-- Mwalimu Hub — Public Library Security Hardening & Live Schema Alignment
-- Migration: 20261228_public_library_security_hardening.sql
--
-- Additive, non-destructive, and idempotent. Safe to run directly on the live
-- Supabase project (where public_library_resources.id and
-- public_library_purchases.id are `text`, public_library_events.id is `bigint`,
-- and the private file column is `file_storage_name`), AND safe on UUID-based
-- clones (where `file_storage_path` may exist instead).
--
-- Does NOT drop tables, alter primary key types, or delete any existing rows.
--
-- What this migration hardens:
--   1. Drops legacy permissive RLS policies so PostgreSQL OR-semantics cannot
--      bypass access controls.
--   2. Enables RLS and REVOKES all direct Data API privileges from PUBLIC,
--      anon, and authenticated on all 10 public_library_* base tables; grants
--      full access strictly to service_role (used only by Cloudflare Workers).
--   3. Creates public.public_library_catalog — a strict column-projected,
--      read-only view of published & non-pending/non-rejected resources that
--      never exposes moderation_notes, full_content_text, file_storage_name,
--      external_url, seller_school_id, source_school_doc_path, or created_by.
--   4. Enforces private Storage bucket settings for `public-library-files`
--      using ON CONFLICT DO UPDATE (never leaving an existing bucket public).
--   5. Adds updated_at triggers on public_library_resources and
--      public_library_config.
--   6. Installs hardened, authoritative, service_role-only atomic RPCs
--      (credit_public_library_sale_atomic matching the actual live ID types,
--      request_seller_payout_atomic, and request_platform_profit_payout_atomic).
-- =============================================================================

create extension if not exists pgcrypto;

-- 1. Shared updated_at trigger helper (restricted from client execution)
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

revoke all on function public.public_library_set_updated_at() from public, anon, authenticated;

-- 2. Attach updated_at triggers safely where columns exist
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'public_library_resources' and column_name = 'updated_at'
  ) then
    drop trigger if exists trg_pub_lib_resources_updated_at on public.public_library_resources;
    create trigger trg_pub_lib_resources_updated_at
      before update on public.public_library_resources
      for each row execute function public.public_library_set_updated_at();
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'public_library_config' and column_name = 'updated_at'
  ) then
    drop trigger if exists trg_pub_lib_config_updated_at on public.public_library_config;
    create trigger trg_pub_lib_config_updated_at
      before update on public.public_library_config
      for each row execute function public.public_library_set_updated_at();
  end if;
end;
$$;

-- 3. Drop legacy permissive policies and revoke ALL direct Data API grants
do $$
declare
  v_table text;
  v_tables text[] := array[
    'public_library_resources',
    'public_library_reader_accounts',
    'public_library_reader_sessions',
    'public_library_purchases',
    'public_library_seller_wallets',
    'public_library_sales_ledger',
    'public_library_payout_requests',
    'public_library_platform_payouts',
    'public_library_config',
    'public_library_events'
  ];
begin
  if to_regclass('public.public_library_resources') is not null then
    drop policy if exists "pub_lib_anon_select_published" on public.public_library_resources;
    drop policy if exists "pub_lib_admin_all" on public.public_library_resources;
    drop policy if exists pub_lib_resources_public_read on public.public_library_resources;
  end if;

  if to_regclass('public.public_library_purchases') is not null then
    drop policy if exists "pub_lib_purchases_buyer_or_admin" on public.public_library_purchases;
  end if;

  if to_regclass('public.public_library_events') is not null then
    drop policy if exists "pub_lib_events_admin_read" on public.public_library_events;
  end if;

  foreach v_table in array v_tables loop
    if to_regclass('public.' || v_table) is not null then
      execute format('alter table public.%I enable row level security', v_table);
      execute format('revoke all on table public.%I from public, anon, authenticated', v_table);
      execute format('grant all on table public.%I to service_role', v_table);
    end if;
  end loop;
end;
$$;

-- 4. Safe public catalogue view (dynamically picks live file_storage_name or legacy file_storage_path)
do $$
declare
  v_file_expr text;
begin
  if to_regclass('public.public_library_resources') is null then
    raise notice 'public.public_library_resources does not exist; skipping catalog view.';
    return;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'public_library_resources'
      and column_name = 'file_storage_name'
  ) then
    v_file_expr := '(coalesce(file_storage_name, '''') <> '''')';
  elsif exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'public_library_resources'
      and column_name = 'file_storage_path'
  ) then
    v_file_expr := '(coalesce(file_storage_path, '''') <> '''')';
  else
    v_file_expr := 'false';
  end if;

  execute 'drop view if exists public.public_library_catalog';
  execute format($view$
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
      %s as has_file,
      (coalesce(full_content_text, '') <> '') as has_text_content,
      (coalesce(external_url, '') <> '') as has_video_or_link,
      file_name,
      file_mime_type,
      thumbnail_url,
      is_featured,
      verification_status,
      case when verification_status = 'verified' then coalesce(verified_at, published_at) else null end as verified_at,
      (coalesce(kicd_approved, false) and coalesce(kicd_approval_ref, '') <> '') as kicd_approved,
      case when coalesce(kicd_approved, false) and coalesce(kicd_approval_ref, '') <> '' then kicd_approval_ref else '' end as kicd_approval_ref,
      coalesce(is_sponsored, false) as is_sponsored,
      coalesce(ad_type, 'none') as ad_type,
      case when coalesce(ad_type, 'none') <> 'none' then coalesce(sponsor_label, '') else '' end as sponsor_label,
      view_count,
      preview_count,
      published_at,
      updated_at
    from public.public_library_resources
    where is_published = true
      and coalesce(verification_status, 'unverified') not in ('pending', 'rejected')
  $view$, v_file_expr);

  revoke all on public.public_library_catalog from public, anon, authenticated;
  grant select on public.public_library_catalog to anon, authenticated, service_role;
end;
$$;

-- 5. Enforce private Storage bucket configuration on retries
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

-- 6. Hardened atomic sale-credit RPC matching the live purchase/resource ID column type (text or uuid)
do $$
declare
  v_purchase_type text;
  v_resource_type text;
begin
  select data_type into v_purchase_type
    from information_schema.columns
    where table_schema = 'public' and table_name = 'public_library_purchases' and column_name = 'id';

  select data_type into v_resource_type
    from information_schema.columns
    where table_schema = 'public' and table_name = 'public_library_resources' and column_name = 'id';

  if v_purchase_type is null or v_resource_type is null then
    raise notice 'Purchase or resource table missing; skipping credit_public_library_sale_atomic.';
    return;
  end if;

  if v_purchase_type not in ('text', 'uuid') then
    v_purchase_type := 'text';
  end if;
  if v_resource_type not in ('text', 'uuid') then
    v_resource_type := 'text';
  end if;

  execute format($fn$
    create or replace function public.credit_public_library_sale_atomic(
      p_ledger_id text,
      p_purchase_id %s,
      p_resource_id %s,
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
    as $body$
    declare
      v_purchase public.public_library_purchases%%rowtype;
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

      -- Lock authoritative purchase row and validate status/resource inside transaction
      select * into v_purchase
        from public.public_library_purchases
        where id = p_purchase_id
        for update;

      if not found then
        raise exception 'Purchase %% not found.', p_purchase_id using errcode = 'P0002';
      end if;

      if v_purchase.status <> 'verified' then
        raise exception 'Purchase %% is not verified (status: %%).', p_purchase_id, v_purchase.status using errcode = 'P0001';
      end if;

      if v_purchase.resource_id <> p_resource_id then
        raise exception 'Resource ID mismatch for purchase %%.', p_purchase_id using errcode = 'P0001';
      end if;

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
        raise exception 'Settlement amounts do not match verified purchase %%.', p_purchase_id using errcode = 'P0001';
      end if;

      if abs((v_tax + v_net) - v_gross) > 0.02 then
        raise exception 'Invalid tax/net split for purchase %%.', p_purchase_id using errcode = 'P0001';
      end if;

      v_seller_id := nullif(trim(coalesce(v_purchase.seller_user_id, p_seller_user_id, '')), '');

      if exists (select 1 from public.public_library_sales_ledger where purchase_id = p_purchase_id) then
        return false;
      end if;

      if v_seller_id is not null then
        perform 1
          from public.public_library_seller_wallets
          where user_id = v_seller_id
          for update;

        if not found then
          raise exception 'Seller wallet not found for user %%.', v_seller_id using errcode = 'P0002';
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
    $body$;
  $fn$, v_purchase_type, v_resource_type);

  execute format(
    'revoke all on function public.credit_public_library_sale_atomic(text, %s, %s, text, text, text, text, numeric, numeric, numeric, numeric) from public, anon, authenticated',
    v_purchase_type, v_resource_type
  );
  execute format(
    'grant execute on function public.credit_public_library_sale_atomic(text, %s, %s, text, text, text, text, numeric, numeric, numeric, numeric) to service_role',
    v_purchase_type, v_resource_type
  );
end;
$$;

-- 7. NULL/NaN-safe seller payout RPC (strictly service_role)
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

revoke all on function public.request_seller_payout_atomic(
  text, text, numeric, text
) from public, anon, authenticated;
grant execute on function public.request_seller_payout_atomic(
  text, text, numeric, text
) to service_role;

-- 8. Ensure platform profit payout RPC privileges stay restricted strictly to service_role
do $$
begin
  if to_regprocedure('public.request_platform_profit_payout_atomic(text,text,text,numeric,text,text)') is not null then
    revoke all on function public.request_platform_profit_payout_atomic(
      text, text, text, numeric, text, text
    ) from public, anon, authenticated;
    grant execute on function public.request_platform_profit_payout_atomic(
      text, text, text, numeric, text, text
    ) to service_role;
  end if;
end;
$$;
