/**
 * KICD / Ministry of Education Curriculum Library, Lesson Allocations,
 * Scheme Generation, Coverage Calculation & Lesson Plan Validation.
 *
 * Strictly never invents curriculum content or Senior School allocations.
 */

export type KicdLevelKey = 'lower_primary' | 'upper_primary' | 'junior_school' | 'senior_school';

export interface KicdLevelAllocation {
  key: KicdLevelKey;
  label: string;
  grades: string;
  lessonMinutes: number;
  lessonsPerDay: number | null;
  weeklyTotalInclPpi: number | null;
  /** Learning area label -> lessons per week */
  subjects: Record<string, number>;
  configured: boolean;
}

export const MINISTRY_KICD_DEFAULTS: Record<KicdLevelKey, KicdLevelAllocation> = {
  lower_primary: {
    key: 'lower_primary',
    label: 'Lower Primary',
    grades: 'Grades 1-3',
    lessonMinutes: 30,
    lessonsPerDay: null,
    weeklyTotalInclPpi: 31,
    configured: true,
    subjects: {
      'Indigenous Language': 2,
      'Kiswahili/KSL': 4,
      English: 5,
      Mathematics: 5,
      'Religious Education': 3,
      'Environmental Activities': 4,
      'Creative Activities': 7,
      PPI: 1,
    },
  },
  upper_primary: {
    key: 'upper_primary',
    label: 'Upper Primary',
    grades: 'Grades 4-6',
    lessonMinutes: 35,
    lessonsPerDay: 7,
    weeklyTotalInclPpi: 35,
    configured: true,
    subjects: {
      English: 5,
      'Kiswahili/KSL': 4,
      Mathematics: 5,
      'Religious Education': 3,
      'Science and Technology': 4,
      Agriculture: 4,
      'Social Studies': 3,
      'Creative Arts': 6,
      PPI: 1,
    },
  },
  junior_school: {
    key: 'junior_school',
    label: 'Junior School',
    grades: 'Grades 7-9',
    lessonMinutes: 40,
    lessonsPerDay: 8,
    weeklyTotalInclPpi: 41,
    configured: true,
    subjects: {
      English: 5,
      'Kiswahili/KSL': 4,
      Mathematics: 5,
      'Religious Education': 4,
      'Social Studies': 4,
      'Integrated Science': 5,
      'Pre-Technical Studies': 4,
      Agriculture: 4,
      'Creative Arts and Sports': 5,
      PPI: 1,
    },
  },
  senior_school: {
    key: 'senior_school',
    label: 'Senior School',
    grades: 'Grades 10-12',
    lessonMinutes: 40,
    lessonsPerDay: null,
    weeklyTotalInclPpi: null,
    configured: false,
    subjects: {},
  },
};

export interface CurriculumSubStrand {
  id: string;
  strand: string;
  subStrand: string;
  suggestedLessons: number;
  outcomes: string[];
  keyInquiryQuestions: string[];
  learningExperiences: string[];
  learningResources: string[];
  assessmentMethods: string[];
  coreCompetencies: string[];
  values: string[];
  pcis: string[];
}

export interface CurriculumDesignDoc {
  grade: number;
  gradeLabel: string;
  learningArea: string;
  subjectCode?: string;
  source: 'csv' | 'paste' | 'ai_draft';
  status: 'approved' | 'pending_review';
  reviewLabel?: string;
  approvedBy?: string;
  approvedAt?: string;
  updatedAt: string;
  updatedBy?: string;
  subStrands: CurriculumSubStrand[];
}

export interface SchoolCalendarTermDates {
  term: string;
  year: number;
  openingDate: string;
  closingDate: string;
  totalWeeks: number;
  /** 1-based week numbers marked non-teaching (opening/reporting, assessment, mid-term, holidays) */
  nonTeachingWeeks: Array<{ week: number; reason: 'Opening / Reporting' | 'Mid-term' | 'Assessment' | 'Revision' | 'Holiday' }>;
}

export interface KicdSchemeRow {
  id: string;
  week: number;
  lesson: number;
  lessonSpan: 1 | 2;
  strand: string;
  subStrand: string;
  outcomes: string;
  keyInquiryQuestions: string;
  learningExperiences: string;
  learningResources: string;
  assessmentMethods: string;
  reflection: string;
  rowKind: 'lesson' | 'double' | 'assessment' | 'revision' | 'buffer';
}

