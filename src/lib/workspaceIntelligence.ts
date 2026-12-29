import type { DocRecord } from '../types/app';
import {
  addDaysIso,
  getKenyaPublicHolidays,
  parseIsoDateUtc,
  toIsoDateUtc,
  type TermCalendarStored,
} from './calendarHelpers';
import {
  extractGradeLearners,
  getExamMarksMap,
  getExamTimestamp,
  resolveGradeSubjects,
} from './resultsHelpers';
import { formatGradeLabel, getDocIdFromPath, gradesMatch } from './teachHelpers';

export type IntelligenceSeverity = 'high' | 'medium' | 'info';
export type IntelligenceCategory =
  | 'declining_performance'
  | 'incomplete_assessment'
  | 'attendance_concern'
  | 'upcoming_assessment'
  | 'calendar_clash'
  | 'missing_data';

export interface ActionableIntelligenceItem {
  id: string;
  severity: IntelligenceSeverity;
  category: IntelligenceCategory;
  /** IDENTIFY */
  identify: string;
  /** UNDERSTAND */
  understand: string;
  /** RECOMMEND */
  recommend: string;
  /** ACT */
  actionLabel: string;
  actionTarget:
    | 'interventions'
    | 'tuesday'
    | 'planner'
    | 'marks'
    | 'register'
    | 'wafula';
  /** FOLLOW UP */
  followUpHint: string;
  /** EVALUATE */
  evaluateMetric: string;
  learnerId?: string;
  learnerName?: string;
  subjectCode?: string;
  sourceRef: string;
  /** Strict safeguard: never auto-punish learners */
  requiresTeacherApproval: true;
}

export interface LearnerTrendSummary {
  learnerId: string;
  name: string;
  adm: string;
  latestExamTitle: string | null;
  latestAvgPct: number | null;
  previousExamTitle: string | null;
  previousAvgPct: number | null;
  deltaPct: number | null;
  missingSubjects: string[];
  bandLabel: string;
}

export interface ClassPerformanceSnapshot {
  grade: string;
  learnerCount: number;
  examCount: number;
  latestExamTitle: string | null;
  previousExamTitle: string | null;
  latestClassAvgPct: number | null;
  previousClassAvgPct: number | null;
  classDeltaPct: number | null;
  missingMarksTotal: number;
  learners: LearnerTrendSummary[];
  decliningLearners: LearnerTrendSummary[];
  incompleteLearners: LearnerTrendSummary[];
  hasDataGap: boolean;
}

/**
 * Computes real before/after progress evaluation for a learner intervention.
 */
export function evaluateInterventionDelta(params: {
  baselineScore: number | null | undefined;
  targetScore: number | null | undefined;
  postScore: number | null | undefined;
}): {
  delta: number | null;
  targetMet: boolean | null;
  label: string;
} {
  const base =
    typeof params.baselineScore === 'number' && Number.isFinite(params.baselineScore)
      ? params.baselineScore
      : null;
  const target =
    typeof params.targetScore === 'number' && Number.isFinite(params.targetScore)
      ? params.targetScore
      : null;
  const post =
    typeof params.postScore === 'number' && Number.isFinite(params.postScore)
      ? params.postScore
      : null;

  if (base === null || post === null) {
    return {
      delta: null,
      targetMet: null,
      label: 'Awaiting reassessment score',
    };
  }

  const delta = Math.round((post - base) * 10) / 10;
  const targetMet = target !== null ? post >= target : null;
  const signed = delta > 0 ? `+${delta}` : `${delta}`;
  if (delta > 0) {
    return {
      delta,
      targetMet,
      label: targetMet ? `Improved ${signed} pts (target met)` : `Improved ${signed} pts`,
    };
  }
  if (delta === 0) {
    return { delta, targetMet, label: 'No change (0 pts)' };
  }
  return { delta, targetMet, label: `Declined ${signed} pts — adjust support` };
}

/**
 * Analyses real exams & marks docs for a single grade to build period comparisons,
 * declining learners, and incomplete assessment lists. Never fabricates marks.
 */
