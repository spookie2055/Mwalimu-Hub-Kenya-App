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

export const DAY_FULL: Record<DayKey, string> = {
  Mon: 'Monday',
  Tue: 'Tuesday',
  Wed: 'Wednesday',
  Thu: 'Thursday',
  Fri: 'Friday',
};

export type TimetableLevel = 'upper' | 'jss';
export type TimetableTab = 'master' | 'by_class' | 'by_teacher' | 'mine';
export type PeriodKind = 'lesson' | 'break' | 'club';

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
  notes?: string;
}

export const UPPER_PRIMARY_GRADES = ['Grade 4', 'Grade 5', 'Grade 6'] as const;
export const JSS_GRADES = ['Grade 7', 'Grade 8', 'Grade 9'] as const;

export const JSS_SUBJECTS = [
  'ENG',
  'KIS',
  'MAT',
  'INT',
  'AGR',
  'SST',
  'CRE',
  'CAS',
  'PRE',
] as const;

export const DEFAULT_CLUB_CONFIG: ClubConfig = {
  label: 'Clubs & Societies',
  days: ['Wed', 'Fri'],
  periodId: 'c1',
  notes: 'Co-curricular clubs, sports, and pastoral life',
};

export const DEFAULT_PERIODS: TimetablePeriod[] = [
  { id: 'p1', label: 'Lesson 1', start: '08:00', end: '08:40', kind: 'lesson' },
  { id: 'p2', label: 'Lesson 2', start: '08:40', end: '09:20', kind: 'lesson' },
  { id: 'p3', label: 'Lesson 3', start: '09:20', end: '10:00', kind: 'lesson' },
  { id: 'b1', label: 'Morning Break', start: '10:00', end: '10:30', kind: 'break', isBreak: true },
  { id: 'p4', label: 'Lesson 4', start: '10:30', end: '11:10', kind: 'lesson' },
  { id: 'p5', label: 'Lesson 5', start: '11:10', end: '11:50', kind: 'lesson' },
  { id: 'p6', label: 'Lesson 6', start: '11:50', end: '12:30', kind: 'lesson' },
  { id: 'b2', label: 'Lunch Break', start: '12:30', end: '14:00', kind: 'break', isBreak: true },
  { id: 'p7', label: 'Lesson 7', start: '14:00', end: '14:40', kind: 'lesson' },
  { id: 'p8', label: 'Lesson 8', start: '14:40', end: '15:20', kind: 'lesson' },
  {
    id: 'c1',
    label: 'Clubs & Games',
    start: '15:20',
    end: '16:00',
    kind: 'club',
    isClub: true,
    days: ['Wed', 'Fri'],
  },
];