export interface LessonPlanStep {
  id: string;
  title: string;
  minutes: number;
  teacherActivity: string;
  learnerActivity: string;
}

export function extractGradeNumber(grade: string | number | null | undefined): number | null {
  if (typeof grade === 'number' && Number.isFinite(grade)) return Math.round(grade);
  const str = String(grade ?? '');
  const m = str.match(/\b(\d{1,2})\b/);
  if (!m) return null;
  const num = Number(m[1]);
  return num >= 1 && num <= 12 ? num : null;
}

export function getKicdLevelKey(grade: string | number): KicdLevelKey | null {
  const n = extractGradeNumber(grade);
  if (n === null) return null;
  if (n >= 1 && n <= 3) return 'lower_primary';
  if (n >= 4 && n <= 6) return 'upper_primary';
  if (n >= 7 && n <= 9) return 'junior_school';
  if (n >= 10 && n <= 12) return 'senior_school';
  return null;
}

export function getLevelLessonMinutes(
  grade: string | number,
  schoolSettings?: Record<string, unknown> | null
): number {
  const levelKey = getKicdLevelKey(grade);
  if (!levelKey) return 40;
  const custom = (schoolSettings?.kicdAllocations as Record<string, Partial<KicdLevelAllocation>> | undefined)?.[levelKey];
  if (custom && typeof custom.lessonMinutes === 'number' && custom.lessonMinutes > 0) {
    return custom.lessonMinutes;
  }
  return MINISTRY_KICD_DEFAULTS[levelKey].lessonMinutes;
}

export function getSchoolKicdAllocations(
  schoolSettings?: Record<string, unknown> | null
): Record<KicdLevelKey, KicdLevelAllocation> {
  const customAll = (schoolSettings?.kicdAllocations ?? {}) as Record<
    string,
    Partial<KicdLevelAllocation>
  >;
  const result = {} as Record<KicdLevelKey, KicdLevelAllocation>;
  (Object.keys(MINISTRY_KICD_DEFAULTS) as KicdLevelKey[]).forEach((key) => {
    const base = MINISTRY_KICD_DEFAULTS[key];
    const override = customAll[key];
    if (!override) {
      result[key] = { ...base, subjects: { ...base.subjects } };
      return;
    }
    const subjects =
      override.subjects && typeof override.subjects === 'object'
        ? { ...override.subjects }
        : { ...base.subjects };
    const configured =
      key === 'senior_school'
        ? Object.keys(subjects).length > 0 || Boolean(override.configured)
        : true;
    result[key] = {
      ...base,
      ...override,
      key,
      subjects,
      configured,
    };
  });
  return result;
}

export function getLessonsPerWeekForSubject(
  grade: string | number,
  learningArea: string,
  schoolSettings?: Record<string, unknown> | null
): { lessonsPerWeek: number | null; lessonMinutes: number; error?: string } {
  const levelKey = getKicdLevelKey(grade);
  if (!levelKey) {
    return { lessonsPerWeek: null, lessonMinutes: 40, error: 'Unsupported grade level.' };
  }
  const alloc = getSchoolKicdAllocations(schoolSettings)[levelKey];
  if (levelKey === 'senior_school' && (!alloc.configured || Object.keys(alloc.subjects).length === 0)) {
    return {
      lessonsPerWeek: null,
      lessonMinutes: alloc.lessonMinutes,
      error: 'Set the senior school allocation in Settings',
    };
  }
  const norm = learningArea.trim().toLowerCase();
  if (norm === 'ppi' || norm.includes('pastoral')) {
    return { lessonsPerWeek: 1, lessonMinutes: alloc.lessonMinutes };
  }
  const exact = Object.entries(alloc.subjects).find(([k]) => k.trim().toLowerCase() === norm);
  if (exact) return { lessonsPerWeek: exact[1], lessonMinutes: alloc.lessonMinutes };

  const partial = Object.entries(alloc.subjects).find(([k]) => {
    const keyNorm = k.trim().toLowerCase();
    return keyNorm.includes(norm) || norm.includes(keyNorm);
  });
  if (partial) return { lessonsPerWeek: partial[1], lessonMinutes: alloc.lessonMinutes };

  // Aliases for CBC Kenyan naming
  const aliases: Record<string, string[]> = {
    kiswahili: ['kiswahili/ksl', 'ksl'],
    cre: ['religious education'],
    ire: ['religious education'],
    hre: ['religious education'],
    rel: ['religious education'],
    mat: ['mathematics'],
    eng: ['english'],
    sci: ['science and technology', 'integrated science'],
    int: ['integrated science'],
    pre: ['pre-technical studies'],
    agr: ['agriculture'],
    sst: ['social studies'],
    cas: ['creative arts and sports', 'creative arts', 'creative activities'],
    env: ['environmental activities'],
    ind: ['indigenous language'],
  };
  for (const [alias, targets] of Object.entries(aliases)) {
    if (norm === alias || norm.includes(alias)) {
      const match = Object.entries(alloc.subjects).find(([k]) =>
        targets.includes(k.trim().toLowerCase())
      );
      if (match) return { lessonsPerWeek: match[1], lessonMinutes: alloc.lessonMinutes };
    }
  }

  return { lessonsPerWeek: null, lessonMinutes: alloc.lessonMinutes };
}

