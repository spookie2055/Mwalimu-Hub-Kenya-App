import {
  getKicdLevelKey,
  getSchoolKicdAllocations,
  type KicdLevelAllocation,
} from './kicdCurriculum';
import {
  DAYS,
  findCrossLevelTeacherClashes,
  getEligibleTeachersForGradeSubject,
  getLevelForGrade,
  isClubCell,
  isNonTeachingPeriod,
  listCrossLevelClashPairs,
  parseTimeMinutes,
  resolvePeriodForGrade,
  type ClubConfig,
  type CrossLevelClashPair,
  type DayKey,
  type PeriodsByLevel,
  type SlotsMap,
  type TimetableLevel,
  type TimetablePeriod,
  type TimetableSlotData,
} from './timetableHelpers';
import { formatGradeLabel, gradesMatch } from './teachHelpers';
import type { UserProfile } from '../types/app';

export type WorkloadRating = 'underloaded' | 'optimal' | 'heavy' | 'overloaded';

export interface TeacherWorkloadMetric {
  teacherKey: string;
  teacherId: string;
  teacherName: string;
  tsc?: string | null;
  levelScope: 'upper' | 'jss' | 'both';
  weeklyLessons: number;
  targetMin: number;
  targetMax: number;
  hardCap: number;
  rating: WorkloadRating;
  maxConsecutive: number;
  peakDailyLessons: number;
  peakDay: DayKey | null;
  daysActive: number;
  subjects: string[];
  grades: string[];
  flags: string[];
}

export interface KicdSubjectComplianceRow {
  code: string;
  learningArea: string;
  targetPerWeek: number;
  actualPerWeek: number;
  delta: number;
  status: 'met' | 'under' | 'over' | 'missing';
}

export interface GradeComplianceReport {
  grade: string;
  level: TimetableLevel;
  lessonMinutesTarget: number;
  weeklyTotalTarget: number | null;
  totalScheduled: number;
  emptyTeachingSlots: number;
  subjects: KicdSubjectComplianceRow[];
  sameDayRepeats: Array<{ day: DayKey; subj: string; count: number }>;
  lateCoreCount: number;
  compliancePct: number;
}

export type TimetableRatingLabel =
  | 'Exemplary'
  | 'Compliant'
  | 'Needs Balancing'
  | 'Critical Clashes';

export interface TimetableAuditReport {
  overallScore: number;
  ratingLabel: TimetableRatingLabel;
  scores: {
    clashFree: number; // out of 35
    workloadBalance: number; // out of 25
    kicdCompliance: number; // out of 25
    distribution: number; // out of 15
  };
  clashCount: number;
  crossLevelClashCount: number;
  clashes: CrossLevelClashPair[];
  workloads: TeacherWorkloadMetric[];
  overloadedTeachers: TeacherWorkloadMetric[];
  heavyTeachers: TeacherWorkloadMetric[];
  grades: GradeComplianceReport[];
  totalEmptySlots: number;
  totalSameDayRepeats: number;
  totalUnderAllocated: number;
  totalOverAllocated: number;
  summaryNotes: string[];
}

export type AutoFixActionKind =
  | 'clash_move'
  | 'clash_swap'
  | 'clash_reassign'
  | 'kicd_fill'
  | 'kicd_rebalance'
  | 'workload_transfer'
  | 'spacing_swap';

export interface AutoFixAction {
  kind: AutoFixActionKind;
  grade: string;
  day: DayKey;
  periodId: string;
  subj: string;
  description: string;
  toGrade?: string;
  toDay?: DayKey;
  toPeriodId?: string;
  fromTeacher?: string;
  toTeacher?: string;
}

export interface AutoOptimizeResult {
  nextSlots: SlotsMap;
  beforeAudit: TimetableAuditReport;
  afterAudit: TimetableAuditReport;
  scoreDelta: number;
  actions: AutoFixAction[];
  counts: {
    clashesFixed: number;
    kicdAdjusted: number;
    workloadsBalanced: number;
    spacingImproved: number;
  };
  unresolvedNotes: string[];
}

/**
 * Canonical mapping from short timetable subject codes to KICD learning area labels.
 */
const CODE_TO_KICD_LABEL: Record<string, string> = {
  ENG: 'English',
  ENGLISH: 'English',
  KIS: 'Kiswahili/KSL',
  KSL: 'Kiswahili/KSL',
  KISWAHILI: 'Kiswahili/KSL',
  MAT: 'Mathematics',
  MATH: 'Mathematics',
  MATHS: 'Mathematics',
  MATHEMATICS: 'Mathematics',
  CRE: 'Religious Education',
  IRE: 'Religious Education',
  HRE: 'Religious Education',
  RE: 'Religious Education',
  'RELIGIOUS EDUCATION': 'Religious Education',
  SCI: 'Science and Technology',
  SCITECH: 'Science and Technology',
  'SCIENCE AND TECHNOLOGY': 'Science and Technology',
  ISC: 'Integrated Science',
  INT: 'Integrated Science',
  INTSCI: 'Integrated Science',
  'INTEGRATED SCIENCE': 'Integrated Science',
  AGR: 'Agriculture',
  AGRI: 'Agriculture',
  AGRICULTURE: 'Agriculture',
  'AGR & NUT': 'Agriculture',
  SST: 'Social Studies',
  'SOCIAL STUDIES': 'Social Studies',
  CA: 'Creative Arts',
  ART: 'Creative Arts',
  PHE: 'Creative Arts',
  MUSIC: 'Creative Arts',
  'CREATIVE ARTS': 'Creative Arts',
  CAS: 'Creative Arts and Sports',
  'CREATIVE ARTS AND SPORTS': 'Creative Arts and Sports',
  PRT: 'Pre-Technical Studies',
  PT: 'Pre-Technical Studies',
  PRETECH: 'Pre-Technical Studies',
  'PRE-TECHNICAL STUDIES': 'Pre-Technical Studies',
  PPI: 'PPI',
  IND: 'Indigenous Language',
  ENV: 'Environmental Activities',
};

