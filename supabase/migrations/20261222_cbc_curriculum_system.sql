-- ============================================================================
-- MWALIMU HUB KENYA — PERMANENT CBC CURRICULUM DEFAULTS & SCHOOL CUSTOMISATION
-- Migration: 20261222_cbc_curriculum_system.sql
-- Idempotent: Safe to run multiple times in Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper: deterministic role checks against public.profiles
CREATE OR REPLACE FUNCTION public.mh_current_school_id()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NULLIF(btrim(p.school_id::text), '')
  FROM public.profiles p
  WHERE p.id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.mh_current_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT lower(coalesce(p.role::text, ''))
  FROM public.profiles p
  WHERE p.id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.mh_is_headteacher(target_school_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role::text, '')) IN ('admin', 'head')
      AND (
        NULLIF(btrim(p.school_id::text), '') = target_school_id
        OR NULLIF(btrim(p.school_id::text), '') IS NULL
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.mh_is_dos(target_school_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND NULLIF(btrim(p.school_id::text), '') = target_school_id
      AND lower(coalesce(p.trole::text, '')) = 'dos'
  );
$$;

CREATE OR REPLACE FUNCTION public.mh_is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND lower(coalesce(p.role::text, '')) = 'admin'
      AND NULLIF(btrim(p.school_id::text), '') IS NULL
  );
$$;

-- ============================================================================
-- 1. SYSTEM DEFAULT REPOSITORY TABLES (Protected National Defaults)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.curriculum_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  country text NOT NULL DEFAULT 'Kenya',
  curriculum_name text NOT NULL DEFAULT 'Kenya CBC',
  authority text NOT NULL,
  document_title text NOT NULL,
  document_url text,
  page_reference text,
  verification_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.curriculum_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country text NOT NULL DEFAULT 'Kenya',
  curriculum_code text NOT NULL DEFAULT 'KE-CBC',
  version_tag text NOT NULL UNIQUE,
  title text NOT NULL,
  effective_date date NOT NULL DEFAULT CURRENT_DATE,
  is_active boolean NOT NULL DEFAULT false,
  release_notes text,
  source_id uuid REFERENCES public.curriculum_sources(id) ON DELETE SET NULL,
  verification_status text NOT NULL DEFAULT 'partially_verified'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  published_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.curriculum_levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.curriculum_versions(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  display_order integer NOT NULL DEFAULT 0,
  configured boolean NOT NULL DEFAULT true,
  lesson_minutes integer NOT NULL DEFAULT 40 CHECK (lesson_minutes > 0 AND lesson_minutes <= 120),
  weekly_total_incl_ppi integer,
  verification_status text NOT NULL DEFAULT 'officially_verified'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  UNIQUE (version_id, code)
);

CREATE TABLE IF NOT EXISTS public.curriculum_grades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.curriculum_versions(id) ON DELETE CASCADE,
  level_id uuid NOT NULL REFERENCES public.curriculum_levels(id) ON DELETE CASCADE,
  code text NOT NULL,
  label text NOT NULL,
  numeric_order integer NOT NULL,
  verification_status text NOT NULL DEFAULT 'officially_verified'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  UNIQUE (version_id, code)
);

CREATE TABLE IF NOT EXISTS public.curriculum_learning_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.curriculum_versions(id) ON DELETE CASCADE,
  grade_id uuid NOT NULL REFERENCES public.curriculum_grades(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  is_practical boolean NOT NULL DEFAULT false,
  source_id uuid REFERENCES public.curriculum_sources(id) ON DELETE SET NULL,
  source_document text,
  source_page_ref text,
  verification_status text NOT NULL DEFAULT 'partially_verified'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  effective_date date NOT NULL DEFAULT CURRENT_DATE,
  UNIQUE (version_id, grade_id, code)
);

