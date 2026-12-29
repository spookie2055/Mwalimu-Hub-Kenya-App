-- =============================================================================
-- Mwalimu Hub Kenya — Teacher's Workspace & Intelligent Class Management
-- Powered by Hart Technologies
-- Additive, idempotent, school-isolated & RLS-enforced migration.
-- Preserves all existing school tables, docs, wallets, public library & data.
-- DO NOT store confidential counselling notes in academic reports or Wafula logs.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Security Helper Functions
-- -----------------------------------------------------------------------------
create or replace function public.tw_normalize_grade(raw_grade text)
returns text
language sql
immutable
as $$
  select trim(regexp_replace(lower(coalesce(raw_grade, '')), '\s+', ' ', 'g'));
$$;

create or replace function public.tw_is_school_staff(target_school text)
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
      and p.role in ('teacher', 'admin')
      and nullif(trim(coalesce(p.school_id::text, '')), '') is not null
      and p.school_id::text = target_school
  );
$$;

create or replace function public.tw_is_school_headteacher(target_school text)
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
      and nullif(trim(coalesce(p.school_id::text, '')), '') is not null
      and p.school_id::text = target_school
  );
$$;

create or replace function public.tw_is_deputy_delegated(target_school text, scope_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.docs d
    join public.profiles p on p.id = auth.uid()
    where d.school = target_school
      and d.path = 'school/settings'
      and p.school_id::text = target_school
      and p.role = 'teacher'
      and coalesce(d.body->'workspaceDelegation'->'deputyUserIds', '[]'::jsonb) ? p.id::text
      and (
        scope_key is null
        or coalesce(d.body->'workspaceDelegation'->'scopes', '["all"]'::jsonb) ? scope_key
        or coalesce(d.body->'workspaceDelegation'->'scopes', '["all"]'::jsonb) ? 'all'
      )
  );
$$;

create or replace function public.tw_is_class_teacher_for(target_school text, target_grade text)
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
      and p.role = 'teacher'
      and p.school_id::text = target_school
      and p.trole = 'class'
      and public.tw_normalize_grade(p.cgrade) = public.tw_normalize_grade(target_grade)
  )
  or exists (
    select 1
    from public.class_teacher_assignments cta
    where cta.school_id = target_school
      and cta.teacher_id = auth.uid()
      and cta.is_active = true
      and public.tw_normalize_grade(cta.grade) = public.tw_normalize_grade(target_grade)
  );
$$;

create or replace function public.tw_is_authorised_for_grade(target_school text, target_grade text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.tw_is_school_headteacher(target_school)
    or public.tw_is_deputy_delegated(target_school, 'classes')
    or public.tw_is_class_teacher_for(target_school, target_grade)
    or exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'teacher'
        and p.school_id::text = target_school
        and p.assign is not null
        and exists (
          select 1
          from jsonb_object_keys(coalesce(to_jsonb(p.assign), '{}'::jsonb)) as k(grade_key)
          where public.tw_normalize_grade(k.grade_key) = public.tw_normalize_grade(target_grade)
        )
    );
$$;

-- STRICT CONFIDENTIALITY CHECK:
-- Platform Admins (school_id IS NULL) do NOT receive automatic unrestricted
-- access to confidential learner counselling records.
-- Regular subject/class teachers also do NOT get automatic access unless
-- explicitly appointed in school/settings.body.gncAccess.allowedUserIds.
create or replace function public.tw_is_gnc_counselling_officer(target_school text)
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
      and p.role in ('teacher', 'admin')
      and nullif(trim(coalesce(p.school_id::text, '')), '') is not null
      and p.school_id::text = target_school
      and (
        exists (
          select 1
          from public.docs d
          where d.school = target_school
            and d.path = 'school/settings'
            and coalesce(d.body->'gncAccess'->'allowedUserIds', '[]'::jsonb) ? p.id::text
        )
        or (
          p.role = 'admin'
          and not exists (
            select 1
            from public.docs d
            where d.school = target_school
              and d.path = 'school/settings'
              and (d.body->'gncAccess'->>'allowHeadteacher') = 'false'
          )
        )
        or exists (
          select 1
          from public.docs d
          where d.school = target_school
            and d.path = 'staff_contacts/main'
            and lower(coalesce(d.body->'roles'->(p.id::text)->>'label', '')) ~ '(counsel|guidance|gnc|safeguard)'
        )
      )
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Class Teacher Assignments (with full history & automatic activation)
-- -----------------------------------------------------------------------------
create table if not exists public.class_teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  grade text not null,
  grade_norm text not null,
  is_active boolean not null default true,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  revoked_at timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_cta_school_teacher
  on public.class_teacher_assignments(school_id, teacher_id, is_active);