const KICD_LABEL_TO_DEFAULT_CODE: Record<TimetableLevel, Record<string, string>> = {
  upper: {
    English: 'ENG',
    'Kiswahili/KSL': 'KIS',
    Mathematics: 'MAT',
    'Religious Education': 'CRE',
    'Science and Technology': 'SCI',
    Agriculture: 'AGR',
    'Social Studies': 'SST',
    'Creative Arts': 'CA',
    PPI: 'PPI',
  },
  jss: {
    English: 'ENG',
    'Kiswahili/KSL': 'KIS',
    Mathematics: 'MAT',
    'Religious Education': 'CRE',
    'Social Studies': 'SST',
    'Integrated Science': 'ISC',
    'Pre-Technical Studies': 'PRT',
    Agriculture: 'AGR',
    'Creative Arts and Sports': 'CAS',
    PPI: 'PPI',
  },
};

const CORE_COGNITIVE_AREAS = new Set(['Mathematics', 'English', 'Kiswahili/KSL', 'Integrated Science', 'Science and Technology']);
const PRACTICAL_CODES = new Set(['CAS', 'CA', 'ART', 'PHE', 'PRT', 'AGR', 'MUSIC']);

export function resolveKicdAreaForSubjectCode(
  code: string,
  level: TimetableLevel
): string {
  const clean = (code || '').trim().toUpperCase();
  if (!clean) return 'Other';
  const mapped = CODE_TO_KICD_LABEL[clean];
  if (mapped) {
    if (level === 'jss' && mapped === 'Creative Arts') return 'Creative Arts and Sports';
    if (level === 'upper' && mapped === 'Creative Arts and Sports') return 'Creative Arts';
    if (level === 'jss' && mapped === 'Science and Technology') return 'Integrated Science';
    if (level === 'upper' && mapped === 'Integrated Science') return 'Science and Technology';
    return mapped;
  }
  return clean;
}

function getDefaultCodeForArea(area: string, level: TimetableLevel): string {
  return KICD_LABEL_TO_DEFAULT_CODE[level][area] ?? area.slice(0, 3).toUpperCase();
}

/**
 * Kenyan MoE / TSC weekly teaching load guidelines used for transparent rating.
 * - Primary / Upper Primary: typical 25–30 lessons/wk (35 min), cap 32.
 * - Junior School (JSS) / Mixed: typical 20–27 lessons/wk (40 min), cap 28.
 */
function getTscBenchmark(levelScope: 'upper' | 'jss' | 'both'): {
  targetMin: number;
  targetMax: number;
  hardCap: number;
  maxDaily: number;
} {
  if (levelScope === 'upper') {
    return { targetMin: 22, targetMax: 30, hardCap: 32, maxDaily: 7 };
  }
  return { targetMin: 18, targetMax: 27, hardCap: 28, maxDaily: 6 };
}

function buildTeacherKey(cell: { teacherId?: string; teacher?: string }): string {
  if (cell.teacherId?.trim()) return `id:${cell.teacherId.trim()}`;
  if (cell.teacher?.trim()) return `name:${cell.teacher.trim().toLowerCase()}`;
  return '';
}

function findGradeKeyInSlots(slotsMap: SlotsMap, grade: string): string | undefined {
  return Object.keys(slotsMap).find((k) => gradesMatch(k, grade));
}

function removeSlotAt(slotsMap: SlotsMap, gradeKey: string, day: DayKey, periodId: string): void {
  if (!slotsMap[gradeKey]?.[day]) return;
  delete slotsMap[gradeKey][day][periodId];
  if (Object.keys(slotsMap[gradeKey][day]).length === 0) delete slotsMap[gradeKey][day];
  if (Object.keys(slotsMap[gradeKey]).length === 0) delete slotsMap[gradeKey];
}

function setSlotAt(
  slotsMap: SlotsMap,
  gradeKey: string,
  day: DayKey,
  periodId: string,
  slot: TimetableSlotData
): void {
  if (!slotsMap[gradeKey]) slotsMap[gradeKey] = {};
  if (!slotsMap[gradeKey][day]) slotsMap[gradeKey][day] = {};
  slotsMap[gradeKey][day][periodId] = slot;
}

function countTeacherWeeklyLessons(
  slotsMap: SlotsMap,
  teacherId: string,
  teacherName: string
): number {
  const cleanId = teacherId.trim();
  const cleanName = teacherName.trim().toLowerCase();
  if (!cleanId && !cleanName) return 0;
  let total = 0;
  for (const dayObj of Object.values(slotsMap)) {
    for (const day of DAYS) {
      const pMap = dayObj[day];
      if (!pMap) continue;
      for (const cell of Object.values(pMap)) {
        if (!cell) continue;
        const idHit = Boolean(cleanId && cell.teacherId && cell.teacherId === cleanId);
        const nameHit = Boolean(
          (!cleanId || !cell.teacherId) &&
            cleanName &&
            (cell.teacher || '').trim().toLowerCase() === cleanName
        );
        if (idHit || nameHit) total += 1;
      }
    }
  }
  return total;
}

