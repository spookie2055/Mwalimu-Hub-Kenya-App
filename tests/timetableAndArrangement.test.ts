import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CLUB_CONFIG,
  DEFAULT_JSS_PERIODS,
  DEFAULT_UPPER_PERIODS,
  type PeriodsByLevel,
  type SlotsMap,
} from '../src/lib/timetableHelpers';
import {
  auditTimetableCompliance,
  autoOptimizeTimetable,
} from '../src/lib/timetableOptimizer';
import { generateClassArrangementPlans } from '../src/lib/classArrangementPlanner';
import type { DocRecord, UserProfile } from '../src/types/app';

const periodsByLevel: PeriodsByLevel = {
  upper: DEFAULT_UPPER_PERIODS,
  jss: DEFAULT_JSS_PERIODS,
};

const teachers: UserProfile[] = [
  {
    id: 't1',
    username: 'wanjiku',
    name: 'Grace Wanjiku',
    role: 'teacher',
    assign: { 'Grade 7': ['MAT', 'ISC'], 'Grade 8': ['MAT'], 'Grade 4': ['MAT'] },
    must_change: false,
    school_id: 's1',
    photo: null,
    trole: 'subject',
    cgrade: null,
    learner_id: null,
    tsc: 'TSC-1001',
  },
  {
    id: 't2',
    username: 'otieno',
    name: 'David Otieno',
    role: 'teacher',
    assign: { 'Grade 7': ['MAT', 'ENG'], 'Grade 8': ['MAT', 'ENG'], 'Grade 4': ['MAT'] },
    must_change: false,
    school_id: 's1',
    photo: null,
    trole: 'subject',
    cgrade: null,
    learner_id: null,
    tsc: 'TSC-1002',
  },
  {
    id: 't3',
    username: 'amina',
    name: 'Amina Hassan',
    role: 'teacher',
    assign: { 'Grade 7': ['KIS', 'CRE'], 'Grade 8': ['KIS', 'CRE'] },
    must_change: false,
    school_id: 's1',
    photo: null,
    trole: 'subject',
    cgrade: null,
    learner_id: null,
    tsc: 'TSC-1003',
  },
];

