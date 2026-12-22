import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  SCHEME_COLUMNS,
  applyWeekGrouping,
  buildSchemeTemplatePdfBytes,
  formatApprovedDateDmy,
  formatMilestoneDateRange,
  getSchemeFilenameSlug,
  getSchemeFooterTitle,
  getSchemeRunningHeader,
} from '../src/lib/schemeTemplatePdf';
import { buildSchemeTemplateFromSchoolScheme, generateSchemeBody } from '../src/lib/schemes';

test('formatMilestoneDateRange produces exact prototype date range format', () => {
  assert.equal(
    formatMilestoneDateRange('2027-02-15', '2027-02-19', 5),
    'From Mon, 15 Feb 2027 to Fri, 19 Feb 2027 (5 days)'
  );
  assert.equal(
    formatMilestoneDateRange('2027-02-19', '2027-02-25', 5),
    'From Fri, 19 Feb 2027 to Thu, 25 Feb 2027 (5 days)'
  );
  assert.equal(formatApprovedDateDmy('2026-12-08'), '08/12/2026');
});

test('SCHEME_COLUMNS matches exact 10-column layout summing to 100%', () => {
  assert.equal(SCHEME_COLUMNS.length, 10);
  const sum = SCHEME_COLUMNS.reduce((acc, col) => acc + col.pct, 0);
  assert.ok(Math.abs(sum - 1) < 0.001, `Expected column pct sum = 1, got ${sum}`);
  assert.deepEqual(
    SCHEME_COLUMNS.map((c) => c.header),
    [
      'Week',
      'Lesson',
      'Strand',
      'Sub-strand',
      'Specific Learning Outcomes',
      'Learning Experience',
      'Key Inquiry Question(s)',
      'Learning Resources',
      'Assessment Methods',
      'Ref(lection)',
    ]
  );
});

test('applyWeekGrouping shows week number only on first lesson of week and resets after milestones', () => {
  const grouped = applyWeekGrouping([
    {
      kind: 'lesson',
      week: 2,
      lesson: '1',
      strand: 'S',
      subStrand: 'Sub',
      outcomes: 'O',
      experience: 'E',
      kiq: 'K',
      resources: 'R',
      assessment: 'A',
      reflection: '',
    },
    {
      kind: 'lesson',
      week: 2,
      lesson: '2',
      strand: 'S',
      subStrand: 'Sub',
      outcomes: 'O',
      experience: 'E',
      kiq: 'K',
      resources: 'R',
      assessment: 'A',
      reflection: '',
    },
    {
      kind: 'milestone',
      week: 7,
      title: 'HALF TERM',
      dateRange: 'From Fri, 19 Feb 2027 to Thu, 25 Feb 2027 (5 days)',
    },
    {
      kind: 'lesson',
      week: 8,
      lesson: '1',
      strand: 'S',
      subStrand: 'Sub',
      outcomes: 'O',
      experience: 'E',
      kiq: 'K',
      resources: 'R',
      assessment: 'A',
      reflection: '',
    },
  ]);

  assert.equal(grouped[0].kind === 'lesson' && grouped[0].showWeek, true);
  assert.equal(grouped[1].kind === 'lesson' && grouped[1].showWeek, false);
  assert.equal(grouped[3].kind === 'lesson' && grouped[3].showWeek, true);
});

