import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMeritListPdfBlob } from '../src/lib/meritListPdf';
import {
  computeMeritTemplateData,
  pointsToSubLevel,
  subLevelDescription,
  toFullSubjectName,
  toShortSubjectCode,
} from '../src/lib/meritTemplate';
import { buildMeritList, type LearnerRef } from '../src/lib/resultsHelpers';
import type { SchoolBrandSettings } from '../src/components/teach/SchoolPrintShell';
import type { DocRecord } from '../src/types/app';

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
    minTotalPointsPct: 0,
  },
};

function makeMarksMap(entries: Array<{ id: string; v: Record<string, unknown> }>) {
  const map = new Map<string, DocRecord<Record<string, unknown>>>();
  for (const e of entries) {
    map.set(e.id, {
      school: 'test-school',
      coll: 'marks',
      path: `marks/e1__${e.id}`,
      body: { e: 'e1', l: e.id, v: e.v },
    });
  }
  return map;
}

test('subject code and full name helpers match CBC template', () => {
  assert.equal(toShortSubjectCode('MAT'), 'MATH');
  assert.equal(toShortSubjectCode('Mathematics'), 'MATH');
  assert.equal(toShortSubjectCode('ISC'), 'INTS');
  assert.equal(toShortSubjectCode('CAR'), 'CAS');
  assert.equal(toFullSubjectName('MATH'), 'Mathematics');
  assert.equal(toFullSubjectName('INTS'), 'Integrated Science');
  assert.equal(toFullSubjectName('PRT'), 'Pre-Technical Studies');
  assert.equal(toFullSubjectName('CAS'), 'Creative Arts & Sports');
  assert.equal(pointsToSubLevel(4.9), 'ME2');
  assert.equal(pointsToSubLevel(7.5), 'EE1');
  assert.equal(subLevelDescription('ME2'), 'ME2 - Meeting Expectations');
  assert.equal(subLevelDescription('EE1'), 'EE1 - Exceeding Expectations');
});

