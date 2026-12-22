-- =============================================================================
-- Mwalimu Hub — Wafula AI Intelligence, Release Notes, Teacher Resources &
-- Strictly Separate Public Learning Library Migration
-- Powered by Hart Technologies
-- Safe & idempotent: preserves all existing school tables, wallets & data.
-- =============================================================================

-- 1. Structured Release Notes & Per-User Acknowledgement (Part 2)
create table if not exists public.app_releases (
  id uuid primary key default gen_random_uuid(),
  version text not null,
  title text not null,
  short_description text not null default '',
  detailed_description text not null default '',
  new_features jsonb not null default '[]'::jsonb,
  improvements jsonb not null default '[]'::jsonb,
  bug_fixes jsonb not null default '[]'::jsonb,
  target_audience text not null default 'all',
  target_roles jsonb not null default '["all"]'::jsonb,
  is_active boolean not null default true,
  is_published boolean not null default false,
  is_mandatory boolean not null default false,
  mandatory_reason text not null default '',
  published_at timestamptz,
  expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.app_releases enable row level security;

drop policy if exists "app_releases_read_published" on public.app_releases;
create policy "app_releases_read_published" on public.app_releases
  for select using (
    is_published = true
    and is_active = true
    and (expires_at is null or expires_at > now())
  );

drop policy if exists "app_releases_admin_all" on public.app_releases;
create policy "app_releases_admin_all" on public.app_releases
  for all using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin' and nullif(trim(coalesce(p.school_id::text, '')), '') is null
    )
  );

create table if not exists public.app_release_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  release_id uuid not null references public.app_releases(id) on delete cascade,
  first_displayed_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  dismissed boolean not null default false,
  unique (user_id, release_id)
);

alter table public.app_release_acknowledgements enable row level security;

drop policy if exists "release_acks_own" on public.app_release_acknowledgements;
create policy "release_acks_own" on public.app_release_acknowledgements
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 2. Wafula Mascot & UI User Preferences (Part 3)
create table if not exists public.wafula_user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mascot_minimized boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.wafula_user_preferences
  add column if not exists mascot_minimized boolean not null default false;

alter table public.wafula_user_preferences enable row level security;

drop policy if exists "wafula_prefs_own" on public.wafula_user_preferences;
create policy "wafula_prefs_own" on public.wafula_user_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. Teacher Productivity Saved Resources: Schemes & Lesson Plans (Part 4)
create table if not exists public.wafula_teacher_resources (
  id uuid primary key default gen_random_uuid(),
  school_id text,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  resource_type text not null check (resource_type in ('scheme_of_work', 'lesson_plan')),
  title text not null,
  grade_level text not null default '',
  learning_area text not null default '',
  term text not null default '',
  status text not null default 'draft' check (status in ('draft', 'completed')),
  payload_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_wafula_teacher_resources_owner
  on public.wafula_teacher_resources(owner_user_id, resource_type, updated_at desc);

create index if not exists idx_wafula_teacher_resources_school
  on public.wafula_teacher_resources(school_id, grade_level, learning_area);

alter table public.wafula_teacher_resources enable row level security;

drop policy if exists "teacher_resources_owner_select" on public.wafula_teacher_resources;
create policy "teacher_resources_owner_select" on public.wafula_teacher_resources
  for select using (
    auth.uid() = owner_user_id
    or (
      school_id is not null and exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.school_id::text = wafula_teacher_resources.school_id and p.role in ('teacher', 'admin')
      )
    )
  );

drop policy if exists "teacher_resources_owner_write" on public.wafula_teacher_resources;
create policy "teacher_resources_owner_write" on public.wafula_teacher_resources
  for all using (auth.uid() = owner_user_id) with check (auth.uid() = owner_user_id);

