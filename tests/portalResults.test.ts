import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { firstNameMatches, resolveLearnerExamGrade } from '../src/lib/portalSync';
import type { DocRecord } from '../src/types/app';

test('firstNameMatches validates learner first name safely', () => {
  assert.equal(firstNameMatches('John', 'John Mwangi Kamau'), true);
  assert.equal(firstNameMatches('  john  ', 'John Mwangi'), true);
  assert.equal(firstNameMatches('Mary-Jane', 'Mary-Jane Wanjiku'), true);
  assert.equal(firstNameMatches('John Mwangi', 'John Mwangi Kamau'), true);

  assert.equal(firstNameMatches('Jane', 'John Mwangi'), false);
  assert.equal(firstNameMatches('Mwangi', 'John Mwangi'), false);
  assert.equal(firstNameMatches('J', 'John Mwangi'), false);
  assert.equal(firstNameMatches('', 'John Mwangi'), false);
});

test('resolveLearnerExamGrade preserves pre-promotion grade (e.g. Grade 8 instead of promoted Grade 9)', () => {
  const examDoc: DocRecord<Record<string, unknown>> = {
    school: 'sch-1',
    path: 'exams/end-year-2026',
    coll: 'exams',
    body: {
      id: 'end-year-2026',
      title: 'End of Year Exam 2026',
      publishedAt: Date.parse('2026-11-20T10:00:00Z'),
    },
  };

  // Learner promoted from Grade 8 -> Grade 9 after the exam via lastPromotion
  const promotedLearner: DocRecord<Record<string, unknown>> = {
    school: 'sch-1',
    path: 'learners/l-101',
    coll: 'learners',
    body: { id: 'l-101', name: 'John Mwangi', adm: '1042', grade: 'Grade 9' },
  };
  const settingsWithLastPromo = {
    lastPromotion: {
      at: '2026-12-10T09:00:00Z',
      examId: 'end-year-2026',
      changes: [
        {
          id: 'l-101',
          path: 'learners/l-101',
          name: 'John Mwangi',
          prevGrade: 'Grade 8',
          nextGrade: 'Grade 9',
        },
      ],
    },
  };
  assert.equal(
    resolveLearnerExamGrade(promotedLearner, examDoc, settingsWithLastPromo),
    'Grade 8'
  );

  // Learner with gradeHistory written during promotion
  const learnerWithHistory: DocRecord<Record<string, unknown>> = {
    school: 'sch-1',
    path: 'learners/l-102',
    coll: 'learners',
    body: {
      id: 'l-102',
      name: 'Amina Hassan',
      adm: '1043',
      grade: 'Grade 9',
      gradeHistory: [
        { from: 'Grade 8', to: 'Grade 9', at: '2026-12-10T09:00:00Z', examId: 'end-year-2026' },
      ],
    },
  };
  assert.equal(resolveLearnerExamGrade(learnerWithHistory, examDoc, {}), 'Grade 8');

  // Explicit examGrade snapshot on mark doc overrides everything
  const markDoc: DocRecord<Record<string, unknown>> = {
    school: 'sch-1',
    path: 'marks/end-year-2026__l-101',
    coll: 'marks',
    body: { e: 'end-year-2026', l: 'l-101', examGrade: 'Grade 7' },
  };
  const marksMap = new Map([['l-101', markDoc]]);
  assert.equal(
    resolveLearnerExamGrade(promotedLearner, examDoc, settingsWithLastPromo, marksMap),
    'Grade 7'
  );

  // Unpromoted learner stays on current grade
  const stayingLearner: DocRecord<Record<string, unknown>> = {
    school: 'sch-1',
    path: 'learners/l-103',
    coll: 'learners',
    body: { id: 'l-103', name: 'Kevin Ochieng', adm: '1044', grade: 'Grade 8' },
  };
  assert.equal(resolveLearnerExamGrade(stayingLearner, examDoc, settingsWithLastPromo), 'Grade 8');
});

test('ParentResultsPortalScreen removes Back to app and top Download PDF, requires First Name, and keeps plain header', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src/screens/ParentResultsPortalScreen.tsx'),
    'utf8'
  );
  assert.equal(src.includes('Back to app'), false);
  assert.equal(src.includes('<span>Download PDF</span>'), false);
  assert.ok(src.includes('id="portal-first-name"'));
  assert.ok(src.includes('firstName'));
  assert.ok(src.includes('Released: {headerReleaseDate}'));
  assert.ok(src.includes('Grade sat: ${headerGradeLabel}'));
});

test('resolveLearnerExamGrade returns Grade 8 for adm 0111 on 2026 Term 3 End of Term exam even if re-published after promotion', () => {
  const term3Exam: DocRecord<Record<string, unknown>> = {
    school: 'sch-1',
    path: 'exams/term3-2026-eot',
    coll: 'exams',
    body: {
      id: 'term3-2026-eot',
      title: 'Term 3 End of Term Exam 2026',
      term: 'Term 3 2026',
      // Re-published AFTER the learner was promoted in early Dec 2026
      publishedAt: Date.parse('2026-12-20T10:00:00Z'),
    },
  };

  const learner0111: DocRecord<Record<string, unknown>> = {
    school: 'sch-1',
    path: 'learners/l-0111',
    coll: 'learners',
    body: {
      id: 'l-0111',
      name: 'Sample Learner',
      adm: '0111',
      grade: 'Grade 9',
      promotedFrom: 'Grade 8',
      promotedAt: '2026-12-05T08:00:00Z',
    },
  };

  assert.equal(resolveLearnerExamGrade(learner0111, term3Exam, {}), 'Grade 8');

  const settingsWithPromo = {
    lastPromotion: {
      at: '2026-12-05T08:00:00Z',
      changes: [
        {
          id: 'l-0111',
          path: 'learners/l-0111',
          name: 'Sample Learner',
          prevGrade: 'Grade 8',
          nextGrade: 'Grade 9',
        },
      ],
    },
  };
  assert.equal(resolveLearnerExamGrade(learner0111, term3Exam, settingsWithPromo), 'Grade 8');
});
