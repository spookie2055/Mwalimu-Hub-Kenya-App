import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  canAccessConfidentialGnc,
  canAccessGradeInWorkspace,
  isClassTeacherForGradeInWorkspace,
  resolveWorkspaceAccess,
} from '../src/lib/teacherWorkspaceAccess.ts';
import {
  assertPrivateTeacherLibraryRecord,
  DEFAULT_FRIDAY_ROTATION,
  escapeCsvCell,
  guardAcademicNotMisconduct,
  resolveFridayRotationWeek,
} from '../src/lib/workspaceConstants.ts';
import {
  buildActionableIntelligenceQueue,
  computeClassPerformanceSnapshot,
  detectCalendarClashes,
  evaluateInterventionDelta,
} from '../src/lib/workspaceIntelligence.ts';
import {
  buildWorkspaceWafulaPrompt,
  stripConfidentialContext,
} from '../src/lib/workspaceWafula.ts';
import type { DocRecord, UserProfile } from '../src/types/app.ts';

function makeProfile(overrides: Partial<UserProfile>): UserProfile {
  return {
    id: 'user-1',
    username: 'teacher1',
    name: 'Mwalimu Test',
    role: 'teacher',
    assign: {},
    must_change: false,
    school_id: 'school-a',
    photo: null,
    trole: 'subject',
    cgrade: null,
    learner_id: null,
    ...overrides,
  };
}

test('automatically activates class-teacher workspace capabilities from trole=class + cgrade', () => {
  const ct = makeProfile({ trole: 'class', cgrade: 'Grade 7', assign: { 'Grade 8': ['MAT'] } });
  const access = resolveWorkspaceAccess({
    profile: ct,
    activeSchoolId: 'school-a',
    allGradeLabels: ['Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'],
  });

  assert.equal(access.roleTier, 'class_teacher');
  assert.equal(access.hasClassTeacherCapabilities, true);
  assert.deepEqual(access.classTeacherGrades, ['Grade 7']);
  assert.equal(isClassTeacherForGradeInWorkspace(access, 'Grade 7'), true);
  assert.equal(isClassTeacherForGradeInWorkspace(access, 'Grade 8'), false);
  assert.equal(canAccessGradeInWorkspace(access, 'Grade 8'), true); // subject teacher access preserved
  assert.equal(canAccessGradeInWorkspace(access, 'Grade 6'), false); // unrelated class blocked
});

test('revokes class-teacher access immediately when teacher is no longer assigned as class teacher', () => {
  const demoted = makeProfile({ trole: 'subject', cgrade: null, assign: { 'Grade 8': ['ENG'] } });
  const access = resolveWorkspaceAccess({
    profile: demoted,
    activeSchoolId: 'school-a',
    classAssignments: [
      {
        id: 'a-1',
        school_id: 'school-a',
        teacher_id: demoted.id,
        grade: 'Grade 7',
        grade_norm: 'grade 7',
        is_active: false, // revoked
        assigned_by: 'head-1',
        assigned_at: '2026-01-10T00:00:00Z',
        revoked_at: '2026-03-01T00:00:00Z',
        notes: '',
      },
    ],
  });

  assert.equal(access.roleTier, 'subject_teacher');
  assert.equal(access.hasClassTeacherCapabilities, false);
  assert.deepEqual(access.classTeacherGrades, []);
  assert.equal(canAccessGradeInWorkspace(access, 'Grade 7'), false);
  assert.equal(canAccessGradeInWorkspace(access, 'Grade 8'), true);
});

test('supports multi-class switching when teacher holds multiple active class assignments', () => {
  const multi = makeProfile({ trole: 'class', cgrade: 'Grade 6' });
  const access = resolveWorkspaceAccess({
    profile: multi,
    activeSchoolId: 'school-a',
    classAssignments: [
      {
        id: 'a-2',
        school_id: 'school-a',
        teacher_id: multi.id,
        grade: 'Grade 7',
        grade_norm: 'grade 7',
        is_active: true,
        assigned_by: 'head-1',
        assigned_at: '2026-01-10T00:00:00Z',
        revoked_at: null,
        notes: '',
      },
    ],
  });

  assert.deepEqual(access.classTeacherGrades, ['Grade 6', 'Grade 7']);
  assert.deepEqual(access.accessibleGrades, ['Grade 6', 'Grade 7']);
});

