export type TuesdayCategory = 'academic' | 'behavioural' | 'personal_development';

export interface TuesdayCategoryMeta {
  id: TuesdayCategory;
  label: string;
  shortLabel: string;
  description: string;
  restorativeGuidance: string;
  tone: 'me' | 'ae' | 'ee';
}

export const TUESDAY_CATEGORIES: ReadonlyArray<TuesdayCategoryMeta> = [
  {
    id: 'academic',
    label: 'Academic Accountability',
    shortLabel: 'Academic',
    description:
      'Support for missed classwork, declining marks, study habits, or incomplete assignments.',
    restorativeGuidance:
      'Academic difficulty is NOT misconduct. Focus on understanding barriers, targeted tutoring, and achievable learning milestones.',
    tone: 'me',
  },
  {
    id: 'behavioural',
    label: 'Behavioural Accountability',
    shortLabel: 'Behavioural',
    description:
      'Restorative conversations on classroom conduct, respect, punctuality, and peer relationships.',
    restorativeGuidance:
      'Listen to the learner explanation first, identify impact, and agree on restorative steps with clear follow-up dates.',
    tone: 'ae',
  },
  {
    id: 'personal_development',
    label: 'Personal Development',
    shortLabel: 'Personal Dev',
    description:
      'Goal setting, confidence building, leadership, organisation, and positive habits.',
    restorativeGuidance:
      'Reinforce learner strengths and agree on one practical personal growth target to review together.',
    tone: 'ee',
  },
];

export const TUESDAY_CATEGORY_MAP: Record<TuesdayCategory, TuesdayCategoryMeta> = {
  academic: TUESDAY_CATEGORIES[0],
  behavioural: TUESDAY_CATEGORIES[1],
  personal_development: TUESDAY_CATEGORIES[2],
};

/**
 * Policy guard ensuring academic struggles are never automatically flagged
 * or escalated as behavioural misconduct.
 */
export function guardAcademicNotMisconduct(
  category: TuesdayCategory,
  reason: string
): { allowed: boolean; adjustedCategory: TuesdayCategory; warning?: string } {
  const lower = reason.toLowerCase();
  const looksAcademic =
    /\b(low mark|failing|failed|declining score|weak in|incomplete homework|missed test|math|english|kiswahili|science|kjsea|below expectations|\bbe\b|study habit)\b/.test(
      lower
    );
  const looksExplicitConduct =
    /\b(fighting|bullied|bullying|disrespect|truancy|stealing|insult|disruptive|vandal)\b/.test(
      lower
    );

  if (category === 'behavioural' && looksAcademic && !looksExplicitConduct) {
    return {
      allowed: true,
      adjustedCategory: 'academic',
      warning:
        'Reclassified to Academic Accountability: academic difficulty must not be treated as behavioural misconduct.',
    };
  }

  return { allowed: true, adjustedCategory: category };
}

export type CocurricularActivityType =
  | 'sports'
  | 'club'
  | 'debate'
  | 'spelling_bee'
  | 'mjadala'
  | 'music'
  | 'drama'
  | 'science_fair'
  | 'talent';

export interface CocurricularActivityMeta {
  id: CocurricularActivityType;
  label: string;
}

export const COCURRICULAR_ACTIVITIES: ReadonlyArray<CocurricularActivityMeta> = [
  { id: 'sports', label: 'Games & Sports' },
  { id: 'club', label: 'Clubs & Societies' },
  { id: 'debate', label: 'English Debate' },
  { id: 'spelling_bee', label: 'English Spelling Bee' },
  { id: 'mjadala', label: 'Kiswahili Mjadala' },
  { id: 'music', label: 'Music' },
  { id: 'drama', label: 'Drama' },
  { id: 'science_fair', label: 'Science Fair' },
  { id: 'talent', label: 'Talent Development' },
];

export interface FridayRotationConfig {
  week1Activity: string;
  week2Activity: string;
  week3Activity: string;
  anchorFridayDate: string | null;
  notes: string;
}