function computeTeacherWorkloads(
  slotsMap: SlotsMap,
  periodsByLevel: PeriodsByLevel,
  teachers: ReadonlyArray<UserProfile>
): TeacherWorkloadMetric[] {
  interface LessonItem {
    day: DayKey;
    startMin: number;
    endMin: number;
    periodId: string;
    grade: string;
    level: TimetableLevel;
    subj: string;
  }

  const teacherById = new Map<string, UserProfile>();
  const teacherByName = new Map<string, UserProfile>();
  for (const t of teachers) {
    teacherById.set(t.id, t);
    if (t.name?.trim()) teacherByName.set(t.name.trim().toLowerCase(), t);
    if (t.username?.trim()) teacherByName.set(t.username.trim().toLowerCase(), t);
  }

  const buckets = new Map<
    string,
    {
      teacherId: string;
      teacherName: string;
      tsc?: string | null;
      lessons: LessonItem[];
    }
  >();

  for (const [gKey, dayObj] of Object.entries(slotsMap)) {
    const gradeLabel = formatGradeLabel(gKey) || gKey;
    const level = getLevelForGrade(gKey);
    for (const day of DAYS) {
      const pMap = dayObj[day];
      if (!pMap) continue;
      for (const [periodId, cell] of Object.entries(pMap)) {
        if (!cell) continue;
        const key = buildTeacherKey(cell);
        if (!key) continue;

        const profile =
          (cell.teacherId ? teacherById.get(cell.teacherId) : undefined) ??
          (cell.teacher ? teacherByName.get(cell.teacher.trim().toLowerCase()) : undefined);

        const canonicalKey = profile ? `id:${profile.id}` : key;
        const existing = buckets.get(canonicalKey) ?? {
          teacherId: profile?.id ?? cell.teacherId ?? '',
          teacherName: profile?.name || profile?.username || cell.teacher || 'Assigned teacher',
          tsc: profile?.tsc ?? null,
          lessons: [],
        };

        const period = resolvePeriodForGrade(gKey, periodId, periodsByLevel);
        existing.lessons.push({
          day,
          startMin: period ? parseTimeMinutes(period.start) : Number.MAX_SAFE_INTEGER,
          endMin: period ? parseTimeMinutes(period.end) : Number.MAX_SAFE_INTEGER,
          periodId,
          grade: gradeLabel,
          level,
          subj: (cell.subj || '').trim().toUpperCase(),
        });
        buckets.set(canonicalKey, existing);
      }
    }
  }

  const metrics: TeacherWorkloadMetric[] = [];
  for (const [teacherKey, info] of buckets.entries()) {
    const levels = new Set(info.lessons.map((l) => l.level));
    const levelScope: 'upper' | 'jss' | 'both' =
      levels.size === 2 ? 'both' : levels.has('upper') ? 'upper' : 'jss';
    const bench = getTscBenchmark(levelScope);
    const weeklyLessons = info.lessons.length;

    let maxConsecutive = 0;
    let peakDailyLessons = 0;
    let peakDay: DayKey | null = null;
    let daysActive = 0;

    for (const day of DAYS) {
      const dayLessons = info.lessons
        .filter((l) => l.day === day)
        .sort((a, b) => a.startMin - b.startMin);
      if (dayLessons.length === 0) continue;
      daysActive += 1;
      if (dayLessons.length > peakDailyLessons) {
        peakDailyLessons = dayLessons.length;
        peakDay = day;
      }

      let streak = 1;
      for (let i = 1; i < dayLessons.length; i += 1) {
        const prev = dayLessons[i - 1];
        const curr = dayLessons[i];
        const gap =
          prev.endMin !== Number.MAX_SAFE_INTEGER && curr.startMin !== Number.MAX_SAFE_INTEGER
            ? curr.startMin - prev.endMin
            : 99;
        if (gap >= 0 && gap <= 5) {
          streak += 1;
        } else {
          streak = 1;
        }
        if (streak > maxConsecutive) maxConsecutive = streak;
      }
      if (maxConsecutive === 0) maxConsecutive = 1;
    }

    const rating: WorkloadRating =
      weeklyLessons > bench.hardCap
        ? 'overloaded'
        : weeklyLessons > bench.targetMax
        ? 'heavy'
        : weeklyLessons < bench.targetMin
        ? 'underloaded'
        : 'optimal';

    const flags: string[] = [];
    if (rating === 'overloaded') {
      flags.push(`Exceeds TSC cap (${weeklyLessons}/${bench.hardCap} lessons)`);
    } else if (rating === 'heavy') {
      flags.push(`Above optimal range (${weeklyLessons}/${bench.targetMax} lessons)`);
    }
    if (maxConsecutive >= 4) {
      flags.push(`${maxConsecutive} back-to-back lessons without break`);
    }
    if (peakDailyLessons > bench.maxDaily && peakDay) {
      flags.push(`Heavy day on ${peakDay} (${peakDailyLessons} lessons)`);
    }

    metrics.push({
      teacherKey,
      teacherId: info.teacherId,
      teacherName: info.teacherName,
      tsc: info.tsc,
      levelScope,
      weeklyLessons,
      targetMin: bench.targetMin,
      targetMax: bench.targetMax,
      hardCap: bench.hardCap,
      rating,
      maxConsecutive,
      peakDailyLessons,
      peakDay,
      daysActive,
      subjects: Array.from(new Set(info.lessons.map((l) => l.subj))).sort(),
      grades: Array.from(new Set(info.lessons.map((l) => l.grade))).sort(),
      flags,
    });
  }

  return metrics.sort((a, b) => b.weeklyLessons - a.weeklyLessons || a.teacherName.localeCompare(b.teacherName));
}

function getAllocationForGrade(
  grade: string,
  schoolSettings?: Record<string, unknown> | null
): KicdLevelAllocation | null {
  const key = getKicdLevelKey(grade);
  if (!key) return null;
  const allocs = getSchoolKicdAllocations(schoolSettings);
  return allocs[key]?.configured ? allocs[key] : null;
}

/**
 * Rates the entire school timetable against:
 * 1. Cross-level teacher clashes (Upper Primary ↔ JSS real-clock overlap)
 * 2. TSC weekly/daily/consecutive workload benchmarks
 * 3. KICD weekly subject lesson allocations
 * 4. Daily distribution & learner fatigue spacing
 */
