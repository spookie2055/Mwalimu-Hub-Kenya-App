import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MINISTRY_KICD_DEFAULTS,
  countSchemeRowLessons,
  generateKicdSchemeRows,
  getLessonsPerWeekForSubject,
  getLevelLessonMinutes,
  missingCurriculumMessage,
  parseCurriculumTableText,
  validateLessonPlanMinutes,
  type CurriculumDesignDoc,
} from '../src/lib/kicdCurriculum';
import {
  canRemindLearner,
  computeLearnerFeeBalance,
  createPaymentTransaction,
  createReversalTransaction,
  DEFAULT_REMINDER_TEMPLATE,
  formatKes,
  formatReceiptNumber,
  kesToWords,
  renderReminderMessage,
  toWholeKes,
} from '../src/lib/fees';
import {
  getEducationLevel,
  groupAndRankByLevel,
  isMeritListAllowedForLearner,
  isOwnResultsAllowedForLearner,
  type MeritRow,
} from '../src/lib/resultsHelpers';
import { maskEmail } from '../src/lib/api';

test('KICD Ministry defaults and Senior School guard', () => {
  assert.equal(MINISTRY_KICD_DEFAULTS.lower_primary.lessonMinutes, 30);
  assert.equal(MINISTRY_KICD_DEFAULTS.lower_primary.weeklyTotalInclPpi, 31);
  assert.equal(MINISTRY_KICD_DEFAULTS.upper_primary.lessonMinutes, 35);
  assert.equal(MINISTRY_KICD_DEFAULTS.upper_primary.weeklyTotalInclPpi, 35);
  assert.equal(MINISTRY_KICD_DEFAULTS.junior_school.lessonMinutes, 40);
  assert.equal(MINISTRY_KICD_DEFAULTS.junior_school.weeklyTotalInclPpi, 41);
  assert.equal(MINISTRY_KICD_DEFAULTS.senior_school.configured, false);

  assert.equal(getLevelLessonMinutes('Grade 2'), 30);
  assert.equal(getLevelLessonMinutes('Grade 5'), 35);
  assert.equal(getLevelLessonMinutes('Grade 8'), 40);

  const seniorCheck = getLessonsPerWeekForSubject('Grade 10', 'Mathematics');
  assert.equal(seniorCheck.lessonsPerWeek, null);
  assert.equal(seniorCheck.error, 'Set the senior school allocation in Settings');
});

test('Missing curriculum design guard blocks generation with exact message', () => {
  const msg = missingCurriculumMessage('Grade 7', 'Integrated Science');
  assert.equal(
    msg,
    'Curriculum design not loaded for Grade 7, Learning area Integrated Science. Import it first'
  );
  const res = generateKicdSchemeRows({
    design: null,
    grade: 'Grade 7',
    learningArea: 'Integrated Science',
    lessonsPerWeek: 5,
    totalWeeks: 10,
  });
  assert.equal(res.rows.length, 0);
  assert.equal(res.error, msg);
});

test('parseCurriculumTableText parses TSV/CSV rows cleanly', () => {
  const tsv = [
    'Strand\tSub-strand\tSuggested Lessons\tSpecific Learning Outcomes\tKey Inquiry Questions\tLearning Experiences\tLearning Resources\tAssessment Methods\tCore Competencies\tValues\tPCIs',
    'Numbers\tIntegers\t4\tIdentify integers; Order integers\tHow are integers used?\tGroup practice\tTextbook\tOral questions\tCritical thinking\tUnity\tFinancial literacy',
  ].join('\n');
  const parsed = parseCurriculumTableText(tsv);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].strand, 'Numbers');
  assert.equal(parsed[0].subStrand, 'Integers');
  assert.equal(parsed[0].suggestedLessons, 4);
  assert.deepEqual(parsed[0].outcomes, ['Identify integers', 'Order integers']);
});

