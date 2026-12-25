import {
  LOWER_PRIMARY_SUBJECTS,
  UPPER_PRIMARY_SUBJECTS,
  extractSubjectKeysFromMarks,
  parseGradeNumber,
  type MarksRowLike,
} from './cbc';
import { getSubjectDisplayName } from './schemes';
import { formatGradeLabel, getAssignEntries, gradesMatch, normalizeGradeKey } from './teachHelpers';
import type { UserProfile } from '../types/app';

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export type DayKey = (typeof DAYS)[number];

export const DAY_SHORT_UPPER: Record<DayKey, string> = {
  Mon: 'MON',
  Tue: 'TUE',
  Wed: 'WED',
  Thu: 'THU',
  Fri: 'FRI',
};

export const DAY_FULL: Record<DayKey, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
};

export type TimetableLevel = 'upper' | 'jss';
export type TimetableTab = 'master' | 'by_class' | 'by_teacher' | 'mine' | 'student';
export type PeriodKind = 'lesson' | 'break' | 'assembly' | 'lunch' | 'games' | 'club';

export interface TimetablePeriod {
  id: string;
  label: string;
  start: string;
  end: string;
  kind: PeriodKind;
  isBreak?: boolean;
  isClub?: boolean;
  days?: DayKey[];
}

export interface PeriodsByLevel {
  upper: TimetablePeriod[];
  jss: TimetablePeriod[];
}

export interface TimetableSlotData {
  subj: string;
  teacher?: string;
  teacherId?: string;
  room?: string;
}

export type SlotsMap = Record<string, Record<string, Record<string, TimetableSlotData>>>;

export interface ClubConfig {
  label: string;
  days: DayKey[];
  periodId: string;
  periodIds?: string[];
  /** Optional level-specific club period IDs for merged CLUBS span (e.g. JSS Tue 11:40–15:20). */
  jssPeriodIds?: string[];
  upperPeriodIds?: string[];
  notes?: string;
}

export const UPPER_PRIMARY_GRADES = ['Grade 4', 'Grade 5', 'Grade 6'] as const;
export const JSS_GRADES = ['Grade 7', 'Grade 8', 'Grade 9'] as const;

export const JSS_SUBJECTS = [
  'ENG',
  'KIS',
  'MAT',
  'ISC',
  'AGR',
  'SST',
  'CRE',
  'CAS',
  'PRT',
] as const;

export const DEFAULT_CLUB_CONFIG: ClubConfig = {
  label: 'CLUBS',
  days: ['Tue'],
  periodId: 'j_p6',
  jssPeriodIds: ['j_p6', 'j_p7', 'j_b3', 'j_p8', 'j_p9'],
  upperPeriodIds: [],
  notes: 'Co-curricular clubs & societies',
};

/**
 * Exact JSS (Grades 7–9) bell schedule matching the uploaded master timetable template:
 * 6:30 am – 5:00 pm (40-min lessons + Assembly, Breaks, Lunch Break, Games).
 */
export const DEFAULT_JSS_PERIODS: TimetablePeriod[] = [
  { id: 'j_p1', label: '6:30 am – 7:40 am', start: '06:30', end: '07:40', kind: 'lesson' },
  { id: 'j_a1', label: 'Assembly', start: '07:40', end: '08:10', kind: 'assembly', isBreak: true },
  { id: 'j_p2', label: '8:10 am – 8:50 am', start: '08:10', end: '08:50', kind: 'lesson' },
  { id: 'j_p3', label: '8:50 am – 9:30 am', start: '08:50', end: '09:30', kind: 'lesson' },
  { id: 'j_b1', label: 'Morning Break', start: '09:30', end: '09:50', kind: 'break', isBreak: true },
  { id: 'j_p4', label: '9:50 am – 10:30 am', start: '09:50', end: '10:30', kind: 'lesson' },
  { id: 'j_p5', label: '10:30 am – 11:10 am', start: '10:30', end: '11:10', kind: 'lesson' },
  { id: 'j_b2', label: 'Mid-Morning Break', start: '11:10', end: '11:40', kind: 'break', isBreak: true },
  { id: 'j_p6', label: '11:40 am – 12:20 pm', start: '11:40', end: '12:20', kind: 'lesson' },
  { id: 'j_p7', label: '12:20 pm – 1:00 pm', start: '12:20', end: '13:00', kind: 'lesson' },
  { id: 'j_b3', label: 'Lunch Break', start: '13:00', end: '14:00', kind: 'lunch', isBreak: true },
  { id: 'j_p8', label: '2:00 pm – 2:40 pm', start: '14:00', end: '14:40', kind: 'lesson' },
  { id: 'j_p9', label: '2:40 pm – 3:20 pm', start: '14:40', end: '15:20', kind: 'lesson' },
  { id: 'j_g1', label: 'Games', start: '15:20', end: '16:10', kind: 'games', isBreak: true },
  { id: 'j_p10', label: '4:10 pm – 5:00 pm', start: '16:10', end: '17:00', kind: 'lesson' },
];

/**
 * Exact Upper Primary (Grades 4–6) bell schedule matching the uploaded master timetable template:
 * 7:00 am – 3:00 pm (35-min lessons + Assembly, Breaks, Lunch Break, Games).
 */
export const DEFAULT_UPPER_PERIODS: TimetablePeriod[] = [
  { id: 'u_p1', label: '7:00 am – 7:35 am', start: '07:00', end: '07:35', kind: 'lesson' },
  { id: 'u_p2', label: '7:35 am – 8:10 am', start: '07:35', end: '08:10', kind: 'lesson' },
  { id: 'u_a1', label: 'Assembly', start: '08:10', end: '08:40', kind: 'assembly', isBreak: true },
  { id: 'u_p3', label: '8:40 am – 9:15 am', start: '08:40', end: '09:15', kind: 'lesson' },
  { id: 'u_p4', label: '9:15 am – 9:50 am', start: '09:15', end: '09:50', kind: 'lesson' },
  { id: 'u_b1', label: 'Morning Break', start: '09:50', end: '10:10', kind: 'break', isBreak: true },
  { id: 'u_p5', label: '10:10 am – 10:45 am', start: '10:10', end: '10:45', kind: 'lesson' },
  { id: 'u_p6', label: '10:45 am – 11:20 am', start: '10:45', end: '11:20', kind: 'lesson' },
  { id: 'u_b2', label: 'Mid-Morning Break', start: '11:20', end: '11:50', kind: 'break', isBreak: true },
  { id: 'u_p7', label: '11:50 am – 12:25 pm', start: '11:50', end: '12:25', kind: 'lesson' },
  { id: 'u_p8', label: '12:25 pm – 1:00 pm', start: '12:25', end: '13:00', kind: 'lesson' },
  { id: 'u_b3', label: 'Lunch Break', start: '13:00', end: '14:00', kind: 'lunch', isBreak: true },
  { id: 'u_g1', label: 'Games', start: '14:00', end: '15:00', kind: 'games', isBreak: true },
];

export const DEFAULT_PERIODS: TimetablePeriod[] = DEFAULT_UPPER_PERIODS;

/**
 * Formats 24-hour HH:MM strings into crisp 12-hour strings (e.g. "08:00" -> "8:00 am", "13:00" -> "1:00 pm").
 * If already formatted with am/pm or non-clock text, returns normalized string as-is.
 */