CREATE TABLE IF NOT EXISTS public.curriculum_lesson_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.curriculum_versions(id) ON DELETE CASCADE,
  learning_area_id uuid NOT NULL REFERENCES public.curriculum_learning_areas(id) ON DELETE CASCADE,
  lessons_per_week integer NOT NULL CHECK (lessons_per_week >= 0 AND lessons_per_week <= 20),
  lesson_minutes integer NOT NULL CHECK (lesson_minutes > 0 AND lesson_minutes <= 120),
  source_id uuid REFERENCES public.curriculum_sources(id) ON DELETE SET NULL,
  verification_status text NOT NULL DEFAULT 'officially_verified'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  UNIQUE (version_id, learning_area_id)
);

CREATE TABLE IF NOT EXISTS public.curriculum_strands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.curriculum_versions(id) ON DELETE CASCADE,
  learning_area_id uuid NOT NULL REFERENCES public.curriculum_learning_areas(id) ON DELETE CASCADE,
  strand_number text NOT NULL,
  name text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  source_id uuid REFERENCES public.curriculum_sources(id) ON DELETE SET NULL,
  source_document text,
  source_page_ref text,
  verification_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  UNIQUE (version_id, learning_area_id, strand_number)
);

CREATE TABLE IF NOT EXISTS public.curriculum_sub_strands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_id uuid NOT NULL REFERENCES public.curriculum_versions(id) ON DELETE CASCADE,
  strand_id uuid NOT NULL REFERENCES public.curriculum_strands(id) ON DELETE CASCADE,
  sub_strand_number text NOT NULL,
  name text NOT NULL,
  suggested_lessons integer NOT NULL DEFAULT 4 CHECK (suggested_lessons >= 1 AND suggested_lessons <= 60),
  key_inquiry_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  core_competencies jsonb NOT NULL DEFAULT '[]'::jsonb,
  values jsonb NOT NULL DEFAULT '[]'::jsonb,
  pcis jsonb NOT NULL DEFAULT '[]'::jsonb,
  learning_resources jsonb NOT NULL DEFAULT '[]'::jsonb,
  assessment_methods jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  source_id uuid REFERENCES public.curriculum_sources(id) ON DELETE SET NULL,
  source_document text,
  source_page_ref text,
  verification_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  UNIQUE (version_id, strand_id, sub_strand_number)
);

CREATE TABLE IF NOT EXISTS public.curriculum_learning_outcomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sub_strand_id uuid NOT NULL REFERENCES public.curriculum_sub_strands(id) ON DELETE CASCADE,
  outcome_code text NOT NULL,
  description text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  verification_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  UNIQUE (sub_strand_id, outcome_code)
);

CREATE TABLE IF NOT EXISTS public.curriculum_learning_experiences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sub_strand_id uuid NOT NULL REFERENCES public.curriculum_sub_strands(id) ON DELETE CASCADE,
  experience_code text NOT NULL,
  description text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  verification_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('officially_verified', 'partially_verified', 'pending_verification', 'custom_school')),
  UNIQUE (sub_strand_id, experience_code)
);

-- ============================================================================
-- 2. SCHOOL-SCOPED CONFIGURATION, OVERRIDES, APPROVAL WORKFLOW & AUDIT LOGS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.school_curriculum_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id text NOT NULL UNIQUE,
  active_version_tag text NOT NULL,
  custom_label text,
  enabled_grade_codes jsonb NOT NULL DEFAULT '[]'::jsonb,
  enabled_learning_area_keys jsonb NOT NULL DEFAULT '[]'::jsonb,
  auto_inherit_defaults boolean NOT NULL DEFAULT true,
  require_headteacher_approval boolean NOT NULL DEFAULT true,
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.school_curriculum_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id text NOT NULL,
  base_version_tag text NOT NULL,
  entity_type text NOT NULL
    CHECK (entity_type IN ('learning_area', 'strand', 'sub_strand', 'outcome', 'experience', 'lesson_allocation')),
  target_key text NOT NULL,
  parent_key text,
  grade_code text NOT NULL,
  learning_area_code text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('create', 'update', 'disable')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text,
  badge text NOT NULL DEFAULT 'school_customisation'
    CHECK (badge IN ('official_default', 'school_customisation', 'pending_approval', 'deprecated')),
  approval_status text NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('official_default', 'school_customisation', 'pending_approval', 'approved', 'rejected', 'deprecated')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_name text,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_by_name text,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, entity_type, target_key)
);