test('generateKicdSchemeRows merges practical double lessons and marks assessment weeks', () => {
  const design: CurriculumDesignDoc = {
    grade: 7,
    gradeLabel: 'Grade 7',
    learningArea: 'Agriculture',
    subjectCode: 'AGR',
    source: 'paste',
    status: 'approved',
    updatedAt: '2026-01-01T00:00:00Z',
    subStrands: [
      {
        id: 'ss-1',
        strand: 'Conservation',
        subStrand: 'Soil Conservation',
        suggestedLessons: 6,
        outcomes: ['Explain soil conservation'],
        keyInquiryQuestions: ['Why conserve soil?'],
        learningExperiences: ['Construct terraces'],
        learningResources: ['Farm tools'],
        assessmentMethods: ['Observation'],
        coreCompetencies: ['Collaboration'],
        values: ['Responsibility'],
        pcis: ['Environmental education'],
      },
    ],
  };

  const gen = generateKicdSchemeRows({
    design,
    grade: 'Grade 7',
    learningArea: 'Agriculture',
    lessonsPerWeek: 4,
    totalWeeks: 3,
    nonTeachingWeeks: [{ week: 3, reason: 'Assessment' }],
    bufferLessons: 2,
    mergePracticalDoubles: true,
  });

  assert.equal(gen.error, undefined);
  assert.equal(gen.totalTeachingWeeks, 2);
  assert.equal(gen.availableLessons, 8);
  assert.ok(gen.rows.some((r) => r.rowKind === 'double' && r.lessonSpan === 2));
  assert.ok(gen.rows.some((r) => r.week === 3 && r.rowKind === 'assessment'));
  assert.equal(countSchemeRowLessons(gen.rows), 8);
});

test('validateLessonPlanMinutes enforces exact minute totals', () => {
  const ok35 = validateLessonPlanMinutes([{ minutes: 5 }, { minutes: 25 }, { minutes: 5 }], 35);
  assert.equal(ok35.valid, true);
  assert.equal(ok35.total, 35);

  const over30 = validateLessonPlanMinutes([{ minutes: 10 }, { minutes: 20 }, { minutes: 5 }], 30);
  assert.equal(over30.valid, false);
  assert.match(over30.message, /5 min over/i);

  const short40 = validateLessonPlanMinutes([{ minutes: 5 }, { minutes: 20 }, { minutes: 5 }], 40);
  assert.equal(short40.valid, false);
  assert.match(short40.message, /10 min short/i);
});

test('Fees arithmetic, receipt formatting, words, and append-only reversal', () => {
  assert.equal(toWholeKes('1,250.60'), 1251);
  assert.equal(formatKes(12500), 'KES 12,500');
  assert.equal(formatReceiptNumber(123), 'REC-000123');
  assert.equal(kesToWords(2500), 'Kenya Shillings Two Thousand Five Hundred Only');

  const payment = createPaymentTransaction({
    receiptNo: 'REC-000001',
    amountKes: 15000,
    date: '2026-02-01',
    method: 'M-Pesa',
    reference: 'UBX12345',
    note: 'First installment',
    receivedBy: 'Bursar',
  });
  const reversal = createReversalTransaction({
    originalTx: payment,
    receiptNo: 'REC-000002',
    reason: 'Duplicate entry',
    approvedBy: 'Head Teacher',
  });
  assert.equal(reversal.amountKes, -15000);
  assert.equal(reversal.reversesReceiptNo, 'REC-000001');

  const bal = computeLearnerFeeBalance({
    invoiceItems: [{ label: 'Tuition', category: 'Tuition', amountKes: 10000 }],
    arrearsKes: 2000,
    adjustments: [
      { id: 'd1', kind: 'bursary', amountKes: 3000, reason: 'CDF', approvedBy: 'Head', createdAt: '' },
    ],
    transactions: [payment],
  });
  // 10000 + 2000 - 3000 - 15000 = -6000 (credit of 6000)
  assert.equal(bal.balanceKes, -6000);
  assert.equal(bal.creditKes, 6000);
  assert.equal(bal.status, 'Paid');
});