export const DEFAULT_FRIDAY_ROTATION: FridayRotationConfig = {
  week1Activity: 'English Spelling Bee',
  week2Activity: 'English Debate',
  week3Activity: 'Kiswahili Mjadala',
  anchorFridayDate: null,
  notes: 'School-configurable 3-week Friday rotation. Update anytime to match school schedule.',
};

/**
 * Resolves which week (1, 2, or 3) of the Friday co-curricular rotation applies to a date.
 */
export function resolveFridayRotationWeek(
  targetIso: string,
  config: FridayRotationConfig = DEFAULT_FRIDAY_ROTATION
): { week: 1 | 2 | 3; activity: string } {
  const parse = (iso: string) => {
    const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };

  const targetMs = parse(targetIso);
  const anchorMs = config.anchorFridayDate ? parse(config.anchorFridayDate) : parse('2026-01-09');
  let weekNum: 1 | 2 | 3 = 1;

  if (targetMs !== null && anchorMs !== null) {
    const weeksDiff = Math.floor((targetMs - anchorMs) / (7 * 86_400_000));
    const idx = ((weeksDiff % 3) + 3) % 3;
    weekNum = (idx + 1) as 1 | 2 | 3;
  }

  const activity =
    weekNum === 1
      ? config.week1Activity
      : weekNum === 2
      ? config.week2Activity
      : config.week3Activity;

  return { week: weekNum, activity };
}

export type PlannerEventCategory =
  | 'term_date'
  | 'half_term'
  | 'holiday'
  | 'public_holiday'
  | 'assessment'
  | 'kjsea_milestone'
  | 'sports_cocurricular'
  | 'school_event'
  | 'career_guidance'
  | 'gnc'
  | 'class_activity';

export const PLANNER_CATEGORY_LABELS: Record<PlannerEventCategory, string> = {
  term_date: 'Term date',
  half_term: 'Half-term break',
  holiday: 'School holiday',
  public_holiday: 'Public holiday',
  assessment: 'Assessment',
  kjsea_milestone: 'KJSEA milestone',
  sports_cocurricular: 'Sports / co-curricular',
  school_event: 'School event',
  career_guidance: 'Career guidance',
  gnc: 'GNC session',
  class_activity: 'Class activity',
};

export const GNC_WEEKLY_TOPICS: ReadonlyArray<string> = [
  'Transition, Respect & Positive Classroom Culture',
  'Self-Awareness, Strengths & Personal Values',
  'Effective Study Habits & Time Management',
  'Academic Goal Setting & Resilience',
  'Peer Pressure, Digital Safety & Healthy Boundaries',
  'Career Pathway Exploration & Subject Choices',
  'Emotional Wellbeing & Knowing When to Seek Help',
  'Leadership, Teamwork & Community Service',
  'Conflict Resolution & Restorative Communication',
  'Exam Readiness, Calm Focus & Reflection',
];

export const PRIVATE_LIBRARY_PATHS = new Set([
  'library',
  'schemes',
  'lesson_plans',
  'records_of_work',
  'assessments',
]);

/**
 * Ensures private school/teacher library documents or learner records are never
 * mistakenly tagged or mixed into Public Library marketplace endpoints.
 */
export function assertPrivateTeacherLibraryRecord(doc: {
  path?: string;
  body?: Record<string, unknown>;
}): { isPrivateSafe: boolean; reason?: string } {
  const path = String(doc.path ?? '').trim().toLowerCase();
  const body = doc.body ?? {};

  if (path.startsWith('learners/') || path.startsWith('gnc_confidential')) {
    return {
      isPrivateSafe: false,
      reason: 'Confidential learner or counselling records cannot enter library feeds.',
    };
  }
  if (body.publishDestination === 'public_library' && body.containsLearnerData === true) {
    return {
      isPrivateSafe: false,
      reason: 'Resources containing learner data must stay strictly inside the private Teacher Library.',
    };
  }
  return { isPrivateSafe: true };
}

/**
 * Safe CSV cell escaping with formula-injection protection for Excel / Sheets.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safeFormula = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safeFormula)) {
    return `"${safeFormula.replace(/"/g, '""')}"`;
  }
  return safeFormula;
}

export function buildCsvContent(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<unknown>>
): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  return lines.join('\r\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