create index if not exists idx_cta_school_grade
  on public.class_teacher_assignments(school_id, grade_norm, is_active);

create unique index if not exists idx_cta_unique_active_teacher_grade
  on public.class_teacher_assignments(school_id, teacher_id, grade_norm)
  where is_active = true;

alter table public.class_teacher_assignments enable row level security;

drop policy if exists "cta_select_authorised" on public.class_teacher_assignments;
create policy "cta_select_authorised" on public.class_teacher_assignments
  for select using (
    teacher_id = auth.uid()
    or public.tw_is_school_staff(school_id)
  );

drop policy if exists "cta_manage_headteacher" on public.class_teacher_assignments;
create policy "cta_manage_headteacher" on public.class_teacher_assignments
  for all using (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_deputy_delegated(school_id, 'assignments')
  )
  with check (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_deputy_delegated(school_id, 'assignments')
  );

-- Auto-sync trigger: assigning/removing trole='class' and cgrade on profiles
-- automatically activates the Teacher's Workspace class rights or revokes old ones.
create or replace function public.tw_sync_class_teacher_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_school text;
  v_grade text;
  v_norm text;
begin
  v_school := nullif(trim(coalesce(new.school_id::text, '')), '');
  if v_school is null then
    return new;
  end if;

  if new.role = 'teacher' and new.trole = 'class' and nullif(trim(coalesce(new.cgrade, '')), '') is not null then
    v_grade := trim(new.cgrade);
    v_norm := public.tw_normalize_grade(v_grade);

    -- Revoke any previous class assignments for this teacher that no longer match
    update public.class_teacher_assignments
      set is_active = false,
          revoked_at = now(),
          updated_at = now()
    where school_id = v_school
      and teacher_id = new.id
      and is_active = true
      and grade_norm <> v_norm;

    -- Activate / keep active the new class assignment
    insert into public.class_teacher_assignments (
      school_id, teacher_id, grade, grade_norm, is_active, assigned_by, notes
    )
    values (
      v_school, new.id, v_grade, v_norm, true, auth.uid(), 'Auto-synced from teacher profile'
    )
    on conflict (school_id, teacher_id, grade_norm) where is_active = true
    do update set
      grade = excluded.grade,
      updated_at = now();
  else
    -- Teacher is no longer a class teacher or class grade cleared: revoke active assignments
    update public.class_teacher_assignments
      set is_active = false,
          revoked_at = now(),
          updated_at = now()
    where school_id = v_school
      and teacher_id = new.id
      and is_active = true;
  end if;

  return new;
end;
$$;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'trole'
  ) and exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'cgrade'
  ) then
    drop trigger if exists trg_tw_sync_class_teacher_assignment on public.profiles;
    create trigger trg_tw_sync_class_teacher_assignment
      after insert or update of trole, cgrade, role, school_id on public.profiles
      for each row
      execute function public.tw_sync_class_teacher_assignment();

    -- Safe idempotent backfill of existing class teachers
    insert into public.class_teacher_assignments (
      school_id, teacher_id, grade, grade_norm, is_active, notes
    )
    select
      p.school_id::text,
      p.id,
      trim(p.cgrade),
      public.tw_normalize_grade(p.cgrade),
      true,
      'Initial backfill from existing profile'
    from public.profiles p
    where p.role = 'teacher'
      and p.trole = 'class'
      and nullif(trim(coalesce(p.school_id::text, '')), '') is not null
      and nullif(trim(coalesce(p.cgrade, '')), '') is not null
    on conflict (school_id, teacher_id, grade_norm) where is_active = true
    do nothing;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 3. Class Teacher Tasks & Follow-up Queue