export function formatTime12h(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/\b(?:am|pm)\b/i.test(trimmed)) {
    return trimmed.replace(/\s+/g, ' ').replace(/AM|PM/g, (m) => m.toLowerCase());
  }
  const m = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return trimmed;
  let h = Number(m[1]);
  const mins = m[2];
  if (!Number.isFinite(h) || h < 0 || h > 23) return trimmed;
  const suffix = h >= 12 ? 'pm' : 'am';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${mins} ${suffix}`;
}

/**
 * Formats a start/end range like "8:00 am – 8:40 am" (or just "8:00 am" if no end time).
 */
export function formatTimeRange12h(start: string, end: string): string {
  const s = formatTime12h(start);
  const e = formatTime12h(end);
  if (s && e) return `${s} – ${e}`;
  return s || e || '';
}

/**
 * Returns the full human-readable display label for a timetable period header/slot.
 * Lessons ALWAYS display their 12-hour time range (never "Period 1" / "Lesson 1").
 * Breaks show their routine name in uppercase.
 */
export function getPeriodDisplayTitle(period: TimetablePeriod): string {
  const range = formatTimeRange12h(period.start, period.end);
  if (isNonTeachingPeriod(period)) {
    return getWholeColumnRoutineLabel(period);
  }
  return range || period.label || 'Lesson';
}

/**
 * Uppercase routine label drawn inside whole-column school routine blocks (e.g. "LUNCH BREAK").
 */
export function getWholeColumnRoutineLabel(period: TimetablePeriod): string {
  const raw = (period.label || '').trim();
  const lower = raw.toLowerCase();
  if (period.kind === 'lunch') {
    return raw && lower.includes('break') ? raw.toUpperCase() : 'LUNCH BREAK';
  }
  if (period.kind === 'assembly') {
    return raw && lower !== 'assembly band' ? raw.toUpperCase() : 'ASSEMBLY';
  }
  if (period.kind === 'games') {
    return raw && lower !== 'games band' ? raw.toUpperCase() : 'GAMES';
  }
  if (period.kind === 'break') {
    if (!raw || lower === 'break band' || /^(?:period|lesson)\s+\d+$/i.test(raw)) return 'BREAK';
    return raw.toUpperCase();
  }
  return raw ? raw.toUpperCase() : 'BREAK';
}

export interface RoutineColumnSegment {
  startDayIdx: number;
  daySpan: number;
}

/**
 * Computes contiguous day spans for a non-teaching routine column so it renders as a single
 * whole-column block (e.g. LUNCH BREAK across Mon–Fri) while cleanly skipping any day where
 * a horizontal CLUBS span occupies that column.
 */
export function computeRoutineColumnSegments(
  periods: ReadonlyArray<TimetablePeriod>,
  periodIdx: number,
  clubConfig: ClubConfig,
  level?: TimetableLevel
): RoutineColumnSegment[] {
  const segments: RoutineColumnSegment[] = [];
  let runStart: number | null = null;
  for (let dIdx = 0; dIdx < DAYS.length; dIdx += 1) {
    const day = DAYS[dIdx];
    const span = getClubSpanRange(periods, day, clubConfig, level);
    const blockedByClubs = Boolean(span && periodIdx >= span.startIdx && periodIdx <= span.endIdx);
    if (!blockedByClubs) {
      if (runStart === null) runStart = dIdx;
    } else if (runStart !== null) {
      segments.push({ startDayIdx: runStart, daySpan: dIdx - runStart });
      runStart = null;
    }
  }
  if (runStart !== null) {
    segments.push({ startDayIdx: runStart, daySpan: DAYS.length - runStart });
  }
  return segments;
}

const VERTICAL_BAND_TOKENS: Record<string, string[]> = {
  assembly: ['A', 'SS', 'E', 'MB', 'LY'],
  break: ['B', 'R', 'E', 'A', 'K'],
  lunch: ['L', 'U', 'N', 'C', 'H'],
  games: ['G', 'A', 'M', 'E', 'S'],
};

/**
 * Kept for compatibility: returns the per-day token for a non-teaching routine band.
 */
export function getVerticalBandLetter(
  period: TimetablePeriod,
  dayIdx: number
): string {
  const kind = period.kind;
  const preset = VERTICAL_BAND_TOKENS[kind];
  if (preset) return preset[dayIdx] ?? '';
  const clean = (period.label || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return '';
  if (clean.includes('ASSEM')) return VERTICAL_BAND_TOKENS.assembly[dayIdx] ?? '';
  if (clean.includes('LUNCH')) return VERTICAL_BAND_TOKENS.lunch[dayIdx] ?? '';
  if (clean.includes('GAME') || clean.includes('SPORT')) {
    return VERTICAL_BAND_TOKENS.games[dayIdx] ?? '';
  }
  if (clean.includes('BREAK')) return VERTICAL_BAND_TOKENS.break[dayIdx] ?? '';
  const letters = clean.slice(0, 5).split('');
  return letters[dayIdx] ?? '';
}

export function isNonTeachingPeriod(period: TimetablePeriod): boolean {
  return (
    period.kind === 'break' ||
    period.kind === 'assembly' ||
    period.kind === 'lunch' ||
    period.kind === 'games' ||
    period.isBreak === true
  );
}

const WEEKLY_WEIGHT_BY_SUBJECT: Record<string, number> = {
  MAT: 6,
  ENG: 6,
  KIS: 5,
  ISC: 5,
  INT: 5,
  SCT: 4,
  AGR: 4,
  SST: 4,
  CRE: 3,
  IRE: 3,
  HRE: 3,
  CAS: 4,
  CAR: 4,
  PRT: 4,
  PRE: 4,
  BUS: 3,
  HEC: 3,
  CMP: 3,
  ENV: 4,
  CRA: 4,
  IND: 2,
};

export function normalizeDayKey(raw: string): DayKey | null {
  const lower = raw.trim().toLowerCase();
  if (lower.startsWith('mon') || lower === '1') return 'Mon';
  if (lower.startsWith('tue') || lower === '2') return 'Tue';
  if (lower.startsWith('wed') || lower === '3') return 'Wed';
  if (lower.startsWith('thu') || lower === '4') return 'Thu';
  if (lower.startsWith('fri') || lower === '5') return 'Fri';
  return null;
}

export function normalizePeriods(raw: unknown): TimetablePeriod[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw.map((item, idx) => {
    if (typeof item === 'string') {
      const [start = '', end = ''] = item.split(/[–-]/).map((s) => s.trim());
      const timeRange = formatTimeRange12h(start || item, end);
      return {
        id: `p${idx + 1}`,
        label: timeRange || item,
        start: start || item,
        end,
        kind: 'lesson',
      };
    }
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const id = String(obj.id ?? obj.key ?? `p${idx + 1}`);
    const start = String(obj.start ?? obj.from ?? '');
    const end = String(obj.end ?? obj.to ?? '');
    const rawLabel = String(obj.label ?? obj.name ?? '').trim();
    const lowerLabel = rawLabel.toLowerCase();
    const rawKind = String(obj.kind ?? '').toLowerCase();

    let kind: PeriodKind = 'lesson';
    if (rawKind === 'club' || obj.isClub === true || obj.club === true || lowerLabel.includes('club')) {
      kind = 'club';
    } else if (rawKind === 'assembly' || lowerLabel.includes('assembly')) {
      kind = 'assembly';
    } else if (rawKind === 'lunch' || lowerLabel.includes('lunch')) {
      kind = 'lunch';
    } else if (rawKind === 'games' || lowerLabel.includes('games') || lowerLabel.includes('sports')) {
      kind = 'games';
    } else if (rawKind === 'break' || obj.isBreak === true || obj.break === true || lowerLabel.includes('break')) {
      kind = 'break';
    }

    const parsedDays = Array.isArray(obj.days)
      ? obj.days.map((d) => normalizeDayKey(String(d))).filter((d): d is DayKey => d !== null)
      : undefined;

    const nonTeaching =
      kind === 'break' || kind === 'assembly' || kind === 'lunch' || kind === 'games';
    const timeRange = formatTimeRange12h(start, end);
    const isGenericLabel = !rawLabel || /^(?:period|lesson)\s+\d+$/i.test(rawLabel);
    const label = nonTeaching
      ? rawLabel || (kind === 'lunch' ? 'Lunch Break' : kind === 'assembly' ? 'Assembly' : kind === 'games' ? 'Games' : 'Break')
      : isGenericLabel && timeRange
      ? timeRange
      : rawLabel || timeRange || 'Lesson';

    return {
      id,
      label,
      start,
      end,
      kind,
      isBreak: nonTeaching,
      isClub: kind === 'club',
      days: parsedDays && parsedDays.length > 0 ? parsedDays : undefined,
    };
  });
}

/**
 * Resolves independent bell schedules for Upper Primary (Grades 4–6) and JSS (Grades 7–9)
 * from `timetable/main` doc body, falling back cleanly to the uploaded template defaults.
 */
export function normalizePeriodsByLevel(
  body: Record<string, unknown> | null | undefined
): PeriodsByLevel {
  const byLevel =
    body?.periodsByLevel && typeof body.periodsByLevel === 'object'
      ? (body.periodsByLevel as Record<string, unknown>)
      : null;

  const upperRaw = byLevel?.upper ? normalizePeriods(byLevel.upper) : [];
  const jssRaw = byLevel?.jss ? normalizePeriods(byLevel.jss) : [];

  // Backwards compatibility with legacy single `periods` array
  const legacyRaw = !byLevel && body?.periods ? normalizePeriods(body.periods) : [];

  const upper = sortPeriodsByStartTime(
    upperRaw.length > 0
      ? upperRaw
      : legacyRaw.length > 0
      ? legacyRaw
      : DEFAULT_UPPER_PERIODS
  );
  const jss = sortPeriodsByStartTime(
    jssRaw.length > 0
      ? jssRaw
      : legacyRaw.length > 0
      ? legacyRaw
      : DEFAULT_JSS_PERIODS
  );

  return { upper, jss };
}

export function normalizeClubConfig(
  rawClub: unknown,
  periods: ReadonlyArray<TimetablePeriod>
): ClubConfig {
  const clubPeriod = periods.find((p) => p.kind === 'club');
  if (!rawClub || typeof rawClub !== 'object') {
    return {
      label: clubPeriod?.label || DEFAULT_CLUB_CONFIG.label,
      days: clubPeriod?.days ?? DEFAULT_CLUB_CONFIG.days,
      periodId: clubPeriod?.id ?? DEFAULT_CLUB_CONFIG.periodId,
      jssPeriodIds: clubPeriod ? [clubPeriod.id] : DEFAULT_CLUB_CONFIG.jssPeriodIds,
      upperPeriodIds: clubPeriod ? [clubPeriod.id] : [],
      notes: DEFAULT_CLUB_CONFIG.notes,
    };
  }
  const obj = rawClub as Record<string, unknown>;
  const rawDays = Array.isArray(obj.days)
    ? obj.days.map((d) => normalizeDayKey(String(d))).filter((d): d is DayKey => d !== null)
    : [];
  const jssPeriodIds = Array.isArray(obj.jssPeriodIds)
    ? obj.jssPeriodIds.map(String).filter(Boolean)
    : undefined;
  const upperPeriodIds = Array.isArray(obj.upperPeriodIds)
    ? obj.upperPeriodIds.map(String).filter(Boolean)
    : undefined;
  const periodIds = Array.isArray(obj.periodIds)
    ? obj.periodIds.map(String).filter(Boolean)
    : undefined;

  return {
    label: String(obj.label ?? clubPeriod?.label ?? DEFAULT_CLUB_CONFIG.label),
    days: rawDays.length > 0 ? rawDays : clubPeriod?.days ?? DEFAULT_CLUB_CONFIG.days,
    periodId: String(obj.periodId ?? clubPeriod?.id ?? DEFAULT_CLUB_CONFIG.periodId),
    periodIds,
    jssPeriodIds,
    upperPeriodIds,
    notes: obj.notes ? String(obj.notes) : DEFAULT_CLUB_CONFIG.notes,
  };
}

export function normalizeSlots(
  rawSlots: unknown,
  periods: ReadonlyArray<TimetablePeriod>
): SlotsMap {
  const result: SlotsMap = {};

  const setCell = (
    grade: string,
    day: DayKey,
    periodId: string,
    slot: TimetableSlotData
  ) => {
    const cleanGrade = formatGradeLabel(grade) || grade.trim();
    if (!cleanGrade || !slot.subj) return;
    if (!result[cleanGrade]) result[cleanGrade] = {};
    if (!result[cleanGrade][day]) result[cleanGrade][day] = {};
    result[cleanGrade][day][periodId] = slot;
  };

  if (Array.isArray(rawSlots)) {
    for (const item of rawSlots) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const grade = String(obj.grade ?? obj.class ?? '').trim();
      const day = normalizeDayKey(String(obj.day ?? obj.weekday ?? ''));
      const periodId = String(obj.period ?? obj.periodId ?? periods[0]?.id ?? 'p1');
      const subj = String(obj.subj ?? obj.subject ?? '').trim();
      if (grade && day && subj) {
        setCell(grade, day, periodId, {
          subj,
          teacher: obj.teacher ? String(obj.teacher) : undefined,
          teacherId: obj.teacherId ? String(obj.teacherId) : undefined,
          room: obj.room ? String(obj.room) : undefined,
        });
      }
    }
    return result;
  }

  if (rawSlots && typeof rawSlots === 'object') {
    for (const [gradeKey, gradeVal] of Object.entries(rawSlots as Record<string, unknown>)) {
      if (!gradeVal || typeof gradeVal !== 'object' || Array.isArray(gradeVal)) continue;
      for (const [dayKey, dayVal] of Object.entries(gradeVal as Record<string, unknown>)) {
        const day = normalizeDayKey(dayKey);
        if (!day || !dayVal || typeof dayVal !== 'object') continue;

        if (Array.isArray(dayVal)) {
          dayVal.forEach((cell, idx) => {
            const pId = periods[idx]?.id ?? `p${idx + 1}`;
            if (typeof cell === 'string') {
              setCell(gradeKey, day, pId, { subj: cell });
            } else if (cell && typeof cell === 'object') {
              const c = cell as Record<string, unknown>;
              const subj = String(c.subj ?? c.subject ?? '').trim();
              if (subj) {
                setCell(gradeKey, day, pId, {
                  subj,
                  teacher: c.teacher ? String(c.teacher) : undefined,
                  teacherId: c.teacherId ? String(c.teacherId) : undefined,
                  room: c.room ? String(c.room) : undefined,
                });
              }
            }
          });
        } else {
          for (const [pKey, cell] of Object.entries(dayVal as Record<string, unknown>)) {
            if (typeof cell === 'string') {
              setCell(gradeKey, day, pKey, { subj: cell });
            } else if (cell && typeof cell === 'object') {
              const c = cell as Record<string, unknown>;
              const subj = String(c.subj ?? c.subject ?? '').trim();
              if (subj) {
                setCell(gradeKey, day, pKey, {
                  subj,
                  teacher: c.teacher ? String(c.teacher) : undefined,
                  teacherId: c.teacherId ? String(c.teacherId) : undefined,
                  room: c.room ? String(c.room) : undefined,
                });
              }
            }
          }
        }
      }
    }
  }

  return result;
}

export function getTodayDayKey(): DayKey {
  const dow = new Date().getDay(); // 0 = Sun, 1 = Mon, ..., 5 = Fri, 6 = Sat
  if (dow >= 1 && dow <= 5) {
    return DAYS[dow - 1];
  }
  return 'Mon';
}

export function parseTimeMinutes(raw: string): number {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return Number.MAX_SAFE_INTEGER;
  return h * 60 + m;
}

/**
 * True real-minute clock interval overlap check.
 * Handles Upper Primary (35-min periods) vs JSS (40-min periods) accurately.
 */
export function intervalsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const a0 = parseTimeMinutes(startA);
  const a1 = parseTimeMinutes(endA);
  const b0 = parseTimeMinutes(startB);
  const b1 = parseTimeMinutes(endB);
  if (
    a0 === Number.MAX_SAFE_INTEGER ||
    a1 === Number.MAX_SAFE_INTEGER ||
    b0 === Number.MAX_SAFE_INTEGER ||
    b1 === Number.MAX_SAFE_INTEGER
  ) {
    return false;
  }
  if (a1 <= a0 || b1 <= b0) return false;
  return a0 < b1 && b0 < a1;
}

export function sortPeriodsByStartTime(
  periods: ReadonlyArray<TimetablePeriod>
): TimetablePeriod[] {
  return periods
    .map((period, idx) => ({ period, idx }))
    .sort((a, b) => {
      const diff = parseTimeMinutes(a.period.start) - parseTimeMinutes(b.period.start);
      return diff !== 0 ? diff : a.idx - b.idx;
    })
    .map((entry) => entry.period);
}

export function sortTimetableGrades(grades: ReadonlyArray<string>): string[] {
  return [...grades].sort((a, b) => {
    const na = parseGradeNumber(a) ?? 99;
    const nb = parseGradeNumber(b) ?? 99;
    return na !== nb ? na - nb : a.localeCompare(b);
  });
}

export function getGradesForLevel(level: TimetableLevel): string[] {
  return sortTimetableGrades(level === 'upper' ? UPPER_PRIMARY_GRADES : JSS_GRADES);
}

export function getLevelForGrade(grade: string): TimetableLevel {
  const num = parseGradeNumber(grade);
  return num !== null && num >= 7 ? 'jss' : 'upper';
}

export function resolvePeriodForGrade(
  grade: string,
  periodId: string,
  periodsByLevel: PeriodsByLevel
): TimetablePeriod | null {
  const level = getLevelForGrade(grade);
  return (
    periodsByLevel[level].find((p) => p.id === periodId) ??
    periodsByLevel[level === 'jss' ? 'upper' : 'jss'].find((p) => p.id === periodId) ??
    null
  );
}

export function isClubCell(
  period: TimetablePeriod,
  day: DayKey,
  clubConfig: ClubConfig,
  level?: TimetableLevel
): boolean {
  if (period.kind === 'club') {
    const activeDays = period.days && period.days.length > 0 ? period.days : clubConfig.days;
    return activeDays.length === 0 || activeDays.includes(day);
  }
  if (!clubConfig.days.includes(day)) return false;

  if (level === 'jss' && clubConfig.jssPeriodIds && clubConfig.jssPeriodIds.length > 0) {
    return clubConfig.jssPeriodIds.includes(period.id);
  }
  if (level === 'upper' && clubConfig.upperPeriodIds && clubConfig.upperPeriodIds.length > 0) {
    return clubConfig.upperPeriodIds.includes(period.id);
  }
  if (clubConfig.periodIds && clubConfig.periodIds.length > 0) {
    return clubConfig.periodIds.includes(period.id);
  }
  return Boolean(clubConfig.periodId && period.id === clubConfig.periodId);
}

/**
 * Returns contiguous club period column span for a given level & day (used for merged `CLUBS` block).
 */
export function getClubSpanRange(
  periods: ReadonlyArray<TimetablePeriod>,
  day: DayKey,
  clubConfig: ClubConfig,
  level?: TimetableLevel
): { startIdx: number; endIdx: number } | null {
  let startIdx = -1;
  let endIdx = -1;
  periods.forEach((p, idx) => {
    if (isClubCell(p, day, clubConfig, level)) {
      if (startIdx === -1) startIdx = idx;
      endIdx = idx;
    }
  });
  if (startIdx === -1 || endIdx === -1) return null;
  return { startIdx, endIdx };
}

export function subjectsMatch(a: string, b: string): boolean {
  const ca = a.trim().toUpperCase();
  const cb = b.trim().toUpperCase();
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  const na = getSubjectDisplayName(ca).toUpperCase();
  const nb = getSubjectDisplayName(cb).toUpperCase();
  return na === cb || nb === ca || na === nb;
}

export interface TeacherCodeEntry {
  code: number;
  teacher: UserProfile;
  subjects: string[];
  levels: TimetableLevel[];
}

/**
 * Sanitizes persisted custom teacher number allocations (`{ [teacherId]: positiveInteger }`).
 */
export function normalizeTeacherCodes(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [id, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleanId = id.trim();
    if (!cleanId) continue;
    const num = typeof val === 'number' ? val : Number(val);
    if (Number.isInteger(num) && num >= 1 && num <= 999) {
      result[cleanId] = num;
    }
  }
  return result;
}

/**
 * Assigns stable numeric codes (1, 2, 3...) to teachers across BOTH Upper Primary and JSS
 * so Teacher #2 in Grade 5 is the same Teacher #2 in Grade 8.
 * Honors optional customCodes while keeping every teacher's code unique.
 */
export function buildTeacherCodeEntries(
  teachers: ReadonlyArray<UserProfile>,
  customCodes?: Record<string, number>
): TeacherCodeEntry[] {
  const sorted = [...teachers].sort((a, b) =>
    (a.name || a.username).localeCompare(b.name || b.username)
  );
  const safeCustom = normalizeTeacherCodes(customCodes);
  const used = new Set<number>();
  const assigned = new Map<string, number>();

  // Pass 1: honor valid, unique custom teacher numbers first
  for (const t of sorted) {
    const requested = safeCustom[t.id];
    if (requested && !used.has(requested)) {
      used.add(requested);
      assigned.set(t.id, requested);
    }
  }

  // Pass 2: assign lowest unused positive integer to remaining teachers
  let nextNum = 1;
  for (const t of sorted) {
    if (assigned.has(t.id)) continue;
    while (used.has(nextNum)) nextNum += 1;
    used.add(nextNum);
    assigned.set(t.id, nextNum);
  }

  return sorted
    .map((t) => {
      const entries = getAssignEntries(t);
      const subjSet = new Set<string>();
      const levelSet = new Set<TimetableLevel>();
      for (const entry of entries) {
        levelSet.add(getLevelForGrade(entry.grade));
        for (const s of entry.subjects) {
          const clean = s.trim().toUpperCase();
          if (clean) subjSet.add(clean);
        }
      }
      return {
        code: assigned.get(t.id) ?? 1,
        teacher: t,
        subjects: Array.from(subjSet),
        levels: Array.from(levelSet),
      };
    })
    .sort((a, b) => a.code - b.code || (a.teacher.name || a.teacher.username).localeCompare(b.teacher.name || b.teacher.username));
}

export function buildTeacherCodeLookup(
  entries: ReadonlyArray<TeacherCodeEntry>
): Map<string, number> {
  const map = new Map<string, number>();
  for (const e of entries) {
    if (e.teacher.id) map.set(`id:${e.teacher.id}`, e.code);
    const nameKey = (e.teacher.name || '').trim().toLowerCase();
    const userKey = (e.teacher.username || '').trim().toLowerCase();
    if (nameKey) map.set(`name:${nameKey}`, e.code);
    if (userKey) map.set(`name:${userKey}`, e.code);
  }
  return map;
}

export function getTeacherCodeForSlot(
  slot: TimetableSlotData,
  lookup: Map<string, number>
): number | null {
  if (slot.teacherId && lookup.has(`id:${slot.teacherId}`)) {
    return lookup.get(`id:${slot.teacherId}`) ?? null;
  }
  if (slot.teacher?.trim()) {
    const key = `name:${slot.teacher.trim().toLowerCase()}`;
    if (lookup.has(key)) return lookup.get(key) ?? null;
  }
  return null;
}

export function formatMatrixCellLabel(
  slot: TimetableSlotData,
  lookup: Map<string, number>
): string {
  const code = getTeacherCodeForSlot(slot, lookup);
  const subj = (slot.subj || '').trim().toUpperCase();
  return code !== null ? `${subj} ${code}` : subj;
}

export function getSubjectsForTimetableGrade(
  grade: string,
  markDocs: ReadonlyArray<MarksRowLike>,
  teachers: ReadonlyArray<UserProfile>
): string[] {
  const num = parseGradeNumber(grade);
  const seen = new Set<string>();
  const list: string[] = [];
  const add = (code: string) => {
    const clean = code.trim().toUpperCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      list.push(clean);
    }
  };

  if (num !== null && num >= 1 && num <= 3) {
    LOWER_PRIMARY_SUBJECTS.forEach(add);
  } else if (num !== null && num >= 4 && num <= 6) {
    UPPER_PRIMARY_SUBJECTS.forEach(add);
  } else {
    JSS_SUBJECTS.forEach(add);
    extractSubjectKeysFromMarks(markDocs).forEach(add);
  }

  for (const t of teachers) {
    const entries = getAssignEntries(t);
    for (const entry of entries) {
      if (gradesMatch(entry.grade, grade)) {
        entry.subjects.forEach(add);
      }
    }
  }

  return list;
}

export function getEligibleTeachersForGradeSubject(
  teachers: ReadonlyArray<UserProfile>,
  grade: string,
  subj: string
): UserProfile[] {
  if (!grade.trim() || !subj.trim()) return [];
  const eligible: UserProfile[] = [];

  for (const t of teachers) {
    const entries = getAssignEntries(t);
    const matchingGradeEntries = entries.filter((entry) => gradesMatch(entry.grade, grade));
    const teachesSubjectInGrade = matchingGradeEntries.some((entry) =>
      entry.subjects.some((s) => subjectsMatch(s, subj))
    );

    if (teachesSubjectInGrade) {
      eligible.push(t);
      continue;
    }

    if (
      t.trole === 'class' &&
      gradesMatch(t.cgrade, grade) &&
      matchingGradeEntries.length === 0
    ) {
      eligible.push(t);
    }
  }

  return eligible.sort((a, b) =>
    (a.name || a.username).localeCompare(b.name || b.username)
  );
}

export interface CrossLevelClash {
  grade: string;
  level: TimetableLevel;
  periodId: string;
  start: string;
  end: string;
  slot: TimetableSlotData;
  crossLevel: boolean;
}

function sameTeacher(
  teacherId: string,
  teacherName: string,
  cell: TimetableSlotData
): boolean {
  const cleanId = teacherId.trim();
  const cleanName = teacherName.trim().toLowerCase();
  const idMatch = Boolean(cleanId && cell.teacherId && cell.teacherId === cleanId);
  const cellName = (cell.teacher || '').trim().toLowerCase();
  const nameMatch = Boolean(!cleanId && cleanName && cellName && cellName === cleanName);
  const crossNameMatch = Boolean(
    cleanId && cleanName && !cell.teacherId && cellName === cleanName
  );
  return idMatch || nameMatch || crossNameMatch;
}

/**
 * Checks for teacher collisions across BOTH Upper Primary and JSS using TRUE real-minute clock
 * interval overlaps (`startA < endB && startB < endA`).
 */
export function findCrossLevelTeacherClashes(
  slotsMap: SlotsMap,
  periodsByLevel: PeriodsByLevel,
  day: DayKey,
  targetGrade: string,
  targetPeriod: TimetablePeriod,
  teacherId: string,
  teacherName: string
): CrossLevelClash[] {
  const cleanId = teacherId.trim();
  const cleanName = teacherName.trim().toLowerCase();
  if (!cleanId && !cleanName) return [];

  const targetLevel = getLevelForGrade(targetGrade);
  const clashes: CrossLevelClash[] = [];

  for (const [gKey, dayObj] of Object.entries(slotsMap)) {
    const pMap = dayObj[day];
    if (!pMap) continue;
    const otherLevel = getLevelForGrade(gKey);

    for (const [otherPeriodId, cell] of Object.entries(pMap)) {
      if (!cell || !sameTeacher(cleanId, cleanName, cell)) continue;
      if (gradesMatch(gKey, targetGrade) && otherPeriodId === targetPeriod.id) {
        continue;
      }

      const otherPeriod = resolvePeriodForGrade(gKey, otherPeriodId, periodsByLevel);
      const exactPeriodCollision = otherPeriodId === targetPeriod.id;
      const clockOverlap =
        otherPeriod !== null &&
        targetPeriod.start &&
        targetPeriod.end &&
        otherPeriod.start &&
        otherPeriod.end &&
        intervalsOverlap(
          targetPeriod.start,
          targetPeriod.end,
          otherPeriod.start,
          otherPeriod.end
        );

      if (exactPeriodCollision || clockOverlap) {
        clashes.push({
          grade: formatGradeLabel(gKey) || gKey,
          level: otherLevel,
          periodId: otherPeriodId,
          start: otherPeriod?.start ?? targetPeriod.start,
          end: otherPeriod?.end ?? targetPeriod.end,
          slot: cell,
          crossLevel: otherLevel !== targetLevel,
        });
      }
    }
  }

  return clashes;
}

export function findSlotTeacherClashes(
  slotsMap: SlotsMap,
  day: DayKey,
  periodId: string,
  teacherId: string,
  teacherName: string,
  excludeGrade?: string
): Array<{ grade: string; slot: TimetableSlotData }> {
  const cleanId = teacherId.trim();
  const cleanName = teacherName.trim().toLowerCase();
  if (!cleanId && !cleanName) return [];

  const clashes: Array<{ grade: string; slot: TimetableSlotData }> = [];
  for (const [gKey, dayObj] of Object.entries(slotsMap)) {
    if (excludeGrade && gradesMatch(gKey, excludeGrade)) continue;
    const cell = dayObj[day]?.[periodId];
    if (!cell) continue;
    if (sameTeacher(cleanId, cleanName, cell)) {
      clashes.push({ grade: formatGradeLabel(gKey) || gKey, slot: cell });
    }
  }
  return clashes;
}

export interface ClashIndex {
  cellClashMap: Map<string, string[]>;
  totalClashes: number;
  crossLevelClashes: number;
}

/**
 * Full cross-level clash index checking real clock overlaps between every lesson across
 * Grades 4–9 (Upper Primary AND JSS together).
 */
export function buildCrossLevelClashIndex(
  slotsMap: SlotsMap,
  periodsByLevel: PeriodsByLevel
): ClashIndex {
  const cellClashMap = new Map<string, string[]>();
  interface Entry {
    grade: string;
    level: TimetableLevel;
    day: DayKey;
    periodId: string;
    startMin: number;
    endMin: number;
    start: string;
    end: string;
    subj: string;
    teacherKey: string;
  }

  const byDayTeacher = new Map<string, Entry[]>();

  for (const [gKey, dayObj] of Object.entries(slotsMap)) {
    const gradeLabel = formatGradeLabel(gKey) || gKey;
    const level = getLevelForGrade(gKey);
    for (const day of DAYS) {
      const pMap = dayObj[day];
      if (!pMap) continue;
      for (const [periodId, cell] of Object.entries(pMap)) {
        const teacherKey = cell.teacherId
          ? `id:${cell.teacherId}`
          : cell.teacher?.trim()
          ? `name:${cell.teacher.trim().toLowerCase()}`
          : '';
        if (!teacherKey) continue;
        const p = resolvePeriodForGrade(gKey, periodId, periodsByLevel);
        const start = p?.start ?? '';
        const end = p?.end ?? '';
        const entry: Entry = {
          grade: gradeLabel,
          level,
          day,
          periodId,
          startMin: parseTimeMinutes(start),
          endMin: parseTimeMinutes(end),
          start,
          end,
          subj: cell.subj,
          teacherKey,
        };
        const bucketKey = `${day}|${teacherKey}`;
        const list = byDayTeacher.get(bucketKey) ?? [];
        list.push(entry);
        byDayTeacher.set(bucketKey, list);
      }
    }
  }

  const pairSeen = new Set<string>();
  let totalClashes = 0;
  let crossLevelClashes = 0;

  for (const entries of byDayTeacher.values()) {
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const a = entries[i];
        const b = entries[j];
        if (a.grade === b.grade && a.periodId === b.periodId) continue;

        const sameId = a.periodId === b.periodId;
        const overlaps =
          a.startMin !== Number.MAX_SAFE_INTEGER &&
          a.endMin !== Number.MAX_SAFE_INTEGER &&
          b.startMin !== Number.MAX_SAFE_INTEGER &&
          b.endMin !== Number.MAX_SAFE_INTEGER &&
          a.startMin < b.endMin &&
          b.startMin < a.endMin;

        if (!sameId && !overlaps) continue;

        const pairKey = [
          `${normalizeGradeKey(a.grade)}|${a.day}|${a.periodId}`,
          `${normalizeGradeKey(b.grade)}|${b.day}|${b.periodId}`,
        ]
          .sort()
          .join('::');
        if (!pairSeen.has(pairKey)) {
          pairSeen.add(pairKey);
          totalClashes += 1;
          if (a.level !== b.level) crossLevelClashes += 1;
        }

        const keyA = `${normalizeGradeKey(a.grade)}|${a.day}|${a.periodId}`;
        const keyB = `${normalizeGradeKey(b.grade)}|${b.day}|${b.periodId}`;
        const tagB = `${b.grade} (${b.subj}${b.start && b.end ? ` · ${formatTimeRange12h(b.start, b.end)}` : ''})`;
        const tagA = `${a.grade} (${a.subj}${a.start && a.end ? ` · ${formatTimeRange12h(a.start, a.end)}` : ''})`;

        const listA = cellClashMap.get(keyA) ?? [];
        if (!listA.includes(tagB)) listA.push(tagB);
        cellClashMap.set(keyA, listA);

        const listB = cellClashMap.get(keyB) ?? [];
        if (!listB.includes(tagA)) listB.push(tagA);
        cellClashMap.set(keyB, listB);
      }
    }
  }

  return { cellClashMap, totalClashes, crossLevelClashes };
}

export function buildClashIndex(slotsMap: SlotsMap): ClashIndex {
  return buildCrossLevelClashIndex(slotsMap, {
    upper: DEFAULT_UPPER_PERIODS,
    jss: DEFAULT_JSS_PERIODS,
  });
}

export interface CrossLevelClashSlot {
  gradeKey: string;
  grade: string;
  level: TimetableLevel;
  periodId: string;
  start: string;
  end: string;
  slot: TimetableSlotData;
}

export interface CrossLevelClashPair {
  id: string;
  day: DayKey;
  teacherKey: string;
  teacherId: string;
  teacherName: string;
  crossLevel: boolean;
  a: CrossLevelClashSlot;
  b: CrossLevelClashSlot;
}

/**
 * Returns every colliding lesson pair across Upper Primary and JSS, sorted so
 * cross-level (Primary↔JSS) conflicts appear first.
 */
export function listCrossLevelClashPairs(
  slotsMap: SlotsMap,
  periodsByLevel: PeriodsByLevel
): CrossLevelClashPair[] {
  interface RawEntry extends CrossLevelClashSlot {
    day: DayKey;
    startMin: number;
    endMin: number;
    teacherKey: string;
  }

  const byDayTeacher = new Map<string, RawEntry[]>();

  for (const [gKey, dayObj] of Object.entries(slotsMap)) {
    const gradeLabel = formatGradeLabel(gKey) || gKey;
    const level = getLevelForGrade(gKey);
    for (const day of DAYS) {
      const pMap = dayObj[day];
      if (!pMap) continue;
      for (const [periodId, cell] of Object.entries(pMap)) {
        if (!cell) continue;
        const teacherKey = cell.teacherId
          ? `id:${cell.teacherId}`
          : cell.teacher?.trim()
          ? `name:${cell.teacher.trim().toLowerCase()}`
          : '';
        if (!teacherKey) continue;
        const p = resolvePeriodForGrade(gKey, periodId, periodsByLevel);
        const start = p?.start ?? '';
        const end = p?.end ?? '';
        const entry: RawEntry = {
          gradeKey: gKey,
          grade: gradeLabel,
          level,
          day,
          periodId,
          start,
          end,
          startMin: parseTimeMinutes(start),
          endMin: parseTimeMinutes(end),
          slot: cell,
          teacherKey,
        };
        const bucketKey = `${day}|${teacherKey}`;
        const list = byDayTeacher.get(bucketKey) ?? [];
        list.push(entry);
        byDayTeacher.set(bucketKey, list);
      }
    }
  }

  const seen = new Set<string>();
  const pairs: CrossLevelClashPair[] = [];

  for (const entries of byDayTeacher.values()) {
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const a = entries[i];
        const b = entries[j];
        if (a.grade === b.grade && a.periodId === b.periodId) continue;

        const sameId = a.periodId === b.periodId;
        const overlaps =
          a.startMin !== Number.MAX_SAFE_INTEGER &&
          a.endMin !== Number.MAX_SAFE_INTEGER &&
          b.startMin !== Number.MAX_SAFE_INTEGER &&
          b.endMin !== Number.MAX_SAFE_INTEGER &&
          a.startMin < b.endMin &&
          b.startMin < a.endMin;

        if (!sameId && !overlaps) continue;

        const [firstKey, secondKey] = [
          `${normalizeGradeKey(a.grade)}|${a.day}|${a.periodId}`,
          `${normalizeGradeKey(b.grade)}|${b.day}|${b.periodId}`,
        ].sort();
        const pairId = `${firstKey}::${secondKey}`;
        if (seen.has(pairId)) continue;
        seen.add(pairId);

        pairs.push({
          id: pairId,
          day: a.day,
          teacherKey: a.teacherKey,
          teacherId: a.slot.teacherId || b.slot.teacherId || '',
          teacherName: a.slot.teacher || b.slot.teacher || 'Assigned teacher',
          crossLevel: a.level !== b.level,
          a: {
            gradeKey: a.gradeKey,
            grade: a.grade,
            level: a.level,
            periodId: a.periodId,
            start: a.start,
            end: a.end,
            slot: a.slot,
          },
          b: {
            gradeKey: b.gradeKey,
            grade: b.grade,
            level: b.level,
            periodId: b.periodId,
            start: b.start,
            end: b.end,
            slot: b.slot,
          },
        });
      }
    }
  }

  return pairs.sort((p1, p2) => {
    if (p1.crossLevel !== p2.crossLevel) return p1.crossLevel ? -1 : 1;
    const dayDiff = DAYS.indexOf(p1.day) - DAYS.indexOf(p2.day);
    if (dayDiff !== 0) return dayDiff;
    const timeDiff = parseTimeMinutes(p1.a.start) - parseTimeMinutes(p2.a.start);
    if (timeDiff !== 0) return timeDiff;
    return p1.teacherName.localeCompare(p2.teacherName);
  });
}

export interface AutoFixMove {
  grade: string;
  subj: string;
  teacher?: string;
  fromDay: DayKey;
  fromPeriodId: string;
  toDay: DayKey;
  toPeriodId: string;
}

/**
 * Attempts to resolve colliding timetable lessons by moving one colliding slot
 * at a time to a free, teaching, non-CLUBS slot in the same grade where the teacher
 * has zero real-clock overlaps across Upper Primary and JSS.
 */
export function autoFixTimetableClashes(params: {
  slotsMap: SlotsMap;
  periodsByLevel: PeriodsByLevel;
  clubConfig: ClubConfig;
}): {
  nextSlots: SlotsMap;
  fixedCount: number;
  remainingClashes: number;
  moves: AutoFixMove[];
} {
  const nextSlots: SlotsMap = structuredClone(params.slotsMap);
  const moves: AutoFixMove[] = [];
  const unfixableIds = new Set<string>();

  const removeSlot = (gradeKey: string, day: DayKey, periodId: string) => {
    if (!nextSlots[gradeKey]?.[day]) return;
    delete nextSlots[gradeKey][day][periodId];
    if (Object.keys(nextSlots[gradeKey][day]).length === 0) {
      delete nextSlots[gradeKey][day];
    }
    if (Object.keys(nextSlots[gradeKey]).length === 0) {
      delete nextSlots[gradeKey];
    }
  };

  const tryMoveSlot = (
    target: CrossLevelClashSlot,
    sourceDay: DayKey
  ): { toDay: DayKey; toPeriodId: string } | null => {
    const levelPeriods = params.periodsByLevel[target.level];
    const existingGradeKey =
      Object.keys(nextSlots).find((k) => gradesMatch(k, target.grade)) ?? target.gradeKey;
    const subjUpper = (target.slot.subj || '').trim().toUpperCase();
    const tId = target.slot.teacherId || '';
    const tName = target.slot.teacher || '';

    const candidates: Array<{ day: DayKey; period: TimetablePeriod; sameSubjToday: boolean }> = [];

    for (const day of DAYS) {
      const daySlots = nextSlots[existingGradeKey]?.[day] ?? {};
      const sameSubjToday = Object.values(daySlots).some(
        (s) => s && (s.subj || '').trim().toUpperCase() === subjUpper
      );
      for (const p of levelPeriods) {
        if (isNonTeachingPeriod(p)) continue;
        if (isClubCell(p, day, params.clubConfig, target.level)) continue;
        if (day === sourceDay && p.id === target.periodId) continue;
        if (daySlots[p.id]) continue;

        const hits = findCrossLevelTeacherClashes(
          nextSlots,
          params.periodsByLevel,
          day,
          target.grade,
          p,
          tId,
          tName
        );
        if (hits.length === 0) {
          candidates.push({ day, period: p, sameSubjToday });
        }
      }
    }

    if (candidates.length === 0) return null;

    // Prefer days without the same subject yet, then keep closer to the original day
    candidates.sort((c1, c2) => {
      if (c1.sameSubjToday !== c2.sameSubjToday) return c1.sameSubjToday ? 1 : -1;
      const d1 = Math.abs(DAYS.indexOf(c1.day) - DAYS.indexOf(sourceDay));
      const d2 = Math.abs(DAYS.indexOf(c2.day) - DAYS.indexOf(sourceDay));
      if (d1 !== d2) return d1 - d2;
      return parseTimeMinutes(c1.period.start) - parseTimeMinutes(c2.period.start);
    });

    const chosen = candidates[0];
    removeSlot(existingGradeKey, sourceDay, target.periodId);
    if (!nextSlots[existingGradeKey]) nextSlots[existingGradeKey] = {};
    if (!nextSlots[existingGradeKey][chosen.day]) nextSlots[existingGradeKey][chosen.day] = {};
    nextSlots[existingGradeKey][chosen.day][chosen.period.id] = target.slot;

    return { toDay: chosen.day, toPeriodId: chosen.period.id };
  };

  for (let step = 0; step < 300; step += 1) {
    const pairs = listCrossLevelClashPairs(nextSlots, params.periodsByLevel);
    const pair = pairs.find((p) => !unfixableIds.has(p.id));
    if (!pair) break;

    const movedB = tryMoveSlot(pair.b, pair.day);
    if (movedB) {
      moves.push({
        grade: pair.b.grade,
        subj: pair.b.slot.subj,
        teacher: pair.b.slot.teacher,
        fromDay: pair.day,
        fromPeriodId: pair.b.periodId,
        toDay: movedB.toDay,
        toPeriodId: movedB.toPeriodId,
      });
      continue;
    }

    const movedA = tryMoveSlot(pair.a, pair.day);
    if (movedA) {
      moves.push({
        grade: pair.a.grade,
        subj: pair.a.slot.subj,
        teacher: pair.a.slot.teacher,
        fromDay: pair.day,
        fromPeriodId: pair.a.periodId,
        toDay: movedA.toDay,
        toPeriodId: movedA.toPeriodId,
      });
      continue;
    }

    unfixableIds.add(pair.id);
  }

  const remaining = listCrossLevelClashPairs(nextSlots, params.periodsByLevel).length;
  return {
    nextSlots,
    fixedCount: moves.length,
    remainingClashes: remaining,
    moves,
  };
}

export function findTeacherHitsInSlot(
  slotsMap: SlotsMap,
  day: DayKey,
  periodId: string,
  teacher: Pick<UserProfile, 'id' | 'name' | 'username'> & Partial<UserProfile>,
  levelFilter?: TimetableLevel
): Array<{ grade: string; slot: TimetableSlotData }> {
  const hits: Array<{ grade: string; slot: TimetableSlotData }> = [];
  const tName = (teacher.name || '').trim().toLowerCase();
  const tUser = (teacher.username || '').trim().toLowerCase();

  for (const [gKey, dayObj] of Object.entries(slotsMap)) {
    if (levelFilter && getLevelForGrade(gKey) !== levelFilter) continue;
    const cell = dayObj[day]?.[periodId];
    if (!cell) continue;

    const idMatch = Boolean(cell.teacherId && cell.teacherId === teacher.id);
    const cellName = (cell.teacher || '').trim().toLowerCase();
    const nameMatch = Boolean(
      cellName && ((tName && cellName === tName) || (tUser && cellName === tUser))
    );

    if (idMatch || nameMatch) {
      hits.push({ grade: formatGradeLabel(gKey) || gKey, slot: cell });
    }
  }
  return hits;
}

export interface UnifiedTeacherLesson {
  grade: string;
  level: TimetableLevel;
  day: DayKey;
  periodId: string;
  label: string;
  start: string;
  end: string;
  startMin: number;
  endMin: number;
  slot: TimetableSlotData;
  hasClash: boolean;
  clashDetails: string[];
}

/**
 * Returns every lesson taught by a teacher across BOTH Upper Primary and JSS on a given day,
 * ordered chronologically by real clock time with overlap clash flags.
 */
export function buildTeacherUnifiedDaySchedule(
  slotsMap: SlotsMap,
  periodsByLevel: PeriodsByLevel,
  day: DayKey,
  teacher: Pick<UserProfile, 'id' | 'name' | 'username'> & Partial<UserProfile>
): UnifiedTeacherLesson[] {
  const tName = (teacher.name || '').trim().toLowerCase();
  const tUser = (teacher.username || '').trim().toLowerCase();
  const lessons: UnifiedTeacherLesson[] = [];

  for (const [gKey, dayObj] of Object.entries(slotsMap)) {
    const pMap = dayObj[day];
    if (!pMap) continue;
    const level = getLevelForGrade(gKey);
    const gradeLabel = formatGradeLabel(gKey) || gKey;

    for (const [periodId, cell] of Object.entries(pMap)) {
      if (!cell) continue;
      const idMatch = Boolean(cell.teacherId && cell.teacherId === teacher.id);
      const cellName = (cell.teacher || '').trim().toLowerCase();
      const nameMatch = Boolean(
        cellName && ((tName && cellName === tName) || (tUser && cellName === tUser))
      );
      if (!idMatch && !nameMatch) continue;

      const period = resolvePeriodForGrade(gKey, periodId, periodsByLevel);
      const start = period?.start ?? '';
      const end = period?.end ?? '';
      lessons.push({
        grade: gradeLabel,
        level,
        day,
        periodId,
        label: period?.label ?? periodId,
        start,
        end,
        startMin: parseTimeMinutes(start),
        endMin: parseTimeMinutes(end),
        slot: cell,
        hasClash: false,
        clashDetails: [],
      });
    }
  }

  lessons.sort((a, b) => a.startMin - b.startMin || a.grade.localeCompare(b.grade));

  for (let i = 0; i < lessons.length; i += 1) {
    for (let j = i + 1; j < lessons.length; j += 1) {
      const a = lessons[i];
      const b = lessons[j];
      if (
        a.startMin !== Number.MAX_SAFE_INTEGER &&
        a.endMin !== Number.MAX_SAFE_INTEGER &&
        b.startMin !== Number.MAX_SAFE_INTEGER &&
        b.endMin !== Number.MAX_SAFE_INTEGER &&
        a.startMin < b.endMin &&
        b.startMin < a.endMin
      ) {
        a.hasClash = true;
        b.hasClash = true;
        a.clashDetails.push(`${b.grade} (${formatTimeRange12h(b.start, b.end)})`);
        b.clashDetails.push(`${a.grade} (${formatTimeRange12h(a.start, a.end)})`);
      }
    }
  }

  return lessons;
}

export function autoFillTimetableSlots(params: {
  existingSlots: SlotsMap;
  periods: ReadonlyArray<TimetablePeriod>;
  periodsByLevel?: PeriodsByLevel;
  clubConfig: ClubConfig;
  grades: ReadonlyArray<string>;
  markDocs: ReadonlyArray<MarksRowLike>;
  teachers: ReadonlyArray<UserProfile>;
  overwriteExisting: boolean;
}): { nextSlots: SlotsMap; filledCount: number } {
  const nextSlots: SlotsMap = structuredClone(params.existingSlots);
  let filledCount = 0;

  const pByLevel: PeriodsByLevel = params.periodsByLevel ?? {
    upper: [...params.periods],
    jss: [...params.periods],
  };

  interface BusyInterval {
    startMin: number;
    endMin: number;
    periodId: string;
  }

  // Track occupied real-clock intervals per teacher per day across BOTH Upper Primary & JSS
  const occupiedByDayTeacher = new Map<string, BusyInterval[]>();

  const markTeacherBusy = (
    day: DayKey,
    period: TimetablePeriod | null,
    periodId: string,
    teacherId?: string,
    teacherName?: string
  ) => {
    const interval: BusyInterval = {
      startMin: period ? parseTimeMinutes(period.start) : Number.MAX_SAFE_INTEGER,
      endMin: period ? parseTimeMinutes(period.end) : Number.MAX_SAFE_INTEGER,
      periodId,
    };
    const keys: string[] = [];
    if (teacherId) keys.push(`${day}|id:${teacherId}`);
    if (teacherName?.trim()) keys.push(`${day}|name:${teacherName.trim().toLowerCase()}`);
    for (const k of keys) {
      const list = occupiedByDayTeacher.get(k) ?? [];
      list.push(interval);
      occupiedByDayTeacher.set(k, list);
    }
  };

  const isTeacherBusy = (
    day: DayKey,
    period: TimetablePeriod,
    teacher: UserProfile
  ): boolean => {
    const pStart = parseTimeMinutes(period.start);
    const pEnd = parseTimeMinutes(period.end);
    const keys = [`${day}|id:${teacher.id}`];
    const nameLower = (teacher.name || teacher.username).trim().toLowerCase();
    if (nameLower) keys.push(`${day}|name:${nameLower}`);

    for (const k of keys) {
      const intervals = occupiedByDayTeacher.get(k);
      if (!intervals) continue;
      for (const iv of intervals) {
        if (iv.periodId === period.id) return true;
        if (
          pStart !== Number.MAX_SAFE_INTEGER &&
          pEnd !== Number.MAX_SAFE_INTEGER &&
          iv.startMin !== Number.MAX_SAFE_INTEGER &&
          iv.endMin !== Number.MAX_SAFE_INTEGER &&
          pStart < iv.endMin &&
          iv.startMin < pEnd
        ) {
          return true;
        }
      }
    }
    return false;
  };

  if (params.overwriteExisting) {
    for (const g of params.grades) {
      const existingKey = Object.keys(nextSlots).find((k) => gradesMatch(k, g));
      if (existingKey) {
        delete nextSlots[existingKey];
      }
    }
  }

  for (const [gKey, dayObj] of Object.entries(nextSlots)) {
    for (const day of DAYS) {
      const pMap = dayObj[day];
      if (!pMap) continue;
      for (const [pId, cell] of Object.entries(pMap)) {
        const period = resolvePeriodForGrade(gKey, pId, pByLevel);
        markTeacherBusy(day, period, pId, cell.teacherId, cell.teacher);
      }
    }
  }

  for (const grade of params.grades) {
    const gradeLevel = getLevelForGrade(grade);
    const levelPeriods = pByLevel[gradeLevel];
    const gradeKey =
      Object.keys(nextSlots).find((k) => gradesMatch(k, grade)) ?? grade;
    if (!nextSlots[gradeKey]) nextSlots[gradeKey] = {};

    const subjects = getSubjectsForTimetableGrade(grade, params.markDocs, params.teachers);
    if (subjects.length === 0) continue;

    const weightedQueue: string[] = [];
    const maxWeight = Math.max(
      ...subjects.map((s) => WEEKLY_WEIGHT_BY_SUBJECT[s.toUpperCase()] ?? 3)
    );
    for (let round = 0; round < maxWeight; round += 1) {
      for (const subj of subjects) {
        const w = WEEKLY_WEIGHT_BY_SUBJECT[subj.toUpperCase()] ?? 3;
        if (round < w) weightedQueue.push(subj);
      }
    }

    let cursor = 0;
    for (const day of DAYS) {
      if (!nextSlots[gradeKey][day]) nextSlots[gradeKey][day] = {};
      const usedToday = new Set<string>();
      for (const existing of Object.values(nextSlots[gradeKey][day])) {
        if (existing?.subj) usedToday.add(existing.subj.toUpperCase());
      }

      for (const period of levelPeriods) {
        if (isNonTeachingPeriod(period)) continue;
        if (isClubCell(period, day, params.clubConfig, gradeLevel)) continue;
        if (nextSlots[gradeKey][day][period.id]) continue;

        let chosenSubj: string | null = null;
        let chosenTeacher: UserProfile | null = null;

        // First pass: prefer subject not yet taught today with a free eligible teacher (cross-level checked)
        for (let attempt = 0; attempt < weightedQueue.length; attempt += 1) {
          const candidateSubj = weightedQueue[(cursor + attempt) % weightedQueue.length];
          if (usedToday.has(candidateSubj.toUpperCase())) continue;

          const eligible = getEligibleTeachersForGradeSubject(
            params.teachers,
            grade,
            candidateSubj
          );
          if (eligible.length === 0) {
            chosenSubj = candidateSubj;
            chosenTeacher = null;
            cursor = (cursor + attempt + 1) % weightedQueue.length;
            break;
          }
          const freeTeacher = eligible.find((t) => !isTeacherBusy(day, period, t));
          if (freeTeacher) {
            chosenSubj = candidateSubj;
            chosenTeacher = freeTeacher;
            cursor = (cursor + attempt + 1) % weightedQueue.length;
            break;
          }
        }

        // Second pass: allow repeated subject today if needed, still avoiding ANY cross-level clash
        if (!chosenSubj) {
          for (let attempt = 0; attempt < weightedQueue.length; attempt += 1) {
            const candidateSubj = weightedQueue[(cursor + attempt) % weightedQueue.length];
            const eligible = getEligibleTeachersForGradeSubject(
              params.teachers,
              grade,
              candidateSubj
            );
            const freeTeacher = eligible.find((t) => !isTeacherBusy(day, period, t));
            if (freeTeacher || eligible.length === 0) {
              chosenSubj = candidateSubj;
              chosenTeacher = freeTeacher ?? null;
              cursor = (cursor + attempt + 1) % weightedQueue.length;
              break;
            }
          }
        }

        if (chosenSubj) {
          usedToday.add(chosenSubj.toUpperCase());
          nextSlots[gradeKey][day][period.id] = {
            subj: chosenSubj,
            teacher: chosenTeacher ? chosenTeacher.name || chosenTeacher.username : undefined,
            teacherId: chosenTeacher ? chosenTeacher.id : undefined,
          };
          if (chosenTeacher) {
            markTeacherBusy(
              day,
              period,
              period.id,
              chosenTeacher.id,
              chosenTeacher.name || chosenTeacher.username
            );
          }
          filledCount += 1;
        }
      }
    }
  }

  return { nextSlots, filledCount };
}