const WEEKLY_WEIGHT_BY_SUBJECT: Record<string, number> = {
  MAT: 6,
  ENG: 6,
  KIS: 5,
  INT: 5,
  SCT: 4,
  AGR: 4,
  SST: 4,
  CRE: 3,
  IRE: 3,
  HRE: 3,
  CAS: 4,
  CAR: 4,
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
      return {
        id: `p${idx + 1}`,
        label: `Period ${idx + 1}`,
        start: start || item,
        end,
        kind: 'lesson',
      };
    }
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const id = String(obj.id ?? obj.key ?? `p${idx + 1}`);
    const label = String(obj.label ?? obj.name ?? `Period ${idx + 1}`);
    const lowerLabel = label.toLowerCase();
    const isClub =
      obj.kind === 'club' ||
      obj.isClub === true ||
      obj.club === true ||
      lowerLabel.includes('club');
    const isBreak =
      !isClub &&
      (obj.kind === 'break' ||
        obj.isBreak === true ||
        obj.break === true ||
        lowerLabel.includes('break') ||
        lowerLabel.includes('lunch'));
    const kind: PeriodKind = isClub ? 'club' : isBreak ? 'break' : 'lesson';

    const parsedDays = Array.isArray(obj.days)
      ? obj.days.map((d) => normalizeDayKey(String(d))).filter((d): d is DayKey => d !== null)
      : undefined;

    return {
      id,
      label,
      start: String(obj.start ?? obj.from ?? ''),
      end: String(obj.end ?? obj.to ?? ''),
      kind,
      isBreak: kind === 'break',
      isClub: kind === 'club',
      days: parsedDays && parsedDays.length > 0 ? parsedDays : undefined,
    };
  });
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
      notes: DEFAULT_CLUB_CONFIG.notes,
    };
  }
  const obj = rawClub as Record<string, unknown>;
  const rawDays = Array.isArray(obj.days)
    ? obj.days.map((d) => normalizeDayKey(String(d))).filter((d): d is DayKey => d !== null)
    : [];
  return {
    label: String(obj.label ?? clubPeriod?.label ?? DEFAULT_CLUB_CONFIG.label),
    days: rawDays.length > 0 ? rawDays : clubPeriod?.days ?? DEFAULT_CLUB_CONFIG.days,
    periodId: String(obj.periodId ?? clubPeriod?.id ?? DEFAULT_CLUB_CONFIG.periodId),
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

export function isClubCell(
  period: TimetablePeriod,
  day: DayKey,
  clubConfig: ClubConfig
): boolean {
  if (period.kind === 'club') {
    const activeDays = period.days && period.days.length > 0 ? period.days : clubConfig.days;
    return activeDays.length === 0 || activeDays.includes(day);
  }
  return Boolean(
    clubConfig.periodId &&
      period.id === clubConfig.periodId &&
      clubConfig.days.includes(day)
  );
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

  // Include any additional subjects allocated to teachers in this grade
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

    // If a class teacher for this grade has no explicit subject list recorded for this grade yet,
    // allow them as eligible for their own class.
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

    const idMatch = Boolean(cleanId && cell.teacherId && cell.teacherId === cleanId);
    const cellName = (cell.teacher || '').trim().toLowerCase();
    const nameMatch = Boolean(!cleanId && cleanName && cellName && cellName === cleanName);
    const crossNameMatch = Boolean(
      cleanId && cleanName && !cell.teacherId && cellName === cleanName
    );

    if (idMatch || nameMatch || crossNameMatch) {
      clashes.push({ grade: formatGradeLabel(gKey) || gKey, slot: cell });
    }
  }

  return clashes;
}

export interface ClashIndex {
  cellClashMap: Map<string, string[]>;
  totalClashes: number;
}