CREATE TABLE IF NOT EXISTS public.curriculum_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id text NOT NULL,
  request_type text NOT NULL
    CHECK (request_type IN ('dos_major_change', 'teacher_suggestion', 'error_report', 'csv_import')),
  entity_type text NOT NULL
    CHECK (entity_type IN ('learning_area', 'strand', 'sub_strand', 'outcome', 'experience', 'lesson_allocation', 'general')),
  target_key text,
  grade_code text,
  learning_area_code text,
  title text NOT NULL,
  description text NOT NULL,
  proposed_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_by_name text,
  submitted_by_role text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_by_name text,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.curriculum_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id text NOT NULL,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name text,
  actor_role text,
  action text NOT NULL,
  entity_type text NOT NULL,
  target_key text,
  before_snapshot jsonb,
  after_snapshot jsonb,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Teaching records table (drives real curriculum coverage — NEVER generated schemes!)
CREATE TABLE IF NOT EXISTS public.curriculum_teaching_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id text NOT NULL,
  grade_code text NOT NULL,
  learning_area_code text NOT NULL,
  strand_name text NOT NULL,
  sub_strand_key text NOT NULL,
  sub_strand_name text NOT NULL,
  teacher_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  teacher_name text,
  taught_date date NOT NULL DEFAULT CURRENT_DATE,
  scheme_id text,
  lesson_key text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, sub_strand_key, taught_date, teacher_id)
);