export function computeClassPerformanceSnapshot(params: {
  grade: string;
  learnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  examDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
  markDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>;
}): ClassPerformanceSnapshot {
  const gradeLabel = formatGradeLabel(params.grade);
  const learners = extractGradeLearners(params.learnerDocs, gradeLabel);

  const relevantExams = [...params.examDocs]
    .filter((exam) => {
      const gList = Array.isArray(exam.body?.grades)
        ? exam.body.grades.map(String).filter(Boolean)
        : [];
      return gList.length === 0 || gList.some((eg) => gradesMatch(eg, gradeLabel));
    })
    .sort((a, b) => getExamTimestamp(b) - getExamTimestamp(a));

  const latestExam = relevantExams[0] ?? null;
  const prevExam = relevantExams[1] ?? null;

  const computeAvg = (
    examDoc: DocRecord<Record<string, unknown>> | null
  ): {
    title: string | null;
    subjects: string[];
    perLearner: Map<string, { avg: number | null; missing: string[] }>;
    classAvg: number | null;
    missingTotal: number;
  } => {
    if (!examDoc) {
      return { title: null, subjects: [], perLearner: new Map(), classAvg: null, missingTotal: 0 };
    }
    const examId = String(examDoc.body?.id ?? getDocIdFromPath(examDoc.path));
    const title = String(examDoc.body?.title ?? examId);
    const marksMap = getExamMarksMap(params.markDocs, examId);
    const subjects = resolveGradeSubjects(gradeLabel, learners, marksMap);
    const perLearner = new Map<string, { avg: number | null; missing: string[] }>();
    const validAvgs: number[] = [];
    let missingTotal = 0;

    for (const learner of learners) {
      const markDoc = marksMap.get(learner.id);
      const record =
        markDoc?.body?.v && typeof markDoc.body.v === 'object' && !Array.isArray(markDoc.body.v)
          ? (markDoc.body.v as Record<string, unknown>)
          : {};
      const scores: number[] = [];
      const missing: string[] = [];

      for (const subj of subjects) {
        const raw = record[subj];
        const num = typeof raw === 'number' ? raw : Number(raw);
        if (raw !== undefined && raw !== null && raw !== '' && Number.isFinite(num)) {
          scores.push(num);
        } else {
          missing.push(subj);
        }
      }

      missingTotal += missing.length;
      const avg =
        scores.length > 0
          ? Math.round((scores.reduce((acc, v) => acc + v, 0) / scores.length) * 10) / 10
          : null;
      if (avg !== null) validAvgs.push(avg);
      perLearner.set(learner.id, { avg, missing });
    }

    const classAvg =
      validAvgs.length > 0
        ? Math.round((validAvgs.reduce((acc, v) => acc + v, 0) / validAvgs.length) * 10) / 10
        : null;

    return { title, subjects, perLearner, classAvg, missingTotal };
  };

  const latest = computeAvg(latestExam);
  const previous = computeAvg(prevExam);

  const learnerSummaries: LearnerTrendSummary[] = learners.map((l) => {
    const cur = latest.perLearner.get(l.id) ?? { avg: null, missing: [] };
    const prev = previous.perLearner.get(l.id) ?? { avg: null, missing: [] };
    const deltaPct =
      cur.avg !== null && prev.avg !== null
        ? Math.round((cur.avg - prev.avg) * 10) / 10
        : null;
    const bandLabel =
      cur.avg === null
        ? 'No marks'
        : cur.avg >= 75
        ? 'EE'
        : cur.avg >= 55
        ? 'ME'
        : cur.avg >= 40
        ? 'AE'
        : 'BE';

    return {
      learnerId: l.id,
      name: l.name,
      adm: l.adm,
      latestExamTitle: latest.title,
      latestAvgPct: cur.avg,
      previousExamTitle: previous.title,
      previousAvgPct: prev.avg,
      deltaPct,
      missingSubjects: cur.missing,
      bandLabel,
    };
  });

  const decliningLearners = learnerSummaries
    .filter((l) => l.deltaPct !== null && l.deltaPct <= -5)
    .sort((a, b) => (a.deltaPct ?? 0) - (b.deltaPct ?? 0));

  const incompleteLearners = learnerSummaries
    .filter((l) => l.missingSubjects.length > 0)
    .sort((a, b) => b.missingSubjects.length - a.missingSubjects.length);

  const classDeltaPct =
    latest.classAvg !== null && previous.classAvg !== null
      ? Math.round((latest.classAvg - previous.classAvg) * 10) / 10
      : null;

  return {
    grade: gradeLabel,
    learnerCount: learners.length,
    examCount: relevantExams.length,
    latestExamTitle: latest.title,
    previousExamTitle: previous.title,
    latestClassAvgPct: latest.classAvg,
    previousClassAvgPct: previous.classAvg,
    classDeltaPct,
    missingMarksTotal: latest.missingTotal,
    learners: learnerSummaries,
    decliningLearners,
    incompleteLearners,
    hasDataGap: relevantExams.length === 0 || latest.classAvg === null,
  };
}