export function buildClashIndex(slotsMap: SlotsMap): ClashIndex {
  const cellClashMap = new Map<string, string[]>();
  const byTimeTeacher = new Map<string, Array<{ grade: string; subj: string }>>();

  for (const [gKey, dayObj] of Object.entries(slotsMap)) {
    const gradeLabel = formatGradeLabel(gKey) || gKey;
    for (const day of DAYS) {
      const pMap = dayObj[day];
      if (!pMap) continue;
      for (const [periodId, cell] of Object.entries(pMap)) {
        const tKey = cell.teacherId
          ? `id:${cell.teacherId}`
          : cell.teacher?.trim()
          ? `name:${cell.teacher.trim().toLowerCase()}`
          : '';
        if (!tKey) continue;
        const bucketKey = `${day}|${periodId}|${tKey}`;
        const list = byTimeTeacher.get(bucketKey) ?? [];
        list.push({ grade: gradeLabel, subj: cell.subj });
        byTimeTeacher.set(bucketKey, list);
      }
    }
  }

  let totalClashes = 0;
  for (const [bucketKey, entries] of byTimeTeacher.entries()) {
    if (entries.length < 2) continue;
    const [day, periodId] = bucketKey.split('|');
    totalClashes += 1;
    for (const item of entries) {
      const others = entries
        .filter((e) => e.grade !== item.grade)
        .map((e) => `${e.grade} (${e.subj})`);
      const cellKey = `${normalizeGradeKey(item.grade)}|${day}|${periodId}`;
      cellClashMap.set(cellKey, others);
    }
  }

  return { cellClashMap, totalClashes };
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

export function autoFillTimetableSlots(params: {
  existingSlots: SlotsMap;
  periods: ReadonlyArray<TimetablePeriod>;
  clubConfig: ClubConfig;
  grades: ReadonlyArray<string>;
  markDocs: ReadonlyArray<MarksRowLike>;
  teachers: ReadonlyArray<UserProfile>;
  overwriteExisting: boolean;
}): { nextSlots: SlotsMap; filledCount: number } {
  const nextSlots: SlotsMap = structuredClone(params.existingSlots);
  let filledCount = 0;

  // Build occupied teacher lookup across ALL grades at each (day, periodId)
  const occupiedTeachers = new Map<string, Set<string>>();
  const markTeacherBusy = (day: DayKey, periodId: string, teacherId?: string, teacherName?: string) => {
    const key = `${day}|${periodId}`;
    const set = occupiedTeachers.get(key) ?? new Set<string>();
    if (teacherId) set.add(`id:${teacherId}`);
    if (teacherName?.trim()) set.add(`name:${teacherName.trim().toLowerCase()}`);
    occupiedTeachers.set(key, set);
  };

  if (params.overwriteExisting) {
    for (const g of params.grades) {
      const existingKey = Object.keys(nextSlots).find((k) => gradesMatch(k, g));
      if (existingKey) {
        delete nextSlots[existingKey];
      }
    }
  }

  for (const dayObj of Object.values(nextSlots)) {
    for (const day of DAYS) {
      const pMap = dayObj[day];
      if (!pMap) continue;
      for (const [pId, cell] of Object.entries(pMap)) {
        markTeacherBusy(day, pId, cell.teacherId, cell.teacher);
      }
    }
  }

  for (const grade of params.grades) {
    const gradeKey =
      Object.keys(nextSlots).find((k) => gradesMatch(k, grade)) ?? grade;
    if (!nextSlots[gradeKey]) nextSlots[gradeKey] = {};

    const subjects = getSubjectsForTimetableGrade(grade, params.markDocs, params.teachers);
    if (subjects.length === 0) continue;

    // Build weighted subject rotation queue so lessons distribute evenly across the week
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

      for (const period of params.periods) {
        if (period.kind === 'break' || period.isBreak) continue;
        if (isClubCell(period, day, params.clubConfig)) continue;
        if (nextSlots[gradeKey][day][period.id]) continue;

        const busyKey = `${day}|${period.id}`;
        const busySet = occupiedTeachers.get(busyKey) ?? new Set<string>();

        let chosenSubj: string | null = null;
        let chosenTeacher: UserProfile | null = null;

        // First pass: prefer a subject not yet taught today that has a free eligible teacher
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
          const freeTeacher = eligible.find(
            (t) =>
              !busySet.has(`id:${t.id}`) &&
              !busySet.has(`name:${(t.name || t.username).trim().toLowerCase()}`)
          );
          if (freeTeacher) {
            chosenSubj = candidateSubj;
            chosenTeacher = freeTeacher;
            cursor = (cursor + attempt + 1) % weightedQueue.length;
            break;
          }
        }

        // Second pass: allow repeated subject today if needed, still avoiding teacher clashes
        if (!chosenSubj) {
          for (let attempt = 0; attempt < weightedQueue.length; attempt += 1) {
            const candidateSubj = weightedQueue[(cursor + attempt) % weightedQueue.length];
            const eligible = getEligibleTeachersForGradeSubject(
              params.teachers,
              grade,
              candidateSubj
            );
            const freeTeacher = eligible.find(
              (t) =>
                !busySet.has(`id:${t.id}`) &&
                !busySet.has(`name:${(t.name || t.username).trim().toLowerCase()}`)
            );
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