-- 4. Aggregated AI Usage & Cost Monitoring — NO learner conversation content (Part 1)
create table if not exists public.wafula_ai_usage_metrics (
  id uuid primary key default gen_random_uuid(),
  provider_key text not null check (provider_key in ('openai', 'gemini', 'groq')),
  model text not null,
  task_type text not null default 'conversation',
  feature_name text not null default 'chat',
  user_category text not null default 'guest',
  success boolean not null default true,
  error_code text not null default '',
  tokens_in integer not null default 0,
  tokens_out integer not null default 0,
  estimated_cost_usd numeric(10, 6) not null default 0,
  latency_ms integer not null default 0,
  used_fallback boolean not null default false,
  switched_from_provider text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_wafula_ai_metrics_created
  on public.wafula_ai_usage_metrics(created_at desc, provider_key);

alter table public.wafula_ai_usage_metrics enable row level security;

drop policy if exists "wafula_ai_metrics_admin_read" on public.wafula_ai_usage_metrics;
create policy "wafula_ai_metrics_admin_read" on public.wafula_ai_usage_metrics
  for select using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

-- 5. STRICTLY SEPARATE Public Learning Library Marketplace (Part 5)
-- Never merged with private school library tables or storage buckets.
create table if not exists public.public_library_resources (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  short_description text not null default '',
  full_description text not null default '',
  category text not null check (category in (
    'learner_revision',
    'digital_textbooks',
    'teacher_resources',
    'interactive_learning',
    'general_education'
  )),
  grade_level text not null default 'All Grades',
  learning_area text not null default 'General',
  format text not null default 'PDF',
  author_or_publisher text not null default 'Hart Technologies',
  copyright_holder text not null default 'Hart Technologies',
  license_type text not null default 'All rights reserved',
  license_notes text not null default '',
  access_model text not null default 'free' check (access_model in (
    'free',
    'free_preview_paid',
    'paid_download',
    'paid_read',
    'open_external'
  )),
  price_kes numeric(10, 2) not null default 0 check (price_kes >= 0),
  preview_text text not null default '',
  file_storage_path text not null default '',
  file_name text not null default '',
  external_url text not null default '',
  thumbnail_url text not null default '',
  is_published boolean not null default false,
  is_featured boolean not null default false,
  view_count integer not null default 0,
  download_count integer not null default 0,
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pub_lib_published_cat
  on public.public_library_resources(is_published, category, is_featured, published_at desc);

alter table public.public_library_resources enable row level security;

drop policy if exists "pub_lib_anon_select_published" on public.public_library_resources;
create policy "pub_lib_anon_select_published" on public.public_library_resources
  for select using (is_published = true);

drop policy if exists "pub_lib_admin_all" on public.public_library_resources;
create policy "pub_lib_admin_all" on public.public_library_resources
  for all using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin' and nullif(trim(coalesce(p.school_id::text, '')), '') is null
    )
  );

create table if not exists public.public_library_purchases (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.public_library_resources(id) on delete restrict,
  user_id uuid references auth.users(id) on delete set null,
  buyer_phone_masked text not null default '',
  amount_kes numeric(10, 2) not null check (amount_kes >= 0),
  currency text not null default 'KES',
  mpesa_receipt text not null default '',
  checkout_request_id text not null default '',
  access_token_hash text not null default '',
  status text not null default 'pending' check (status in ('pending', 'verified', 'failed')),
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

create index if not exists idx_pub_lib_purchases_resource
  on public.public_library_purchases(resource_id, status, created_at desc);

alter table public.public_library_purchases enable row level security;

drop policy if exists "pub_lib_purchases_buyer_or_admin" on public.public_library_purchases;
create policy "pub_lib_purchases_buyer_or_admin" on public.public_library_purchases
  for select using (
    (auth.uid() is not null and auth.uid() = user_id)
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin' and nullif(trim(coalesce(p.school_id::text, '')), '') is null
    )
  );

create table if not exists public.public_library_events (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.public_library_resources(id) on delete cascade,
  event_type text not null check (event_type in ('view', 'preview', 'download')),
  created_at timestamptz not null default now()
);

alter table public.public_library_events enable row level security;

drop policy if exists "pub_lib_events_admin_read" on public.public_library_events;
create policy "pub_lib_events_admin_read" on public.public_library_events
  for select using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin' and nullif(trim(coalesce(p.school_id::text, '')), '') is null
    )
  );
