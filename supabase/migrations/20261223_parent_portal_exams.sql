-- Mwalimu Hub Parent Assessment Results Portal (Cloudflare / Static-Safe Backend)
-- Stores released exam snapshots securely in Supabase so parent portal links
-- (/results/<slug>) work from ANY browser, including static Cloudflare Workers hosting.
-- Anonymous callers CANNOT SELECT from parent_portal_exams directly; they can only
-- read public exam titles via get_parent_portal_meta() or look up ONE matching learner
-- by Admission Number via lookup_parent_portal_result().

CREATE TABLE IF NOT EXISTS public.parent_portal_exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id text NOT NULL,
  school_name text NOT NULL DEFAULT 'Mwalimu Hub School',
  school_motto text NOT NULL DEFAULT '',
  school_contacts text NOT NULL DEFAULT '',
  school_badge text,
  exam_id text NOT NULL,
  slug text NOT NULL,
  exam_title text NOT NULL,
  term text NOT NULL DEFAULT '',
  date_label text NOT NULL DEFAULT '',
  levels_only boolean NOT NULL DEFAULT false,
  show_position boolean NOT NULL DEFAULT true,
  show_remarks boolean NOT NULL DEFAULT true,
  published_by text NOT NULL DEFAULT '',
  published_date_label text NOT NULL DEFAULT '',
  learners jsonb NOT NULL DEFAULT '[]'::jsonb,
  synced_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, exam_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_parent_portal_exams_slug_lower
  ON public.parent_portal_exams (lower(slug));

CREATE INDEX IF NOT EXISTS idx_parent_portal_exams_school_synced
  ON public.parent_portal_exams (school_id, synced_at DESC);

ALTER TABLE public.parent_portal_exams ENABLE ROW LEVEL SECURITY;

-- Self-contained staff check (teachers/admins for that school, or platform admin)
DROP POLICY IF EXISTS parent_portal_exams_staff_select ON public.parent_portal_exams;
CREATE POLICY parent_portal_exams_staff_select
  ON public.parent_portal_exams
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('teacher', 'admin')
        AND (
          NULLIF(btrim(p.school_id::text), '') = parent_portal_exams.school_id
          OR (p.role = 'admin' AND NULLIF(btrim(p.school_id::text), '') IS NULL)
        )
    )
  );

DROP POLICY IF EXISTS parent_portal_exams_staff_insert ON public.parent_portal_exams;
CREATE POLICY parent_portal_exams_staff_insert
  ON public.parent_portal_exams
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('teacher', 'admin')
        AND (
          NULLIF(btrim(p.school_id::text), '') = parent_portal_exams.school_id
          OR (p.role = 'admin' AND NULLIF(btrim(p.school_id::text), '') IS NULL)
        )
    )
  );

DROP POLICY IF EXISTS parent_portal_exams_staff_update ON public.parent_portal_exams;
CREATE POLICY parent_portal_exams_staff_update
  ON public.parent_portal_exams
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('teacher', 'admin')
        AND (
          NULLIF(btrim(p.school_id::text), '') = parent_portal_exams.school_id
          OR (p.role = 'admin' AND NULLIF(btrim(p.school_id::text), '') IS NULL)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('teacher', 'admin')
        AND (
          NULLIF(btrim(p.school_id::text), '') = parent_portal_exams.school_id
          OR (p.role = 'admin' AND NULLIF(btrim(p.school_id::text), '') IS NULL)
        )
    )
  );

DROP POLICY IF EXISTS parent_portal_exams_staff_delete ON public.parent_portal_exams;
CREATE POLICY parent_portal_exams_staff_delete
  ON public.parent_portal_exams
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role IN ('teacher', 'admin')
        AND (
          NULLIF(btrim(p.school_id::text), '') = parent_portal_exams.school_id
          OR (p.role = 'admin' AND NULLIF(btrim(p.school_id::text), '') IS NULL)
        )
    )
  );

