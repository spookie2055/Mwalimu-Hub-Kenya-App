-- =============================================================================
-- Mwalimu Hub — WAFULA AI Platform Integration Migration
-- Incremental, idempotent, backward-compatible migration for Supabase Postgres.
--
-- Entities (19):
--   1.  wafula_profiles
--   2.  wafula_conversations
--   3.  wafula_messages
--   4.  wafula_saved_responses
--   5.  wafula_learning_sessions
--   6.  wafula_learning_objectives
--   7.  wafula_progress
--   8.  wafula_achievements
--   9.  wafula_user_preferences
--   10. wafula_uploaded_documents
--   11. wafula_knowledge_sources
--   12. wafula_document_chunks
--   13. wafula_research_sessions
--   14. wafula_feedback
--   15. wafula_safeguarding_events
--   16. wafula_safeguarding_access_logs
--   17. wafula_ai_usage
--   18. wafula_provider_config
--   19. wafula_audit_logs
--
-- Security & Privacy:
--   * Strictly isolates records by school_id and user_id via Row Level Security.
--   * Provider API keys are NEVER stored in database columns; only env var names.
--   * Safeguarding events are restricted to authorised safeguarding officers &
--     school/platform admins. Access logs are immutable (append-only).
--   * Apply via Supabase Dashboard -> SQL Editor or `supabase db push`.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Helper functions for clean, non-recursive RLS checks against public.profiles
-- -----------------------------------------------------------------------------
create or replace function public.wafula_current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select p.role from public.profiles p where p.id = auth.uid() limit 1), '');
$$;

create or replace function public.wafula_current_school_id()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select (select nullif(trim(coalesce(p.school_id::text, '')), '') from public.profiles p where p.id = auth.uid() limit 1);
$$;

create or replace function public.wafula_is_platform_admin()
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
      and nullif(trim(coalesce(p.school_id::text, '')), '') is null
  );
$$;

create or replace function public.wafula_is_school_admin(target_school_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.wafula_is_platform_admin() or exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.school_id::text = target_school_id
  );
$$;

create or replace function public.wafula_is_safeguarding_officer(target_school_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.wafula_is_platform_admin() or exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.school_id::text = target_school_id
      and (
        p.role = 'admin'
        or lower(coalesce(p.trole, '')) like '%guidance%'
        or lower(coalesce(p.trole, '')) like '%counsel%'
        or lower(coalesce(p.trole, '')) like '%safeguard%'
        or lower(coalesce(p.trole, '')) like '%head%'
      )
  );
$$;

create or replace function public.wafula_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. wafula_profiles
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  school_id text,
  role_snapshot text not null default 'student' check (role_snapshot in ('student', 'teacher', 'admin')),
  display_name text not null default '',
  grade_level text not null default '',
  primary_subjects text[] not null default '{}',
  preferred_language text not null default 'en' check (preferred_language in ('en', 'sw')),
  learning_goals text not null default '',
  mascot_state_default text not null default 'idle',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_wafula_profiles_school on public.wafula_profiles (school_id);

-- -----------------------------------------------------------------------------
-- 2. wafula_conversations
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  school_id text,
  title text not null default 'New conversation',
  mode text not null default 'learner' check (mode in ('learner', 'teacher', 'admin', 'research', 'career')),
  subject text not null default '',
  grade_level text not null default '',
  is_pinned boolean not null default false,
  is_archived boolean not null default false,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_wafula_conv_user_last on public.wafula_conversations (user_id, last_message_at desc);
create index if not exists idx_wafula_conv_school on public.wafula_conversations (school_id, last_message_at desc);