-- -----------------------------------------------------------------------------
create table if not exists public.class_teacher_tasks (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null,
  owner_id uuid references public.profiles(id) on delete set null,
  learner_id text,
  title text not null,
  description text not null default '',
  category text not null default 'general'
    check (category in ('academic', 'attendance', 'assignment', 'assessment', 'planner', 'tuesday', 'gnc', 'cocurricular', 'general')),
  priority text not null default 'medium'
    check (priority in ('low', 'medium', 'high')),
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'completed', 'cancelled')),
  due_date date,
  source_type text not null default 'manual',
  source_ref_id text,
  created_by uuid references public.profiles(id) on delete set null,
  approved_by_teacher boolean not null default true,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ctt_school_grade_status
  on public.class_teacher_tasks(school_id, grade, status, due_date);

alter table public.class_teacher_tasks enable row level security;

drop policy if exists "ctt_select_authorised" on public.class_teacher_tasks;
create policy "ctt_select_authorised" on public.class_teacher_tasks
  for select using (
    public.tw_is_authorised_for_grade(school_id, grade)
    or owner_id = auth.uid()
  );

drop policy if exists "ctt_write_authorised" on public.class_teacher_tasks;
create policy "ctt_write_authorised" on public.class_teacher_tasks
  for all using (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_class_teacher_for(school_id, grade)
    or owner_id = auth.uid()
    or public.tw_is_deputy_delegated(school_id, 'classes')
  )
  with check (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_class_teacher_for(school_id, grade)
    or owner_id = auth.uid()
    or public.tw_is_deputy_delegated(school_id, 'classes')
  );

