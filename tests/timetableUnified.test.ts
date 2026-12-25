import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CLUB_CONFIG,
  DEFAULT_JSS_PERIODS,
  DEFAULT_UPPER_PERIODS,
  autoFillTimetableSlots,
  autoFixTimetableClashes,
  buildCrossLevelClashIndex,
  buildTeacherCodeEntries,
  buildTeacherCodeLookup,
  buildTeacherUnifiedDaySchedule,
  computeRoutineColumnSegments,
  findCrossLevelTeacherClashes,
  formatMatrixCellLabel,
  formatTime12h,
  formatTimeRange12h,
  getVerticalBandLetter,
  getWholeColumnRoutineLabel,
  intervalsOverlap,
  listCrossLevelClashPairs,
  normalizePeriods,
  normalizeTeacherCodes,
  type PeriodsByLevel,
  type SlotsMap,
} from '../src/lib/timetableHelpers.ts';
import { buildUnifiedMasterTimetablePdfBytes } from '../src/lib/timetablePdf.ts';
import { canManageTimetable, getPrimaryDosId, isDosOfficer } from '../src/lib/teachHelpers.ts';
import type { UserProfile } from '../src/types/app.ts';

const SHARED_TEACHER: UserProfile = {
  id: 't_dorcas',
  username: 'dorcas',
  name: 'Dorcas Adhiambo',
  role: 'teacher',
  assign: { 'Grade 5': ['MAT'], 'Grade 8': ['MAT'] },
  must_change: false,
  school_id: 'sch_1',
  photo: null,
  trole: 'subject',
  cgrade: null,
  learner_id: null,
};

const SECOND_TEACHER: UserProfile = {
  id: 't_heskey',
  username: 'heskey',
  name: 'Heskey Hamstring',
  role: 'teacher',
  assign: { 'Grade 7': ['ENG', 'CAS'] },
  must_change: false,
  school_id: 'sch_1',
  photo: null,
  trole: 'subject',
  cgrade: null,
  learner_id: null,
};

const PERIODS_BY_LEVEL: PeriodsByLevel = {
  upper: DEFAULT_UPPER_PERIODS,
  jss: DEFAULT_JSS_PERIODS,
};

test('intervalsOverlap detects overlapping Upper Primary (35-min) and JSS (40-min) bell slots', () => {
  // Grade 5 u_p4 (09:15-09:50) overlaps Grade 7 j_p3 (08:50-09:30)
  assert.equal(intervalsOverlap('09:15', '09:50', '08:50', '09:30'), true);
  // Grade 5 u_p7 (11:50-12:25) overlaps JSS j_p6 (11:40-12:20) and j_p7 (12:20-13:00)
  assert.equal(intervalsOverlap('11:50', '12:25', '11:40', '12:20'), true);
  assert.equal(intervalsOverlap('11:50', '12:25', '12:20', '13:00'), true);
  // Adjacent non-overlapping intervals should NOT clash
  assert.equal(intervalsOverlap('08:10', '08:50', '08:50', '09:30'), false);
});

test('cross-level clash detection catches shared teacher double-booked between Grade 5 and Grade 7', () => {
  const slots: SlotsMap = {
    'Grade 5': {
      Mon: {
        u_p4: { subj: 'MAT', teacherId: SHARED_TEACHER.id, teacher: SHARED_TEACHER.name },
      },
    },
  };

  const jssP3 = DEFAULT_JSS_PERIODS.find((p) => p.id === 'j_p3')!; // 08:50–09:30
  const clashes = findCrossLevelTeacherClashes(
    slots,
    PERIODS_BY_LEVEL,
    'Mon',
    'Grade 7',
    jssP3,
    SHARED_TEACHER.id,
    SHARED_TEACHER.name
  );
  assert.equal(clashes.length, 1);
  assert.equal(clashes[0].grade, 'Grade 5');
  assert.equal(clashes[0].crossLevel, true);

  // If added anyway, full index flags it as a cross-level clash
  slots['Grade 7'] = {
    Mon: {
      j_p3: { subj: 'MAT', teacherId: SHARED_TEACHER.id, teacher: SHARED_TEACHER.name },
    },
  };
  const idx = buildCrossLevelClashIndex(slots, PERIODS_BY_LEVEL);
  assert.equal(idx.totalClashes, 1);
  assert.equal(idx.crossLevelClashes, 1);

  const unified = buildTeacherUnifiedDaySchedule(slots, PERIODS_BY_LEVEL, 'Mon', SHARED_TEACHER);
  assert.equal(unified.length, 2);
  assert.equal(unified[0].hasClash, true);
  assert.equal(unified[1].hasClash, true);
});