export interface PlannerEventLike {
  id: string;
  title: string;
  category: string;
  start_date: string;
  end_date: string;
}

export interface CalendarClashResult {
  hasClash: boolean;
  reasons: string[];
  suggestedAlternatives: string[];
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Checks a candidate planner event date range against:
 * - Kenya national public holidays (via calendarHelpers)
 * - School term holidays / half-term breaks stored in school/settings body.cal
 * - Other scheduled planner events
 * Suggests up to 3 conflict-free weekday alternative dates.
 */
export function detectCalendarClashes(params: {
  startDate: string;
  endDate: string;
  excludeEventId?: string;
  existingEvents: ReadonlyArray<PlannerEventLike>;
  schoolCalendarTerms?: Record<string, TermCalendarStored> | null;
  includePublicHolidays?: boolean;
}): CalendarClashResult {
  const startMs = parseIsoDateUtc(params.startDate);
  const endMs = parseIsoDateUtc(params.endDate || params.startDate);
  if (startMs === null || endMs === null || endMs < startMs) {
    return { hasClash: false, reasons: [], suggestedAlternatives: [] };
  }

  const reasons: string[] = [];
  const blockedRanges: Array<{ start: number; end: number; label: string }> = [];

  if (params.includePublicHolidays !== false) {
    const startYear = new Date(startMs).getUTCFullYear();
    const endYear = new Date(endMs).getUTCFullYear();
    for (let y = startYear; y <= endYear; y += 1) {
      for (const h of getKenyaPublicHolidays(y)) {
        const hMs = parseIsoDateUtc(h.date);
        if (hMs !== null) {
          blockedRanges.push({ start: hMs, end: hMs, label: `Public holiday: ${h.name} (${h.date})` });
        }
      }
    }
  }

  if (params.schoolCalendarTerms) {
    for (const [termKey, term] of Object.entries(params.schoolCalendarTerms)) {
      if (term?.hs?.from && term?.hs?.to) {
        const hsA = parseIsoDateUtc(term.hs.from);
        const hsB = parseIsoDateUtc(term.hs.to);
        if (hsA !== null && hsB !== null) {
          blockedRanges.push({
            start: hsA,
            end: hsB,
            label: `${termKey} half-term (${term.hs.from} to ${term.hs.to})`,
          });
        }
      }
      if (Array.isArray(term?.hol)) {
        for (const item of term.hol) {
          if (item?.kind === 'holiday' && item.from && item.to) {
            const hA = parseIsoDateUtc(item.from);
            const hB = parseIsoDateUtc(item.to);
            if (hA !== null && hB !== null) {
              blockedRanges.push({
                start: hA,
                end: hB,
                label: `School holiday: ${item.n || 'Closure'} (${item.from})`,
              });
            }
          }
        }
      }
    }
  }

  for (const ev of params.existingEvents) {
    if (params.excludeEventId && ev.id === params.excludeEventId) continue;
    const eA = parseIsoDateUtc(ev.start_date);
    const eB = parseIsoDateUtc(ev.end_date || ev.start_date);
    if (eA !== null && eB !== null) {
      blockedRanges.push({
        start: eA,
        end: eB,
        label: `Existing event: ${ev.title} (${ev.start_date})`,
      });
    }
  }

  for (const block of blockedRanges) {
    if (rangesOverlap(startMs, endMs, block.start, block.end)) {
      reasons.push(block.label);
    }
  }

  if (reasons.length === 0) {
    return { hasClash: false, reasons: [], suggestedAlternatives: [] };
  }

  // Find up to 3 conflict-free weekday alternative start dates
  const durationDays = Math.round((endMs - startMs) / 86_400_000);
  const suggestedAlternatives: string[] = [];
  for (let offset = 1; offset <= 45 && suggestedAlternatives.length < 3; offset += 1) {
    const candidateStartIso = addDaysIso(toIsoDateUtc(startMs), offset);
    const candidateStartMs = parseIsoDateUtc(candidateStartIso);
    if (candidateStartMs === null) continue;
    const dayOfWeek = new Date(candidateStartMs).getUTCDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) continue; // skip weekends
    const candidateEndMs = candidateStartMs + durationDays * 86_400_000;
    const clashes = blockedRanges.some((b) => rangesOverlap(candidateStartMs, candidateEndMs, b.start, b.end));
    if (!clashes) {
      suggestedAlternatives.push(candidateStartIso);
    }
  }

