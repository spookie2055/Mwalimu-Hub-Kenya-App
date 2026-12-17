export type CbcCategory = 'EE' | 'ME' | 'AE' | 'BE';

export type CbcLevel = 'EE1' | 'EE2' | 'ME1' | 'ME2' | 'AE1' | 'AE2' | 'BE1' | 'BE2';

export type CbcColor = 'green' | 'blue' | 'amber' | 'red';

export interface CbcLevelInfo {
  level: CbcLevel;
  points: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  category: CbcCategory;
  color: CbcColor;
  min: number;
  max: number;
}

export interface CbcMarkResult extends CbcLevelInfo {
  mark: number;
}

export const CBC_POINTS_PER_SUBJECT = 8;

export const CBC_LEVELS: readonly CbcLevelInfo[] = [
  { level: 'EE1', points: 8, category: 'EE', color: 'green', min: 90, max: 100 },
  { level: 'EE2', points: 7, category: 'EE', color: 'green', min: 75, max: 89 },
  { level: 'ME1', points: 6, category: 'ME', color: 'blue', min: 58, max: 74 },
  { level: 'ME2', points: 5, category: 'ME', color: 'blue', min: 41, max: 57 },
  { level: 'AE1', points: 4, category: 'AE', color: 'amber', min: 31, max: 40 },
  { level: 'AE2', points: 3, category: 'AE', color: 'amber', min: 21, max: 30 },
  { level: 'BE1', points: 2, category: 'BE', color: 'red', min: 11, max: 20 },
  { level: 'BE2', points: 1, category: 'BE', color: 'red', min: 0, max: 10 },
] as const;

export const CBC_CATEGORY_COLORS: Record<CbcCategory, CbcColor> = {
  EE: 'green',
  ME: 'blue',
  AE: 'amber',
  BE: 'red',
};

export const CBC_CATEGORY_CLASSES: Record<
  CbcCategory,
  { color: CbcColor; text: string; bg: string; border: string; pill: string }
> = {
  EE: {
    color: 'green',
    text: 'text-[var(--mh-ee)]',
    bg: 'bg-[var(--mh-ee-bg)]',
    border: 'border-[color:rgba(11,110,71,0.18)]',
    pill: 'pill ee',
  },
  ME: {
    color: 'blue',
    text: 'text-[var(--mh-me)]',
    bg: 'bg-[var(--mh-me-bg)]',
    border: 'border-[color:rgba(28,85,181,0.18)]',
    pill: 'pill me',
  },
  AE: {
    color: 'amber',
    text: 'text-[var(--mh-ae)]',
    bg: 'bg-[var(--mh-ae-bg)]',
    border: 'border-[color:rgba(133,83,0,0.2)]',
    pill: 'pill ae',
  },
  BE: {
    color: 'red',
    text: 'text-[var(--mh-be)]',
    bg: 'bg-[var(--mh-be-bg)]',
    border: 'border-[color:rgba(168,42,34,0.2)]',
    pill: 'pill be',
  },
};

export const LOWER_PRIMARY_SUBJECTS = [
  'IND',
  'KIS',
  'MAT',
  'ENG',
  'CRE',
  'ENV',
  'CRA',
] as const;

export const UPPER_PRIMARY_SUBJECTS = [
  'ENG',
  'MAT',
  'KIS',
  'CRE',
  'AGR',
  'SST',
  'CAR',
  'SCT',
] as const;

/**
 * Checks whether a raw mark value represents an absent ("A") or blank entry.
 */
export function isAbsentOrBlank(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed === '' || trimmed.toUpperCase() === 'A';
  }
  if (typeof raw === 'number') {
    return !Number.isFinite(raw);
  }
  return true;
}

/**
 * Parses a raw mark into a finite number in [0, 100], or null for absent ("A"), blank, or invalid values.
 */
export function parseMark(raw: unknown): number | null {
  if (isAbsentOrBlank(raw)) return null;

  const num =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string'
      ? Number(raw.trim())
      : Number.NaN;

  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return null;
  }

  return num;
}

/**
 * Converts a mark (0 to 100) to its CBC level, points, category, and color.
 * Returns null for absent ("A"), blank, or out-of-range marks.
 */
export function markToCbc(raw: unknown): CbcMarkResult | null {
  const mark = parseMark(raw);
  if (mark === null) return null;

  for (const band of CBC_LEVELS) {
    if (mark >= band.min) {
      return { ...band, mark };
    }
  }

  return null;
}

export function markToLevel(raw: unknown): CbcLevel | null {
  return markToCbc(raw)?.level ?? null;
}

export function markToPoints(raw: unknown): number | null {
  return markToCbc(raw)?.points ?? null;
}