-- -----------------------------------------------------------------------------
-- 4. Learner Interventions & Before/After Reassessment Reviews
-- -----------------------------------------------------------------------------
create table if not exists public.learner_interventions (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null,
  learner_id text not null,
  learner_name text not null,
  subject_code text not null default 'ALL',
  intervention_type text not null default 'academic'
    check (intervention_type in ('academic', 'attendance', 'assignment', 'literacy_numeracy', 'study_skills', 'wellbeing_support')),
  identified_issue text not null,
  root_cause_notes text not null default '',
  action_plan text not null,
  responsible_teacher_id uuid references public.profiles(id) on delete set null,
  responsible_teacher_name text not null default '',
  baseline_score numeric(6,2),
  target_score numeric(6,2),
  post_score numeric(6,2),
  reassessment_date date,
  follow_up_date date,
  status text not null default 'active'
    check (status in ('draft', 'active', 'reassessment_scheduled', 'evaluated', 'closed')),
  outcome_summary text not null default '',
  approved_by_teacher boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_li_school_grade_learner
  on public.learner_interventions(school_id, grade, learner_id, status);

alter table public.learner_interventions enable row level security;

drop policy if exists "li_select_authorised" on public.learner_interventions;
create policy "li_select_authorised" on public.learner_interventions
  for select using (public.tw_is_authorised_for_grade(school_id, grade));

drop policy if exists "li_write_authorised" on public.learner_interventions;
create policy "li_write_authorised" on public.learner_interventions
  for all using (public.tw_is_authorised_for_grade(school_id, grade))
  with check (public.tw_is_authorised_for_grade(school_id, grade));

create table if not exists public.learner_intervention_reviews (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  intervention_id uuid not null references public.learner_interventions(id) on delete cascade,
  grade text not null,
  review_date date not null default current_date,
  score_observed numeric(6,2),
  progress_status text not null default 'improving'
    check (progress_status in ('improving', 'steady', 'needs_adjustment', 'resolved')),
  notes text not null default '',
  next_step text not null default '',
  reviewer_id uuid references public.profiles(id) on delete set null,
  reviewer_name text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_lir_intervention
  on public.learner_intervention_reviews(intervention_id, review_date desc);

alter table public.learner_intervention_reviews enable row level security;

drop policy if exists "lir_select_authorised" on public.learner_intervention_reviews;
create policy "lir_select_authorised" on public.learner_intervention_reviews
  for select using (public.tw_is_authorised_for_grade(school_id, grade));

drop policy if exists "lir_write_authorised" on public.learner_intervention_reviews;
create policy "lir_write_authorised" on public.learner_intervention_reviews
  for all using (public.tw_is_authorised_for_grade(school_id, grade))
  with check (public.tw_is_authorised_for_grade(school_id, grade));

-- -----------------------------------------------------------------------------
-- 5. Tuesday Learner Development & Accountability (Restorative, 3 categories)
-- Academic difficulty MUST NOT be recorded as misconduct.
-- -----------------------------------------------------------------------------
create table if not exists public.tuesday_accountability_referrals (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null,
  learner_id text not null,
  learner_name text not null,
  category text not null
    check (category in ('academic', 'behavioural', 'personal_development')),
  reason text not null,
  teacher_observation text not null default '',
  learner_explanation text not null default '',
  agreed_action text not null default '',
  responsible_teacher_id uuid references public.profiles(id) on delete set null,
  responsible_teacher_name text not null default '',
  scheduled_session_date date,
  completion_status text not null default 'scheduled'
    check (completion_status in ('scheduled', 'in_progress', 'completed', 'follow_up_needed', 'rescheduled')),
  follow_up_date date,
  outcome text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tuesday_school_grade
  on public.tuesday_accountability_referrals(school_id, grade, category, scheduled_session_date desc);

alter table public.tuesday_accountability_referrals enable row level security;

drop policy if exists "tuesday_select_authorised" on public.tuesday_accountability_referrals;
create policy "tuesday_select_authorised" on public.tuesday_accountability_referrals
  for select using (public.tw_is_authorised_for_grade(school_id, grade));

drop policy if exists "tuesday_write_authorised" on public.tuesday_accountability_referrals;
create policy "tuesday_write_authorised" on public.tuesday_accountability_referrals
  for all using (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_class_teacher_for(school_id, grade)
    or responsible_teacher_id = auth.uid()
    or created_by = auth.uid()
    or public.tw_is_deputy_delegated(school_id, 'tuesday')
  )
  with check (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_class_teacher_for(school_id, grade)
    or responsible_teacher_id = auth.uid()
    or created_by = auth.uid()
    or public.tw_is_deputy_delegated(school_id, 'tuesday')
  );

-- -----------------------------------------------------------------------------
-- 6. Academic Targets & Non-Confidential Class Notes
-- -----------------------------------------------------------------------------
create table if not exists public.academic_targets (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null,
  learner_id text,
  subject_code text not null default 'ALL',
  term_label text not null default '',
  target_title text not null,
  target_score numeric(6,2),
  baseline_score numeric(6,2),
  current_score numeric(6,2),
  milestone_date date,
  status text not null default 'active' check (status in ('active', 'achieved', 'adjusted')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.academic_targets enable row level security;

drop policy if exists "academic_targets_select" on public.academic_targets;
create policy "academic_targets_select" on public.academic_targets
  for select using (public.tw_is_authorised_for_grade(school_id, grade));

drop policy if exists "academic_targets_write" on public.academic_targets;
create policy "academic_targets_write" on public.academic_targets
  for all using (public.tw_is_authorised_for_grade(school_id, grade))
  with check (public.tw_is_authorised_for_grade(school_id, grade));

create table if not exists public.class_teacher_notes (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null,
  learner_id text,
  subject_code text,
  note_type text not null default 'observation'
    check (note_type in ('observation', 'strength', 'gap', 'subject_feedback', 'coordination')),
  content text not null,
  author_id uuid references public.profiles(id) on delete set null,
  author_name text not null default '',
  created_at timestamptz not null default now()
);

alter table public.class_teacher_notes enable row level security;

drop policy if exists "class_notes_select" on public.class_teacher_notes;
create policy "class_notes_select" on public.class_teacher_notes
  for select using (public.tw_is_authorised_for_grade(school_id, grade));

drop policy if exists "class_notes_write" on public.class_teacher_notes;
create policy "class_notes_write" on public.class_teacher_notes
  for all using (public.tw_is_authorised_for_grade(school_id, grade))
  with check (public.tw_is_authorised_for_grade(school_id, grade));

-- -----------------------------------------------------------------------------
-- 7. Annual Class Planner & Calendar Conflicts
-- -----------------------------------------------------------------------------
create table if not exists public.planner_events (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null default 'ALL',
  term_label text not null default 'Term 1',
  category text not null default 'class_activity'
    check (category in (
      'term_date',
      'half_term',
      'holiday',
      'public_holiday',
      'assessment',
      'kjsea_milestone',
      'sports_cocurricular',
      'school_event',
      'career_guidance',
      'gnc',
      'class_activity'
    )),
  title text not null,
  description text not null default '',
  start_date date not null,
  end_date date not null,
  location text not null default '',
  status text not null default 'planned' check (status in ('planned', 'confirmed', 'rescheduled', 'cancelled')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_planner_school_dates
  on public.planner_events(school_id, start_date, end_date);

alter table public.planner_events enable row level security;

drop policy if exists "planner_select_staff" on public.planner_events;
create policy "planner_select_staff" on public.planner_events
  for select using (public.tw_is_school_staff(school_id));

drop policy if exists "planner_write_authorised" on public.planner_events;
create policy "planner_write_authorised" on public.planner_events
  for all using (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_deputy_delegated(school_id, 'planner')
    or (grade <> 'ALL' and public.tw_is_class_teacher_for(school_id, grade))
  )
  with check (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_deputy_delegated(school_id, 'planner')
    or (grade <> 'ALL' and public.tw_is_class_teacher_for(school_id, grade))
  );

create table if not exists public.calendar_conflicts (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  event_id uuid references public.planner_events(id) on delete cascade,
  conflict_reason text not null,
  suggested_date date,
  resolved boolean not null default false,
  resolved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.calendar_conflicts enable row level security;

drop policy if exists "cal_conflicts_staff" on public.calendar_conflicts;
create policy "cal_conflicts_staff" on public.calendar_conflicts
  for all using (public.tw_is_school_staff(school_id))
  with check (public.tw_is_school_staff(school_id));

-- -----------------------------------------------------------------------------
-- 8. Co-curricular Management & Configurable Friday 3-Week Rotation
-- -----------------------------------------------------------------------------
create table if not exists public.school_friday_rotation (
  school_id text primary key,
  week_1_activity text not null default 'English Spelling Bee',
  week_2_activity text not null default 'English Debate',
  week_3_activity text not null default 'Kiswahili Mjadala',
  anchor_friday_date date,
  notes text not null default '',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.school_friday_rotation enable row level security;

drop policy if exists "friday_rotation_select" on public.school_friday_rotation;
create policy "friday_rotation_select" on public.school_friday_rotation
  for select using (public.tw_is_school_staff(school_id));

drop policy if exists "friday_rotation_write" on public.school_friday_rotation;
create policy "friday_rotation_write" on public.school_friday_rotation
  for all using (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_deputy_delegated(school_id, 'cocurricular')
  )
  with check (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_deputy_delegated(school_id, 'cocurricular')
  );

create table if not exists public.cocurricular_events (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null default 'ALL',
  activity_type text not null default 'club'
    check (activity_type in ('sports', 'club', 'debate', 'spelling_bee', 'mjadala', 'music', 'drama', 'science_fair', 'talent')),
  title text not null,
  event_date date not null,
  friday_rotation_week integer check (friday_rotation_week in (1, 2, 3)),
  venue text not null default '',
  results_summary text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.cocurricular_events enable row level security;

drop policy if exists "cocurr_events_select" on public.cocurricular_events;
create policy "cocurr_events_select" on public.cocurricular_events
  for select using (public.tw_is_school_staff(school_id));

drop policy if exists "cocurr_events_write" on public.cocurricular_events;
create policy "cocurr_events_write" on public.cocurricular_events
  for all using (public.tw_is_school_staff(school_id))
  with check (public.tw_is_school_staff(school_id));

create table if not exists public.cocurricular_participation (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  event_id uuid references public.cocurricular_events(id) on delete cascade,
  grade text not null,
  learner_id text not null,
  learner_name text not null,
  activity_type text not null,
  role_or_team text not null default 'Participant',
  achievement text not null default '',
  observation text not null default '',
  recorded_at timestamptz not null default now()
);

alter table public.cocurricular_participation enable row level security;

drop policy if exists "cocurr_part_select" on public.cocurricular_participation;
create policy "cocurr_part_select" on public.cocurricular_participation
  for select using (public.tw_is_authorised_for_grade(school_id, grade));

drop policy if exists "cocurr_part_write" on public.cocurricular_participation;
create policy "cocurr_part_write" on public.cocurricular_participation
  for all using (public.tw_is_authorised_for_grade(school_id, grade))
  with check (public.tw_is_authorised_for_grade(school_id, grade));

-- -----------------------------------------------------------------------------
-- 9. Career Portfolios, GNC Sessions & HIGHLY CONFIDENTIAL Counselling Vault
-- -----------------------------------------------------------------------------
create table if not exists public.career_portfolios (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null,
  learner_id text not null,
  learner_name text not null,
  career_interests text[] not null default '{}',
  recommended_pathway text not null default '',
  strengths_summary text not null default '',
  training_opportunities text not null default '',
  research_notes text not null default '',
  presentation_status text not null default 'planned'
    check (presentation_status in ('planned', 'researching', 'presented', 'reviewed')),
  follow_up_date date,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.career_portfolios enable row level security;

drop policy if exists "career_portfolios_select" on public.career_portfolios;
create policy "career_portfolios_select" on public.career_portfolios
  for select using (public.tw_is_authorised_for_grade(school_id, grade));

drop policy if exists "career_portfolios_write" on public.career_portfolios;
create policy "career_portfolios_write" on public.career_portfolios
  for all using (public.tw_is_authorised_for_grade(school_id, grade))
  with check (public.tw_is_authorised_for_grade(school_id, grade));

create table if not exists public.gnc_sessions (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null default 'ALL',
  session_date date not null,
  topic text not null,
  theme_category text not null default 'guidance'
    check (theme_category in ('guidance', 'career', 'life_skills', 'academic_habits', 'mental_wellbeing')),
  facilitator_name text not null default '',
  summary_non_confidential text not null default '',
  attendance_count integer not null default 0,
  follow_up_date date,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.gnc_sessions enable row level security;

drop policy if exists "gnc_sessions_select" on public.gnc_sessions;
create policy "gnc_sessions_select" on public.gnc_sessions
  for select using (public.tw_is_school_staff(school_id));

drop policy if exists "gnc_sessions_write" on public.gnc_sessions;
create policy "gnc_sessions_write" on public.gnc_sessions
  for all using (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_gnc_counselling_officer(school_id)
    or (grade <> 'ALL' and public.tw_is_class_teacher_for(school_id, grade))
  )
  with check (
    public.tw_is_school_headteacher(school_id)
    or public.tw_is_gnc_counselling_officer(school_id)
    or (grade <> 'ALL' and public.tw_is_class_teacher_for(school_id, grade))
  );

create table if not exists public.gnc_participation (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  session_id uuid not null references public.gnc_sessions(id) on delete cascade,
  grade text not null,
  learner_id text not null,
  learner_name text not null,
  attended boolean not null default true,
  follow_up_needed boolean not null default false,
  recorded_at timestamptz not null default now()
);

alter table public.gnc_participation enable row level security;

drop policy if exists "gnc_part_select" on public.gnc_participation;
create policy "gnc_part_select" on public.gnc_participation
  for select using (public.tw_is_authorised_for_grade(school_id, grade));

drop policy if exists "gnc_part_write" on public.gnc_participation;
create policy "gnc_part_write" on public.gnc_participation
  for all using (
    public.tw_is_gnc_counselling_officer(school_id)
    or public.tw_is_class_teacher_for(school_id, grade)
    or public.tw_is_school_headteacher(school_id)
  )
  with check (
    public.tw_is_gnc_counselling_officer(school_id)
    or public.tw_is_class_teacher_for(school_id, grade)
    or public.tw_is_school_headteacher(school_id)
  );

-- HIGHLY CONFIDENTIAL COUNSELLING VAULT
-- Strictly isolated from ordinary academic reports, Wafula AI summaries,
-- public interfaces, regular teachers, students, AND platform admins.
create table if not exists public.gnc_confidential_records (
  id uuid primary key default gen_random_uuid(),
  school_id text not null,
  grade text not null,
  learner_id text not null,
  learner_name text not null,
  record_date date not null default current_date,
  sensitivity_level text not null default 'confidential'
    check (sensitivity_level in ('confidential', 'safeguarding')),
  counselling_note text not null,
  referral_made_to text not null default '',
  follow_up_date date,
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  recorded_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_gnc_conf_school_learner
  on public.gnc_confidential_records(school_id, learner_id, record_date desc);

alter table public.gnc_confidential_records enable row level security;

revoke all on public.gnc_confidential_records from anon;
grant select, insert, update, delete on public.gnc_confidential_records to authenticated;

drop policy if exists "gnc_confidential_strict_access" on public.gnc_confidential_records;
create policy "gnc_confidential_strict_access" on public.gnc_confidential_records
  for all using (public.tw_is_gnc_counselling_officer(school_id))
  with check (public.tw_is_gnc_counselling_officer(school_id));