test('ranks by total points desc, then EEs desc, with shared positions and X/Y unranked last', () => {
  const subjects = ['MATH', 'ENG', 'KIS', 'INTS'];
  const learners: LearnerRef[] = [
    { id: '1', name: 'Bryce Daniel', adm: '0111', grade: 'Grade 8' },
    { id: '2', name: 'Jesca Agba', adm: '0118', grade: 'Grade 8' },
    { id: '3', name: 'Rodricks Nyawanga', adm: '0121', grade: 'Grade 8' },
    { id: '4', name: 'Getrude Atieno', adm: '0115', grade: 'Grade 8' },
    { id: '5', name: 'Ruth Nyambura', adm: '0123', grade: 'Grade 8' },
    { id: '6', name: 'Incomplete Kid', adm: '0190', grade: 'Grade 8' },
    { id: '7', name: 'Absent Kid', adm: '0191', grade: 'Grade 8' },
  ];

  // Points per mark: EE1=8(90-100), EE2=7(75-89), ME1=6(58-74), ME2=5(41-57), AE1=4(31-40)
  const marksMap = makeMarksMap([
    // Bryce: 8+8+8+7 = 31 pts, 4 EE -> overall 31/4=7.75 -> EE1
    { id: '1', v: { MATH: 96, ENG: 94, KIS: 94, INTS: 88 } },
    // Jesca: 8+7+7+6 = 28 pts, 3 EE -> ties Rodricks (28 pts, 3 EE) -> Pos 2
    { id: '2', v: { MATH: 90, ENG: 82, KIS: 80, INTS: 70 } },
    // Rodricks: 8+8+7+5 = 28 pts, 3 EE -> ties Jesca -> Pos 2
    { id: '3', v: { MATH: 90, ENG: 92, KIS: 79, INTS: 50 } },
    // Getrude: 8+7+5+4 = 24 pts, 2 EE -> beats Ruth (24 pts, 0 EE) -> Pos 4
    { id: '4', v: { MATH: 90, ENG: 76, KIS: 50, INTS: 35 } },
    // Ruth: 6+6+6+6 = 24 pts, 0 EE -> Pos 5
    { id: '5', v: { MATH: 65, ENG: 65, KIS: 65, INTS: 65 } },
    // Incomplete: missing INTS -> Y, listed last, position null
    { id: '6', v: { MATH: 95, ENG: 95, KIS: 95 } },
    // Absent: X in MATH -> unranked, position null
    { id: '7', v: { MATH: 'X', ENG: 80, KIS: 80, INTS: 80 } },
  ]);

  const rawMerit = buildMeritList(learners, subjects, marksMap);
  const data = computeMeritTemplateData({
    rows: rawMerit,
    subjects,
    examTitle: 'End Of Term 3 KNEC Exams',
    gradeLabel: 'Grade 8',
    classTeacherName: 'Dorcas adhiambo',
    levelsOnly: true,
  });

  const byName = new Map(data.rows.map((r) => [r.fullName, r]));
  assert.equal(byName.get('Bryce Daniel')?.position, 1);
  assert.equal(byName.get('Bryce Daniel')?.overallLabel, '31 (EE1)');
  assert.equal(byName.get('Jesca Agba')?.position, 2);
  assert.equal(byName.get('Rodricks Nyawanga')?.position, 2);
  assert.equal(byName.get('Getrude Atieno')?.position, 4);
  assert.equal(byName.get('Ruth Nyambura')?.position, 5);
  assert.equal(byName.get('Incomplete Kid')?.position, null);
  assert.equal(byName.get('Absent Kid')?.position, null);
  assert.equal(byName.get('Absent Kid')?.subjectCells.MATH.display, 'X');
  assert.equal(byName.get('Incomplete Kid')?.subjectCells.INTS.display, '-');

  // Last 2 rows must be unranked
  assert.equal(data.rows[5].position, null);
  assert.equal(data.rows[6].position, null);

  // Subject champions: MATH has 3-way tie for 1st? Wait: Bryce(96) 1st, Incomplete(95) 2nd, Jesca(90); Rodricks(90); Getrude(90) -> 3rd
  const mathChamp = data.champions.find((c) => c.subjectCode === 'MATH');
  assert.equal(mathChamp?.first, 'Bryce Daniel (96)');
  assert.equal(mathChamp?.second, 'Incomplete Kid (95)');
  assert.equal(
    mathChamp?.third,
    'Getrude Atieno (90); Jesca Agba (90); Rodricks Nyawanga (90)'
  );

  // Footnote must explain all included subjects
  assert.match(data.footnoteText, /MATH = Mathematics/);
  assert.match(data.footnoteText, /ENG = English/);
  assert.match(data.footnoteText, /KIS = Kiswahili/);
  assert.match(data.footnoteText, /INTS = Integrated Science/);
  assert.match(data.footnoteText, /Ties on points are separated by number of EEs/);
});

test('subject champions skips slots on 2-way and 3-way ties for 1st', () => {
  const subjects = ['SST', 'ENG'];
  const learners: LearnerRef[] = [
    { id: '1', name: 'Ashton Reagan', adm: '0112', grade: 'Grade 8' },
    { id: '2', name: 'Bryce Daniel', adm: '0111', grade: 'Grade 8' },
    { id: '3', name: 'Stephen Ambani', adm: '0113', grade: 'Grade 8' },
    { id: '4', name: 'Fourth Student', adm: '0114', grade: 'Grade 8' },
  ];
  const marksMap = makeMarksMap([
    { id: '1', v: { SST: 100, ENG: 96 } },
    { id: '2', v: { SST: 100, ENG: 94 } },
    { id: '3', v: { SST: 100, ENG: 94 } },
    { id: '4', v: { SST: 80, ENG: 85 } },
  ]);

  const data = computeMeritTemplateData({
    rows: buildMeritList(learners, subjects, marksMap),
    subjects,
    examTitle: 'End Of Term 3 KNEC Exams',
    gradeLabel: 'Grade 8',
  });

  const sst = data.champions.find((c) => c.subjectCode === 'SST');
  assert.equal(
    sst?.first,
    'Ashton Reagan (100); Bryce Daniel (100); Stephen Ambani (100)'
  );
  assert.equal(sst?.second, '-');
  assert.equal(sst?.third, '-');

  const eng = data.champions.find((c) => c.subjectCode === 'ENG');
  assert.equal(eng?.first, 'Ashton Reagan (96)');
  assert.equal(eng?.second, 'Bryce Daniel (94); Stephen Ambani (94)');
  assert.equal(eng?.third, '-');
});