export function auditTimetableCompliance(params: {
  slotsMap: SlotsMap;
  periodsByLevel: PeriodsByLevel;
  clubConfig: ClubConfig;
  teachers: ReadonlyArray<UserProfile>;
  grades?: ReadonlyArray<string>;
  schoolSettings?: Record<string, unknown> | null;
}): TimetableAuditReport {
  const clashes = listCrossLevelClashPairs(params.slotsMap, params.periodsByLevel);
  const crossLevelClashCount = clashes.filter((c) => c.crossLevel).length;
  const workloads = computeTeacherWorkloads(params.slotsMap, params.periodsByLevel, params.teachers);
  const overloadedTeachers = workloads.filter((w) => w.rating === 'overloaded');
  const heavyTeachers = workloads.filter((w) => w.rating === 'heavy');

  const gradeList =
    params.grades && params.grades.length > 0
      ? params.grades.map((g) => formatGradeLabel(g) || g)
      : Object.keys(params.slotsMap)
          .map((g) => formatGradeLabel(g) || g)
          .sort();

  const uniqueGrades = Array.from(new Set(gradeList));
  const gradeReports: GradeComplianceReport[] = [];
  let totalEmptySlots = 0;
  let totalSameDayRepeats = 0;
  let totalUnderAllocated = 0;
  let totalOverAllocated = 0;
  let totalLateCore = 0;

  for (const grade of uniqueGrades) {
    const level = getLevelForGrade(grade);
    const levelPeriods = params.periodsByLevel[level];
    const teachingPeriods = levelPeriods.filter((p) => !isNonTeachingPeriod(p));
    const gradeKey = findGradeKeyInSlots(params.slotsMap, grade);
    const gradeSlots = gradeKey ? params.slotsMap[gradeKey] ?? {} : {};
    const alloc = getAllocationForGrade(grade, params.schoolSettings);

    const areaCounts = new Map<string, number>();
    let totalScheduled = 0;
    let emptyTeachingSlots = 0;
    const sameDayRepeats: Array<{ day: DayKey; subj: string; count: number }> = [];
    let lateCoreCount = 0;

    // Identify afternoon teaching periods (starting 14:00 or later)
    const lateIds = new Set(
      teachingPeriods
        .filter((p) => parseTimeMinutes(p.start) >= 14 * 60)
        .map((p) => p.id)
    );

    for (const day of DAYS) {
      const daySlots = gradeSlots[day] ?? {};
      const daySubjCount = new Map<string, number>();

      for (const p of teachingPeriods) {
        if (isClubCell(p, day, params.clubConfig, level)) continue;
        const cell = daySlots[p.id];
        if (!cell) {
          emptyTeachingSlots += 1;
          continue;
        }
        totalScheduled += 1;
        const code = (cell.subj || '').trim().toUpperCase();
        const area = resolveKicdAreaForSubjectCode(code, level);
        areaCounts.set(area, (areaCounts.get(area) ?? 0) + 1);
        daySubjCount.set(code, (daySubjCount.get(code) ?? 0) + 1);

        if (lateIds.has(p.id) && CORE_COGNITIVE_AREAS.has(area)) {
          lateCoreCount += 1;
        }
      }

      for (const [subj, count] of daySubjCount.entries()) {
        // Practical subjects may legitimately run as a double lesson (2). Flag >2 always, or >1 for non-practical if >=2
        const isPractical = PRACTICAL_CODES.has(subj);
        if ((isPractical && count >= 3) || (!isPractical && count >= 2)) {
          sameDayRepeats.push({ day, subj, count });
        }
      }
    }

    totalEmptySlots += emptyTeachingSlots;
    totalSameDayRepeats += sameDayRepeats.length;
    totalLateCore += lateCoreCount;

    const subjectRows: KicdSubjectComplianceRow[] = [];
    const seenAreas = new Set<string>();

    if (alloc) {
      for (const [area, target] of Object.entries(alloc.subjects)) {
        seenAreas.add(area);
        const actual = areaCounts.get(area) ?? 0;
        const delta = actual - target;
        const status: KicdSubjectComplianceRow['status'] =
          actual === 0 && target > 0
            ? 'missing'
            : delta < 0
            ? 'under'
            : delta > 0
            ? 'over'
            : 'met';
        if (status === 'under' || status === 'missing') totalUnderAllocated += Math.abs(delta);
        if (status === 'over') totalOverAllocated += delta;

        subjectRows.push({
          code: getDefaultCodeForArea(area, level),
          learningArea: area,
          targetPerWeek: target,
          actualPerWeek: actual,
          delta,
          status,
        });
      }
    }

    for (const [area, actual] of areaCounts.entries()) {
      if (seenAreas.has(area)) continue;
      subjectRows.push({
        code: getDefaultCodeForArea(area, level),
        learningArea: area,
        targetPerWeek: 0,
        actualPerWeek: actual,
        delta: actual,
        status: alloc ? 'over' : 'met',
      });
      if (alloc) totalOverAllocated += actual;
    }

    const totalTargetAbs = subjectRows.reduce((sum, r) => sum + r.targetPerWeek, 0);
    const totalDiffAbs = subjectRows.reduce((sum, r) => sum + Math.abs(r.delta), 0);
    const compliancePct =
      totalTargetAbs > 0
        ? Math.max(0, Math.round((1 - totalDiffAbs / (totalTargetAbs * 1.25)) * 100))
        : totalScheduled > 0
        ? 100
        : 0;

    gradeReports.push({
      grade,
      level,
      lessonMinutesTarget: alloc?.lessonMinutes ?? (level === 'upper' ? 35 : 40),
      weeklyTotalTarget: alloc?.weeklyTotalInclPpi ?? null,
      totalScheduled,
      emptyTeachingSlots,
      subjects: subjectRows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.learningArea.localeCompare(b.learningArea)),
      sameDayRepeats,
      lateCoreCount,
      compliancePct,
    });
  }

  // Score calculation (100 points total)
  // 1. Clash-Free: 35 pts
  const clashPenalty = clashes.reduce((sum, c) => sum + (c.crossLevel ? 9 : 6), 0);
  const clashFree = clashes.length === 0 ? 35 : Math.max(0, 35 - clashPenalty);

  // 2. TSC Workload Balance: 25 pts
  let workloadPenalty = 0;
  for (const w of workloads) {
    if (w.rating === 'overloaded') workloadPenalty += 6 + Math.min(4, w.weeklyLessons - w.hardCap);
    else if (w.rating === 'heavy') workloadPenalty += 2.5;
    if (w.maxConsecutive >= 4) workloadPenalty += 2;
    if (w.peakDailyLessons > getTscBenchmark(w.levelScope).maxDaily) workloadPenalty += 1.5;
  }
  const workloadBalance = Math.max(0, Math.round(25 - workloadPenalty));

  // 3. KICD Subject Allocation Compliance: 25 pts
  const avgKicdPct =
    gradeReports.length > 0
      ? gradeReports.reduce((sum, g) => sum + g.compliancePct, 0) / gradeReports.length
      : 100;
  const kicdCompliance = Math.max(0, Math.min(25, Math.round((avgKicdPct / 100) * 25)));

  // 4. Distribution & Fatigue Spacing: 15 pts
  const spacingPenalty =
    totalSameDayRepeats * 1.5 +
    Math.min(6, totalLateCore * 0.4) +
    Math.min(4, totalEmptySlots * 0.25);
  const distribution = Math.max(0, Math.round(15 - spacingPenalty));

  const overallScore = Math.max(0, Math.min(100, clashFree + workloadBalance + kicdCompliance + distribution));

  const ratingLabel: TimetableRatingLabel =
    clashes.length > 0
      ? 'Critical Clashes'
      : overallScore >= 88
      ? 'Exemplary'
      : overallScore >= 72
      ? 'Compliant'
      : 'Needs Balancing';

  const summaryNotes: string[] = [];
  if (clashes.length > 0) {
    summaryNotes.push(
      `${clashes.length} double-booked teacher clash${clashes.length === 1 ? '' : 'es'} (${crossLevelClashCount} across Upper Primary & JSS).`
    );
  } else {
    summaryNotes.push('Zero teacher clashes across real bell times.');
  }
  if (overloadedTeachers.length > 0) {
    summaryNotes.push(
      `${overloadedTeachers.length} teacher${overloadedTeachers.length === 1 ? '' : 's'} exceed TSC weekly cap (${overloadedTeachers.map((t) => `${t.teacherName}: ${t.weeklyLessons}`).join(', ')}).`
    );
  } else if (heavyTeachers.length > 0) {
    summaryNotes.push(`${heavyTeachers.length} teacher${heavyTeachers.length === 1 ? '' : 's'} are slightly above optimal weekly range.`);
  }
  if (totalUnderAllocated > 0) {
    summaryNotes.push(`${totalUnderAllocated} lesson slot${totalUnderAllocated === 1 ? '' : 's'} below KICD weekly subject targets.`);
  }
  if (totalSameDayRepeats > 0) {
    summaryNotes.push(`${totalSameDayRepeats} same-day repeated subject block${totalSameDayRepeats === 1 ? '' : 's'} can be spread more evenly.`);
  }

  return {
    overallScore,
    ratingLabel,
    scores: {
      clashFree,
      workloadBalance,
      kicdCompliance,
      distribution,
    },
    clashCount: clashes.length,
    crossLevelClashCount,
    clashes,
    workloads,
    overloadedTeachers,
    heavyTeachers,
    grades: gradeReports,
    totalEmptySlots,
    totalSameDayRepeats,
    totalUnderAllocated,
    totalOverAllocated,
    summaryNotes,
  };
}