test('enforces deputy delegation strictly to delegated scopes', () => {
  const deputy = makeProfile({ id: 'dep-1', trole: 'subject', assign: { 'Grade 9': ['SCI'] } });
  const access = resolveWorkspaceAccess({
    profile: deputy,
    activeSchoolId: 'school-a',
    allGradeLabels: ['Grade 7', 'Grade 8', 'Grade 9'],
    settingsBody: {
      workspaceDelegation: {
        deputyUserIds: ['dep-1'],
        scopes: ['classes', 'cocurricular'],
      },
    },
  });

  assert.equal(access.roleTier, 'deputy');
  assert.equal(access.isDeputyDelegated, true);
  assert.equal(access.canEditFridayRotation, true);
  assert.equal(access.canManageClassAssignments, false);
  assert.equal(canAccessGradeInWorkspace(access, 'Grade 7'), true);
});

test('strictly isolates confidential GNC counselling records from platform admin, regular teachers, students, and other schools', () => {
  const platformAdmin = makeProfile({ id: 'pa-1', role: 'admin', school_id: null });
  const regularTeacher = makeProfile({ id: 't-1', role: 'teacher', trole: 'class', cgrade: 'Grade 7', school_id: 'school-a' });
  const student = makeProfile({ id: 's-1', role: 'student', school_id: 'school-a' });
  const otherSchoolHead = makeProfile({ id: 'h-b', role: 'admin', school_id: 'school-b' });
  const sameSchoolHead = makeProfile({ id: 'h-a', role: 'admin', school_id: 'school-a' });
  const appointedCounsellor = makeProfile({ id: 'c-1', role: 'teacher', school_id: 'school-a' });

  const settings = { gncAccess: { allowedUserIds: ['c-1'], allowHeadteacher: true } };

  assert.equal(canAccessConfidentialGnc(platformAdmin, 'school-a', settings), false);
  assert.equal(canAccessConfidentialGnc(regularTeacher, 'school-a', settings), false);
  assert.equal(canAccessConfidentialGnc(student, 'school-a', settings), false);
  assert.equal(canAccessConfidentialGnc(otherSchoolHead, 'school-a', settings), false);
  assert.equal(canAccessConfidentialGnc(sameSchoolHead, 'school-a', settings), true);
  assert.equal(canAccessConfidentialGnc(appointedCounsellor, 'school-a', settings), true);

  // If school disables headteacher access explicitly, headteacher is also blocked
  assert.equal(
    canAccessConfidentialGnc(sameSchoolHead, 'school-a', { gncAccess: { allowHeadteacher: false, allowedUserIds: ['c-1'] } }),
    false
  );
});

test('reclassifies academic difficulty away from behavioural misconduct in Tuesday accountability', () => {
  const res = guardAcademicNotMisconduct('behavioural', 'Low marks and failing math exam');
  assert.equal(res.adjustedCategory, 'academic');
  assert.ok(res.warning && res.warning.includes('NOT') === false);

  const conduct = guardAcademicNotMisconduct('behavioural', 'Fighting during lunch break');
  assert.equal(conduct.adjustedCategory, 'behavioural');
});

test('supports configurable Friday 3-week co-curricular rotation', () => {
  const w1 = resolveFridayRotationWeek('2026-01-09', DEFAULT_FRIDAY_ROTATION);
  const w2 = resolveFridayRotationWeek('2026-01-16', DEFAULT_FRIDAY_ROTATION);
  const w3 = resolveFridayRotationWeek('2026-01-23', DEFAULT_FRIDAY_ROTATION);
  const w4 = resolveFridayRotationWeek('2026-01-30', DEFAULT_FRIDAY_ROTATION);

  assert.equal(w1.week, 1);
  assert.equal(w1.activity, 'English Spelling Bee');
  assert.equal(w2.week, 2);
  assert.equal(w2.activity, 'English Debate');
  assert.equal(w3.week, 3);
  assert.equal(w3.activity, 'Kiswahili Mjadala');
  assert.equal(w4.week, 1);

  const custom = {
    ...DEFAULT_FRIDAY_ROTATION,
    week2Activity: 'Science Fair Prep',
  };
  assert.equal(resolveFridayRotationWeek('2026-01-16', custom).activity, 'Science Fair Prep');
});