test('autoOptimizeTimetable resolves cross-level clashes, checks KICD allocations, and balances TSC load', () => {
  const slotsMap: SlotsMap = {
    'Grade 7': {
      Mon: {
        j_p2: { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' },
        j_p3: { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' },
        j_p4: { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' },
      },
      Tue: {
        j_p2: { subj: 'ENG', teacherId: 't2', teacher: 'David Otieno' },
      },
    },
    'Grade 4': {
      Mon: {
        // u_p3 is 08:40–09:15 which overlaps j_p2 (08:10–08:50) and j_p3 (08:50–09:30)
        u_p3: { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' },
      },
    },
  };

  const before = auditTimetableCompliance({
    slotsMap,
    periodsByLevel,
    clubConfig: DEFAULT_CLUB_CONFIG,
    teachers,
    grades: ['Grade 4', 'Grade 7'],
  });

  assert.ok(before.clashCount >= 1, 'Expected at least 1 cross-level clash before optimization');
  assert.ok(before.crossLevelClashCount >= 1, 'Expected Primary↔JSS clash flag');
  assert.equal(before.ratingLabel, 'Critical Clashes');

  const result = autoOptimizeTimetable({
    slotsMap,
    periodsByLevel,
    clubConfig: DEFAULT_CLUB_CONFIG,
    teachers,
    grades: ['Grade 4', 'Grade 7'],
  });

  assert.equal(result.afterAudit.clashCount, 0, 'All clashes should be autonomously resolved');
  assert.ok(
    result.afterAudit.overallScore > result.beforeAudit.overallScore,
    `Expected score improvement (${result.beforeAudit.overallScore} -> ${result.afterAudit.overallScore})`
  );
  assert.ok(result.counts.clashesFixed >= 1, 'Should report clash fixes performed');
  assert.ok(result.counts.kicdAdjusted >= 1, 'Should fill missing KICD subjects');
});

test('autoOptimizeTimetable transfers lessons off an overloaded teacher when an eligible substitute is free', () => {
  const staff: UserProfile[] = [
    {
      ...teachers[0],
      assign: {
        'Grade 7': ['MAT'],
        'Grade 8': ['MAT'],
        'Grade 9': ['MAT'],
        'Grade 4': ['MAT'],
        'Grade 5': ['MAT'],
        'Grade 6': ['MAT'],
      },
    },
    {
      ...teachers[1],
      assign: {
        'Grade 7': ['MAT'],
        'Grade 8': ['MAT'],
        'Grade 9': ['MAT'],
        'Grade 4': ['MAT'],
        'Grade 5': ['MAT'],
        'Grade 6': ['MAT'],
      },
    },
  ];
  const slotsMap: SlotsMap = {
    'Grade 7': { Mon: {}, Tue: {}, Wed: {}, Thu: {}, Fri: {} },
    'Grade 8': { Mon: {}, Tue: {}, Wed: {}, Thu: {}, Fri: {} },
    'Grade 9': { Mon: {}, Tue: {}, Wed: {}, Thu: {}, Fri: {} },
    'Grade 4': { Mon: {}, Tue: {}, Wed: {}, Thu: {}, Fri: {} },
    'Grade 5': { Mon: {}, Tue: {}, Wed: {}, Thu: {}, Fri: {} },
    'Grade 6': { Mon: {}, Tue: {}, Wed: {}, Thu: {}, Fri: {} },
  };
  const jssIds = ['j_p1', 'j_p2', 'j_p3', 'j_p4', 'j_p5'];
  const upIds = ['u_p1', 'u_p2', 'u_p3', 'u_p4', 'u_p5'];
  // 6 grades * 5 KICD MAT lessons/wk = 30 lessons/wk (all assigned to t1, zero clashes, zero excess KICD)
  (['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const).forEach((day, dIdx) => {
    slotsMap['Grade 7'][day][jssIds[0]] = { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' };
    slotsMap['Grade 8'][day][jssIds[1]] = { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' };
    slotsMap['Grade 9'][day][jssIds[2]] = { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' };
    slotsMap['Grade 4'][day][upIds[0]] = { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' };
    slotsMap['Grade 5'][day][upIds[1]] = { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' };
    slotsMap['Grade 6'][day][upIds[(dIdx % 2) + 3]] = { subj: 'MAT', teacherId: 't1', teacher: 'Grace Wanjiku' };
  });

  const allGrades = ['Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'];
  const before = auditTimetableCompliance({
    slotsMap,
    periodsByLevel,
    clubConfig: DEFAULT_CLUB_CONFIG,
    teachers: staff,
    grades: allGrades,
  });
  assert.equal(before.overloadedTeachers.length, 1, 't1 with 30 mixed lessons should exceed TSC cap (28)');

  const opt = autoOptimizeTimetable({
    slotsMap,
    periodsByLevel,
    clubConfig: DEFAULT_CLUB_CONFIG,
    teachers: staff,
    grades: allGrades,
  });

  assert.ok(opt.counts.workloadsBalanced >= 1, 'Should transfer load from t1 to eligible t2');
  const t1After = opt.afterAudit.workloads.find((w) => w.teacherId === 't1');
  assert.ok(t1After && t1After.weeklyLessons < 30, 't1 weekly load should decrease');
});

test('generateClassArrangementPlans uses real learner profiles for CBC balancing and front-row priority', () => {
  const learnerDocs: DocRecord<Record<string, unknown>>[] = [
    { school: 's1', coll: 'learners', path: 'learners/l1', body: { id: 'l1', name: 'Brian Kamau', adm: '101', grade: 'Grade 7', gender: 'M', dob: '2013-02-10', specialNeeds: 'Low vision - needs front desk' } },
    { school: 's1', coll: 'learners', path: 'learners/l2', body: { id: 'l2', name: 'Faith Njeri', adm: '102', grade: 'Grade 7', gender: 'F', dob: '2013-05-12' } },
    { school: 's1', coll: 'learners', path: 'learners/l3', body: { id: 'l3', name: 'Kevin Ochieng', adm: '103', grade: 'Grade 7', gender: 'M', dob: '2012-11-20' } },
    { school: 's1', coll: 'learners', path: 'learners/l4', body: { id: 'l4', name: 'Mercy Wambui', adm: '104', grade: 'Grade 7', gender: 'F', dob: '2013-07-04' } },
    { school: 's1', coll: 'learners', path: 'learners/l5', body: { id: 'l5', name: 'Samuel Kiprop', adm: '105', grade: 'Grade 7', gender: 'M', dob: '2013-01-19' } },
    { school: 's1', coll: 'learners', path: 'learners/l6', body: { id: 'l6', name: 'Zawadi Mwangi', adm: '106', grade: 'Grade 7', gender: 'F', dob: '2013-09-23' } },
  ];

  const examDocs: DocRecord<Record<string, unknown>>[] = [
    { school: 's1', coll: 'exams', path: 'exams/e1', body: { id: 'e1', title: 'Term 2 Opener', grades: ['Grade 7'], ts: 2000 } },
  ];

  const markDocs: DocRecord<Record<string, unknown>>[] = [
    { school: 's1', coll: 'marks', path: 'marks/e1_l1', body: { examId: 'e1', learnerId: 'l1', v: { MAT: 38, ENG: 42 } } },
    { school: 's1', coll: 'marks', path: 'marks/e1_l2', body: { examId: 'e1', learnerId: 'l2', v: { MAT: 86, ENG: 82 } } },
    { school: 's1', coll: 'marks', path: 'marks/e1_l3', body: { examId: 'e1', learnerId: 'l3', v: { MAT: 61, ENG: 64 } } },
    { school: 's1', coll: 'marks', path: 'marks/e1_l4', body: { examId: 'e1', learnerId: 'l4', v: { MAT: 79, ENG: 74 } } },
    { school: 's1', coll: 'marks', path: 'marks/e1_l5', body: { examId: 'e1', learnerId: 'l5', v: { MAT: 48, ENG: 55 } } },
    { school: 's1', coll: 'marks', path: 'marks/e1_l6', body: { examId: 'e1', learnerId: 'l6', v: { MAT: 66, ENG: 71 } } },
  ];

  const bundle = generateClassArrangementPlans({
    grade: 'Grade 7',
    learnerDocs,
    examDocs,
    markDocs,
    interventions: [
      {
        id: 'i1',
        school_id: 's1',
        grade: 'Grade 7',
        learner_id: 'l5',
        learner_name: 'Samuel Kiprop',
        subject_code: 'MAT',
        intervention_type: 'remedial',
        identified_issue: 'Fractions',
        root_cause_notes: '',
        action_plan: 'Peer tutoring',
        responsible_teacher_name: 'Grace Wanjiku',
        baseline_score: 48,
        target_score: 60,
        post_score: null,
        reassessment_date: null,
        follow_up_date: null,
        status: 'active',
        outcome_summary: '',
        created_at: '2026-12-01',
      },
    ],
    tuesdayReferrals: [],
    cocurricularParticipation: [
      {
        id: 'c1',
        school_id: 's1',
        grade: 'Grade 7',
        learner_id: 'l2',
        learner_name: 'Faith Njeri',
        activity_type: 'Debate Club',
        role_or_team: 'Captain',
        achievement: '',
        observation: '',
        recorded_at: '2026-12-01',
      },
    ],
    careerPortfolios: [
      {
        id: 'p1',
        school_id: 's1',
        grade: 'Grade 7',
        learner_id: 'l4',
        learner_name: 'Mercy Wambui',
        career_interests: ['Engineering'],
        recommended_pathway: 'STEM',
        strengths_summary: 'Analytical',
        training_opportunities: '',
        research_notes: '',
        presentation_status: 'researching',
        follow_up_date: null,
      },
    ],
  });

  assert.equal(bundle.plans.length, 4, 'Should generate 4 CBC arrangement plans');
  assert.equal(bundle.completeness.withSpecialNeedsFlag, 1);
  assert.equal(bundle.completeness.withInterventions, 1);
  assert.equal(bundle.completeness.withCocurricular, 1);
  assert.equal(bundle.completeness.withCareerPortfolio, 1);

  const supportPods = bundle.plans.find((p) => p.id === 'support_pods');
  assert.ok(supportPods, 'Targeted Support Pods plan should exist');
  const brianGroup = supportPods.groups.find((g) => g.members.some((m) => m.learner.learnerId === 'l1'));
  assert.equal(
    brianGroup?.zone,
    'Front Row (Teacher Focus)',
    'Learner with accessibility priority should sit in the Front Row zone'
  );
  assert.equal(supportPods.metrics.accessibilityPriority, 100);
});
