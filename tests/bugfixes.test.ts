import test from 'node:test';
import assert from 'node:assert/strict';
import { canEditSchoolCalendar } from '../src/lib/teachHelpers';
import { resolveSubjectTeacherForDoc } from '../src/lib/subjectTeacher';
import { formatServerError, isForbiddenError } from '../src/lib/errors';
import { buildSchemeTemplatePdfBlob } from '../src/lib/schemeTemplatePdf';
import { buildReportPdfBlob } from '../src/lib/pdfGenerator';

import type { UserProfile } from '../src/types/app';

const mkProfile = (overrides: Record<string, unknown>) =>
  ({ id: 'u-1', username: 'user', name: 'Test User', assign: {}, must_change: false, photo: null, learner_id: null, ...overrides }) as unknown as UserProfile;

test('canEditSchoolCalendar allows headteacher, admin, and platform admin only', () => {
  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'admin' }), false), true);
  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'headteacher' }), false), true);
  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'head_teacher' }), false), true);
  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'head' }), false), true);
  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'school_admin' }), false), true);
  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'super_admin' }), false), true);
  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'teacher' }), true), true);

  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'teacher', trole: 'class' }), false), false);
  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'teacher', trole: 'subject' }), false), false);
  assert.equal(canEditSchoolCalendar(mkProfile({ role: 'student' }), false), false);
  assert.equal(canEditSchoolCalendar(null, false), false);
});

test('resolveSubjectTeacherForDoc resolves Grade 4 subject teacher instead of printing admin', () => {
  const admin = {
    id: 'adm-1',
    name: 'Principal Admin',
    role: 'admin',
  };
  const grade4MathTeacher = {
    id: 'tch-4',
    name: 'Jane Wanjiku',
    role: 'teacher',
    trole: 'subject',
    assign: { 'Grade 4': ['Mathematics', 'Science'] },
  };
  const grade4ClassTeacher = {
    id: 'tch-c4',
    name: 'Peter Otieno',
    role: 'teacher',
    trole: 'class',
    cgrade: '4',
  };

  const resolved = resolveSubjectTeacherForDoc({
    grade: 'Grade 4',
    subjectCode: 'MAT',
    subjectName: 'Mathematics',
    teachers: [admin, grade4ClassTeacher, grade4MathTeacher],
    ownerId: admin.id,
    ownerName: admin.name,
    currentUser: admin,
  });
  assert.equal(resolved.name, 'Jane Wanjiku');
  assert.equal(resolved.id, 'tch-4');
  assert.equal(resolved.source, 'subject_assignment');

  // Falls back to class teacher if subject isn't mapped
  const fallbackClass = resolveSubjectTeacherForDoc({
    grade: '4',
    subjectName: 'Creative Arts',
    teachers: [admin, grade4ClassTeacher],
    ownerId: admin.id,
    ownerName: admin.name,
    currentUser: admin,
  });
  assert.equal(fallbackClass.name, 'Peter Otieno');
  assert.equal(fallbackClass.source, 'class_teacher');

  // Never stamps the admin if nobody is assigned
  const unassigned = resolveSubjectTeacherForDoc({
    grade: 'Grade 6',
    subjectName: 'Agriculture',
    teachers: [admin, grade4MathTeacher],
    ownerId: admin.id,
    ownerName: admin.name,
    currentUser: admin,
  });
  assert.equal(unassigned.name, '');
  assert.equal(unassigned.source, 'unassigned');
});

test('isForbiddenError and formatServerError handle PT403 learner permission errors', () => {
  const err = { code: 'PT403', message: 'forbidden: class grade mismatch' };
  assert.equal(isForbiddenError(err), true);
  const msg = formatServerError(err);
  assert.ok(msg.length > 0);
  assert.match(msg.toLowerCase(), /permission|class|grade|assign/);
});

test('PDF generators build valid single-line cover frame and footer PDF blobs', async () => {
  const schemeBlob = buildSchemeTemplatePdfBlob(
    {
      schoolName: 'Test Primary School',
      teacherName: 'Jane Wanjiku',
      learningArea: 'Mathematics',
      gradeLabel: 'Grade 4',
      term: 'Term 1',
      year: '2026',
      rows: [
        {
          kind: 'lesson',
          week: 1,
          lesson: '1',
          strand: 'Numbers',
          subStrand: 'Whole Numbers',
          outcomes: 'Identify place value',
          experience: 'Use place value charts',
          kiq: 'How do we find place value?',
          resources: 'Charts',
          assessment: 'Oral questions',
          reflection: '',
        },
      ],
    },
    { schoolLogo: null, watermark: null, approverSignature: null }
  );
  const schemeBytes = new Uint8Array(await schemeBlob.arrayBuffer());
  assert.ok(schemeBytes.byteLength > 500);
  assert.equal(new TextDecoder().decode(schemeBytes.slice(0, 5)), '%PDF-');

  const reportBlob = buildReportPdfBlob({
    brand: { schoolName: 'Test Primary School' },
    reportTitle: 'Grade 4 Lesson Plan',
    subtitle: 'Teacher: Jane Wanjiku',
    orientation: 'portrait',
    sections: [
      { kind: 'note', title: '1. Identification', lines: ['Teacher: Jane Wanjiku'] },
    ],
  });
  const reportBytes = new Uint8Array(await reportBlob.arrayBuffer());
  assert.ok(reportBytes.byteLength > 500);
  assert.equal(new TextDecoder().decode(reportBytes.slice(0, 5)), '%PDF-');
});