test('blocks private learner and counselling records from entering Public Library', () => {
  assert.equal(assertPrivateTeacherLibraryRecord({ path: 'learners/l_1' }).isPrivateSafe, false);
  assert.equal(assertPrivateTeacherLibraryRecord({ path: 'gnc_confidential/r_1' }).isPrivateSafe, false);
  assert.equal(
    assertPrivateTeacherLibraryRecord({
      path: 'library/lib_1',
      body: { publishDestination: 'public_library', containsLearnerData: true },
    }).isPrivateSafe,
    false
  );
  assert.equal(
    assertPrivateTeacherLibraryRecord({
      path: 'library/lib_2',
      body: { publishDestination: 'school_only', containsLearnerData: false },
    }).isPrivateSafe,
    true
  );
});

test('detects calendar clashes against public holidays, half-term breaks & existing events and suggests free weekdays', () => {
  const result = detectCalendarClashes({
    startDate: '2026-05-01', // Labour Day in Kenya
    endDate: '2026-05-01',
    existingEvents: [],
    schoolCalendarTerms: {
      T2: {
        hs: { from: '2026-05-04', to: '2026-05-05' },
      },
    },
  });

  assert.equal(result.hasClash, true);
  assert.ok(result.reasons.some((r) => r.toLowerCase().includes('labour')));
  assert.ok(result.suggestedAlternatives.length >= 1);
  // First suggested alternative must not fall on weekend or half-term (2026-05-04/05)
  assert.ok(!result.suggestedAlternatives.includes('2026-05-04'));
  assert.ok(!result.suggestedAlternatives.includes('2026-05-05'));
});

test('evaluates intervention before/after progress accurately', () => {
  assert.deepEqual(
    evaluateInterventionDelta({ baselineScore: 42, targetScore: 60, postScore: 64 }),
    { delta: 22, targetMet: true, label: 'Improved +22 pts (target met)' }
  );
  assert.deepEqual(
    evaluateInterventionDelta({ baselineScore: 55, targetScore: 65, postScore: 50 }),
    { delta: -5, targetMet: false, label: 'Declined -5 pts — adjust support' }
  );
});

test('computes real performance trends and actionable queue while flagging missing data', () => {
  const learners: DocRecord[] = [
    { school: 's', path: 'learners/l1', coll: 'learners', body: { id: 'l1', name: 'Amina', adm: '101', grade: 'Grade 7' } },
    { school: 's', path: 'learners/l2', coll: 'learners', body: { id: 'l2', name: 'Brian', adm: '102', grade: 'Grade 7' } },
  ];
  const exams: DocRecord[] = [
    { school: 's', path: 'exams/e1', coll: 'exams', body: { id: 'e1', title: 'Opener', grades: ['Grade 7'], created: 1000 } },
    { school: 's', path: 'exams/e2', coll: 'exams', body: { id: 'e2', title: 'Midterm', grades: ['Grade 7'], created: 2000 } },
  ];
  const marks: DocRecord[] = [
    { school: 's', path: 'marks/e1__l1', coll: 'marks', body: { e: 'e1', l: 'l1', v: { MAT: 70, ENG: 80 } } },
    { school: 's', path: 'marks/e2__l1', coll: 'marks', body: { e: 'e2', l: 'l1', v: { MAT: 50, ENG: 60 } } }, // dropped -20%
    { school: 's', path: 'marks/e1__l2', coll: 'marks', body: { e: 'e1', l: 'l2', v: { MAT: 65, ENG: 65 } } },
    { school: 's', path: 'marks/e2__l2', coll: 'marks', body: { e: 'e2', l: 'l2', v: { MAT: 68 } } }, // missing ENG
  ];

  const snapshot = computeClassPerformanceSnapshot({
    grade: 'Grade 7',
    learnerDocs: learners,
    examDocs: exams,
    markDocs: marks,
  });

  assert.equal(snapshot.decliningLearners.length, 1);
  assert.equal(snapshot.decliningLearners[0].learnerId, 'l1');
  assert.equal(snapshot.decliningLearners[0].deltaPct, -20);
  assert.ok(snapshot.incompleteLearners.some((l) => l.learnerId === 'l2' && l.missingSubjects.includes('ENG')));
  assert.ok(snapshot.missingMarksTotal >= 1);

  const queue = buildActionableIntelligenceQueue({ snapshot, todayIso: '2026-03-01' });
  assert.ok(queue.some((q) => q.category === 'declining_performance'));
  assert.ok(queue.some((q) => q.category === 'incomplete_assessment'));
  assert.ok(queue.every((q) => q.requiresTeacherApproval === true));
});