  return {
    hasClash: true,
    reasons: Array.from(new Set(reasons)),
    suggestedAlternatives,
  };
}

/**
 * Generates the actionable Intelligence Queue using strictly real records:
 * IDENTIFY -> UNDERSTAND -> RECOMMEND -> ACT -> FOLLOW UP -> EVALUATE.
 */
export function buildActionableIntelligenceQueue(params: {
  snapshot: ClassPerformanceSnapshot;
  upcomingEvents?: ReadonlyArray<PlannerEventLike>;
  schoolCalendarTerms?: Record<string, TermCalendarStored> | null;
  attendanceConcernCount?: number;
  todayIso?: string;
}): ActionableIntelligenceItem[] {
  const { snapshot, upcomingEvents = [], schoolCalendarTerms, attendanceConcernCount = 0 } = params;
  const todayIso = params.todayIso ?? new Date().toISOString().slice(0, 10);
  const todayMs = parseIsoDateUtc(todayIso) ?? Date.now();
  const queue: ActionableIntelligenceItem[] = [];

  if (snapshot.hasDataGap) {
    queue.push({
      id: `gap-${snapshot.grade}`,
      severity: 'info',
      category: 'missing_data',
      identify: `No completed exam marks recorded yet for ${snapshot.grade}`,
      understand:
        'Performance trends cannot be computed without at least one assessment containing learner scores.',
      recommend: 'Record marks for the current term assessment to unlock learner-by-learner alerts.',
      actionLabel: 'Enter marks',
      actionTarget: 'marks',
      followUpHint: 'Re-check this queue after the next assessment window closes.',
      evaluateMetric: 'Marks coverage percentage across learners',
      sourceRef: `exams/marks (${snapshot.grade})`,
      requiresTeacherApproval: true,
    });
  }

  for (const learner of snapshot.decliningLearners.slice(0, 5)) {
    queue.push({
      id: `decline-${learner.learnerId}`,
      severity: (learner.deltaPct ?? 0) <= -12 ? 'high' : 'medium',
      category: 'declining_performance',
      identify: `${learner.name} declined by ${learner.deltaPct}% (${learner.previousAvgPct}% → ${learner.latestAvgPct}%)`,
      understand: `Comparison between ${learner.previousExamTitle ?? 'previous exam'} and ${
        learner.latestExamTitle ?? 'latest exam'
      }. Check attendance, missed topics, or assessment pressure before intervening.`,
      recommend:
        'Open a supportive academic intervention plan and schedule a restorative Academic Accountability check-in (not disciplinary).',
      actionLabel: 'Create intervention',
      actionTarget: 'interventions',
      followUpHint: 'Review progress within 2–3 weeks and schedule a targeted reassessment.',
      evaluateMetric: 'Compare baseline vs post-intervention reassessment score',
      learnerId: learner.learnerId,
      learnerName: learner.name,
      sourceRef: `exam_compare:${learner.learnerId}`,
      requiresTeacherApproval: true,
    });
  }

  if (snapshot.incompleteLearners.length > 0) {
    const affectedCount = snapshot.incompleteLearners.length;
    queue.push({
      id: `incomplete-${snapshot.grade}`,
      severity: affectedCount >= 3 ? 'high' : 'medium',
      category: 'incomplete_assessment',
      identify: `${affectedCount} ${affectedCount === 1 ? 'learner has' : 'learners have'} incomplete marks in ${snapshot.latestExamTitle ?? 'latest exam'}`,
      understand: `${snapshot.missingMarksTotal} missing subject mark entries detected. Missing data can skew class averages and hide struggling learners.`,
      recommend: 'Coordinate with subject teachers to verify absent learners or pending script marking.',
      actionLabel: 'Open marks entry',
      actionTarget: 'marks',
      followUpHint: 'Confirm 100% submission before termly reporting.',
      evaluateMetric: 'Remaining missing mark entries (target: 0)',
      sourceRef: `marks_missing:${snapshot.grade}`,
      requiresTeacherApproval: true,
    });
  }

  if (attendanceConcernCount > 0) {
    queue.push({
      id: `attendance-${snapshot.grade}`,
      severity: 'medium',
      category: 'attendance_concern',
      identify: `${attendanceConcernCount} repeated absence/lateness flag(s) in ${snapshot.grade}`,
      understand: 'Irregular attendance frequently precedes academic decline and missed assessments.',
      recommend: 'Review daily register logs and arrange a supportive guardian check-in.',
      actionLabel: 'Review register',
      actionTarget: 'register',
      followUpHint: 'Track consecutive present days over the next 2 weeks.',
      evaluateMetric: 'Weekly class attendance rate (%)',
      sourceRef: `attendance:${snapshot.grade}`,
      requiresTeacherApproval: true,
    });
  }

  // Upcoming assessments within 14 days
  for (const ev of upcomingEvents) {
    const evMs = parseIsoDateUtc(ev.start_date);
    if (evMs === null) continue;
    const daysAway = Math.round((evMs - todayMs) / 86_400_000);
    if ((ev.category === 'assessment' || ev.category === 'kjsea_milestone') && daysAway >= 0 && daysAway <= 14) {
      queue.push({
        id: `upcoming-${ev.id}`,
        severity: daysAway <= 5 ? 'high' : 'info',
        category: 'upcoming_assessment',
        identify: `${ev.title} is in ${daysAway === 0 ? 'today' : `${daysAway} day(s)`} (${ev.start_date})`,
        understand: 'Revision readiness and syllabus coverage should be verified ahead of the assessment.',
        recommend: 'Prepare a targeted revision plan and notify subject teachers.',
        actionLabel: 'Draft revision plan',
        actionTarget: 'wafula',
        followUpHint: 'Confirm invigilation, scripts, and learner preparedness 48 hours prior.',
        evaluateMetric: 'Class readiness & post-assessment completion rate',
        sourceRef: `planner:${ev.id}`,
        requiresTeacherApproval: true,
      });
    }

    const clash = detectCalendarClashes({
      startDate: ev.start_date,
      endDate: ev.end_date || ev.start_date,
      excludeEventId: ev.id,
      existingEvents: upcomingEvents,
      schoolCalendarTerms,
    });
    if (clash.hasClash && daysAway >= -1) {
      queue.push({
        id: `clash-${ev.id}`,
        severity: 'high',
        category: 'calendar_clash',
        identify: `Schedule clash: ${ev.title} (${ev.start_date})`,
        understand: `Overlaps with ${clash.reasons[0]}.`,
        recommend: clash.suggestedAlternatives.length > 0
          ? `Consider moving to a conflict-free date: ${clash.suggestedAlternatives.join(', ')}.`
          : 'Review the Annual Class Planner to reschedule.',
        actionLabel: 'Resolve clash',
        actionTarget: 'planner',
        followUpHint: 'Notify affected teachers after confirming the updated date.',
        evaluateMetric: 'Zero unresolved calendar clashes for the term',
        sourceRef: `clash:${ev.id}`,
        requiresTeacherApproval: true,
      });
    }
  }

  return queue;
}