test('autoFillTimetableSlots schedules Upper Primary and JSS without double-booking shared teachers', () => {
  const { nextSlots } = autoFillTimetableSlots({
    existingSlots: {},
    periods: DEFAULT_JSS_PERIODS,
    periodsByLevel: PERIODS_BY_LEVEL,
    clubConfig: DEFAULT_CLUB_CONFIG,
    grades: ['Grade 5', 'Grade 8'],
    markDocs: [],
    teachers: [SHARED_TEACHER, SECOND_TEACHER],
    overwriteExisting: false,
  });

  const idx = buildCrossLevelClashIndex(nextSlots, PERIODS_BY_LEVEL);
  assert.equal(idx.totalClashes, 0);
  assert.equal(idx.crossLevelClashes, 0);
});

test('teacher codes stay deterministic across both Upper Primary and JSS', () => {
  const entries = buildTeacherCodeEntries([SECOND_TEACHER, SHARED_TEACHER]);
  const lookup = buildTeacherCodeLookup(entries);
  assert.equal(lookup.get(`id:${SHARED_TEACHER.id}`), 1); // Dorcas alphabetically first
  assert.equal(lookup.get(`id:${SECOND_TEACHER.id}`), 2);
  assert.equal(
    formatMatrixCellLabel({ subj: 'MAT', teacherId: SHARED_TEACHER.id }, lookup),
    'MAT 1'
  );
  assert.equal(
    formatMatrixCellLabel({ subj: 'ENG', teacherId: SECOND_TEACHER.id }, lookup),
    'ENG 2'
  );
});

test('vertical band tokens match uploaded template labels', () => {
  const assembly = DEFAULT_JSS_PERIODS.find((p) => p.kind === 'assembly')!;
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((i) => getVerticalBandLetter(assembly, i)),
    ['A', 'SS', 'E', 'MB', 'LY']
  );
  const lunch = DEFAULT_JSS_PERIODS.find((p) => p.kind === 'lunch')!;
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((i) => getVerticalBandLetter(lunch, i)),
    ['L', 'U', 'N', 'C', 'H']
  );
});

test('single DOS owns timetable; Head Teacher falls back only when unassigned; Platform Admin has override powers', () => {
  const platformAdmin: UserProfile = {
    ...SHARED_TEACHER,
    id: 'admin_plat',
    role: 'admin',
    school_id: null,
    trole: null,
  };
  const headTeacher: UserProfile = {
    ...SHARED_TEACHER,
    id: 'head_1',
    role: 'admin',
    school_id: 'sch_1',
    trole: null,
  };
  const dosTeacher: UserProfile = {
    ...SHARED_TEACHER,
    id: 'dos_1',
    role: 'teacher',
    school_id: 'sch_1',
    trole: null,
  };
  const otherTeacher: UserProfile = {
    ...SHARED_TEACHER,
    id: 'teacher_2',
    role: 'teacher',
    school_id: 'sch_1',
    trole: null,
  };

  // No DOS appointed yet: Head Teacher can manage, Platform Admin has override powers
  const noDosSettings = { dos: null, dosIds: [] };
  assert.equal(getPrimaryDosId(noDosSettings), null);
  assert.equal(canManageTimetable(platformAdmin, noDosSettings, true), true);
  assert.equal(canManageTimetable(headTeacher, noDosSettings, false), true);
  assert.equal(canManageTimetable(otherTeacher, noDosSettings, false), false);

  // Single DOS appointed: appointed DOS manages timetable; Platform Admin retains override powers for support fixes
  const withDosSettings = { dos: 'dos_1', dosIds: ['dos_1'] };
  assert.equal(getPrimaryDosId(withDosSettings), 'dos_1');
  assert.equal(isDosOfficer(dosTeacher, withDosSettings), true);
  assert.equal(canManageTimetable(dosTeacher, withDosSettings, false), true);
  assert.equal(canManageTimetable(headTeacher, withDosSettings, false), false);
  assert.equal(canManageTimetable(platformAdmin, withDosSettings, true), true);
  assert.equal(canManageTimetable(otherTeacher, withDosSettings, false), false);
});