test('Wafula prompt builder strips confidential counselling lines and cites sources', () => {
  const cleaned = stripConfidentialContext(
    'Focus on fraction fluency\nConfidential counselling note: private trauma details\nPeer tutoring recommended'
  );
  assert.equal(cleaned.includes('trauma'), false);
  assert.equal(cleaned.includes('fraction fluency'), true);

  const env = buildWorkspaceWafulaPrompt({
    task: 'weekly_report',
    grade: 'Grade 7',
    schoolName: 'Test School',
    snapshot: {
      grade: 'Grade 7',
      learnerCount: 30,
      examCount: 0,
      latestExamTitle: null,
      previousExamTitle: null,
      latestClassAvgPct: null,
      previousClassAvgPct: null,
      classDeltaPct: null,
      missingMarksTotal: 0,
      learners: [],
      decliningLearners: [],
      incompleteLearners: [],
      hasDataGap: true,
    },
    openInterventionCount: 1,
    tuesdaySessionCount: 2,
    extraNotes: 'counselling: secret note\nFocus on attendance',
  });

  assert.equal(env.prompt.includes('secret note'), false);
  assert.equal(env.prompt.includes('Focus on attendance'), true);
  assert.ok(env.missingDataFlags.length >= 1);
  assert.equal(env.prompt.includes('Recorded Facts'), true);
  assert.equal(env.prompt.includes('Recommendations (Teacher Approval Required)'), true);
});

test('CSV export neutralises formula injection safely', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+123'), "'+123");
  assert.equal(escapeCsvCell('Normal, Text'), '"Normal, Text"');
});