test('buildMeritListPdfBlob generates valid 2-page PDF and paginates >22 learners cleanly', async () => {
  const subjects = ['MATH', 'ENG', 'KIS', 'INTS', 'PRT', 'SST', 'CRE', 'AGR', 'CAS'];
  const learners: LearnerRef[] = [
    { id: '1', name: 'Bryce Daniel', adm: '0111', grade: 'Grade 8' },
    { id: '2', name: 'Stephen Ambani', adm: '0113', grade: 'Grade 8' },
  ];
  const marksMap = makeMarksMap([
    { id: '1', v: { MATH: 96, ENG: 94, KIS: 94, INTS: 100, PRT: 90, SST: 100, CRE: 98, AGR: 87, CAS: 98 } },
    { id: '2', v: { MATH: 90, ENG: 94, KIS: 94, INTS: 98, PRT: 83, SST: 100, CRE: 92, AGR: 87, CAS: 89 } },
  ]);

  const blob = buildMeritListPdfBlob({
    brand: TEST_BRAND,
    examTitle: 'End Of Term 3 KNEC Exams',
    gradeLabel: 'Grade 8',
    classTeacherName: 'Dorcas adhiambo',
    rows: buildMeritList(learners, subjects, marksMap),
    subjects,
    levelsOnly: true,
  });

  const text = await blob.text();
  assert.ok(text.startsWith('%PDF-1.4'), 'Expected PDF header');
  assert.ok(text.includes('/Count 2'), 'Expected 2 pages (Merit + Summary/Champions)');
  assert.ok(text.includes('RYAL CHRISTIAN SCHOOL'), 'Expected uppercase school name');
  assert.ok(text.includes('END OF TERM 3 KNEC EXAMS'), 'Expected uppercase exam title');
  assert.ok(text.includes('Class teacher: Dorcas adhiambo'), 'Expected class teacher');
  assert.ok(text.includes('Band Counts'), 'Expected grouped Band Counts header');
  assert.ok(text.includes('Subject Bands'), 'Expected grouped Subject Bands header');
  assert.ok(text.includes('Summary'), 'Expected Summary section');
  assert.ok(text.includes('All subjects'), 'Expected All subjects total row');
  assert.ok(text.includes('Subject champions \\(top 3\\)'), 'Expected champions heading');
  assert.ok(text.includes('Mwalimu Hub powered by Hart Technologies'), 'Expected footer brand');
  assert.ok(text.includes('Page 1 of 2'), 'Expected Page 1 of 2 footer');
  assert.ok(text.includes('Page 2 of 2'), 'Expected Page 2 of 2 footer');

  // Verify >22 learners auto-paginates merit table across multiple pages + summary page
  const manyLearners: LearnerRef[] = Array.from({ length: 30 }, (_, i) => ({
    id: String(i + 1),
    name: `Learner ${String(i + 1).padStart(2, '0')}`,
    adm: String(100 + i),
    grade: 'Grade 8',
  }));
  const manyMap = makeMarksMap(
    manyLearners.map((l, idx) => ({
      id: l.id,
      v: Object.fromEntries(subjects.map((s) => [s, 50 + (idx % 45)])),
    }))
  );
  const multiBlob = buildMeritListPdfBlob({
    brand: TEST_BRAND,
    examTitle: 'End Of Term 3 KNEC Exams',
    gradeLabel: 'Grade 8',
    rows: buildMeritList(manyLearners, subjects, manyMap),
    subjects,
    levelsOnly: false,
  });
  const multiText = await multiBlob.text();
  assert.ok(multiText.includes('Subject Scores'), 'Expected Subject Scores when marks included');
  assert.ok(!multiText.includes('/Count 2'), 'Expected more than 2 pages for 30 learners');
  assert.ok(multiText.includes('Page 1 of 3'), 'Expected Page 1 of 3 footer');
  assert.ok(multiText.includes('Page 3 of 3'), 'Expected Page 3 of 3 footer');
});