export function getCategoryColor(category: CbcCategory): CbcColor {
  return CBC_CATEGORY_COLORS[category];
}

export function levelToCategory(level: CbcLevel): CbcCategory {
  return level.slice(0, 2) as CbcCategory;
}

/**
 * Computes the arithmetic mean over valid numeric marks, excluding absent ("A") and blank values.
 * Returns null if there are no valid numeric marks.
 */
export function computeMean(marks: ReadonlyArray<unknown>): number | null {
  let sum = 0;
  let count = 0;

  for (const raw of marks) {
    const num = parseMark(raw);
    if (num !== null) {
      sum += num;
      count += 1;
    }
  }

  return count === 0 ? null : sum / count;
}

export interface RankedEntry<T> {
  item: T;
  mark: number | null;
  position: number | null;
  isAbsent: boolean;
}

/**
 * Ranks items by mark descending using competition ranking (equal marks share a position).
 * Absent ("A") or blank marks are placed last.
 */
export function rankByMark<T>(
  items: ReadonlyArray<T>,
  getMark: (item: T) => unknown
): RankedEntry<T>[] {
  const scored: Array<{ item: T; mark: number }> = [];
  const absent: T[] = [];

  for (const item of items) {
    const mark = parseMark(getMark(item));
    if (mark === null) {
      absent.push(item);
    } else {
      scored.push({ item, mark });
    }
  }

  scored.sort((a, b) => b.mark - a.mark);

  const ranked: RankedEntry<T>[] = [];
  let currentPosition = 0;
  let previousMark: number | null = null;

  for (let i = 0; i < scored.length; i += 1) {
    const entry = scored[i];
    if (previousMark === null || entry.mark !== previousMark) {
      currentPosition = i + 1;
      previousMark = entry.mark;
    }
    ranked.push({
      item: entry.item,
      mark: entry.mark,
      position: currentPosition,
      isAbsent: false,
    });
  }

  const lastPosition = scored.length > 0 ? scored.length + 1 : null;
  for (const item of absent) {
    ranked.push({
      item,
      mark: null,
      position: lastPosition,
      isAbsent: true,
    });
  }

  return ranked;
}

/**
 * Extracts a numeric grade level (e.g. 1..9) from strings like "Grade 4", "G7", or "3".
 */
export function parseGradeNumber(grade: string | number | null | undefined): number | null {
  if (grade === null || grade === undefined) return null;
  if (typeof grade === 'number') {
    return Number.isInteger(grade) && grade > 0 ? grade : null;
  }

  const text = grade.trim();
  if (!text || /^pp\s*[12]\b/i.test(text)) {
    return null;
  }

  const match = text.match(/(\d+)/);
  if (!match) return null;

  const num = Number(match[1]);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export interface MarksRowLike {
  body?: { v?: Record<string, unknown> | null } | null;
  v?: Record<string, unknown> | null;
}

/**
 * Collects unique subject keys present in existing marks rows (body.v = { SUBJECT_KEY: number }).
 * Never invents keys that are not present in the rows.
 */
export function extractSubjectKeysFromMarks(
  marksRows: ReadonlyArray<MarksRowLike> | null | undefined
): string[] {
  if (!marksRows || marksRows.length === 0) return [];

  const seen = new Set<string>();
  const keys: string[] = [];

  for (const row of marksRows) {
    const values = row?.body?.v ?? row?.v;
    if (!values || typeof values !== 'object') continue;

    for (const key of Object.keys(values)) {
      const trimmed = key.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        keys.push(trimmed);
      }
    }
  }

  return keys;
}

/**
 * Returns subject keys for a CBC grade:
 * - Grades 1-3: IND, KIS, MAT, ENG, CRE, ENV, CRA
 * - Grades 4-6: ENG, MAT, KIS, CRE, AGR, SST, CAR, SCT
 * - Grades 7-9: subject keys found in existing marks rows (body.v); never invents keys
 */
export function getSubjectsForGrade(
  grade: string | number | null | undefined,
  marksRows?: ReadonlyArray<MarksRowLike> | null
): string[] {
  const gradeNum = parseGradeNumber(grade);

  if (gradeNum !== null && gradeNum >= 1 && gradeNum <= 3) {
    return [...LOWER_PRIMARY_SUBJECTS];
  }

  if (gradeNum !== null && gradeNum >= 4 && gradeNum <= 6) {
    return [...UPPER_PRIMARY_SUBJECTS];
  }

  if (gradeNum !== null && gradeNum >= 7 && gradeNum <= 9) {
    return extractSubjectKeysFromMarks(marksRows);
  }

  return extractSubjectKeysFromMarks(marksRows);
}