-- Public metadata lookup (NO learner names or marks returned)
CREATE OR REPLACE FUNCTION public.get_parent_portal_meta(
  p_slug text DEFAULT NULL,
  p_school_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slug text := NULLIF(lower(btrim(COALESCE(p_slug, ''))), '');
  v_school text := NULLIF(btrim(COALESCE(p_school_id, '')), '');
  v_schools jsonb;
  v_exams jsonb;
BEGIN
  WITH matched AS (
    SELECT e.*
    FROM public.parent_portal_exams e
    WHERE (v_slug IS NULL OR lower(e.slug) = v_slug)
      AND (v_school IS NULL OR e.school_id = v_school)
    ORDER BY e.synced_at DESC
    LIMIT 100
  )
  SELECT
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'schoolId', s.school_id,
            'schoolName', s.school_name,
            'schoolMotto', s.school_motto,
            'schoolBadge', s.school_badge
          )
        )
        FROM (
          SELECT DISTINCT ON (m.school_id)
            m.school_id, m.school_name, m.school_motto, m.school_badge
          FROM matched m
          ORDER BY m.school_id, m.synced_at DESC
        ) s
      ),
      '[]'::jsonb
    ),
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'schoolId', m.school_id,
            'schoolName', m.school_name,
            'examId', m.exam_id,
            'slug', m.slug,
            'examTitle', m.exam_title,
            'term', m.term,
            'dateLabel', m.date_label
          )
          ORDER BY m.synced_at DESC
        )
        FROM matched m
      ),
      '[]'::jsonb
    )
  INTO v_schools, v_exams;

  RETURN jsonb_build_object('schools', v_schools, 'exams', v_exams);
END;
$$;

-- Single-learner lookup by Admission Number (and optional Assessment Number)
CREATE OR REPLACE FUNCTION public.lookup_parent_portal_result(
  p_adm text,
  p_slug text DEFAULT NULL,
  p_school_id text DEFAULT NULL,
  p_exam_id text DEFAULT NULL,
  p_assessment_no text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_adm text := regexp_replace(lower(btrim(COALESCE(p_adm, ''))), '\s+', '', 'g');
  v_assess text := regexp_replace(lower(btrim(COALESCE(p_assessment_no, ''))), '\s+', '', 'g');
  v_slug text := NULLIF(lower(btrim(COALESCE(p_slug, ''))), '');
  v_school text := NULLIF(btrim(COALESCE(p_school_id, '')), '');
  v_exam_id text := NULLIF(btrim(COALESCE(p_exam_id, '')), '');
  v_exam record;
  v_learner jsonb;
  v_has_candidates boolean := false;
BEGIN
  IF v_adm = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Enter your child''s Admission Number.');
  END IF;

  FOR v_exam IN
    SELECT *
    FROM public.parent_portal_exams e
    WHERE (v_slug IS NULL OR lower(e.slug) = v_slug)
      AND (v_school IS NULL OR e.school_id = v_school)
      AND (v_exam_id IS NULL OR e.exam_id = v_exam_id)
    ORDER BY e.synced_at DESC
    LIMIT 25
  LOOP
    v_has_candidates := true;
    SELECT elem
    INTO v_learner
    FROM jsonb_array_elements(v_exam.learners) AS elem
    WHERE regexp_replace(lower(btrim(COALESCE(elem->>'adm', ''))), '\s+', '', 'g') = v_adm
      AND (
        v_assess = ''
        OR regexp_replace(lower(btrim(COALESCE(elem->>'assessmentNo', ''))), '\s+', '', 'g') = v_assess
      )
    LIMIT 1;

    IF v_learner IS NOT NULL THEN
      RETURN jsonb_build_object(
        'ok', true,
        'school', jsonb_build_object(
          'schoolId', v_exam.school_id,
          'schoolName', v_exam.school_name,
          'schoolMotto', v_exam.school_motto,
          'schoolContacts', v_exam.school_contacts,
          'schoolBadge', v_exam.school_badge
        ),
        'exam', jsonb_build_object(
          'examId', v_exam.exam_id,
          'examTitle', v_exam.exam_title,
          'term', v_exam.term,
          'dateLabel', v_exam.date_label,
          'levelsOnly', v_exam.levels_only,
          'showPosition', v_exam.show_position,
          'showRemarks', v_exam.show_remarks,
          'publishedBy', v_exam.published_by,
          'publishedDateLabel', v_exam.published_date_label
        ),
        'learner', v_learner
      );
    END IF;
  END LOOP;

  IF NOT v_has_candidates THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'No released assessment portal results found yet. Ask the school to release or share the exam link.'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', false,
    'error', 'No matching learner found for that Admission Number. Please check the number carefully.'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_parent_portal_meta(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lookup_parent_portal_result(text, text, text, text, text) TO anon, authenticated;
