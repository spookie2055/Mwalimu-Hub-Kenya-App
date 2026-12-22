import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSchoolLevelAnalysis } from '../src/lib/resultsAnalysis';
import { buildMeritList, buildSubjectAnalysis, type LearnerRef } from '../src/lib/resultsHelpers';
import { normalizeGradeKey } from '../src/lib/teachHelpers';
import {
  applyStandardCbcPreset,
  balanceComponentWeights,
  buildWeightedProgressPdfSpec,
  computeWeightedProgress,
  gradeHasExamParticipation,
  inferExamCategory,
  type WeightedProgressConfig,
} from '../src/lib/weightedProgress';
import type { DocRecord } from '../src/types/app';

function makeMarkDoc(examId: string, learnerId: string, v: Record<string, unknown>): DocRecord<Record<string, unknown>> {
  return {
    school: 'sch_1',
    path: `marks/${examId}__${learnerId}`,
    coll: 'marks',
    body: { e: examId, l: learnerId, v },
  };
}

test('gradeHasExamParticipation returns false for zero entries and true for valid or absent marks', () => {
  const learners: LearnerRef[] = [
    { id: 'l1', name: 'Amina', adm: '101', grade: 'Grade 7' },
    { id: 'l2', name: 'Brian', adm: '102', grade: 'Grade 7' },
  ];

  const emptyMerit = buildMeritList(learners, ['MAT', 'ENG'], new Map());
  assert.equal(gradeHasExamParticipation(emptyMerit), false);

  const absentMap = new Map([['l1', makeMarkDoc('ex1', 'l1', { MAT: 'A' })]]);
  const absentMerit = buildMeritList(learners, ['MAT', 'ENG'], absentMap);
  assert.equal(gradeHasExamParticipation(absentMerit), true);

  const scoredMap = new Map([['l1', makeMarkDoc('ex1', 'l1', { MAT: 78 })]]);
  const scoredMerit = buildMeritList(learners, ['MAT', 'ENG'], scoredMap);
  assert.equal(gradeHasExamParticipation(scoredMerit), true);
});

test('buildSchoolLevelAnalysis excludes zero-entry non-participating classes completely', () => {
  const g7Learners: LearnerRef[] = [
    { id: 'g7_1', name: 'Amina', adm: '101', grade: 'Grade 7' },
  ];
  const g8Learners: LearnerRef[] = [
    { id: 'g8_1', name: 'Caleb', adm: '201', grade: 'Grade 8' },
  ];

  const g7Marks = new Map([['g7_1', makeMarkDoc('ex1', 'g7_1', { MAT: 80, ENG: 70 })]]);
  const g8Marks = new Map<string, DocRecord<Record<string, unknown>>>();

  const gradeDataMap = new Map([
    [
      normalizeGradeKey('Grade 7'),
      {
        learnersCount: 1,
        meritList: buildMeritList(g7Learners, ['MAT', 'ENG'], g7Marks),
        prevMeritList: [],
        subjects: ['MAT', 'ENG'],
        analysisRows: buildSubjectAnalysis(g7Learners, ['MAT', 'ENG'], g7Marks, null),
      },
    ],
    [
      normalizeGradeKey('Grade 8'),
      {
        learnersCount: 1,
        meritList: buildMeritList(g8Learners, ['MAT', 'ENG'], g8Marks),
        prevMeritList: [],
        subjects: ['MAT', 'ENG'],
        analysisRows: buildSubjectAnalysis(g8Learners, ['MAT', 'ENG'], g8Marks, null),
      },
    ],
  ]);

  const result = buildSchoolLevelAnalysis({
    grades: ['Grade 7', 'Grade 8'],
    gradeDataMap,
    trends: [],
  });

  assert.equal(result.totalGrades, 1);
  assert.equal(result.gradeSummaries.length, 1);
  assert.equal(result.gradeSummaries[0].gradeLabel, 'Grade 7');
  assert.equal(result.schoolMeanMark, 75);
});