test('Fee reminder template and 7-day throttle', () => {
  const rendered = renderReminderMessage(DEFAULT_REMINDER_TEMPLATE, {
    name: 'Amani Otieno',
    adm: 'ADM-042',
    term: 'Term 1',
    year: 2026,
    balance: 4500,
    date: '2026-03-15',
    payment_instructions: 'Paybill 123456',
    head_teacher: 'Mr. Kamau',
    school: 'Mwalimu Academy',
  });
  assert.match(rendered, /Amani Otieno \(ADM-042\)/);
  assert.match(rendered, /KES 4,500/);
  assert.match(rendered, /Paybill 123456/);

  const now = Date.parse('2026-03-10T12:00:00Z');
  const recent = [{ id: 'r1', channel: 'sms' as const, sentAt: '2026-03-08T12:00:00Z', sentBy: 'Head', balanceKes: 4500, message: '' }];
  assert.equal(canRemindLearner(recent, now, false).allowed, false);
  assert.equal(canRemindLearner(recent, now, true).allowed, true);

  const old = [{ id: 'r2', channel: 'sms' as const, sentAt: '2026-03-01T12:00:00Z', sentBy: 'Head', balanceKes: 4500, message: '' }];
  assert.equal(canRemindLearner(old, now, false).allowed, true);
});

test('Education levels never mix and ties share rank in merit list', () => {
  assert.equal(getEducationLevel('Grade 2')?.fullLabel, 'Lower Primary (Grades 1-3)');
  assert.equal(getEducationLevel('Grade 5')?.fullLabel, 'Upper Primary (Grades 4-6)');
  assert.equal(getEducationLevel('Grade 8')?.fullLabel, 'Junior School (Grades 7-9)');
  assert.equal(getEducationLevel('Grade 11')?.fullLabel, 'Senior School (Grades 10-12)');

  const row = (id: string, name: string, grade: string, pos: number, pts: number, marks: number): MeritRow => ({
    learner: { id, name, adm: id, grade },
    position: pos,
    totalPoints: pts,
    totalMarks: marks,
    meanMark: marks / 5,
    meanLevel: 'EE1',
    validCount: 5,
    scores: {},
  });

  const rows: MeritRow[] = [
    row('1', 'Zuri', 'Grade 7', 1, 20, 400),
    row('2', 'Amina', 'Grade 8', 1, 20, 400),
    row('3', 'Brian', 'Grade 7', 2, 18, 360),
    row('4', 'Lower Kid', 'Grade 4', 1, 24, 480), // Different level — must be excluded!
  ];

  const grouped = groupAndRankByLevel(rows, 'Grade 7');
  assert.equal(grouped.levelInfo?.key, 'junior_school');
  assert.equal(grouped.levelRows.length, 3);
  assert.equal(grouped.levelRows.find((r) => r.learner.id === '4'), undefined);
  assert.equal(grouped.levelRows.find((r) => r.learner.id === '2')?.levelPosition, 1);
  assert.equal(grouped.levelRows.find((r) => r.learner.id === '1')?.levelPosition, 1);
  assert.equal(grouped.levelRows.find((r) => r.learner.id === '3')?.levelPosition, 3);
  assert.equal(grouped.classRows.length, 2);
});

test('Exam visibility helpers separate own results vs merit list', () => {
  assert.equal(isOwnResultsAllowedForLearner({ closed: true, vis: 'teachers' }), true);
  assert.equal(isMeritListAllowedForLearner({ closed: true, vis: 'teachers' }), false);
  assert.equal(isMeritListAllowedForLearner({ closed: true, vis: 'all' }), true);
  assert.equal(isOwnResultsAllowedForLearner({ closed: false, vis: 'all' }), false);
});

test('maskEmail masks staff recovery email properly', () => {
  assert.equal(maskEmail('alice.b@gmail.com'), 'a***b@gmail.com');
  assert.equal(maskEmail('ab@school.ac.ke'), 'a***@school.ac.ke');
});