test('generateSchemeBody generates rich prototype rows with Opening, Core competency, KIQ, Resources, Assessment, and Closing week', () => {
  const scheme = generateSchemeBody({
    owner: 't_1',
    ownerName: 'Dorcas Odhiambo',
    grade: 'Grade 4',
    subj: 'SST',
    term: 'Term 1',
    year: '2027',
    lpw: 3,
    weeksFallback: 14,
    termCalendar: {
      open: '2027-01-04',
      close: '2027-04-09',
      hs: { from: '2027-02-19', to: '2027-02-25', days: 5 },
      hol: [{ n: 'Mid of Term Exams', from: '2027-02-15', to: '2027-02-19', days: 5, kind: 'exam' }],
    },
  });

  assert.equal(scheme.rows[0].strand, 'Revision and assessment');
  assert.equal(scheme.rows[0].sub, 'Opening and revision');
  const teachingRow = scheme.rows.find((r) => r.w === 2 && r.l === 1);
  assert.ok(teachingRow);
  assert.ok(teachingRow.outcome.includes('By the end of the lesson'));
  assert.ok(teachingRow.ex.includes('Core competency:'));
  assert.ok(teachingRow.kiq && teachingRow.kiq.length > 5);
  assert.ok(teachingRow.resources && teachingRow.resources.length > 3);
  assert.ok(teachingRow.assess && teachingRow.assess.length > 5);

  const closingRow = scheme.rows.find((r) => r.sub === 'Closing week');
  assert.ok(closingRow);

  const doc = buildSchemeTemplateFromSchoolScheme({
    schoolName: 'Ryal Christian School',
    teacherName: 'Dorcas Odhiambo',
    learningArea: 'Social Studies',
    gradeLabel: 'Grade 4',
    term: 'Term 1',
    year: '2027',
    rows: scheme.rows,
    special: scheme.special,
    approverLabel: 'DOS',
    approverName: 'Dorcas Adhiambo',
    approvedAt: '2026-12-08',
  });

  assert.equal(getSchemeFooterTitle(doc), 'Social Studies Grade 4 Term 1 Scheme of Work');
  assert.equal(
    getSchemeRunningHeader(doc),
    'SCHEME OF WORK - Social Studies - Grade 4 - Term 1, 2027 - Dorcas Odhiambo'
  );
  assert.equal(
    getSchemeFilenameSlug(doc),
    'Scheme_of_work_Social_Studies_Grade_4_Term_1_2027_Dorcas_Odhiambo'
  );

  const bytes = buildSchemeTemplatePdfBytes(doc, {
    watermark: { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 100, height: 100 },
  });
  const text = new TextDecoder('latin1').decode(bytes);

  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('%%EOF'));
  assert.ok(text.includes('/BaseFont /Times-Roman'));
  assert.ok(text.includes('/BaseFont /Times-Bold'));
  assert.ok(text.includes('/BaseFont /Times-Italic'));
  assert.ok(text.includes('/MediaBox [0 0 841.89 595.28]'));
  assert.ok(text.includes('RYAL CHRISTIAN SCHOOL'));
  assert.ok(text.includes('Teacher: Dorcas Odhiambo'));
  assert.ok(text.includes('Learning area: Social Studies - Grade 4'));
  assert.ok(text.includes('Term 1, 2027'));
  assert.ok(text.includes('Mwalimu Hub powered by Hart Technologies'));
  assert.ok(text.includes('Social Studies Grade 4 Term 1 Scheme of Work'));
  assert.ok(text.includes('MID OF'));
  assert.ok(text.includes('TERM'));
  assert.ok(text.includes('EXAMS'));
  assert.ok(text.includes('From Mon, 15 Feb 2027 to Fri, 19 Feb 2027 \\(5 days\\)'));
  assert.ok(text.includes('HALF TERM'));
  assert.ok(text.includes('Prepared by: Dorcas Odhiambo'));
  assert.ok(text.includes('Approved by \\(DOS\\): Dorcas Adhiambo'));
  assert.ok(text.includes('08/12/2026'));

  // Cover page stream (first content stream after ImWm) must NOT draw watermark /GSWM gs
  const streamMatches = text.match(/stream\n[\s\S]*?endstream/g) ?? [];
  assert.ok(streamMatches.length >= 3, 'Expected watermark image + cover page + content page streams');
  assert.ok(!streamMatches[1].includes('/GSWM gs'), 'Cover page must not show watermark');
  assert.ok(streamMatches[2].includes('/GSWM gs'), 'Content pages must show watermark');
});

test('Scheme of Work exports are PDF-only (no Word export functions)', () => {
  const tplSrc = fs.readFileSync('src/lib/schemeTemplatePdf.ts', 'utf8');
  const exportSrc = fs.readFileSync('src/lib/teacherResourceExport.ts', 'utf8');
  assert.ok(!tplSrc.includes('buildSchemeTemplateWordHtml'));
  assert.ok(!exportSrc.includes('exportSchemeWord'));
});