export function slugifyLearningArea(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function curriculumDocPath(grade: string | number, learningArea: string): string {
  const gradeNum = extractGradeNumber(grade) ?? 0;
  return `curriculum/g${gradeNum}_${slugifyLearningArea(learningArea)}`;
}

export function missingCurriculumMessage(grade: string | number, learningArea: string): string {
  const gradeNum = extractGradeNumber(grade);
  const gLabel = gradeNum ? String(gradeNum) : String(grade).trim();
  return `Curriculum design not loaded for Grade ${gLabel}, Learning area ${learningArea}. Import it first`;
}

export function isPracticalSubject(learningArea: string, subjectCode?: string): boolean {
  const code = (subjectCode ?? '').trim().toUpperCase();
  if (['PRE', 'AGR', 'CAS', 'INT'].includes(code)) return true;
  const norm = learningArea.trim().toLowerCase();
  return (
    norm.includes('pre-technical') ||
    norm.includes('pre technical') ||
    norm.includes('agriculture') ||
    norm.includes('creative arts') ||
    norm.includes('integrated science')
  );
}

export function formatKicdOutcomeText(outcomes: string[]): string {
  const cleaned = outcomes
    .map((o) => o.replace(/^[a-z]\)\s*/i, '').replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
  if (cleaned.length === 0) {
    return 'By the end of the lesson, the learner should be able to:\na) Demonstrate understanding of the key concept.';
  }
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const lines = cleaned.map((o, idx) => `${letters[idx] ?? `${idx + 1}`}) ${o}`);
  return `By the end of the lesson, the learner should be able to:\n${lines.join('\n')}`;
}

/**
 * Parses CSV or tab-separated pasted curriculum design rows.
 * Expected columns:
 * Strand | Sub-strand | Suggested Lessons | Specific Learning Outcomes | Key Inquiry Questions | Learning Experiences | Learning Resources | Assessment Methods | Core Competencies | Values | PCIs
 */
export function parseCurriculumTableText(rawText: string): CurriculumSubStrand[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const splitRow = (line: string): string[] => {
    if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const splitList = (val: string | undefined): string[] =>
    (val ?? '')
      .split(/\s*[;|]\s*|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const firstCols = splitRow(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCols.some((c) => c.includes('strand')) &&
    firstCols.some((c) => c.includes('sub') || c.includes('lesson') || c.includes('outcome'));
  const dataLines = hasHeader ? lines.slice(1) : lines;

  return dataLines
    .map((line, idx): CurriculumSubStrand | null => {
      const cols = splitRow(line);
      const strand = cols[0] ?? '';
      const subStrand = cols[1] ?? '';
      if (!strand && !subStrand) return null;
      const lessonsRaw = Number.parseInt(cols[2] ?? '', 10);
      const suggestedLessons = Number.isFinite(lessonsRaw) && lessonsRaw > 0 ? lessonsRaw : 1;
      return {
        id: `ss-${idx + 1}-${slugifyLearningArea(subStrand || strand).slice(0, 18)}`,
        strand: strand || 'General Strand',
        subStrand: subStrand || strand,
        suggestedLessons,
        outcomes: splitList(cols[3]),
        keyInquiryQuestions: splitList(cols[4]),
        learningExperiences: splitList(cols[5]),
        learningResources: splitList(cols[6]),
        assessmentMethods: splitList(cols[7]),
        coreCompetencies: splitList(cols[8]),
        values: splitList(cols[9]),
        pcis: splitList(cols[10]),
      };
    })
    .filter((item): item is CurriculumSubStrand => item !== null);
}

export interface GenerateKicdSchemeResult {
  rows: KicdSchemeRow[];
  totalTeachingWeeks: number;
  availableLessons: number;
  coveredSubStrands: number;
  totalSubStrands: number;
  uncoveredSubStrands: string[];
  weeklyCounts: Array<{ week: number; count: number; nonTeaching?: string }>;
  warnings: string[];
  error?: string;
}

export function generateKicdSchemeRows(params: {
  design: CurriculumDesignDoc | null | undefined;
  grade: string | number;
  learningArea: string;
  lessonsPerWeek: number;
  totalWeeks: number;
  nonTeachingWeeks?: Array<{ week: number; reason: string }>;
  bufferLessons?: number;
  mergePracticalDoubles?: boolean;
}): GenerateKicdSchemeResult {
  const {
    design,
    grade,
    learningArea,
    lessonsPerWeek,
    totalWeeks,
    nonTeachingWeeks = [],
    bufferLessons = 2,
    mergePracticalDoubles = false,
  } = params;

  if (!design || design.subStrands.length === 0) {
    return {
      rows: [],
      totalTeachingWeeks: 0,
      availableLessons: 0,
      coveredSubStrands: 0,
      totalSubStrands: 0,
      uncoveredSubStrands: [],
      weeklyCounts: [],
      warnings: [],
      error: missingCurriculumMessage(grade, learningArea),
    };
  }

  if (learningArea.trim().toLowerCase() === 'ppi' || learningArea.toLowerCase().includes('pastoral')) {
    return {
      rows: [],
      totalTeachingWeeks: 0,
      availableLessons: 0,
      coveredSubStrands: 0,
      totalSubStrands: design.subStrands.length,
      uncoveredSubStrands: [],
      weeklyCounts: [],
      warnings: [],
      error: 'PPI is a pastoral programme and does not use a scheme of work row table.',
    };
  }

  const nonTeachMap = new Map<number, string>();
  nonTeachingWeeks.forEach((nt) => nonTeachMap.set(nt.week, nt.reason));

  const teachingWeekNums: number[] = [];
  for (let w = 1; w <= totalWeeks; w += 1) {
    if (!nonTeachMap.has(w)) teachingWeekNums.push(w);
  }

  const availableLessons = teachingWeekNums.length * lessonsPerWeek;
  const clampedBuffer = Math.min(Math.max(0, bufferLessons), Math.max(0, availableLessons - design.subStrands.length));
  const contentCapacity = Math.max(0, availableLessons - clampedBuffer);

  // Proportional scaling keeping every sub-strand covered with at least 1 lesson where possible
  const totalSuggested = design.subStrands.reduce(
    (sum, ss) => sum + Math.max(1, ss.suggestedLessons),
    0
  );
  const allocations: number[] = design.subStrands.map((ss) => {
    if (contentCapacity <= 0) return 0;
    const raw = (Math.max(1, ss.suggestedLessons) / totalSuggested) * contentCapacity;
    return Math.max(1, Math.round(raw));
  });

  // Adjust sum to fit exactly within contentCapacity
  let allocatedTotal = allocations.reduce((a, b) => a + b, 0);
  while (allocatedTotal > contentCapacity) {
    let maxIdx = -1;
    let maxVal = 1;
    allocations.forEach((v, idx) => {
      if (v > maxVal) {
        maxVal = v;
        maxIdx = idx;
      }
    });
    if (maxIdx === -1) break;
    allocations[maxIdx] -= 1;
    allocatedTotal -= 1;
  }
  if (allocatedTotal > contentCapacity) {
    for (let i = allocations.length - 1; i >= 0 && allocatedTotal > contentCapacity; i -= 1) {
      if (allocations[i] > 0) {
        allocations[i] -= 1;
        allocatedTotal -= 1;
      }
    }
  }
  while (allocatedTotal < contentCapacity && allocations.length > 0) {
    allocations[allocatedTotal % allocations.length] += 1;
    allocatedTotal += 1;
  }

  const slots: Array<{ ss: CurriculumSubStrand; part: number; totalParts: number; kind: 'lesson' | 'revision' | 'buffer' }> = [];
  design.subStrands.forEach((ss, idx) => {
    const count = allocations[idx] ?? 0;
    for (let p = 1; p <= count; p += 1) {
      slots.push({ ss, part: p, totalParts: count, kind: 'lesson' });
    }
  });

  const rows: KicdSchemeRow[] = [];
  const weeklyCounts: Array<{ week: number; count: number; nonTeaching?: string }> = [];
  const warnings: string[] = [];

  let slotCursor = 0;
  let bufferLeft = clampedBuffer;
  const allowDouble = mergePracticalDoubles && isPracticalSubject(learningArea, design.subjectCode);

  for (let w = 1; w <= totalWeeks; w += 1) {
    const nonTeachReason = nonTeachMap.get(w);
    if (nonTeachReason) {
      const label = nonTeachReason.toLowerCase().includes('assess') ? 'Assessment' : nonTeachReason;
      rows.push({
        id: `w${w}-nt`,
        week: w,
        lesson: 1,
        lessonSpan: 1,
        strand: label,
        subStrand: label,
        outcomes: label,
        keyInquiryQuestions: '—',
        learningExperiences: `${label} week — no new syllabus lessons.`,
        learningResources: '—',
        assessmentMethods: nonTeachReason.toLowerCase().includes('assess') ? 'Written / Practical Assessment' : '—',
        reflection: '',
        rowKind: nonTeachReason.toLowerCase().includes('assess') ? 'assessment' : 'revision',
      });
      weeklyCounts.push({ week: w, count: 0, nonTeaching: label });
      continue;
    }

    let lessonNum = 1;
    let weekLessons = 0;
    while (lessonNum <= lessonsPerWeek) {
      const slot = slots[slotCursor];
      if (!slot) {
        if (bufferLeft > 0) {
          bufferLeft -= 1;
          rows.push({
            id: `w${w}-l${lessonNum}-buf`,
            week: w,
            lesson: lessonNum,
            lessonSpan: 1,
            strand: 'Revision',
            subStrand: 'Revision & Consolidation',
            outcomes: 'By the end of the lesson, the learner should be able to:\na) Revise covered sub-strands and address learning gaps.',
            keyInquiryQuestions: 'Which concepts require further practice?',
            learningExperiences: 'Guided revision exercises, peer discussion, and remediation.',
            learningResources: 'Notes, revision worksheets, textbooks.',
            assessmentMethods: 'Oral questions, written revision quiz.',
            reflection: '',
            rowKind: 'buffer',
          });
          weekLessons += 1;
        }
        lessonNum += 1;
        continue;
      }

      const nextSlot = slots[slotCursor + 1];
      const canMergeDouble =
        allowDouble &&
        lessonNum + 1 <= lessonsPerWeek &&
        nextSlot &&
        nextSlot.ss.id === slot.ss.id;

      if (canMergeDouble) {
        slotCursor += 2;
        rows.push({
          id: `w${w}-l${lessonNum}-${lessonNum + 1}`,
          week: w,
          lesson: lessonNum,
          lessonSpan: 2,
          strand: slot.ss.strand,
          subStrand:
            slot.totalParts > 2
              ? `${slot.ss.subStrand} (Lessons ${slot.part}-${slot.part + 1}/${slot.totalParts})`
              : slot.ss.subStrand,
          outcomes: formatKicdOutcomeText(slot.ss.outcomes),
          keyInquiryQuestions: slot.ss.keyInquiryQuestions.join('\n') || '—',
          learningExperiences: slot.ss.learningExperiences.join('\n') || 'Practical activity and guided exploration.',
          learningResources: slot.ss.learningResources.join(', ') || 'Approved KICD textbook & practical materials',
          assessmentMethods: slot.ss.assessmentMethods.join(', ') || 'Observation, practical checklist',
          reflection: '',
          rowKind: 'double',
        });
        lessonNum += 2;
        weekLessons += 2;
      } else {
        slotCursor += 1;
        rows.push({
          id: `w${w}-l${lessonNum}`,
          week: w,
          lesson: lessonNum,
          lessonSpan: 1,
          strand: slot.ss.strand,
          subStrand:
            slot.totalParts > 1
              ? `${slot.ss.subStrand} (${slot.part}/${slot.totalParts})`
              : slot.ss.subStrand,
          outcomes: formatKicdOutcomeText(slot.ss.outcomes),
          keyInquiryQuestions: slot.ss.keyInquiryQuestions.join('\n') || '—',
          learningExperiences: slot.ss.learningExperiences.join('\n') || 'Guided learning activity.',
          learningResources: slot.ss.learningResources.join(', ') || 'Approved KICD textbook',
          assessmentMethods: slot.ss.assessmentMethods.join(', ') || 'Oral questions, observation',
          reflection: '',
          rowKind: 'lesson',
        });
        lessonNum += 1;
        weekLessons += 1;
      }
    }

    weeklyCounts.push({ week: w, count: weekLessons });
    if (weekLessons !== lessonsPerWeek) {
      warnings.push(`Week ${w} has ${weekLessons} lessons instead of ${lessonsPerWeek}.`);
    }
  }

  const uncoveredSubStrands = design.subStrands
    .filter((_, idx) => (allocations[idx] ?? 0) === 0)
    .map((ss) => `${ss.strand} — ${ss.subStrand}`);

  const coveredSubStrands = design.subStrands.length - uncoveredSubStrands.length;
  if (uncoveredSubStrands.length > 0) {
    warnings.push(
      `${uncoveredSubStrands.length} sub-strand${uncoveredSubStrands.length === 1 ? '' : 's'} could not fit in the available teaching lessons.`
    );
  }
  if (design.status === 'pending_review') {
    warnings.push('Curriculum design draft is pending head teacher review (Teacher to review).');
  }

  return {
    rows,
    totalTeachingWeeks: teachingWeekNums.length,
    availableLessons,
    coveredSubStrands,
    totalSubStrands: design.subStrands.length,
    uncoveredSubStrands,
    weeklyCounts,
    warnings,
  };
}

export function validateLessonPlanMinutes(
  steps: Array<{ minutes: number }>,
  expectedLessonMinutes: number
): { total: number; expected: number; valid: boolean; message: string } {
  const total = steps.reduce((sum, s) => {
    const m = Number(s.minutes);
    return sum + (Number.isFinite(m) && m > 0 ? Math.round(m) : 0);
  }, 0);
  const valid = total === expectedLessonMinutes;
  const diff = total - expectedLessonMinutes;
  const message = valid
    ? `Total ${total} of ${expectedLessonMinutes} min (exact match)`
    : diff > 0
    ? `Total ${total} of ${expectedLessonMinutes} min (${diff} min over). Adjust step minutes before saving.`
    : `Total ${total} of ${expectedLessonMinutes} min (${Math.abs(diff)} min short). Adjust step minutes before saving.`;
  return { total, expected: expectedLessonMinutes, valid, message };
}

export function buildDefaultLessonPlanSteps(totalMinutes: number): LessonPlanStep[] {
  const intro = 5;
  const conclusion = 5;
  const middle = Math.max(10, totalMinutes - intro - conclusion);
  const step1 = Math.floor(middle / 2);
  const step2 = middle - step1;
  return [
    {
      id: 'intro',
      title: 'Introduction',
      minutes: intro,
      teacherActivity: 'Recap previous lesson and introduce key inquiry question.',
      learnerActivity: 'Respond to oral questions and link prior knowledge.',
    },
    {
      id: 'dev-1',
      title: 'Step 1: Exploration & Explanation',
      minutes: step1,
      teacherActivity: 'Guide learners through the concept using examples and resources.',
      learnerActivity: 'Observe, ask questions, and discuss in pairs/groups.',
    },
    {
      id: 'dev-2',
      title: 'Step 2: Guided Practice & Application',
      minutes: step2,
      teacherActivity: 'Supervise group activity and offer targeted support.',
      learnerActivity: 'Complete the task and share findings with the class.',
    },
    {
      id: 'conclusion',
      title: 'Conclusion',
      minutes: conclusion,
      teacherActivity: 'Summarize key points and give quick check-for-understanding questions.',
      learnerActivity: 'Note key takeaways and answer recap questions.',
    },
  ];
}

export const SCHEME_KICD_COLUMNS = [
  'Week',
  'Lesson',
  'Strand',
  'Sub-strand',
  'Specific Learning Outcomes',
  'Key Inquiry Question(s)',
  'Learning Experiences',
  'Learning Resources',
  'Assessment Methods',
  'Reflection / Remarks',
] as const;

export function countSchemeRowLessons(rows: Array<Pick<KicdSchemeRow, 'lessonSpan' | 'rowKind'>>): number {
  return rows.reduce((sum, r) => {
    if (r.rowKind === 'assessment' || r.rowKind === 'revision') return sum;
    return sum + (r.lessonSpan === 2 ? 2 : 1);
  }, 0);
}
