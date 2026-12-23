-- Parent Assessment Results Portal: add first-name safety verification
-- and return exam release date + distinct participating exam grades in metadata.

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
            'dateLabel', m.date_label,
            'publishedDateLabel', COALESCE(NULLIF(m.published_date_label, ''), m.date_label),
            'grades', COALESCE(
              (
                SELECT jsonb_agg(g ORDER BY g)
                FROM (
                  SELECT DISTINCT NULLIF(btrim(elem->>'grade'), '') AS g
                  FROM jsonb_array_elements(m.learners) AS elem
                ) gs
                WHERE g IS NOT NULL
              ),
              '[]'::jsonb
            )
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

DROP FUNCTION IF EXISTS public.lookup_parent_portal_result(text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.lookup_parent_portal_result(
  p_adm text,
  p_slug text DEFAULT NULL,
  p_school_id text DEFAULT NULL,
  p_exam_id text DEFAULT NULL,
  p_assessment_no text DEFAULT NULL,
  p_first_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_adm text := regexp_replace(lower(btrim(COALESCE(p_adm, ''))), '\s+', '', 'g');
  v_first text := regexp_replace(lower(btrim(COALESCE(p_first_name, ''))), '\s+', ' ', 'g');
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
  IF v_first <> '' AND length(v_first) < 2 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Enter your child''s First Name.');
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
        v_first = ''
        OR split_part(regexp_replace(lower(btrim(COALESCE(elem->>'name', ''))), '\s+', ' ', 'g'), ' ', 1) = v_first
        OR (
          position(' ' in v_first) > 0
          AND (
            regexp_replace(lower(btrim(COALESCE(elem->>'name', ''))), '\s+', ' ', 'g') = v_first
            OR regexp_replace(lower(btrim(COALESCE(elem->>'name', ''))), '\s+', ' ', 'g') LIKE (v_first || ' %')
          )
        )
      )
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
    'error', 'No matching result found. Please check both the Admission Number and First Name.'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_parent_portal_meta(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lookup_parent_portal_result(text, text, text, text, text, text) TO anon, authenticated;