/**
 * Autonomous multi-phase timetable optimizer aligned with KICD, TSC & MoE guidelines.
 * Phase 1: Resolve cross-level clashes via direct move, 2-slot swap, or qualified teacher reassignment.
 * Phase 2: Fill empty slots & rebalance over/under-allocated subjects toward KICD weekly targets.
 * Phase 3: Rebalance overloaded teachers (above TSC cap / 4+ consecutive lessons) using free eligible staff.
 * Phase 4: Smooth same-day repeated non-practical subjects without creating any new clash.
 */
export function autoOptimizeTimetable(params: {
  slotsMap: SlotsMap;
  periodsByLevel: PeriodsByLevel;
  clubConfig: ClubConfig;
  teachers: ReadonlyArray<UserProfile>;
  grades?: ReadonlyArray<string>;
  schoolSettings?: Record<string, unknown> | null;
}): AutoOptimizeResult {
  const beforeAudit = auditTimetableCompliance(params);
  const nextSlots: SlotsMap = structuredClone(params.slotsMap);
  const actions: AutoFixAction[] = [];
  const unresolvedNotes: string[] = [];

  const targetGrades =
    params.grades && params.grades.length > 0
      ? params.grades.map((g) => formatGradeLabel(g) || g)
      : Object.keys(nextSlots)
          .map((g) => formatGradeLabel(g) || g)
          .sort();

  const pickBestFreeEligibleTeacher = (
    grade: string,
    subj: string,
    day: DayKey,
    period: TimetablePeriod,
    excludeTeacherId?: string
  ): UserProfile | null => {
    const eligible = getEligibleTeachersForGradeSubject(params.teachers, grade, subj);
    if (eligible.length === 0) return null;

    const candidates = eligible
      .filter((t) => t.id !== excludeTeacherId)
      .filter(
        (t) =>
          findCrossLevelTeacherClashes(
            nextSlots,
            params.periodsByLevel,
            day,
            grade,
            period,
            t.id,
            t.name || t.username
          ).length === 0
      )
      .map((t) => ({
        teacher: t,
        load: countTeacherWeeklyLessons(nextSlots, t.id, t.name || t.username),
      }))
      .sort((a, b) => a.load - b.load);

    return candidates[0]?.teacher ?? null;
  };

  // --- PHASE 1: Autonomous Clash Resolution (Move -> Swap -> Reassign) ---
  const unfixablePairs = new Set<string>();
  for (let step = 0; step < 300; step += 1) {
    const pairs = listCrossLevelClashPairs(nextSlots, params.periodsByLevel);
    const pair = pairs.find((p) => !unfixablePairs.has(p.id));
    if (!pair) break;

    const tryDirectMove = (target: typeof pair.b): boolean => {
      const levelPeriods = params.periodsByLevel[target.level];
      const gKey = findGradeKeyInSlots(nextSlots, target.grade) ?? target.gradeKey;
      const subjUpper = (target.slot.subj || '').trim().toUpperCase();
      const tId = target.slot.teacherId || '';
      const tName = target.slot.teacher || '';

      const options: Array<{ day: DayKey; period: TimetablePeriod; sameSubjToday: boolean; isMorning: boolean }> = [];
      for (const day of DAYS) {
        const daySlots = nextSlots[gKey]?.[day] ?? {};
        const sameSubjToday = Object.values(daySlots).some(
          (s) => s && (s.subj || '').trim().toUpperCase() === subjUpper
        );
        for (const p of levelPeriods) {
          if (isNonTeachingPeriod(p)) continue;
          if (isClubCell(p, day, params.clubConfig, target.level)) continue;
          if (day === pair.day && p.id === target.periodId) continue;
          if (daySlots[p.id]) continue;
          if (
            findCrossLevelTeacherClashes(nextSlots, params.periodsByLevel, day, target.grade, p, tId, tName).length === 0
          ) {
            options.push({
              day,
              period: p,
              sameSubjToday,
              isMorning: parseTimeMinutes(p.start) < 13 * 60,
            });
          }
        }
      }

      if (options.length === 0) return false;
      const area = resolveKicdAreaForSubjectCode(subjUpper, target.level);
      const preferMorning = CORE_COGNITIVE_AREAS.has(area);

      options.sort((a, b) => {
        if (a.sameSubjToday !== b.sameSubjToday) return a.sameSubjToday ? 1 : -1;
        if (preferMorning && a.isMorning !== b.isMorning) return a.isMorning ? -1 : 1;
        const dA = Math.abs(DAYS.indexOf(a.day) - DAYS.indexOf(pair.day));
        const dB = Math.abs(DAYS.indexOf(b.day) - DAYS.indexOf(pair.day));
        if (dA !== dB) return dA - dB;
        return parseTimeMinutes(a.period.start) - parseTimeMinutes(b.period.start);
      });

      const chosen = options[0];
      removeSlotAt(nextSlots, gKey, pair.day, target.periodId);
      setSlotAt(nextSlots, gKey, chosen.day, chosen.period.id, target.slot);
      actions.push({
        kind: 'clash_move',
        grade: target.grade,
        day: pair.day,
        periodId: target.periodId,
        toDay: chosen.day,
        toPeriodId: chosen.period.id,
        subj: target.slot.subj,
        description: `Moved ${target.grade} ${target.slot.subj} (${target.slot.teacher || 'Staff'}) from ${pair.day} to ${chosen.day} to resolve clash.`,
      });
      return true;
    };

    const trySwapWithAnotherLesson = (target: typeof pair.b): boolean => {
      const levelPeriods = params.periodsByLevel[target.level];
      const gKey = findGradeKeyInSlots(nextSlots, target.grade) ?? target.gradeKey;
      const srcPeriod = resolvePeriodForGrade(gKey, target.periodId, params.periodsByLevel);
      if (!srcPeriod) return false;
      const srcTeacherId = target.slot.teacherId || '';
      const srcTeacherName = target.slot.teacher || '';

      for (const day of DAYS) {
        const daySlots = nextSlots[gKey]?.[day] ?? {};
        for (const p of levelPeriods) {
          if (isNonTeachingPeriod(p)) continue;
          if (isClubCell(p, day, params.clubConfig, target.level)) continue;
          if (day === pair.day && p.id === target.periodId) continue;
          const other = daySlots[p.id];
          if (!other) continue;

          // Temporarily remove both to test clash-free swap
          const savedTarget = target.slot;
          const savedOther = other;
          removeSlotAt(nextSlots, gKey, pair.day, target.periodId);
          removeSlotAt(nextSlots, gKey, day, p.id);

          const targetHits = findCrossLevelTeacherClashes(
            nextSlots,
            params.periodsByLevel,
            day,
            target.grade,
            p,
            srcTeacherId,
            srcTeacherName
          );
          const otherHits = findCrossLevelTeacherClashes(
            nextSlots,
            params.periodsByLevel,
            pair.day,
            target.grade,
            srcPeriod,
            savedOther.teacherId || '',
            savedOther.teacher || ''
          );

          if (targetHits.length === 0 && otherHits.length === 0) {
            setSlotAt(nextSlots, gKey, day, p.id, savedTarget);
            setSlotAt(nextSlots, gKey, pair.day, target.periodId, savedOther);
            actions.push({
              kind: 'clash_swap',
              grade: target.grade,
              day: pair.day,
              periodId: target.periodId,
              toDay: day,
              toPeriodId: p.id,
              subj: savedTarget.subj,
              description: `Swapped ${target.grade} ${savedTarget.subj} (${pair.day}) with ${savedOther.subj} (${day}) to resolve clash cleanly.`,
            });
            return true;
          }

          // Revert
          setSlotAt(nextSlots, gKey, pair.day, target.periodId, savedTarget);
          setSlotAt(nextSlots, gKey, day, p.id, savedOther);
        }
      }
      return false;
    };

    const tryReassignTeacher = (target: typeof pair.b): boolean => {
      const p = resolvePeriodForGrade(target.gradeKey, target.periodId, params.periodsByLevel);
      if (!p) return false;
      const substitute = pickBestFreeEligibleTeacher(
        target.grade,
        target.slot.subj,
        pair.day,
        p,
        target.slot.teacherId
      );
      if (!substitute) return false;

      const gKey = findGradeKeyInSlots(nextSlots, target.grade) ?? target.gradeKey;
      const oldTeacher = target.slot.teacher || 'Staff';
      setSlotAt(nextSlots, gKey, pair.day, target.periodId, {
        ...target.slot,
        teacherId: substitute.id,
        teacher: substitute.name || substitute.username,
      });
      actions.push({
        kind: 'clash_reassign',
        grade: target.grade,
        day: pair.day,
        periodId: target.periodId,
        subj: target.slot.subj,
        fromTeacher: oldTeacher,
        toTeacher: substitute.name || substitute.username,
        description: `Reassigned ${target.grade} ${target.slot.subj} (${pair.day}) from ${oldTeacher} to ${substitute.name || substitute.username} to eliminate clash.`,
      });
      return true;
    };

    if (
      tryDirectMove(pair.b) ||
      tryDirectMove(pair.a) ||
      trySwapWithAnotherLesson(pair.b) ||
      trySwapWithAnotherLesson(pair.a) ||
      tryReassignTeacher(pair.b) ||
      tryReassignTeacher(pair.a)
    ) {
      continue;
    }

    unfixablePairs.add(pair.id);
    unresolvedNotes.push(
      `Could not auto-resolve ${pair.teacherName} clash on ${pair.day} between ${pair.a.grade} (${pair.a.slot.subj}) and ${pair.b.grade} (${pair.b.slot.subj}) — no free slot or substitute teacher available.`
    );
  }

  // --- PHASE 2: KICD Weekly Allocation Balancing (fill empties + replace excess) ---
  for (const grade of targetGrades) {
    const alloc = getAllocationForGrade(grade, params.schoolSettings);
    if (!alloc) continue;
    const level = getLevelForGrade(grade);
    const levelPeriods = params.periodsByLevel[level].filter((p) => !isNonTeachingPeriod(p));
    const gKey = findGradeKeyInSlots(nextSlots, grade) ?? grade;

    const getAreaCounts = () => {
      const counts = new Map<string, number>();
      for (const day of DAYS) {
        const daySlots = nextSlots[gKey]?.[day] ?? {};
        for (const p of levelPeriods) {
          if (isClubCell(p, day, params.clubConfig, level)) continue;
          const cell = daySlots[p.id];
          if (!cell) continue;
          const area = resolveKicdAreaForSubjectCode(cell.subj, level);
          counts.set(area, (counts.get(area) ?? 0) + 1);
        }
      }
      return counts;
    };

    // 2a. Fill empty slots with most under-allocated KICD subjects first
    for (const day of DAYS) {
      for (const p of levelPeriods) {
        if (isClubCell(p, day, params.clubConfig, level)) continue;
        if (nextSlots[gKey]?.[day]?.[p.id]) continue;

        const counts = getAreaCounts();
        const deficits = Object.entries(alloc.subjects)
          .map(([area, target]) => ({ area, deficit: target - (counts.get(area) ?? 0) }))
          .filter((d) => d.deficit > 0)
          .sort((a, b) => b.deficit - a.deficit);

        if (deficits.length === 0) continue;

        // Prefer deficit subject not yet scheduled today
        const dayAreas = new Set(
          Object.values(nextSlots[gKey]?.[day] ?? {}).map((s) =>
            resolveKicdAreaForSubjectCode(s.subj, level)
          )
        );
        const ordered = [
          ...deficits.filter((d) => !dayAreas.has(d.area)),
          ...deficits.filter((d) => dayAreas.has(d.area)),
        ];

        for (const pick of ordered) {
          const code = getDefaultCodeForArea(pick.area, level);
          const teacher = pickBestFreeEligibleTeacher(grade, code, day, p);
          const anyEligible = getEligibleTeachersForGradeSubject(params.teachers, grade, code);
          if (anyEligible.length > 0 && !teacher) continue;

          setSlotAt(nextSlots, gKey, day, p.id, {
            subj: code,
            teacher: teacher ? teacher.name || teacher.username : undefined,
            teacherId: teacher ? teacher.id : undefined,
          });
          actions.push({
            kind: 'kicd_fill',
            grade,
            day,
            periodId: p.id,
            subj: code,
            toTeacher: teacher ? teacher.name || teacher.username : undefined,
            description: `Added ${grade} ${code} (${pick.area}) on ${day} to meet KICD weekly allocation.`,
          });
          break;
        }
      }
    }

    // 2b. Rebalance over-allocated subjects into under-allocated KICD subjects (clash-free only)
    for (let guard = 0; guard < 25; guard += 1) {
      const counts = getAreaCounts();
      const under = Object.entries(alloc.subjects)
        .map(([area, target]) => ({ area, delta: (counts.get(area) ?? 0) - target }))
        .filter((d) => d.delta < 0)
        .sort((a, b) => a.delta - b.delta);
      const over = Array.from(counts.entries())
        .map(([area, actual]) => ({ area, delta: actual - (alloc.subjects[area] ?? 0) }))
        .filter((d) => d.delta > 0)
        .sort((a, b) => b.delta - a.delta);

      if (under.length === 0 || over.length === 0) break;

      const targetArea = under[0].area;
      const excessArea = over[0].area;
      const targetCode = getDefaultCodeForArea(targetArea, level);

      // Find an occurrence of excessArea (preferring a day where excessArea repeats or targetArea is absent)
      let swapped = false;
      for (const day of DAYS) {
        const daySlots = nextSlots[gKey]?.[day] ?? {};
        const dayAreas = Object.values(daySlots).map((s) =>
          resolveKicdAreaForSubjectCode(s.subj, level)
        );
        if (dayAreas.includes(targetArea)) continue;
        for (const p of levelPeriods) {
          if (isClubCell(p, day, params.clubConfig, level)) continue;
          const cell = daySlots[p.id];
          if (!cell) continue;
          if (resolveKicdAreaForSubjectCode(cell.subj, level) !== excessArea) continue;

          const teacher = pickBestFreeEligibleTeacher(grade, targetCode, day, p);
          const anyEligible = getEligibleTeachersForGradeSubject(params.teachers, grade, targetCode);
          if (anyEligible.length > 0 && !teacher) continue;

          const oldSubj = cell.subj;
          setSlotAt(nextSlots, gKey, day, p.id, {
            subj: targetCode,
            teacher: teacher ? teacher.name || teacher.username : undefined,
            teacherId: teacher ? teacher.id : undefined,
          });
          actions.push({
            kind: 'kicd_rebalance',
            grade,
            day,
            periodId: p.id,
            subj: targetCode,
            description: `Balanced ${grade} on ${day}: replaced excess ${oldSubj} with ${targetCode} to align with KICD target.`,
          });
          swapped = true;
          break;
        }
        if (swapped) break;
      }
      if (!swapped) break;
    }
  }

  // --- PHASE 3: TSC Workload Rebalancing ---
  for (let pass = 0; pass < 20; pass += 1) {
    const workloads = computeTeacherWorkloads(nextSlots, params.periodsByLevel, params.teachers);
    const heavy = workloads.find((w) => w.rating === 'overloaded' || w.maxConsecutive >= 4);
    if (!heavy) break;

    let transferred = false;
    for (const [gKey, dayObj] of Object.entries(nextSlots)) {
      const gradeLabel = formatGradeLabel(gKey) || gKey;
      for (const day of DAYS) {
        const pMap = dayObj[day];
        if (!pMap) continue;
        for (const [pId, cell] of Object.entries(pMap)) {
          if (!cell) continue;
          const same =
            (heavy.teacherId && cell.teacherId === heavy.teacherId) ||
            (!heavy.teacherId && (cell.teacher || '').trim().toLowerCase() === heavy.teacherName.trim().toLowerCase());
          if (!same) continue;

          const p = resolvePeriodForGrade(gKey, pId, params.periodsByLevel);
          if (!p) continue;
          const sub = pickBestFreeEligibleTeacher(gradeLabel, cell.subj, day, p, heavy.teacherId);
          if (!sub) continue;

          const subLoad = countTeacherWeeklyLessons(nextSlots, sub.id, sub.name || sub.username);
          if (subLoad + 2 > heavy.weeklyLessons) continue;

          setSlotAt(nextSlots, gKey, day, pId, {
            ...cell,
            teacherId: sub.id,
            teacher: sub.name || sub.username,
          });
          actions.push({
            kind: 'workload_transfer',
            grade: gradeLabel,
            day,
            periodId: pId,
            subj: cell.subj,
            fromTeacher: heavy.teacherName,
            toTeacher: sub.name || sub.username,
            description: `Transferred ${gradeLabel} ${cell.subj} (${day}) from ${heavy.teacherName} (${heavy.weeklyLessons}→${heavy.weeklyLessons - 1}) to ${sub.name || sub.username} (${subLoad}→${subLoad + 1}) for TSC load balance.`,
          });
          transferred = true;
          break;
        }
        if (transferred) break;
      }
      if (transferred) break;
    }
    if (!transferred) break;
  }

  // --- PHASE 4: Same-Day Repeat Smoothing ---
  for (const grade of targetGrades) {
    const level = getLevelForGrade(grade);
    const levelPeriods = params.periodsByLevel[level].filter((p) => !isNonTeachingPeriod(p));
    const gKey = findGradeKeyInSlots(nextSlots, grade);
    if (!gKey) continue;

    for (let guard = 0; guard < 15; guard += 1) {
      let improved = false;
      for (const day of DAYS) {
        const daySlots = nextSlots[gKey]?.[day] ?? {};
        const counts = new Map<string, string[]>();
        for (const p of levelPeriods) {
          const cell = daySlots[p.id];
          if (!cell || isClubCell(p, day, params.clubConfig, level)) continue;
          const code = (cell.subj || '').trim().toUpperCase();
          const list = counts.get(code) ?? [];
          list.push(p.id);
          counts.set(code, list);
        }

        for (const [subjCode, pIds] of counts.entries()) {
          const isPractical = PRACTICAL_CODES.has(subjCode);
          if ((isPractical && pIds.length < 3) || (!isPractical && pIds.length < 2)) continue;

          const srcPid = pIds[pIds.length - 1];
          const srcPeriod = resolvePeriodForGrade(gKey, srcPid, params.periodsByLevel);
          const srcCell = daySlots[srcPid];
          if (!srcPeriod || !srcCell) continue;

          // Try swapping with a lesson on a day that does NOT have subjCode
          for (const altDay of DAYS) {
            if (altDay === day) continue;
            const altSlots = nextSlots[gKey]?.[altDay] ?? {};
            const altSubjs = new Set(
              Object.values(altSlots).map((s) => (s.subj || '').trim().toUpperCase())
            );
            if (altSubjs.has(subjCode)) continue;

            for (const altPeriod of levelPeriods) {
              if (isClubCell(altPeriod, altDay, params.clubConfig, level)) continue;
              const altCell = altSlots[altPeriod.id];
              if (!altCell) continue;
              const altCode = (altCell.subj || '').trim().toUpperCase();
              const daySubjs = new Set(
                Object.values(daySlots).map((s) => (s.subj || '').trim().toUpperCase())
              );
              if (daySubjs.has(altCode)) continue;

              // Check clash-free swap
              removeSlotAt(nextSlots, gKey, day, srcPid);
              removeSlotAt(nextSlots, gKey, altDay, altPeriod.id);
              const hitA = findCrossLevelTeacherClashes(
                nextSlots,
                params.periodsByLevel,
                altDay,
                grade,
                altPeriod,
                srcCell.teacherId || '',
                srcCell.teacher || ''
              );
              const hitB = findCrossLevelTeacherClashes(
                nextSlots,
                params.periodsByLevel,
                day,
                grade,
                srcPeriod,
                altCell.teacherId || '',
                altCell.teacher || ''
              );

              if (hitA.length === 0 && hitB.length === 0) {
                setSlotAt(nextSlots, gKey, altDay, altPeriod.id, srcCell);
                setSlotAt(nextSlots, gKey, day, srcPid, altCell);
                actions.push({
                  kind: 'spacing_swap',
                  grade,
                  day,
                  periodId: srcPid,
                  toDay: altDay,
                  toPeriodId: altPeriod.id,
                  subj: srcCell.subj,
                  description: `Spread repeated ${grade} ${srcCell.subj} from ${day} to ${altDay} (swapped with ${altCell.subj}).`,
                });
                improved = true;
                break;
              }

              setSlotAt(nextSlots, gKey, day, srcPid, srcCell);
              setSlotAt(nextSlots, gKey, altDay, altPeriod.id, altCell);
            }
            if (improved) break;
          }
          if (improved) break;
        }
        if (improved) break;
      }
      if (!improved) break;
    }
  }

  const afterAudit = auditTimetableCompliance({
    ...params,
    slotsMap: nextSlots,
  });

  if (afterAudit.overloadedTeachers.length > 0) {
    unresolvedNotes.push(
      `${afterAudit.overloadedTeachers.length} teacher${afterAudit.overloadedTeachers.length === 1 ? '' : 's'} remain above TSC cap — add or assign qualified teachers in Staff Management to share the load.`
    );
  }
  if (afterAudit.totalUnderAllocated > 0) {
    unresolvedNotes.push(
      `${afterAudit.totalUnderAllocated} lesson slot${afterAudit.totalUnderAllocated === 1 ? '' : 's'} still short of KICD weekly totals — verify bell schedule periods or teacher subject assignments.`
    );
  }

  return {
    nextSlots,
    beforeAudit,
    afterAudit,
    scoreDelta: afterAudit.overallScore - beforeAudit.overallScore,
    actions,
    counts: {
      clashesFixed: actions.filter(
        (a) => a.kind === 'clash_move' || a.kind === 'clash_swap' || a.kind === 'clash_reassign'
      ).length,
      kicdAdjusted: actions.filter((a) => a.kind === 'kicd_fill' || a.kind === 'kicd_rebalance').length,
      workloadsBalanced: actions.filter((a) => a.kind === 'workload_transfer').length,
      spacingImproved: actions.filter((a) => a.kind === 'spacing_swap').length,
    },
    unresolvedNotes,
  };
}
