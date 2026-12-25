import { CBC_LEVELS, type CbcCategory, type CbcLevel } from './cbc';
import type { MeritRow } from './resultsHelpers';
import { formatGradeLabel } from './teachHelpers';

export const SUB_LEVEL_ORDER: readonly CbcLevel[] = [
  'EE1',
  'EE2',
  'ME1',
  'ME2',
  'AE1',
  'AE2',
  'BE1',
  'BE2',
] as const;

export const SUBJECT_CODE_TO_NAME: Record<string, string> = {
  MATH: 'Mathematics',
  MAT: 'Mathematics',
  ENG: 'English',
  KIS: 'Kiswahili',
  INTS: 'Integrated Science',
  ISC: 'Integrated Science',
  INT: 'Integrated Science',
  SCI: 'Science & Technology',
  SCT: 'Science & Technology',
  PRT: 'Pre-Technical Studies',
  PT: 'Pre-Technical Studies',
  PRE: 'Pre-Technical Studies',
  SST: 'Social Studies',
  CRE: 'Christian Religious Education',
  IRE: 'Islamic Religious Education',
  HRE: 'Hindu Religious Education',
  AGR: 'Agriculture',
  CAS: 'Creative Arts & Sports',
  CAR: 'Creative Arts & Sports',
  CRA: 'Creative Activities',
  ART: 'Creative Arts & Sports',
  ENV: 'Environmental Activities',
  IND: 'Indigenous Language',
  FRE: 'French',
  GER: 'German',
  ARA: 'Arabic',
  BS: 'Business Studies',
  BUS: 'Business Studies',
  HE: 'Home Science',
  HS: 'Home Science',
  CS: 'Computer Science',
  COMP: 'Computer Studies',
  PE: 'Physical Education',
  MUS: 'Music',
  PHE: 'Physical & Health Education',
  LSE: 'Life Skills Education',
  LIT: 'Literacy',
  NUM: 'Numeracy',
  HYG: 'Hygiene & Nutrition',
};

const NAME_TO_SHORT_CODE: Record<string, string> = {
  mathematics: 'MATH',
  maths: 'MATH',
  math: 'MATH',
  english: 'ENG',
  kiswahili: 'KIS',
  'integrated science': 'INTS',
  'science and technology': 'SCT',
  'science & technology': 'SCT',
  'pre-technical studies': 'PRT',
  'pre technical studies': 'PRT',
  'pre-technical': 'PRT',
  'social studies': 'SST',
  'christian religious education': 'CRE',
  'islamic religious education': 'IRE',
  'hindu religious education': 'HRE',
  agriculture: 'AGR',
  'agriculture and nutrition': 'AGR',
  'agriculture & nutrition': 'AGR',
  'creative arts & sports': 'CAS',
  'creative arts and sports': 'CAS',
  'creative arts': 'CAS',
  'creative activities': 'CRA',
  'environmental activities': 'ENV',
  'indigenous language': 'IND',
  'business studies': 'BUS',
  'home science': 'HS',
  'computer science': 'CS',
  'computer studies': 'COMP',
  'physical education': 'PE',
  music: 'MUS',
};

const CODE_DISPLAY_NORMALIZE: Record<string, string> = {
  MAT: 'MATH',
  ISC: 'INTS',
  INT: 'INTS',
  CAR: 'CAS',
  PT: 'PRT',
  PRE: 'PRT',
};

const CATEGORY_DESCRIPTIONS: Record<CbcCategory, string> = {
  EE: 'Exceeding Expectations',
  ME: 'Meeting Expectations',
  AE: 'Approaching Expectations',
  BE: 'Below Expectations',
};

export interface MeritSubjectMeta {
  key: string;
  code: string;
  name: string;
}

export interface MeritTemplateRow {
  source: MeritRow;
  position: number | null;
  idLabel: string;
  fullName: string;
  bandCounts: Record<CbcCategory, number>;
  subjectCells: Record<
    string,
    {
      mark: number | null;
      level: CbcLevel | null;
      points: number | null;
      category: CbcCategory | null;
      display: string;
      status: 'scored' | 'absent' | 'incomplete' | 'blank';
    }
  >;
  totalPoints: number;
  meanPoints: number | null;
  overallLevel: CbcLevel | null;
  overallLabel: string;
  hasMissingOrAbsent: boolean;
  statusTag: 'ranked' | 'X' | 'Y' | 'blank';
}

export interface MeritSubjectSummaryRow {
  subjectKey: string;
  subjectCode: string;
  subjectName: string;
  learners: number;
  counts: Record<CbcLevel, number>;
  meanPoints: number | null;
  meanPointsLabel: string;
  level: CbcLevel | null;
  levelLabel: string;
}