test('unified master PDF exports valid 2-page PDF matching JSS + Upper Primary layout', () => {
  const bytes = buildUnifiedMasterTimetablePdfBytes({
    schoolName: 'Ryal Christian School',
    periodsByLevel: PERIODS_BY_LEVEL,
    slotsMap: {
      'Grade 7': {
        Mon: { j_p1: { subj: 'ENG', teacherId: SECOND_TEACHER.id, teacher: SECOND_TEACHER.name } },
      },
      'Grade 5': {
        Mon: { u_p1: { subj: 'MAT', teacherId: SHARED_TEACHER.id, teacher: SHARED_TEACHER.name } },
      },
    },
    clubConfig: DEFAULT_CLUB_CONFIG,
    teachers: [SHARED_TEACHER, SECOND_TEACHER],
    levels: ['jss', 'upper'],
  });
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('/Count 2'));
  assert.ok(text.includes('JSS MASTER TIMETABLE'));
  assert.ok(text.includes('UPPER PRIMARY MASTER TIMETABLE'));
  assert.ok(text.includes('LUNCH BREAK'));
  assert.ok(text.includes('6:30 am'));
  assert.ok(text.includes('1:00 pm'));
  assert.ok(text.includes('Mwalimu Hub powered by Hart Technologies'));
  assert.ok(text.includes('%%EOF'));
});

test('12-hour time formatting replaces generic Period/Lesson labels and whole-column breaks span days cleanly', () => {
  assert.equal(formatTime12h('06:30'), '6:30 am');
  assert.equal(formatTime12h('08:00'), '8:00 am');
  assert.equal(formatTime12h('12:00'), '12:00 pm');
  assert.equal(formatTime12h('13:00'), '1:00 pm');
  assert.equal(formatTime12h('16:10'), '4:10 pm');
  assert.equal(formatTimeRange12h('08:00', '08:40'), '8:00 am – 8:40 am');

  const normalized = normalizePeriods([
    { id: 'x1', label: 'Period 1', start: '08:00', end: '08:40', kind: 'lesson' },
    { id: 'x2', label: 'Lesson 2', start: '13:00', end: '13:40', kind: 'lesson' },
    { id: 'x3', label: 'Lunch', start: '13:00', end: '14:00', kind: 'lunch' },
  ]);
  assert.equal(normalized[0].label, '8:00 am – 8:40 am');
  assert.equal(normalized[1].label, '1:00 pm – 1:40 pm');
  assert.equal(getWholeColumnRoutineLabel(normalized[2]), 'LUNCH BREAK');

  // Upper Primary Lunch Break spans all 5 days unbroken
  const upperLunchIdx = DEFAULT_UPPER_PERIODS.findIndex((p) => p.kind === 'lunch');
  assert.deepEqual(
    computeRoutineColumnSegments(DEFAULT_UPPER_PERIODS, upperLunchIdx, DEFAULT_CLUB_CONFIG, 'upper'),
    [{ startDayIdx: 0, daySpan: 5 }]
  );

  // JSS Lunch Break cleanly splits around Tuesday CLUBS block
  const jssLunchIdx = DEFAULT_JSS_PERIODS.findIndex((p) => p.kind === 'lunch');
  assert.deepEqual(
    computeRoutineColumnSegments(DEFAULT_JSS_PERIODS, jssLunchIdx, DEFAULT_CLUB_CONFIG, 'jss'),
    [
      { startDayIdx: 0, daySpan: 1 },
      { startDayIdx: 2, daySpan: 3 },
    ]
  );

  // Every default lesson label shows am/pm times, never Period 1 / Lesson 1
  for (const p of [...DEFAULT_JSS_PERIODS, ...DEFAULT_UPPER_PERIODS]) {
    assert.doesNotMatch(p.label, /^(?:period|lesson)\s+\d+$/i);
  }
});