test('Teacher Workspace SQL migration enforces UUID consistency, safe execution order, and strict RLS', () => {
  const sqlPath = resolve(process.cwd(), 'supabase/migrations/20261229_teachers_workspace.sql');
  const rawSql = readFileSync(sqlPath, 'utf8');
  const sql = rawSql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');

  // Safe UUID validation helper
  assert.match(sql, /create\s+or\s+replace\s+function\s+public\.tw_try_uuid\s*\(\s*raw_value\s+text\s*\)\s*returns\s+uuid/i);

  // All 6 canonical helper functions accept target_school uuid and keep safe text wrappers
  const helperFns = [
    'tw_is_school_staff',
    'tw_is_school_headteacher',
    'tw_is_deputy_delegated',
    'tw_is_class_teacher_for',
    'tw_is_authorised_for_grade',
    'tw_is_gnc_counselling_officer',
  ];
  for (const fn of helperFns) {
    assert.match(
      sql,
      new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${fn}\\s*\\(\\s*target_school\\s+uuid\\b`, 'i'),
      `Missing canonical uuid overload for public.${fn}`
    );
    assert.match(
      sql,
      new RegExp(`create\\s+or\\s+replace\\s+function\\s+public\\.${fn}\\s*\\(\\s*target_school\\s+text\\b`, 'i'),
      `Missing backward-compatible text wrapper for public.${fn}`
    );
  }

  // Every d.school = target_school comparison must live inside a (target_school uuid) function body
  const fnBlocks = sql.split(/create\s+or\s+replace\s+function\s+/i).slice(1);
  let docsSchoolComparisons = 0;
  for (const block of fnBlocks) {
    if (/\bd\.school\s*=\s*target_school\b/i.test(block)) {
      docsSchoolComparisons += (block.match(/\bd\.school\s*=\s*target_school\b/gi) || []).length;
      assert.match(
        block,
        /^public\.\w+\s*\(\s*target_school\s+uuid\b/i,
        'Found d.school = target_school inside a non-uuid function signature'
      );
    }
  }
  assert.equal(docsSchoolComparisons, 4, 'Expected exactly 4 UUID-matched d.school = target_school lookups');

  // class_teacher_assignments table must be created BEFORE tw_is_class_teacher_for references it
  const ctaCreateIdx = sql.search(/create\s+table\s+if\s+not\s+exists\s+public\.class_teacher_assignments\b/i);
  const ctaFnIdx = sql.search(/create\s+or\s+replace\s+function\s+public\.tw_is_class_teacher_for\s*\(\s*target_school\s+uuid/i);
  assert.ok(ctaCreateIdx !== -1 && ctaFnIdx !== -1 && ctaCreateIdx < ctaFnIdx, 'class_teacher_assignments must be created before tw_is_class_teacher_for');

  // All 16 Teacher's Workspace tables must declare school_id uuid (zero school_id text)
  const tables = [
    'class_teacher_assignments',
    'class_teacher_tasks',
    'learner_interventions',
    'learner_intervention_reviews',
    'tuesday_accountability_referrals',
    'academic_targets',
    'class_teacher_notes',
    'planner_events',
    'calendar_conflicts',
    'school_friday_rotation',
    'cocurricular_events',
    'cocurricular_participation',
    'career_portfolios',
    'gnc_sessions',
    'gnc_participation',
    'gnc_confidential_records',
  ];
  assert.doesNotMatch(sql, /\bschool_id\s+text\b/i, 'No table column should declare school_id text');
  for (const tbl of tables) {
    assert.match(
      sql,
      new RegExp(`create\\s+table\\s+if\\s+not\\s+exists\\s+public\\.${tbl}\\b[\\s\\S]*?\\bschool_id\\s+uuid\\b`, 'i'),
      `Table public.${tbl} must declare school_id uuid`
    );
    assert.match(
      sql,
      new RegExp(`alter\\s+table\\s+public\\.${tbl}\\s+enable\\s+row\\s+level\\s+security\\s*;`, 'i'),
      `Table public.${tbl} must enable RLS`
    );
  }

  // Trigger must use v_school uuid and tw_try_uuid
  assert.match(sql, /\bv_school\s+uuid\s*;/i);
  assert.doesNotMatch(sql, /\bv_school\s+text\s*;/i);
  assert.match(sql, /v_school\s*:=\s*public\.tw_try_uuid\s*\(\s*new\.school_id::text\s*\)\s*;/i);

  // p.assign JSONB keys lookup must be guarded with jsonb_typeof(...) = 'object'
  assert.match(sql, /jsonb_typeof\s*\(\s*to_jsonb\s*\(\s*p\.assign\s*\)\s*\)\s*=\s*'object'/i);

  // Zero destructive SQL operations
  assert.doesNotMatch(sql, /\bdrop\s+table\b/i);
  assert.doesNotMatch(sql, /\btruncate\s+/i);
  assert.doesNotMatch(sql, /\bdisable\s+row\s+level\s+security\b/i);

  // Confidential GNC vault stays revoked from anon and strictly guarded
  assert.match(sql, /revoke\s+all\s+on\s+public\.gnc_confidential_records\s+from\s+anon\s*;/i);
  assert.match(sql, /create\s+policy\s+"gnc_confidential_strict_access"\s+on\s+public\.gnc_confidential_records[\s\S]*?public\.tw_is_gnc_counselling_officer\s*\(\s*school_id\s*\)/i);

  // Balanced dollar-quote delimiters ($$)
  const dollarQuotes = (rawSql.match(/\$\$/g) || []).length;
  assert.equal(dollarQuotes % 2, 0, 'Unbalanced $$ delimiters in SQL migration');
});