-- ============================================================================
-- 3. INDEXES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_curr_grades_version ON public.curriculum_grades(version_id, numeric_order);
CREATE INDEX IF NOT EXISTS idx_curr_la_grade ON public.curriculum_learning_areas(version_id, grade_id);
CREATE INDEX IF NOT EXISTS idx_curr_strands_la ON public.curriculum_strands(learning_area_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_curr_sub_strands_strand ON public.curriculum_sub_strands(strand_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_curr_outcomes_sub ON public.curriculum_learning_outcomes(sub_strand_id);
CREATE INDEX IF NOT EXISTS idx_curr_exp_sub ON public.curriculum_learning_experiences(sub_strand_id);
CREATE INDEX IF NOT EXISTS idx_school_curr_overrides_school ON public.school_curriculum_overrides(school_id, grade_code, learning_area_code);
CREATE INDEX IF NOT EXISTS idx_curr_change_req_school_status ON public.curriculum_change_requests(school_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_curr_audit_school_time ON public.curriculum_audit_logs(school_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_curr_teaching_school_la ON public.curriculum_teaching_records(school_id, grade_code, learning_area_code);

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- ============================================================================

ALTER TABLE public.curriculum_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_learning_areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_lesson_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_strands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_sub_strands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_learning_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_learning_experiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_curriculum_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_curriculum_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_change_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_teaching_records ENABLE ROW LEVEL SECURITY;

-- System defaults: read for authenticated users; write ONLY for platform admins
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'curriculum_sources',
    'curriculum_versions',
    'curriculum_levels',
    'curriculum_grades',
    'curriculum_learning_areas',
    'curriculum_lesson_allocations',
    'curriculum_strands',
    'curriculum_sub_strands',
    'curriculum_learning_outcomes',
    'curriculum_learning_experiences'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_read_auth ON public.%I', tbl, tbl);
    EXECUTE format('CREATE POLICY %I_read_auth ON public.%I FOR SELECT TO authenticated USING (true)', tbl, tbl);

    EXECUTE format('DROP POLICY IF EXISTS %I_write_admin ON public.%I', tbl, tbl);
    EXECUTE format('CREATE POLICY %I_write_admin ON public.%I FOR ALL TO authenticated USING (public.mh_is_platform_admin()) WITH CHECK (public.mh_is_platform_admin())', tbl, tbl);
  END LOOP;
END $$;

-- School settings: tenant read; Headteacher/DOS write
DROP POLICY IF EXISTS scs_read_tenant ON public.school_curriculum_settings;
CREATE POLICY scs_read_tenant ON public.school_curriculum_settings
  FOR SELECT TO authenticated
  USING (school_id = public.mh_current_school_id() OR public.mh_is_platform_admin());

DROP POLICY IF EXISTS scs_write_lead ON public.school_curriculum_settings;
CREATE POLICY scs_write_lead ON public.school_curriculum_settings
  FOR ALL TO authenticated
  USING (public.mh_is_headteacher(school_id) OR public.mh_is_dos(school_id))
  WITH CHECK (public.mh_is_headteacher(school_id) OR public.mh_is_dos(school_id));

-- School overrides: tenant read; Headteacher/DOS write (DOS cannot delete approved defaults)
DROP POLICY IF EXISTS sco_read_tenant ON public.school_curriculum_overrides;
CREATE POLICY sco_read_tenant ON public.school_curriculum_overrides
  FOR SELECT TO authenticated
  USING (school_id = public.mh_current_school_id() OR public.mh_is_platform_admin());

DROP POLICY IF EXISTS sco_write_lead ON public.school_curriculum_overrides;
CREATE POLICY sco_write_lead ON public.school_curriculum_overrides
  FOR INSERT TO authenticated
  WITH CHECK (public.mh_is_headteacher(school_id) OR public.mh_is_dos(school_id));

DROP POLICY IF EXISTS sco_update_lead ON public.school_curriculum_overrides;
CREATE POLICY sco_update_lead ON public.school_curriculum_overrides
  FOR UPDATE TO authenticated
  USING (public.mh_is_headteacher(school_id) OR public.mh_is_dos(school_id))
  WITH CHECK (public.mh_is_headteacher(school_id) OR public.mh_is_dos(school_id));

DROP POLICY IF EXISTS sco_delete_head ON public.school_curriculum_overrides;
CREATE POLICY sco_delete_head ON public.school_curriculum_overrides
  FOR DELETE TO authenticated
  USING (public.mh_is_headteacher(school_id));

-- Change requests: tenant read; Teachers/DOS/Head can submit; ONLY Headteacher can review/update
DROP POLICY IF EXISTS ccr_read_tenant ON public.curriculum_change_requests;
CREATE POLICY ccr_read_tenant ON public.curriculum_change_requests
  FOR SELECT TO authenticated
  USING (school_id = public.mh_current_school_id() OR public.mh_is_platform_admin());

DROP POLICY IF EXISTS ccr_insert_member ON public.curriculum_change_requests;
CREATE POLICY ccr_insert_member ON public.curriculum_change_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    school_id = public.mh_current_school_id()
    AND public.mh_current_role() IN ('teacher', 'admin', 'head')
  );

DROP POLICY IF EXISTS ccr_review_head ON public.curriculum_change_requests;
CREATE POLICY ccr_review_head ON public.curriculum_change_requests
  FOR UPDATE TO authenticated
  USING (public.mh_is_headteacher(school_id))
  WITH CHECK (public.mh_is_headteacher(school_id));

-- Audit logs: append-only! Headteacher/DOS/Platform Admin read; NO update/delete by school users
DROP POLICY IF EXISTS cal_read_lead ON public.curriculum_audit_logs;
CREATE POLICY cal_read_lead ON public.curriculum_audit_logs
  FOR SELECT TO authenticated
  USING (public.mh_is_headteacher(school_id) OR public.mh_is_dos(school_id));

DROP POLICY IF EXISTS cal_insert_tenant ON public.curriculum_audit_logs;
CREATE POLICY cal_insert_tenant ON public.curriculum_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (school_id = public.mh_current_school_id() OR public.mh_is_platform_admin());

-- Teaching records: tenant read; teachers/DOS/head insert own school records
DROP POLICY IF EXISTS ctr_read_tenant ON public.curriculum_teaching_records;
CREATE POLICY ctr_read_tenant ON public.curriculum_teaching_records
  FOR SELECT TO authenticated
  USING (school_id = public.mh_current_school_id() OR public.mh_is_platform_admin());

DROP POLICY IF EXISTS ctr_insert_staff ON public.curriculum_teaching_records;
CREATE POLICY ctr_insert_staff ON public.curriculum_teaching_records
  FOR INSERT TO authenticated
  WITH CHECK (
    school_id = public.mh_current_school_id()
    AND public.mh_current_role() IN ('teacher', 'admin', 'head')
  );

-- ============================================================================
-- 5. IDEMPOTENT SEED DATA — KENYA CBC DEFAULT REPOSITORY
-- Honest verification policy: No fabricated KICD page citations.
-- Lesson allocations verified from MoE/KICD rationalised framework.
-- Starter strands/sub-strands marked partially_verified/pending_verification.
-- ============================================================================

INSERT INTO public.curriculum_sources (code, authority, document_title, verification_status, notes)
VALUES
  (
    'MOE-RATIONALISED-2024',
    'Ministry of Education Kenya / KICD',
    'Rationalised Learning Areas & Weekly Lesson Allocations (Pre-Primary, Primary & Junior School)',
    'officially_verified',
    'Weekly lesson counts and durations match published Ministry/KICD rationalised allocations.'
  ),
  (
    'KICD-CBC-STARTER',
    'KICD Curriculum Designs (Pending exact PDF page verification)',
    'Kenya CBC Core Strand & Sub-strand Starter Repository',
    'partially_verified',
    'Starter structure provided so schools generate schemes immediately. Confirm exact page citations against current KICD Curriculum Design PDFs.'
  ),
  (
    'KICD-SENIOR-PENDING',
    'KICD Senior School Framework',
    'Senior School (Grades 10-12) Pathway Allocations',
    'pending_verification',
    'Senior school allocations intentionally left unconfigured until school pathway selection is set.'
  )
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.curriculum_versions (
  version_tag, title, effective_date, is_active, release_notes, source_id, verification_status
)
VALUES (
  'KE-CBC-2025.1',
  'Kenya CBC Rationalised Baseline (2025.1)',
  '2025-01-06',
  true,
  'Initial permanent Kenya CBC baseline with verified MoE/KICD lesson allocations for Lower Primary, Upper Primary, and Junior School, plus starter strands/sub-strands clearly marked by verification status.',
  (SELECT id FROM public.curriculum_sources WHERE code = 'MOE-RATIONALISED-2024'),
  'partially_verified'
)
ON CONFLICT (version_tag) DO NOTHING;

-- Education Levels
INSERT INTO public.curriculum_levels (version_id, code, name, display_order, configured, lesson_minutes, weekly_total_incl_ppi, verification_status)
SELECT v.id, x.code, x.name, x.ord, x.cfg, x.mins, x.wk_total, x.vstatus
FROM public.curriculum_versions v
CROSS JOIN (VALUES
  ('pre_primary',   'Pre-Primary',   1, true,  30, NULL::integer, 'pending_verification'),
  ('lower_primary', 'Lower Primary', 2, true,  30, 31,            'officially_verified'),
  ('upper_primary', 'Upper Primary', 3, true,  35, 35,            'officially_verified'),
  ('junior_school', 'Junior School', 4, true,  40, 41,            'officially_verified'),
  ('senior_school', 'Senior School', 5, false, 40, NULL::integer, 'pending_verification')
) AS x(code, name, ord, cfg, mins, wk_total, vstatus)
WHERE v.version_tag = 'KE-CBC-2025.1'
ON CONFLICT (version_id, code) DO NOTHING;

-- Grades (PP1, PP2, Grades 1-12)
INSERT INTO public.curriculum_grades (version_id, level_id, code, label, numeric_order, verification_status)
SELECT v.id, l.id, g.code, g.label, g.num, g.vstatus
FROM public.curriculum_versions v
JOIN public.curriculum_levels l ON l.version_id = v.id
JOIN (VALUES
  ('pre_primary',   'PP1', 'PP1',      -1, 'pending_verification'),
  ('pre_primary',   'PP2', 'PP2',       0, 'pending_verification'),
  ('lower_primary', 'G1',  'Grade 1',   1, 'officially_verified'),
  ('lower_primary', 'G2',  'Grade 2',   2, 'officially_verified'),
  ('lower_primary', 'G3',  'Grade 3',   3, 'officially_verified'),
  ('upper_primary', 'G4',  'Grade 4',   4, 'officially_verified'),
  ('upper_primary', 'G5',  'Grade 5',   5, 'officially_verified'),
  ('upper_primary', 'G6',  'Grade 6',   6, 'officially_verified'),
  ('junior_school', 'G7',  'Grade 7',   7, 'officially_verified'),
  ('junior_school', 'G8',  'Grade 8',   8, 'officially_verified'),
  ('junior_school', 'G9',  'Grade 9',   9, 'officially_verified'),
  ('senior_school', 'G10', 'Grade 10', 10, 'pending_verification'),
  ('senior_school', 'G11', 'Grade 11', 11, 'pending_verification'),
  ('senior_school', 'G12', 'Grade 12', 12, 'pending_verification')
) AS g(level_code, code, label, num, vstatus) ON g.level_code = l.code
WHERE v.version_tag = 'KE-CBC-2025.1'
ON CONFLICT (version_id, code) DO NOTHING;

-- Learning Areas & Lesson Allocations for Lower Primary (G1-3), Upper Primary (G4-6), Junior School (G7-9)
WITH la_seed(level_code, code, name, lpw, mins, is_prac, vstatus) AS (
  VALUES
    -- Lower Primary (30 min, 31/wk incl PPI)
    ('lower_primary', 'IND', 'Indigenous Language',      2, 30, false, 'officially_verified'),
    ('lower_primary', 'KIS', 'Kiswahili/KSL',            4, 30, false, 'officially_verified'),
    ('lower_primary', 'ENG', 'English',                  5, 30, false, 'officially_verified'),
    ('lower_primary', 'MAT', 'Mathematics',              5, 30, false, 'officially_verified'),
    ('lower_primary', 'REL', 'Religious Education',      3, 30, false, 'officially_verified'),
    ('lower_primary', 'ENV', 'Environmental Activities', 4, 30, false, 'officially_verified'),
    ('lower_primary', 'CRE', 'Creative Activities',      7, 30, true,  'officially_verified'),
    ('lower_primary', 'PPI', 'PPI',                      1, 30, false, 'officially_verified'),
    -- Upper Primary (35 min, 35/wk incl PPI)
    ('upper_primary', 'ENG', 'English',                  5, 35, false, 'officially_verified'),
    ('upper_primary', 'KIS', 'Kiswahili/KSL',            4, 35, false, 'officially_verified'),
    ('upper_primary', 'MAT', 'Mathematics',              5, 35, false, 'officially_verified'),
    ('upper_primary', 'REL', 'Religious Education',      3, 35, false, 'officially_verified'),
    ('upper_primary', 'SCI', 'Science and Technology',   4, 35, true,  'officially_verified'),
    ('upper_primary', 'AGR', 'Agriculture',              4, 35, true,  'officially_verified'),
    ('upper_primary', 'SST', 'Social Studies',           3, 35, false, 'officially_verified'),
    ('upper_primary', 'CRA', 'Creative Arts',            6, 35, true,  'officially_verified'),
    ('upper_primary', 'PPI', 'PPI',                      1, 35, false, 'officially_verified'),
    -- Junior School (40 min, 41/wk incl PPI)
    ('junior_school', 'ENG', 'English',                  5, 40, false, 'officially_verified'),
    ('junior_school', 'KIS', 'Kiswahili/KSL',            4, 40, false, 'officially_verified'),
    ('junior_school', 'MAT', 'Mathematics',              5, 40, false, 'officially_verified'),
    ('junior_school', 'REL', 'Religious Education',      4, 40, false, 'officially_verified'),
    ('junior_school', 'SST', 'Social Studies',           4, 40, false, 'officially_verified'),
    ('junior_school', 'ISC', 'Integrated Science',       5, 40, true,  'officially_verified'),
    ('junior_school', 'PTS', 'Pre-Technical Studies',    4, 40, true,  'officially_verified'),
    ('junior_school', 'AGR', 'Agriculture',              4, 40, true,  'officially_verified'),
    ('junior_school', 'CAS', 'Creative Arts and Sports', 5, 40, true,  'officially_verified'),
    ('junior_school', 'PPI', 'PPI',                      1, 40, false, 'officially_verified')
)
INSERT INTO public.curriculum_learning_areas (
  version_id, grade_id, code, name, is_practical, source_id, source_document, verification_status
)
SELECT
  v.id,
  g.id,
  s.code,
  s.name,
  s.is_prac,
  (SELECT id FROM public.curriculum_sources WHERE code = 'MOE-RATIONALISED-2024'),
  'MoE/KICD Rationalised Curriculum Framework',
  s.vstatus
FROM public.curriculum_versions v
JOIN public.curriculum_levels l ON l.version_id = v.id
JOIN public.curriculum_grades g ON g.level_id = l.id
JOIN la_seed s ON s.level_code = l.code
WHERE v.version_tag = 'KE-CBC-2025.1'
ON CONFLICT (version_id, grade_id, code) DO NOTHING;

WITH la_alloc(level_code, code, lpw, mins) AS (
  VALUES
    ('lower_primary', 'IND', 2, 30), ('lower_primary', 'KIS', 4, 30), ('lower_primary', 'ENG', 5, 30),
    ('lower_primary', 'MAT', 5, 30), ('lower_primary', 'REL', 3, 30), ('lower_primary', 'ENV', 4, 30),
    ('lower_primary', 'CRE', 7, 30), ('lower_primary', 'PPI', 1, 30),
    ('upper_primary', 'ENG', 5, 35), ('upper_primary', 'KIS', 4, 35), ('upper_primary', 'MAT', 5, 35),
    ('upper_primary', 'REL', 3, 35), ('upper_primary', 'SCI', 4, 35), ('upper_primary', 'AGR', 4, 35),
    ('upper_primary', 'SST', 3, 35), ('upper_primary', 'CRA', 6, 35), ('upper_primary', 'PPI', 1, 35),
    ('junior_school', 'ENG', 5, 40), ('junior_school', 'KIS', 4, 40), ('junior_school', 'MAT', 5, 40),
    ('junior_school', 'REL', 4, 40), ('junior_school', 'SST', 4, 40), ('junior_school', 'ISC', 5, 40),
    ('junior_school', 'PTS', 4, 40), ('junior_school', 'AGR', 4, 40), ('junior_school', 'CAS', 5, 40),
    ('junior_school', 'PPI', 1, 40)
)
INSERT INTO public.curriculum_lesson_allocations (
  version_id, learning_area_id, lessons_per_week, lesson_minutes, source_id, verification_status
)
SELECT
  v.id,
  la.id,
  a.lpw,
  a.mins,
  (SELECT id FROM public.curriculum_sources WHERE code = 'MOE-RATIONALISED-2024'),
  'officially_verified'
FROM public.curriculum_versions v
JOIN public.curriculum_levels l ON l.version_id = v.id
JOIN public.curriculum_grades g ON g.level_id = l.id
JOIN public.curriculum_learning_areas la ON la.grade_id = g.id AND la.version_id = v.id
JOIN la_alloc a ON a.level_code = l.code AND a.code = la.code
WHERE v.version_tag = 'KE-CBC-2025.1'
ON CONFLICT (version_id, learning_area_id) DO NOTHING;

-- Starter note: Complete strand/sub-strand seeding is kept synchronized via the backend
-- catalog (src/lib/cbcCurriculumDefaults.ts) and can also be extended safely here via
-- INSERT ... ON CONFLICT DO NOTHING without overwriting school customisations.