test('custom teacher codes override alphabetical allocation, stay unique, and export to PDF', () => {
  const sanitized = normalizeTeacherCodes({
    [SHARED_TEACHER.id]: 7,
    [SECOND_TEACHER.id]: '4',
    bad_zero: 0,
    bad_neg: -2,
    bad_float: 1.5,
  });
  assert.deepEqual(sanitized, {
    [SHARED_TEACHER.id]: 7,
    [SECOND_TEACHER.id]: 4,
  });

  const entries = buildTeacherCodeEntries([SHARED_TEACHER, SECOND_TEACHER], sanitized);
  assert.deepEqual(
    entries.map((e) => [e.teacher.id, e.code]),
    [
      [SECOND_TEACHER.id, 4],
      [SHARED_TEACHER.id, 7],
    ]
  );

  const lookup = buildTeacherCodeLookup(entries);
  assert.equal(
    formatMatrixCellLabel({ subj: 'MAT', teacherId: SHARED_TEACHER.id }, lookup),
    'MAT 7'
  );
  assert.equal(
    formatMatrixCellLabel({ subj: 'ENG', teacherId: SECOND_TEACHER.id }, lookup),
    'ENG 4'
  );

  // Duplicate custom codes are auto-resolved uniquely without dropping teachers
  const dupEntries = buildTeacherCodeEntries([SHARED_TEACHER, SECOND_TEACHER], {
    [SHARED_TEACHER.id]: 5,
    [SECOND_TEACHER.id]: 5,
  });
  assert.equal(new Set(dupEntries.map((e) => e.code)).size, 2);

  // Custom numbers propagate to exported master PDF
  const pdfBytes = buildUnifiedMasterTimetablePdfBytes({
    schoolName: 'Ryal Christian School',
    periodsByLevel: PERIODS_BY_LEVEL,
    slotsMap: {
      'Grade 7': {
        Mon: { j_p1: { subj: 'ENG', teacherId: SECOND_TEACHER.id, teacher: SECOND_TEACHER.name } },
      },
    },
    clubConfig: DEFAULT_CLUB_CONFIG,
    teachers: [SHARED_TEACHER, SECOND_TEACHER],
    teacherCodes: sanitized,
    levels: ['jss'],
  });
  const pdfText = new TextDecoder().decode(pdfBytes);
  assert.ok(pdfText.includes('ENG 4'));
  assert.ok(pdfText.includes('4. Heskey Hamstring'));
  assert.ok(pdfText.includes('7. Dorcas Adhiambo'));
});

test('listCrossLevelClashPairs and autoFixTimetableClashes resolve Primary↔JSS collisions to zero', () => {
  const slots: SlotsMap = {
    'Grade 5': {
      Mon: {
        u_p4: { subj: 'MAT', teacherId: SHARED_TEACHER.id, teacher: SHARED_TEACHER.name },
      },
    },
    'Grade 7': {
      Mon: {
        j_p3: { subj: 'MAT', teacherId: SHARED_TEACHER.id, teacher: SHARED_TEACHER.name },
      },
    },
  };

  const pairs = listCrossLevelClashPairs(slots, PERIODS_BY_LEVEL);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].crossLevel, true);
  assert.equal(pairs[0].day, 'Mon');

  const result = autoFixTimetableClashes({
    slotsMap: slots,
    periodsByLevel: PERIODS_BY_LEVEL,
    clubConfig: DEFAULT_CLUB_CONFIG,
  });

  assert.equal(result.fixedCount, 1);
  assert.equal(result.remainingClashes, 0);
  assert.equal(buildCrossLevelClashIndex(result.nextSlots, PERIODS_BY_LEVEL).totalClashes, 0);
  // Both lessons remain present after moving
  let totalLessons = 0;
  for (const dayMap of Object.values(result.nextSlots)) {
    for (const pMap of Object.values(dayMap)) {
      totalLessons += Object.keys(pMap).length;
    }
  }
  assert.equal(totalLessons, 2);
});
