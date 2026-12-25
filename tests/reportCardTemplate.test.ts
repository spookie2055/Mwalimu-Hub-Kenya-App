import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReportCardPdfBlob } from '../src/lib/reportCardPdf';
import {
  buildAutoTeacherComment,
  buildReportCardTemplateData,
  buildSystemRemark,
  formatCompactGradeValue,
  getNextGradeLabel,
} from '../src/lib/reportCardTemplate';
import type { SchoolBrandSettings } from '../src/components/teach/SchoolPrintShell';

const TEST_BRAND: SchoolBrandSettings = {
  schoolName: 'Ryal Christian School',
  abbreviation: 'RCS',
  motto: 'Excellence is Our Goal',
  county: 'Kisumu',
  address: 'P. O. BOX 7148-40100 KISUMU',
  phone: '',
  email: '',
  contacts: 'P. O. BOX 7148-40100 KISUMU',
  initials: 'RCS',
  badgeUrl: null,
  examOpts: {
    levelsOnly: true,
    showPosition: true,
    showPoints: true,
    showRemarks: true,
    positionPlacement: 'first',
    minTotalPointsPct: 50,
  },
};

const BRYCE_SUBJECTS = [
  { code: 'MATH', absent: false, mark: 96, level: 'EE1', points: 8, category: 'EE' as const },
  { code: 'ENG', absent: false, mark: 94, level: 'EE1', points: 8, category: 'EE' as const },
  { code: 'KIS', absent: false, mark: 94, level: 'EE1', points: 8, category: 'EE' as const },
  { code: 'INTS', absent: false, mark: 100, level: 'EE1', points: 8, category: 'EE' as const },
  { code: 'PRT', absent: false, mark: 90, level: 'EE1', points: 8, category: 'EE' as const },
  { code: 'SST', absent: false, mark: 100, level: 'EE1', points: 8, category: 'EE' as const },
  { code: 'CRE', absent: false, mark: 98, level: 'EE1', points: 8, category: 'EE' as const },
  { code: 'AGR', absent: false, mark: 87, level: 'EE2', points: 7, category: 'EE' as const },
  { code: 'CAS', absent: false, mark: 98, level: 'EE1', points: 8, category: 'EE' as const },
];

test('report card template data reproduces Bryce Daniel example accurately', () => {
  const data = buildReportCardTemplateData({
    learnerName: 'Bryce Daniel',
    adm: '0111',
    gradeLabel: 'Grade 8',
    examTitle: 'End Of Term 3 KNEC Exams',
    classTeacherName: 'Dorcas adhiambo',
    datePrinted: 'Fri, 25 December 2026',
    totalPoints: 71,
    position: 1,
    cohortSize: 16,
    allGradesPosition: 1,
    allGradesCohortSize: 31,
    subjects: BRYCE_SUBJECTS,
    levelsOnly: true,
    minTotalPointsPct: 50,
  });

  assert.equal(data.examTitleUpper, 'END OF TERM 3 KNEC EXAMS');
  assert.equal(data.subtitle, 'Learner Assessment Report');
  assert.equal(data.gradeDisplay, '8');
  assert.equal(data.totalPointsLabel, '71 / 72');
  assert.equal(data.meanPointsLabel, '7.9');
  assert.equal(data.overallLevel, 'EE1');
  assert.equal(data.overallPerformanceLabel, 'Mean 7.9 - Exceeding Expectations');
  assert.equal(data.eeCount, 9);
  assert.equal(data.positionInGradeLabel, '1 of 16');
  assert.equal(data.positionAllGradesLabel, '1 of 31');
  assert.equal(
    data.teacherComment,
    'Bryce has exceeded expectations in most learning areas. Excellent work.'
  );
  assert.equal(data.systemRemark, 'Minimal requirements met. Proceed to Grade 9.');
  assert.equal(data.requirementNote, 'Requirement: at least 36 of 72 total points (50%).');

  assert.equal(data.subjects[0].name, 'Mathematics');
  assert.equal(data.subjects[3].name, 'Integrated Science');
  assert.equal(data.subjects[4].name, 'Pre-Technical Studies');
  assert.equal(data.subjects[8].name, 'Creative Arts & Sports');
});

test('grade helpers and system remarks handle thresholds and progression cleanly', () => {
  assert.equal(formatCompactGradeValue('Grade 8'), '8');
  assert.equal(formatCompactGradeValue('PP2'), 'PP2');
  assert.equal(getNextGradeLabel('Grade 8'), 'Grade 9');
  assert.equal(getNextGradeLabel('PP2'), 'Grade 1');

  const below = buildSystemRemark({
    totalPoints: 30,
    maxPoints: 72,
    gradeLabel: 'Grade 8',
    minTotalPointsPct: 50,
    scoredCount: 9,
  });
  assert.match(below.remark, /Minimal requirements not met/);
  assert.equal(below.requirementNote, 'Requirement: at least 36 of 72 total points (50%).');

  const developing = buildAutoTeacherComment(
    'Amina Yusuf',
    { EE: 1, ME: 6, AE: 2, BE: 0 },
    9
  );
  assert.match(developing, /Amina is meeting or exceeding expectations/);
});

test('buildReportCardPdfBlob generates valid 1-page A4 portrait PDF matching template', async () => {
  const blob = buildReportCardPdfBlob({
    brand: TEST_BRAND,
    learnerName: 'Bryce Daniel',
    adm: '0111',
    gradeLabel: 'Grade 8',
    examTitle: 'End Of Term 3 KNEC Exams',
    classTeacherName: 'Dorcas adhiambo',
    datePrinted: 'Fri, 25 December 2026',
    totalPoints: 71,
    position: 1,
    cohortSize: 16,
    allGradesPosition: 1,
    allGradesCohortSize: 31,
    subjects: BRYCE_SUBJECTS,
    levelsOnly: true,
  });

  const text = await blob.text();
  assert.ok(text.startsWith('%PDF-1.4'), 'Expected PDF header');
  assert.ok(text.includes('/Count 1'), 'Expected 1-page report card PDF');
  assert.ok(text.includes('/MediaBox [0 0 595.28 841.89]'), 'Expected A4 portrait MediaBox');
  assert.ok(text.includes('RYAL CHRISTIAN SCHOOL'), 'Expected school name');
  assert.ok(text.includes('END OF TERM 3 KNEC EXAMS'), 'Expected exam title');
  assert.ok(text.includes('Learner Assessment Report'), 'Expected subtitle');
  assert.ok(text.includes('Bryce Daniel'), 'Expected learner name');
  assert.ok(text.includes('0111'), 'Expected admission number');
  assert.ok(text.includes('71 / 72'), 'Expected total points ratio');
  assert.ok(text.includes('Mean 7.9 - Exceeding Expectations'), 'Expected overall mean description');
  assert.ok(text.includes('Number of EEs'), 'Expected Number of EEs metric');
  assert.ok(text.includes('Position in Grade 8 \\(by mean\\)'), 'Expected grade position label');
  assert.ok(text.includes('Position, all grades \\(by mean\\)'), 'Expected all-grades position label');
  assert.ok(text.includes("Class teacher's comment"), 'Expected teacher comment box');
  assert.ok(text.includes('System remarks'), 'Expected system remarks box');
  assert.ok(text.includes('Minimal requirements met. Proceed to Grade 9.'), 'Expected progression remark');
  assert.ok(text.includes('Parent/Guardian:'), 'Expected parent signature line');
  assert.ok(text.includes('Mwalimu Hub powered by Hart Technologies'), 'Expected attribution footer');
  assert.ok(text.includes('Page 1 of 1'), 'Expected Page 1 of 1 footer');
});