-- -----------------------------------------------------------------------------
-- 3. wafula_messages
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.wafula_conversations(id) on delete cascade,
  user_id uuid not null,
  school_id text,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  mode text not null default 'learner',
  mascot_state text not null default 'explaining',
  provider_key text,
  model_name text,
  source_mode text not null default 'model_knowledge' check (source_mode in ('live_web', 'knowledge_base', 'hybrid', 'model_knowledge', 'unconfigured')),
  citations jsonb not null default '[]'::jsonb,
  attachments jsonb not null default '[]'::jsonb,
  safeguarding_level smallint not null default 1 check (safeguarding_level in (1, 2, 3)),
  token_count_in integer not null default 0 check (token_count_in >= 0),
  token_count_out integer not null default 0 check (token_count_out >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  created_at timestamptz not null default now()
);
create index if not exists idx_wafula_msg_conv_created on public.wafula_messages (conversation_id, created_at asc);
create index if not exists idx_wafula_msg_user on public.wafula_messages (user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 4. wafula_saved_responses
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_saved_responses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  school_id text,
  conversation_id uuid references public.wafula_conversations(id) on delete set null,
  message_id uuid references public.wafula_messages(id) on delete set null,
  title text not null,
  content text not null,
  category text not null default 'general' check (category in ('general', 'lesson_plan', 'notes', 'scheme', 'assessment', 'marking_scheme', 'rubric', 'revision', 'research', 'career')),
  subject text not null default '',
  grade_level text not null default '',
  tags text[] not null default '{}',
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_wafula_saved_user on public.wafula_saved_responses (user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 5. wafula_learning_sessions
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_learning_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  school_id text,
  subject text not null,
  topic text not null,
  grade_level text not null default '',
  session_mode text not null default 'tutor' check (session_mode in ('tutor', 'revision', 'quiz', 'research', 'reading', 'problem_solving')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  completed boolean not null default false,
  reflection_note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_wafula_sessions_user on public.wafula_learning_sessions (user_id, started_at desc);

-- -----------------------------------------------------------------------------
-- 6. wafula_learning_objectives
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_learning_objectives (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  school_id text,
  subject text not null,
  strand text not null default '',
  objective_text text not null,
  status text not null default 'in_progress' check (status in ('not_started', 'in_progress', 'mastered', 'needs_review')),
  evidence_note text not null default '',
  mastered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_wafula_objectives_user on public.wafula_learning_objectives (user_id, status);

-- -----------------------------------------------------------------------------
-- 7. wafula_progress
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  school_id text,
  subject text not null,
  objectives_mastered integer not null default 0 check (objectives_mastered >= 0),
  research_completed integer not null default 0 check (research_completed >= 0),
  reading_sessions integer not null default 0 check (reading_sessions >= 0),
  problem_sets_solved integer not null default 0 check (problem_sets_solved >= 0),
  active_days integer not null default 0 check (active_days >= 0),
  current_streak_days integer not null default 0 check (current_streak_days >= 0),
  last_active_date date,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, subject)
);
create index if not exists idx_wafula_progress_school on public.wafula_progress (school_id);

-- -----------------------------------------------------------------------------
-- 8. wafula_achievements (meaningful milestones — never raw message volume)
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_achievements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  school_id text,
  badge_key text not null check (badge_key in (
    'curiosity_explorer',
    'mathematics_challenger',
    'reading_champion',
    'consistency_star',
    'creative_thinker',
    'problem_solver',
    'cbc_planner'
  )),
  badge_title text not null,
  badge_reason text not null,
  awarded_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  unique (user_id, badge_key)
);
create index if not exists idx_wafula_achievements_user on public.wafula_achievements (user_id, awarded_at desc);

-- -----------------------------------------------------------------------------
-- 9. wafula_user_preferences
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_user_preferences (
  user_id uuid primary key,
  school_id text,
  language text not null default 'en' check (language in ('en', 'sw')),
  voice_enabled boolean not null default true,
  read_aloud_auto boolean not null default false,
  reduced_motion boolean not null default false,
  reading_pace text not null default 'normal' check (reading_pace in ('gentle', 'normal', 'concise')),
  socratic_hints boolean not null default true,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 10. wafula_uploaded_documents
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_uploaded_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  school_id text,
  file_name text not null,
  mime_type text not null,
  size_bytes integer not null check (size_bytes >= 0 and size_bytes <= 15728640),
  storage_path text,
  extracted_text_preview text not null default '',
  chunk_count integer not null default 0 check (chunk_count >= 0),
  processing_status text not null default 'pending' check (processing_status in ('pending', 'indexed', 'metadata_only', 'failed')),
  subject text not null default '',
  grade_level text not null default '',
  visibility text not null default 'private' check (visibility in ('private', 'school')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_wafula_docs_school_vis on public.wafula_uploaded_documents (school_id, visibility, created_at desc);
create index if not exists idx_wafula_docs_user on public.wafula_uploaded_documents (user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 11. wafula_knowledge_sources (approved curriculum & school references)
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  school_id text, -- NULL means platform-wide approved curriculum resource
  title text not null,
  source_type text not null check (source_type in ('kicd_curriculum', 'knec_guideline', 'school_policy', 'textbook_summary', 'career_pathway', 'teacher_resource')),
  source_url text,
  authority text not null default 'School Library',
  subject text not null default '',
  grade_level text not null default '',
  verified_at timestamptz,
  is_active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_wafula_ks_school on public.wafula_knowledge_sources (school_id, is_active);

-- -----------------------------------------------------------------------------
-- 12. wafula_document_chunks (RAG chunks with source attribution)
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid references public.wafula_uploaded_documents(id) on delete cascade,
  knowledge_source_id uuid references public.wafula_knowledge_sources(id) on delete cascade,
  school_id text,
  chunk_index integer not null check (chunk_index >= 0),
  content text not null,
  token_estimate integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  embedding_status text not null default 'keyword_only' check (embedding_status in ('keyword_only', 'pending_embedding', 'embedded')),
  created_at timestamptz not null default now(),
  constraint chk_chunk_parent check (document_id is not null or knowledge_source_id is not null)
);
create index if not exists idx_wafula_chunks_school on public.wafula_document_chunks (school_id);
create index if not exists idx_wafula_chunks_doc on public.wafula_document_chunks (document_id, chunk_index);
create index if not exists idx_wafula_chunks_ks on public.wafula_document_chunks (knowledge_source_id, chunk_index);

-- -----------------------------------------------------------------------------
-- 13. wafula_research_sessions
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_research_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  school_id text,
  query text not null,
  source_mode text not null default 'model_knowledge' check (source_mode in ('live_web', 'knowledge_base', 'hybrid', 'model_knowledge', 'unconfigured')),
  findings_summary text not null default '',
  citations jsonb not null default '[]'::jsonb,
  verified_claims_count integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_wafula_research_user on public.wafula_research_sessions (user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 14. wafula_feedback
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  school_id text,
  conversation_id uuid references public.wafula_conversations(id) on delete set null,
  message_id uuid references public.wafula_messages(id) on delete set null,
  rating smallint not null check (rating in (-1, 1)),
  category text not null default 'general' check (category in ('helpful', 'inaccurate', 'unclear', 'safety', 'general')),
  comment text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_wafula_feedback_school on public.wafula_feedback (school_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 15. wafula_safeguarding_events (RESTRICTED — never exposed to regular users)
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_safeguarding_events (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  user_id uuid,
  conversation_id uuid references public.wafula_conversations(id) on delete set null,
  risk_level smallint not null check (risk_level in (2, 3)),
  category text not null,
  trigger_summary text not null,
  guidance_shown text not null,
  escalation_status text not null default 'policy_not_configured' check (escalation_status in ('logged_only', 'policy_not_configured', 'pending_review', 'reviewed', 'closed')),
  notification_sent boolean not null default false,
  reviewed_by uuid,
  reviewed_at timestamptz,
  retention_expires_at timestamptz not null default (now() + interval '365 days'),
  created_at timestamptz not null default now()
);
create index if not exists idx_wafula_sg_school_level on public.wafula_safeguarding_events (school_id, risk_level desc, created_at desc);

-- -----------------------------------------------------------------------------
-- 16. wafula_safeguarding_access_logs (IMMUTABLE audit trail)
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_safeguarding_access_logs (
  id uuid primary key default gen_random_uuid(),
  safeguarding_event_id uuid references public.wafula_safeguarding_events(id) on delete restrict,
  school_id text not null,
  actor_user_id uuid not null,
  actor_role text not null,
  action text not null check (action in ('view', 'list', 'review', 'export', 'policy_update')),
  reason text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_wafula_sg_logs_school on public.wafula_safeguarding_access_logs (school_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 17. wafula_ai_usage
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_ai_usage (
  id uuid primary key default gen_random_uuid(),
  school_id text,
  user_id uuid,
  provider_key text not null,
  model_name text not null,
  feature text not null default 'chat',
  tokens_in integer not null default 0 check (tokens_in >= 0),
  tokens_out integer not null default 0 check (tokens_out >= 0),
  estimated_cost_usd numeric(12, 6) not null default 0 check (estimated_cost_usd >= 0),
  latency_ms integer not null default 0 check (latency_ms >= 0),
  status text not null default 'ok' check (status in ('ok', 'error', 'timeout', 'rate_limited', 'unconfigured')),
  created_at timestamptz not null default now()
);
create index if not exists idx_wafula_usage_school_time on public.wafula_ai_usage (school_id, created_at desc);
create index if not exists idx_wafula_usage_provider on public.wafula_ai_usage (provider_key, created_at desc);

-- -----------------------------------------------------------------------------
-- 18. wafula_provider_config (NO RAW API KEYS — env var names only!)
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_provider_config (
  provider_key text primary key check (provider_key in ('gemini', 'openai', 'groq')),
  display_name text not null,
  default_model text not null,
  base_url text not null default '',
  secret_env_name text not null,
  is_enabled boolean not null default false,
  is_active boolean not null default false,
  is_fallback boolean not null default false,
  supports_streaming boolean not null default false,
  supports_vision boolean not null default false,
  timeout_ms integer not null default 25000 check (timeout_ms >= 3000 and timeout_ms <= 120000),
  max_output_tokens integer not null default 2048 check (max_output_tokens >= 128 and max_output_tokens <= 8192),
  priority integer not null default 10,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

insert into public.wafula_provider_config (
  provider_key, display_name, default_model, base_url, secret_env_name,
  is_enabled, is_active, is_fallback, supports_streaming, supports_vision, priority
)
values
  ('gemini', 'Google Gemini', 'gemini-helium', '', 'GEMINI_API_KEY', true, true, false, true, true, 1),
  ('openai', 'OpenAI', 'gpt-4o-mini', 'https://api.openai.com/v1', 'OPENAI_API_KEY', true, false, true, true, true, 2),
  ('groq', 'Groq', 'llama-3.3-70b-versatile', 'https://api.groq.com/openai/v1', 'GROQ_API_KEY', true, false, true, true, false, 3)
on conflict (provider_key) do nothing;

-- -----------------------------------------------------------------------------
-- 19. wafula_audit_logs
-- -----------------------------------------------------------------------------
create table if not exists public.wafula_audit_logs (
  id uuid primary key default gen_random_uuid(),
  school_id text,
  actor_user_id uuid,
  actor_role text not null default '',
  event_type text not null,
  target_type text not null default '',
  target_id text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_wafula_audit_school_time on public.wafula_audit_logs (school_id, created_at desc);

-- -----------------------------------------------------------------------------
-- updated_at triggers
-- -----------------------------------------------------------------------------
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'wafula_profiles',
    'wafula_conversations',
    'wafula_saved_responses',
    'wafula_learning_objectives',
    'wafula_progress',
    'wafula_user_preferences',
    'wafula_uploaded_documents',
    'wafula_knowledge_sources',
    'wafula_provider_config'
  ] loop
    execute format('drop trigger if exists trg_%I_updated_at on public.%I', tbl, tbl);
    execute format(
      'create trigger trg_%I_updated_at before update on public.%I for each row execute function public.wafula_touch_updated_at()',
      tbl,
      tbl
    );
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Enable Row Level Security on ALL 19 tables
-- -----------------------------------------------------------------------------
alter table public.wafula_profiles enable row level security;
alter table public.wafula_conversations enable row level security;
alter table public.wafula_messages enable row level security;
alter table public.wafula_saved_responses enable row level security;
alter table public.wafula_learning_sessions enable row level security;
alter table public.wafula_learning_objectives enable row level security;
alter table public.wafula_progress enable row level security;
alter table public.wafula_achievements enable row level security;
alter table public.wafula_user_preferences enable row level security;
alter table public.wafula_uploaded_documents enable row level security;
alter table public.wafula_knowledge_sources enable row level security;
alter table public.wafula_document_chunks enable row level security;
alter table public.wafula_research_sessions enable row level security;
alter table public.wafula_feedback enable row level security;
alter table public.wafula_safeguarding_events enable row level security;
alter table public.wafula_safeguarding_access_logs enable row level security;
alter table public.wafula_ai_usage enable row level security;
alter table public.wafula_provider_config enable row level security;
alter table public.wafula_audit_logs enable row level security;

-- Owner-only personal workspace policies
drop policy if exists wafula_profiles_own on public.wafula_profiles;
create policy wafula_profiles_own on public.wafula_profiles
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_conversations_own on public.wafula_conversations;
create policy wafula_conversations_own on public.wafula_conversations
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_messages_own on public.wafula_messages;
create policy wafula_messages_own on public.wafula_messages
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_saved_own on public.wafula_saved_responses;
create policy wafula_saved_own on public.wafula_saved_responses
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_sessions_own on public.wafula_learning_sessions;
create policy wafula_sessions_own on public.wafula_learning_sessions
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_objectives_own on public.wafula_learning_objectives;
create policy wafula_objectives_own on public.wafula_learning_objectives
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_progress_read on public.wafula_progress;
create policy wafula_progress_read on public.wafula_progress
  for select using (
    auth.uid() = user_id
    or public.wafula_is_school_admin(school_id)
  );

drop policy if exists wafula_progress_write on public.wafula_progress;
create policy wafula_progress_write on public.wafula_progress
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_achievements_read on public.wafula_achievements;
create policy wafula_achievements_read on public.wafula_achievements
  for select using (
    auth.uid() = user_id
    or public.wafula_is_school_admin(school_id)
  );

drop policy if exists wafula_achievements_write on public.wafula_achievements;
create policy wafula_achievements_write on public.wafula_achievements
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_prefs_own on public.wafula_user_preferences;
create policy wafula_prefs_own on public.wafula_user_preferences
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_research_own on public.wafula_research_sessions;
create policy wafula_research_own on public.wafula_research_sessions
  for all using (auth.uid() = user_id or public.wafula_is_platform_admin())
  with check (auth.uid() = user_id or public.wafula_is_platform_admin());

drop policy if exists wafula_feedback_insert on public.wafula_feedback;
create policy wafula_feedback_insert on public.wafula_feedback
  for insert with check (auth.uid() = user_id);

drop policy if exists wafula_feedback_select on public.wafula_feedback;
create policy wafula_feedback_select on public.wafula_feedback
  for select using (auth.uid() = user_id or public.wafula_is_school_admin(school_id));

-- Uploaded documents & RAG chunks (private to owner or shared within SAME school only)
drop policy if exists wafula_docs_select on public.wafula_uploaded_documents;
create policy wafula_docs_select on public.wafula_uploaded_documents
  for select using (
    auth.uid() = user_id
    or (visibility = 'school' and school_id is not null and school_id = public.wafula_current_school_id())
    or public.wafula_is_school_admin(school_id)
  );

drop policy if exists wafula_docs_write on public.wafula_uploaded_documents;
create policy wafula_docs_write on public.wafula_uploaded_documents
  for all using (auth.uid() = user_id or public.wafula_is_school_admin(school_id))
  with check (auth.uid() = user_id or public.wafula_is_school_admin(school_id));

-- Knowledge sources (global active or same school)
drop policy if exists wafula_ks_select on public.wafula_knowledge_sources;
create policy wafula_ks_select on public.wafula_knowledge_sources
  for select using (
    (school_id is null and is_active = true)
    or (school_id = public.wafula_current_school_id() and is_active = true)
    or public.wafula_is_school_admin(school_id)
  );

drop policy if exists wafula_ks_write on public.wafula_knowledge_sources;
create policy wafula_ks_write on public.wafula_knowledge_sources
  for all using (public.wafula_is_school_admin(school_id))
  with check (public.wafula_is_school_admin(school_id));

drop policy if exists wafula_chunks_select on public.wafula_document_chunks;
create policy wafula_chunks_select on public.wafula_document_chunks
  for select using (
    school_id is null
    or school_id = public.wafula_current_school_id()
    or public.wafula_is_school_admin(school_id)
  );

drop policy if exists wafula_chunks_write on public.wafula_document_chunks;
create policy wafula_chunks_write on public.wafula_document_chunks
  for all using (
    public.wafula_is_school_admin(school_id)
    or exists (
      select 1 from public.wafula_uploaded_documents d
      where d.id = document_id and d.user_id = auth.uid()
    )
  )
  with check (
    public.wafula_is_school_admin(school_id)
    or exists (
      select 1 from public.wafula_uploaded_documents d
      where d.id = document_id and d.user_id = auth.uid()
    )
  );

-- Safeguarding events (STRICT: authorised officers & admins ONLY)
drop policy if exists wafula_sg_select on public.wafula_safeguarding_events;
create policy wafula_sg_select on public.wafula_safeguarding_events
  for select using (public.wafula_is_safeguarding_officer(school_id));

drop policy if exists wafula_sg_update on public.wafula_safeguarding_events;
create policy wafula_sg_update on public.wafula_safeguarding_events
  for update using (public.wafula_is_safeguarding_officer(school_id))
  with check (public.wafula_is_safeguarding_officer(school_id));

-- Safeguarding access logs (IMMUTABLE: append-only, select for authorised officers only)
drop policy if exists wafula_sg_logs_select on public.wafula_safeguarding_access_logs;
create policy wafula_sg_logs_select on public.wafula_safeguarding_access_logs
  for select using (public.wafula_is_safeguarding_officer(school_id));

drop policy if exists wafula_sg_logs_insert on public.wafula_safeguarding_access_logs;
create policy wafula_sg_logs_insert on public.wafula_safeguarding_access_logs
  for insert with check (public.wafula_is_safeguarding_officer(school_id) and actor_user_id = auth.uid());

-- AI usage (admin-scoped)
drop policy if exists wafula_usage_select on public.wafula_ai_usage;
create policy wafula_usage_select on public.wafula_ai_usage
  for select using (public.wafula_is_school_admin(school_id) or auth.uid() = user_id);

-- Provider config (platform admin write, school admins read sanitized metadata)
drop policy if exists wafula_provider_select on public.wafula_provider_config;
create policy wafula_provider_select on public.wafula_provider_config
  for select using (public.wafula_current_role() = 'admin');

drop policy if exists wafula_provider_write on public.wafula_provider_config;
create policy wafula_provider_write on public.wafula_provider_config
  for all using (public.wafula_is_platform_admin())
  with check (public.wafula_is_platform_admin());

-- Audit logs (read-only for admins)
drop policy if exists wafula_audit_select on public.wafula_audit_logs;
create policy wafula_audit_select on public.wafula_audit_logs
  for select using (public.wafula_is_school_admin(school_id));