test('applyStandardCbcPreset produces 60/30/10 exact sum of 100', () => {
  const preset = applyStandardCbcPreset([
    { id: 'c1', sourceKind: 'exam', sourceId: 'e1', label: 'End Term Exam', type: 'exam', weightPct: 0 },
    { id: 'c2', sourceKind: 'exam', sourceId: 'e2', label: 'CAT 1', type: 'cat', weightPct: 0 },
    { id: 'c3', sourceKind: 'assignment', sourceId: 'q1', label: 'Quiz 1', type: 'quiz', weightPct: 0 },
  ]);

  assert.equal(preset[0].weightPct, 60);
  assert.equal(preset[1].weightPct, 30);
  assert.equal(preset[2].weightPct, 10);

  const even = balanceComponentWeights(preset);
  assert.equal(
    even.reduce((sum, c) => sum + c.weightPct, 0),
    100
  );
});

test('computeWeightedProgress calculates 60% exam + 30% CAT + 10% quiz and skips zero-entry classes', () => {
  const learners: LearnerRef[] = [
    { id: 'l1', name: 'Amina', adm: '101', grade: 'Grade 7' },
    { id: 'l2', name: 'Brian', adm: '102', grade: 'Grade 7' },
    { id: 'l3', name: 'Dina', adm: '201', grade: 'Grade 8' }, // zero entries -> excluded
  ];

  const examScoresById = new Map<string, Map<string, Record<string, number>>>([
    [
      'ex_end',
      new Map([
        ['l1', { MAT: 80 }],
        ['l2', { MAT: 60 }],
      ]),
    ],
    [
      'ex_cat',
      new Map([
        ['l1', { MAT: 70 }],
        ['l2', { MAT: 80 }],
      ]),
    ],
  ]);

  const assignmentScoresById = new Map<string, Map<string, Record<string, number>>>([
    [
      'asg_quiz',
      new Map([
        ['l1', { MAT: 90 }],
        ['l2', { MAT: 50 }],
      ]),
    ],
  ]);

  const config: WeightedProgressConfig = {
    id: 'prog_1',
    title: 'Term 3 Progress Report',
    term: 'Term 3',
    year: '2026',
    grades: ['Grade 7', 'Grade 8'],
    components: [
      { id: 'c_exam', sourceKind: 'exam', sourceId: 'ex_end', label: 'End Term', type: 'exam', weightPct: 60 },
      { id: 'c_cat', sourceKind: 'exam', sourceId: 'ex_cat', label: 'CAT 1', type: 'cat', weightPct: 30 },
      { id: 'c_quiz', sourceKind: 'assignment', sourceId: 'asg_quiz', label: 'Quiz 1', type: 'quiz', weightPct: 10 },
    ],
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  const report = computeWeightedProgress({
    config,
    learners,
    examScoresById,
    assignmentScoresById,
  });

  // Grade 8 has zero entries and must be excluded
  assert.deepEqual(report.participatingGrades, ['Grade 7']);
  assert.deepEqual(report.excludedGrades, ['Grade 8']);
  assert.equal(report.classSummaries.length, 1);

  // Amina: 80*0.6 + 70*0.3 + 90*0.1 = 48 + 21 + 9 = 78.0%
  // Brian: 60*0.6 + 80*0.3 + 50*0.1 = 36 + 24 + 5 = 65.0%
  assert.equal(report.rows.length, 2);
  assert.equal(report.rows[0].learner.name, 'Amina');
  assert.equal(report.rows[0].position, 1);
  assert.equal(report.rows[0].meanMark, 78);
  assert.equal(report.rows[1].learner.name, 'Brian');
  assert.equal(report.rows[1].position, 2);
  assert.equal(report.rows[1].meanMark, 65);

  // Overall mean: (78 + 65) / 2 = 71.5%
  assert.equal(report.overallMeanMark, 71.5);

  // PDF spec builds cleanly with landscape orientation and non-empty sections
  const pdfSpec = buildWeightedProgressPdfSpec({
    report,
    brand: { schoolName: 'Mwalimu Hub Academy' },
    levelsOnly: false,
  });
  assert.equal(pdfSpec.orientation, 'landscape');
  assert.ok(pdfSpec.sections.length >= 3);
});

test('inferExamCategory identifies exams, CATs, and quizzes', () => {
  assert.equal(inferExamCategory({ category: 'cat', title: 'Anything' }), 'cat');
  assert.equal(inferExamCategory({ title: 'Term 2 CAT 1' }), 'cat');
  assert.equal(inferExamCategory({ title: 'Mid-Term Assessment' }), 'cat');
  assert.equal(inferExamCategory({ title: 'Week 4 In-Class Quiz' }), 'quiz');
  assert.equal(inferExamCategory({ title: 'End of Term 3 Exam' }), 'exam');
});