export interface MeritChampionRow {
  subjectKey: string;
  subjectCode: string;
  subjectName: string;
  first: string;
  second: string;
  third: string;
}

export interface MeritTemplateData {
  examTitle: string;
  gradeLabel: string;
  classTeacherName: string;
  runningHeader: string;
  subjects: MeritSubjectMeta[];
  rows: MeritTemplateRow[];
  summaryRows: MeritSubjectSummaryRow[];
  allSubjectsSummary: MeritSubjectSummaryRow;
  champions: MeritChampionRow[];
  footnoteText: string;
  levelsOnly: boolean;
}

export function toShortSubjectCode(rawKey: string): string {
  const trimmed = String(rawKey ?? '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (NAME_TO_SHORT_CODE[lower]) return NAME_TO_SHORT_CODE[lower];
  const upper = trimmed.toUpperCase();
  if (CODE_DISPLAY_NORMALIZE[upper]) return CODE_DISPLAY_NORMALIZE[upper];
  if (upper.length <= 5 && /^[A-Z0-9]+$/.test(upper)) return upper;
  const words = upper.split(/[^A-Z0-9]+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, 4)
      .map((w) => w[0])
      .join('');
  }
  return upper.slice(0, 4);
}

export function toFullSubjectName(rawKey: string): string {
  const trimmed = String(rawKey ?? '').trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();
  if (SUBJECT_CODE_TO_NAME[upper]) return SUBJECT_CODE_TO_NAME[upper];
  const short = toShortSubjectCode(trimmed);
  if (SUBJECT_CODE_TO_NAME[short]) return SUBJECT_CODE_TO_NAME[short];
  if (trimmed.length > 4 && /[a-z]/.test(trimmed)) return trimmed;
  return trimmed
    .toLowerCase()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Converts mean 8-point CBC points (1..8) into a sub-level band (BE2..EE1)
 * using nearest-integer rounding (e.g. 4.9 -> 5 -> ME2, 7.5 -> 8 -> EE1).
 */
export function pointsToSubLevel(points: number | null | undefined): CbcLevel | null {
  if (points === null || points === undefined || !Number.isFinite(points)) return null;
  const rounded = Math.max(1, Math.min(8, Math.round(points)));
  const found = CBC_LEVELS.find((band) => band.points === rounded);
  return found ? found.level : null;
}

export function subLevelDescription(level: CbcLevel | null | undefined): string {
  if (!level) return '-';
  const cat = level.slice(0, 2) as CbcCategory;
  const desc = CATEGORY_DESCRIPTIONS[cat];
  return desc ? `${level} - ${desc}` : level;
}

function createEmptySubLevelCounts(): Record<CbcLevel, number> {
  return {
    EE1: 0,
    EE2: 0,
    ME1: 0,
    ME2: 0,
    AE1: 0,
    AE2: 0,
    BE1: 0,
    BE2: 0,
  };
}

function formatChampionSlot(
  entries: ReadonlyArray<{ name: string; mark: number }>
): string {
  if (entries.length === 0) return '-';
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  return sorted.map((e) => `${e.name} (${e.mark})`).join('; ');
}

function buildChampionsForSubject(
  meta: MeritSubjectMeta,
  rows: ReadonlyArray<MeritTemplateRow>
): MeritChampionRow {
  const scored: Array<{ name: string; mark: number }> = [];
  for (const row of rows) {
    const cell = row.subjectCells[meta.key];
    if (cell && cell.status === 'scored' && cell.mark !== null) {
      scored.push({ name: row.fullName, mark: cell.mark });
    }
  }

  scored.sort((a, b) => {
    if (b.mark !== a.mark) return b.mark - a.mark;
    return a.name.localeCompare(b.name);
  });

  const slot1: Array<{ name: string; mark: number }> = [];
  const slot2: Array<{ name: string; mark: number }> = [];
  const slot3: Array<{ name: string; mark: number }> = [];

  let prevMark: number | null = null;
  let currentPos = 0;

  for (let i = 0; i < scored.length; i += 1) {
    const entry = scored[i];
    if (prevMark === null || entry.mark !== prevMark) {
      currentPos = i + 1;
      prevMark = entry.mark;
    }
    if (currentPos > 3) break;
    if (currentPos === 1) slot1.push(entry);
    else if (currentPos === 2) slot2.push(entry);
    else if (currentPos === 3) slot3.push(entry);
  }

  return {
    subjectKey: meta.key,
    subjectCode: meta.code,
    subjectName: meta.name,
    first: formatChampionSlot(slot1),
    second: formatChampionSlot(slot2),
    third: formatChampionSlot(slot3),
  };
}

function isExplicitToken(raw: unknown, token: 'X' | 'Y' | 'A'): boolean {
  if (typeof raw !== 'string') return false;
  return raw.trim().toUpperCase() === token;
}

export function computeMeritTemplateData({
  rows,
  subjects,
  examTitle = 'Examination',
  gradeLabel = '',
  classTeacherName = '',
  levelsOnly = true,
  displayMode = 'names',
}: {
  rows: ReadonlyArray<MeritRow>;
  subjects: ReadonlyArray<string>;
  examTitle?: string;
  gradeLabel?: string;
  classTeacherName?: string;
  levelsOnly?: boolean;
  displayMode?: 'names' | 'adm';
}): MeritTemplateData {
  const formattedGrade = gradeLabel ? formatGradeLabel(gradeLabel) : '';
  const cleanTitle = (examTitle || 'Examination').trim();
  const cleanTeacher = (classTeacherName || '').trim();
  const runningHeader = formattedGrade
    ? `${cleanTitle} - ${formattedGrade} Merit List`
    : `${cleanTitle} - Merit List`;

  const usedCodes = new Set<string>();
  const subjectMetas: MeritSubjectMeta[] = subjects.map((key) => {
    let code = toShortSubjectCode(key) || key.toUpperCase();
    if (usedCodes.has(code)) {
      const upper = key.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      code = upper.slice(0, 5) || code;
    }
    usedCodes.add(code);
    return {
      key,
      code,
      name: toFullSubjectName(key),
    };
  });

  const rankedCandidates: Omit<MeritTemplateRow, 'position'>[] = [];
  const unrankedCandidates: Omit<MeritTemplateRow, 'position'>[] = [];

  for (const row of rows) {
    const bandCounts: Record<CbcCategory, number> = { EE: 0, ME: 0, AE: 0, BE: 0 };
    const subjectCells: MeritTemplateRow['subjectCells'] = {};
    let totalPoints = 0;
    let scoredCount = 0;
    let explicitAbsentCount = 0;
    let explicitIncompleteCount = 0;
    let blankCount = 0;

    for (const meta of subjectMetas) {
      const cell = row.scores[meta.key];
      const raw = cell?.raw;
      const isX = Boolean(cell?.absent) || isExplicitToken(raw, 'X') || isExplicitToken(raw, 'A');
      const isY = isExplicitToken(raw, 'Y');

      if (cell && cell.level && cell.points !== null && cell.category) {
        bandCounts[cell.category] += 1;
        totalPoints += cell.points;
        scoredCount += 1;
        const display =
          levelsOnly || cell.mark === null ? cell.level : `${cell.mark} ${cell.level}`;
        subjectCells[meta.key] = {
          mark: cell.mark,
          level: cell.level,
          points: cell.points,
          category: cell.category,
          display,
          status: 'scored',
        };
      } else if (isX) {
        explicitAbsentCount += 1;
        subjectCells[meta.key] = {
          mark: null,
          level: null,
          points: null,
          category: null,
          display: 'X',
          status: 'absent',
        };
      } else if (isY) {
        explicitIncompleteCount += 1;
        subjectCells[meta.key] = {
          mark: null,
          level: null,
          points: null,
          category: null,
          display: 'Y',
          status: 'incomplete',
        };
      } else {
        blankCount += 1;
        subjectCells[meta.key] = {
          mark: null,
          level: null,
          points: null,
          category: null,
          display: '-',
          status: 'blank',
        };
      }
    }

    const totalSubjects = subjectMetas.length;
    const hasMissingWithSomeScored = scoredCount > 0 && scoredCount < totalSubjects;
    const hasExplicitAbsent = explicitAbsentCount > 0;
    const hasExplicitIncomplete = explicitIncompleteCount > 0;
    const allBlank = totalSubjects > 0 && blankCount === totalSubjects;
    const hasMissingOrAbsent =
      hasExplicitAbsent || hasExplicitIncomplete || hasMissingWithSomeScored || allBlank;

    const statusTag: MeritTemplateRow['statusTag'] = hasExplicitAbsent
      ? 'X'
      : hasExplicitIncomplete || hasMissingWithSomeScored
      ? 'Y'
      : allBlank
      ? 'blank'
      : 'ranked';

    const meanPoints = scoredCount > 0 ? totalPoints / scoredCount : null;
    const overallLevel = meanPoints !== null ? pointsToSubLevel(meanPoints) : null;
    const overallLabel =
      scoredCount > 0 && overallLevel ? `${totalPoints} (${overallLevel})` : '-';

    const idLabel = row.learner.adm && row.learner.adm !== '—' ? row.learner.adm : '-';
    const fullName =
      displayMode === 'adm' ? `Adm ${idLabel}` : (row.learner.name || 'Unnamed').trim();

    const item: Omit<MeritTemplateRow, 'position'> = {
      source: row,
      idLabel,
      fullName,
      bandCounts,
      subjectCells,
      totalPoints,
      meanPoints,
      overallLevel,
      overallLabel,
      hasMissingOrAbsent,
      statusTag,
    };

    if (hasMissingOrAbsent || scoredCount === 0) {
      unrankedCandidates.push(item);
    } else {
      rankedCandidates.push(item);
    }
  }

  // Template ranking rule: total points desc, then number of EEs desc.
  // Equal (totalPoints, bandCounts.EE) share a position (competition ranking: 6, 6, 8).
  rankedCandidates.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.bandCounts.EE !== a.bandCounts.EE) return b.bandCounts.EE - a.bandCounts.EE;
    return a.fullName.localeCompare(b.fullName);
  });

  const rankedRows: MeritTemplateRow[] = [];
  let currentPos = 0;
  let prevPts: number | null = null;
  let prevEEs: number | null = null;

  for (let i = 0; i < rankedCandidates.length; i += 1) {
    const item = rankedCandidates[i];
    if (prevPts === null || item.totalPoints !== prevPts || item.bandCounts.EE !== prevEEs) {
      currentPos = i + 1;
      prevPts = item.totalPoints;
      prevEEs = item.bandCounts.EE;
    }
    rankedRows.push({ ...item, position: currentPos });
  }

  // Unranked learners (X, Y, or no marks) listed last without a position.
  unrankedCandidates.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.bandCounts.EE !== a.bandCounts.EE) return b.bandCounts.EE - a.bandCounts.EE;
    return a.fullName.localeCompare(b.fullName);
  });

  const unrankedRows: MeritTemplateRow[] = unrankedCandidates.map((item) => ({
    ...item,
    position: null,
  }));

  const templateRows = [...rankedRows, ...unrankedRows];

  // Page 2: Summary table
  const allCounts = createEmptySubLevelCounts();
  let allLearnersCount = 0;
  let allPointsSum = 0;

  const summaryRows: MeritSubjectSummaryRow[] = subjectMetas.map((meta) => {
    const counts = createEmptySubLevelCounts();
    let learners = 0;
    let pointsSum = 0;

    for (const row of templateRows) {
      const cell = row.subjectCells[meta.key];
      if (cell && cell.status === 'scored' && cell.level && cell.points !== null) {
        counts[cell.level] += 1;
        allCounts[cell.level] += 1;
        learners += 1;
        pointsSum += cell.points;
        allLearnersCount += 1;
        allPointsSum += cell.points;
      }
    }

    const meanPoints = learners > 0 ? pointsSum / learners : null;
    const level = pointsToSubLevel(meanPoints);
    return {
      subjectKey: meta.key,
      subjectCode: meta.code,
      subjectName: meta.name,
      learners,
      counts,
      meanPoints,
      meanPointsLabel: meanPoints !== null ? meanPoints.toFixed(1) : '-',
      level,
      levelLabel: subLevelDescription(level),
    };
  });

  const allMeanPoints = allLearnersCount > 0 ? allPointsSum / allLearnersCount : null;
  const allLevel = pointsToSubLevel(allMeanPoints);
  const allSubjectsSummary: MeritSubjectSummaryRow = {
    subjectKey: '__ALL__',
    subjectCode: 'ALL',
    subjectName: 'All subjects',
    learners: allLearnersCount,
    counts: allCounts,
    meanPoints: allMeanPoints,
    meanPointsLabel: allMeanPoints !== null ? allMeanPoints.toFixed(1) : '-',
    level: allLevel,
    levelLabel: subLevelDescription(allLevel),
  };

  // Page 2: Subject champions (top 3)
  const champions = subjectMetas.map((meta) => buildChampionsForSubject(meta, templateRows));

  const subjectLegend = subjectMetas.map((m) => `${m.code} = ${m.name}`).join(', ');
  const subjectCount = subjectMetas.length;
  const footnoteParts = [
    'Levels: EE = Exceeding, ME = Meeting, AE = Approaching, BE = Below expectations.',
    `Points: total across ${subjectCount} ${subjectCount === 1 ? 'subject' : 'subjects'}, with the level of the mean in brackets.`,
    subjectLegend ? `Subjects: ${subjectLegend}.` : '',
    'Y = incomplete marks, X = absent, - = no mark entered.',
    'Learners with Y or X are listed last, without a position.',
    'Ties on points are separated by number of EEs; equal learners share a position.',
  ].filter(Boolean);

  return {
    examTitle: cleanTitle,
    gradeLabel: formattedGrade,
    classTeacherName: cleanTeacher,
    runningHeader,
    subjects: subjectMetas,
    rows: templateRows,
    summaryRows,
    allSubjectsSummary,
    champions,
    footnoteText: footnoteParts.join(' '),
    levelsOnly,
  };
}
