import {
  formatGradeLabel,
  getAssignEntries,
  gradesMatch,
  normalizeGradeKey,
} from './teachHelpers';
import { markToCbc, type CbcCategory, type CbcLevel } from './cbc';
import type { MeritRow, SubjectAnalysisRow } from './resultsHelpers';
import { gradeHasExamParticipation } from './weightedProgress';
import type { DocRecord, UserProfile } from '../types/app';

export interface ExamTrendPoint {
  examId: string;
  title: string;
  meanPoints: number | null;
  meanMark: number | null;
  assessedCount: number;
  eeMeRate: number | null;
}

export interface LearnerHighlight {
  learnerId: string;
  name: string;
  adm: string;
  gradeLabel: string;
  position: number | null;
  totalPoints: number;
  meanMark: number | null;
  meanLevel: CbcLevel | null;
  deltaMarks: number | null;
  deltaPoints: number | null;
  focusSubjects: Array<{ subject: string; mark: number | null; level: string | null }>;
  strongSubjects: Array<{ subject: string; mark: number | null; level: string | null }>;
  reason: string;
}

export interface SubjectInsightItem {
  subject: string;
  meanMark: number | null;
  meanPoints: number | null;
  meanLevel: CbcLevel | null;
  markDelta: number | null;
  pointsDelta: number | null;
  satCount: number;
  eeCount: number;
  meCount: number;
  aeBeCount: number;
  passRatePct: number | null;
}

export interface GradeManagementSummary {
  gradeLabel: string;
  learnerCount: number;
  assessedCount: number;
  meanMark: number | null;
  meanPointsPerSubj: number | null;
  eeMeRatePct: number | null;
  prevMeanMark: number | null;
  markDelta: number | null;
  topSubject: string | null;
  weakSubject: string | null;
}

export interface PracticalRecommendation {
  title: string;
  action: string;
  target: string;
  effort: 'Zero cost' | 'Low resource' | 'Classroom tweak';
}

export interface CohortAnalysisResult {
  scopeLabel: string;
  scopedSubjectCount: number;
  assessedLearners: number;
  cohortMeanMark: number | null;
  cohortMeanPoints: number | null;
  eeMeRatePct: number | null;
  markDeltaVsPrev: number | null;
  trends: ExamTrendPoint[];
  bestSubjects: SubjectInsightItem[];
  attentionSubjects: SubjectInsightItem[];
  giftedLearners: LearnerHighlight[];
  learnersToHelp: LearnerHighlight[];
  meaningSummary: string[];
  recommendations: PracticalRecommendation[];
}

export interface SchoolAnalysisResult {
  totalGrades: number;
  totalAssessed: number;
  schoolMeanMark: number | null;
  schoolMeanPointsPerSubj: number | null;
  schoolEeMeRatePct: number | null;
  schoolMarkDelta: number | null;
  trends: ExamTrendPoint[];
  gradeSummaries: GradeManagementSummary[];
  bestSubjects: SubjectInsightItem[];
  attentionSubjects: SubjectInsightItem[];
  giftedLearners: LearnerHighlight[];
  learnersToHelp: LearnerHighlight[];
  meaningSummary: string[];
  recommendations: PracticalRecommendation[];
}

export interface LearnerPersonalAnalysisResult {
  currentMeanMark: number | null;
  currentTotalPoints: number;
  currentMeanLevel: string | null;
  deltaMarks: number | null;
  deltaPoints: number | null;
  trendDirection: 'improving' | 'steady' | 'needs_attention';
  bestSubjects: Array<{ code: string; mark: number | null; level: string | null; points: number | null }>;
  attentionSubjects: Array<{
    code: string;
    mark: number | null;
    level: string | null;
    points: number | null;
    delta: number | null;
  }>;
  meaningSummary: string[];
  recommendations: PracticalRecommendation[];
}

export function getTeacherScopedSubjectsForGrade(
  profile: UserProfile | null,
  grade: string
): string[] | null {
  if (!profile) return null;
  const assign = getAssignEntries(profile);
  const matching = assign.filter((entry) => gradesMatch(entry.grade, grade));
  const subjects = Array.from(
    new Set(matching.flatMap((m) => m.subjects).map((s) => s.trim()).filter(Boolean))
  );
  if (subjects.length > 0) return subjects;
  return null;
}

export function getTeacherAllScopedSubjects(profile: UserProfile | null): Set<string> {
  const assign = getAssignEntries(profile);
  return new Set(
    assign.flatMap((e) => e.subjects).map((s) => s.trim().toUpperCase()).filter(Boolean)
  );
}

function toSubjectInsight(row: SubjectAnalysisRow): SubjectInsightItem {
  const eeCount = row.counts.EE;
  const meCount = row.counts.ME;
  const aeBeCount = row.counts.AE + row.counts.BE;
  const passRatePct =
    row.satCount > 0 ? ((eeCount + meCount) / row.satCount) * 100 : null;
  return {
    subject: row.subject,
    meanMark: row.meanMark,
    meanPoints: row.meanPoints,
    meanLevel: row.meanLevel,
    markDelta: row.markDelta,
    pointsDelta: row.pointsDelta,
    satCount: row.satCount,
    eeCount,
    meCount,
    aeBeCount,
    passRatePct,
  };
}

function buildCohortSubjectSuggestions(
  attentionSubjects: SubjectInsightItem[],
  bestSubjects: SubjectInsightItem[],
  giftedCount: number,
  helpCount: number,
  cohortMeanMark: number | null,
  markDelta: number | null,
  isSubjectTeacherScope: boolean
): { meaningSummary: string[]; recommendations: PracticalRecommendation[] } {
  const meaningSummary: string[] = [];
  const recommendations: PracticalRecommendation[] = [];

  if (cohortMeanMark !== null) {
    if (cohortMeanMark >= 75) {
      meaningSummary.push(
        `Overall mastery is strong (${cohortMeanMark.toFixed(1)}% average) — learners are consistently demonstrating Exceeding Expectations outcomes.`
      );
    } else if (cohortMeanMark >= 50) {
      meaningSummary.push(
        `The group is working within Meeting Expectations (${cohortMeanMark.toFixed(1)}% average), showing a solid core that can climb with targeted revision on weak topics.`
      );
    } else {
      meaningSummary.push(
        `Mean performance is currently below 50% (${cohortMeanMark.toFixed(1)}%), indicating foundational gaps in core strands that need structured re-teaching before moving forward.`
      );
    }
  }

  if (markDelta !== null) {
    if (markDelta >= 2) {
      meaningSummary.push(
        `Results improved by +${markDelta.toFixed(1)}% compared with the previous exam — current classroom pacing and practice routines are paying off.`
      );
    } else if (markDelta <= -2) {
      meaningSummary.push(
        `Results dropped by ${markDelta.toFixed(1)}% compared with the previous exam, pointing to either harder new concepts or rushed revision.`
      );
    } else {
      meaningSummary.push(
        `Performance held steady (${markDelta >= 0 ? '+' : ''}${markDelta.toFixed(1)}%) relative to the previous exam.`
      );
    }
  }

  if (bestSubjects.length > 0 && attentionSubjects.length > 0) {
    const best = bestSubjects[0];
    const focus = attentionSubjects[0];
    if (best.subject !== focus.subject) {
      meaningSummary.push(
        `${best.subject} leads at ${best.meanMark?.toFixed(1) ?? '—'}%, while ${focus.subject} (${focus.meanMark?.toFixed(1) ?? '—'}%, ${focus.aeBeCount} AE/BE) needs immediate attention.`
      );
    }
  }

  if (giftedCount > 0 && helpCount > 0) {
    meaningSummary.push(
      `There is a clear performance spread (${giftedCount} high performers vs ${helpCount} learners needing support), making mixed-ability peer grouping especially effective.`
    );
  }

  if (meaningSummary.length === 0) {
    meaningSummary.push(
      'Enter marks across more exams and subjects to unlock full multi-exam trend diagnostics.'
    );
  }

  const focusList = attentionSubjects.slice(0, 2).map((s) => s.subject);
  const focusLabel = focusList.length > 0 ? focusList.join(' & ') : 'focus subjects';

  if (helpCount > 0) {
    recommendations.push({
      title: '10-minute "I do, We do, You do" chalkboard reteach',
      action:
        isSubjectTeacherScope
          ? `Start the first 10 minutes of ${focusLabel} lessons with one worked example step-by-step on the board, then have struggling learners solve one parallel question while seated nearby before independent seatwork.`
          : `During ${focusLabel}, break new concepts into small guided steps on the chalkboard and check 5 exercise books immediately after the first example before assigning homework.`,
      target: `${helpCount} learner${helpCount === 1 ? '' : 's'} to help`,
      effort: 'Zero cost',
    });
  }

  if (giftedCount > 0 && helpCount > 0) {
    recommendations.push({
      title: 'Structured peer-study pairs (EE paired with AE/BE)',
      action:
        'Seat top-performing learners next to learners who need support during practice sessions so peers talk through how to reach answers, while giving high performers 2 harder extension tasks once they finish.',
      target: 'Mixed-ability pairs',
      effort: 'Zero cost',
    });
  } else if (giftedCount > 0) {
    recommendations.push({
      title: 'Zero-cost extension tasks for gifted learners',
      action:
        'Write 2 bonus application or "explain why" problems in the corner of the chalkboard for early finishers so high performers stay stretched without buying extra books.',
      target: `${giftedCount} high-performing learner${giftedCount === 1 ? '' : 's'}`,
      effort: 'Zero cost',
    });
  }

  if (attentionSubjects.length > 0) {
    recommendations.push({
      title: 'Diagnostic error review from marked papers',
      action: `Pick the 3 most-missed questions in ${focusLabel}, copy them anonymously onto the board, and let the class spot and correct the common mistake together instead of re-reading full chapters.`,
      target: focusLabel,
      effort: 'Classroom tweak',
    });
  }

  recommendations.push({
    title: '5-minute oral/slate retrieval warm-ups',
    action:
      'Open each lesson with 3 quick oral or chalkboard review questions from last week’s strand to strengthen recall without printing extra worksheets.',
    target: 'All learners',
    effort: 'Low resource',
  });

  return {
    meaningSummary,
    recommendations: recommendations.slice(0, 4),
  };
}

function classifyHighlightsFromMerit(
  meritList: ReadonlyArray<MeritRow>,
  prevMeritMap: Map<string, MeritRow>,
  scopedSubjects: ReadonlyArray<string>,
  gradeLabel: string
): { gifted: LearnerHighlight[]; toHelp: LearnerHighlight[] } {
  const gifted: LearnerHighlight[] = [];
  const toHelp: LearnerHighlight[] = [];

  for (const row of meritList) {
    const subjDetails = scopedSubjects
      .map((subj) => {
        const cell = row.scores[subj];
        return {
          subject: subj,
          mark: cell?.mark ?? null,
          level: cell?.level ?? null,
          points: cell?.points ?? null,
          category: cell?.category ?? null,
        };
      })
      .filter((s) => s.mark !== null || s.level !== null);

    if (subjDetails.length === 0) continue;

    const avgMark =
      subjDetails.reduce((sum, s) => sum + (s.mark ?? 0), 0) /
      Math.max(1, subjDetails.filter((s) => s.mark !== null).length);
    const hasNumericMarks = subjDetails.some((s) => s.mark !== null);
    const totalPts = subjDetails.reduce((sum, s) => sum + (s.points ?? 0), 0);
    const maxPts = subjDetails.length * 8;
    const pctPoints = maxPts > 0 ? totalPts / maxPts : 0;

    const meanVal = hasNumericMarks ? avgMark : null;
    const meanCbc =
      meanVal !== null ? markToCbc(Math.round(meanVal))?.level ?? row.meanLevel : row.meanLevel;

    const prevRow = prevMeritMap.get(row.learner.id);
    let prevAvg: number | null = null;
    let deltaMarks: number | null = null;
    let deltaPoints: number | null = null;
    if (prevRow) {
      const prevCells = scopedSubjects
        .map((s) => prevRow.scores[s])
        .filter((c) => c && (c.mark !== null || c.points !== null));
      const prevMarksCells = prevCells.filter((c) => c.mark !== null);
      if (prevMarksCells.length > 0 && meanVal !== null) {
        prevAvg =
          prevMarksCells.reduce((sum, c) => sum + (c.mark ?? 0), 0) /
          prevMarksCells.length;
        deltaMarks = meanVal - prevAvg;
      }
      const prevPts = prevCells.reduce((sum, c) => sum + (c.points ?? 0), 0);
      if (prevPts > 0) {
        deltaPoints = totalPts - prevPts;
      }
    }

    const strongSubjects = [...subjDetails]
      .sort((a, b) => (b.mark ?? b.points ?? 0) - (a.mark ?? a.points ?? 0))
      .filter((s) => s.category === 'EE' || (s.mark !== null && s.mark >= 75))
      .slice(0, 3)
      .map((s) => ({ subject: s.subject, mark: s.mark, level: s.level }));

    const focusSubjects = [...subjDetails]
      .sort((a, b) => (a.mark ?? a.points ?? 0) - (b.mark ?? b.points ?? 0))
      .filter(
        (s) =>
          s.category === 'BE' ||
          s.category === 'AE' ||
          (s.mark !== null && s.mark < 50)
      )
      .slice(0, 3)
      .map((s) => ({ subject: s.subject, mark: s.mark, level: s.level }));

    const isGifted =
      (meanVal !== null && meanVal >= 75) ||
      pctPoints >= 0.78 ||
      (row.meanLevel?.startsWith('EE') ?? false);

    const isDeclining =
      (deltaMarks !== null && deltaMarks <= -8) ||
      (deltaPoints !== null && deltaPoints <= -4);

    const needsHelp =
      (meanVal !== null && meanVal < 50) ||
      pctPoints < 0.48 ||
      focusSubjects.length >= Math.max(1, Math.ceil(subjDetails.length / 2)) ||
      isDeclining;

    if (isGifted) {
      gifted.push({
        learnerId: row.learner.id,
        name: row.learner.name,
        adm: row.learner.adm,
        gradeLabel,
        position: row.position,
        totalPoints: totalPts,
        meanMark: meanVal,
        meanLevel: meanCbc,
        deltaMarks,
        deltaPoints,
        focusSubjects,
        strongSubjects,
        reason:
          strongSubjects.length > 0
            ? `Strong in ${strongSubjects.map((s) => s.subject).join(', ')}`
            : 'Exceeding Expectations across assessed areas',
      });
    } else if (needsHelp) {
      const reason = isDeclining
        ? `Dropped ${deltaMarks !== null ? `${Math.abs(deltaMarks).toFixed(0)}%` : `${Math.abs(deltaPoints ?? 0)} pts`} vs last exam`
        : focusSubjects.length > 0
        ? `Support needed in ${focusSubjects.map((s) => s.subject).join(', ')}`
        : 'Below 50% benchmark — needs guided practice';
      toHelp.push({
        learnerId: row.learner.id,
        name: row.learner.name,
        adm: row.learner.adm,
        gradeLabel,
        position: row.position,
        totalPoints: totalPts,
        meanMark: meanVal,
        meanLevel: meanCbc,
        deltaMarks,
        deltaPoints,
        focusSubjects,
        strongSubjects,
        reason,
      });
    }
  }

  gifted.sort((a, b) => (b.meanMark ?? b.totalPoints) - (a.meanMark ?? a.totalPoints));
  toHelp.sort((a, b) => (a.meanMark ?? a.totalPoints) - (b.meanMark ?? b.totalPoints));

  return { gifted, toHelp };
}

export function buildCohortAnalysis({
  scopeLabel,
  scopedSubjects,
  meritList,
  prevMeritList,
  analysisRows,
  trends,
  gradeLabel,
  isSubjectTeacherScope,
}: {
  scopeLabel: string;
  scopedSubjects: ReadonlyArray<string>;
  meritList: ReadonlyArray<MeritRow>;
  prevMeritList: ReadonlyArray<MeritRow>;
  analysisRows: ReadonlyArray<SubjectAnalysisRow>;
  trends: ExamTrendPoint[];
  gradeLabel: string;
  isSubjectTeacherScope: boolean;
}): CohortAnalysisResult {
  const subjectSet = new Set(scopedSubjects.map((s) => s.trim().toUpperCase()));
  const filteredAnalysisRows =
    subjectSet.size > 0
      ? analysisRows.filter((r) => subjectSet.has(r.subject.trim().toUpperCase()))
      : [...analysisRows];

  const prevMeritMap = new Map<string, MeritRow>();
  for (const row of prevMeritList) {
    prevMeritMap.set(row.learner.id, row);
  }

  const insights = filteredAnalysisRows
    .filter((r) => r.satCount > 0)
    .map(toSubjectInsight);

  const sortedBest = [...insights].sort(
    (a, b) => (b.meanPoints ?? b.meanMark ?? 0) - (a.meanPoints ?? a.meanMark ?? 0)
  );
  const sortedAttention = [...insights].sort(
    (a, b) => (a.meanPoints ?? a.meanMark ?? 99) - (b.meanPoints ?? b.meanMark ?? 99)
  );

  const bestSubjects = sortedBest.slice(0, 3);
  const attentionSubjects = sortedAttention
    .filter(
      (s) =>
        (s.meanMark !== null && s.meanMark < 60) ||
        (s.markDelta !== null && s.markDelta <= -3) ||
        s.aeBeCount > 0
    )
    .slice(0, 3);

  const fallbackAttention =
    attentionSubjects.length > 0 ? attentionSubjects : sortedAttention.slice(0, 2);

  const { gifted, toHelp } = classifyHighlightsFromMerit(
    meritList,
    prevMeritMap,
    scopedSubjects,
    formatGradeLabel(gradeLabel)
  );

  let markSum = 0;
  let markCnt = 0;
  let ptsSum = 0;
  let ptsCnt = 0;
  let eeMeTotal = 0;
  let satTotal = 0;
  let prevDeltaSum = 0;
  let prevDeltaCnt = 0;

  for (const r of insights) {
    if (r.meanMark !== null) {
      markSum += r.meanMark;
      markCnt += 1;
    }
    if (r.meanPoints !== null) {
      ptsSum += r.meanPoints;
      ptsCnt += 1;
    }
    eeMeTotal += r.eeCount + r.meCount;
    satTotal += r.satCount;
    if (r.markDelta !== null) {
      prevDeltaSum += r.markDelta;
      prevDeltaCnt += 1;
    }
  }

  const cohortMeanMark = markCnt > 0 ? markSum / markCnt : null;
  const cohortMeanPoints = ptsCnt > 0 ? ptsSum / ptsCnt : null;
  const eeMeRatePct = satTotal > 0 ? (eeMeTotal / satTotal) * 100 : null;
  const markDeltaVsPrev = prevDeltaCnt > 0 ? prevDeltaSum / prevDeltaCnt : null;

  const { meaningSummary, recommendations } = buildCohortSubjectSuggestions(
    fallbackAttention,
    bestSubjects,
    gifted.length,
    toHelp.length,
    cohortMeanMark,
    markDeltaVsPrev,
    isSubjectTeacherScope
  );

  return {
    scopeLabel,
    scopedSubjectCount: insights.length,
    assessedLearners: meritList.filter((r) => r.validCount > 0).length,
    cohortMeanMark,
    cohortMeanPoints,
    eeMeRatePct,
    markDeltaVsPrev,
    trends,
    bestSubjects,
    attentionSubjects: fallbackAttention,
    giftedLearners: gifted.slice(0, 8),
    learnersToHelp: toHelp.slice(0, 10),
    meaningSummary,
    recommendations,
  };
}

export function buildSchoolLevelAnalysis({
  grades,
  gradeDataMap,
  trends,
}: {
  grades: ReadonlyArray<string>;
  gradeDataMap: Map<
    string,
    {
      learnersCount: number;
      meritList: MeritRow[];
      prevMeritList: MeritRow[];
      subjects: string[];
      analysisRows: SubjectAnalysisRow[];
    }
  >;
  trends: ExamTrendPoint[];
}): SchoolAnalysisResult {
  const gradeSummaries: GradeManagementSummary[] = [];
  const subjAggMap = new Map<
    string,
    {
      satCount: number;
      markWeightedSum: number;
      ptsWeightedSum: number;
      prevMarkWeightedSum: number;
      prevSatCount: number;
      eeCount: number;
      meCount: number;
      aeBeCount: number;
    }
  >();

  const allGifted: LearnerHighlight[] = [];
  const allToHelp: LearnerHighlight[] = [];

  let totalAssessed = 0;
  let totalGradeMarkSum = 0;
  let totalGradeMarkCnt = 0;
  let totalGradePtsSum = 0;
  let totalGradePtsCnt = 0;
  let schoolEeMe = 0;
  let schoolSat = 0;
  let deltaSum = 0;
  let deltaCnt = 0;

  for (const grade of grades) {
    const key = normalizeGradeKey(grade);
    const data = gradeDataMap.get(key);
    if (!data) continue;

    // A class with zero exam entries did not participate — exclude it from analysis completely
    if (!gradeHasExamParticipation(data.meritList)) continue;

    const assessedRows = data.meritList.filter((r) => r.validCount > 0);
    totalAssessed += assessedRows.length;

    const prevMap = new Map(data.prevMeritList.map((r) => [r.learner.id, r]));
    const { gifted, toHelp } = classifyHighlightsFromMerit(
      data.meritList,
      prevMap,
      data.subjects,
      formatGradeLabel(grade)
    );
    allGifted.push(...gifted);
    allToHelp.push(...toHelp);

    let gMarkSum = 0;
    let gMarkCnt = 0;
    let gPtsSum = 0;
    let gPtsCnt = 0;
    let gEeMe = 0;
    let gSat = 0;
    let gPrevSum = 0;
    let gPrevCnt = 0;

    const activeSubjs = data.analysisRows.filter((s) => s.satCount > 0);
    for (const s of activeSubjs) {
      if (s.meanMark !== null) {
        gMarkSum += s.meanMark;
        gMarkCnt += 1;
      }
      if (s.meanPoints !== null) {
        gPtsSum += s.meanPoints;
        gPtsCnt += 1;
      }
      if (s.prevMeanMark !== null) {
        gPrevSum += s.prevMeanMark;
        gPrevCnt += 1;
      }
      gEeMe += s.counts.EE + s.counts.ME;
      gSat += s.satCount;

      const subjKey = s.subject.trim().toUpperCase();
      const prevAgg = subjAggMap.get(subjKey) ?? {
        satCount: 0,
        markWeightedSum: 0,
        ptsWeightedSum: 0,
        prevMarkWeightedSum: 0,
        prevSatCount: 0,
        eeCount: 0,
        meCount: 0,
        aeBeCount: 0,
      };
      prevAgg.satCount += s.satCount;
      if (s.meanMark !== null) prevAgg.markWeightedSum += s.meanMark * s.satCount;
      if (s.meanPoints !== null) prevAgg.ptsWeightedSum += s.meanPoints * s.satCount;
      if (s.prevMeanMark !== null) {
        prevAgg.prevMarkWeightedSum += s.prevMeanMark * s.satCount;
        prevAgg.prevSatCount += s.satCount;
      }
      prevAgg.eeCount += s.counts.EE;
      prevAgg.meCount += s.counts.ME;
      prevAgg.aeBeCount += s.counts.AE + s.counts.BE;
      subjAggMap.set(subjKey, prevAgg);
    }

    const gMeanMark = gMarkCnt > 0 ? gMarkSum / gMarkCnt : null;
    const gPrevMeanMark = gPrevCnt > 0 ? gPrevSum / gPrevCnt : null;
    const gDelta =
      gMeanMark !== null && gPrevMeanMark !== null ? gMeanMark - gPrevMeanMark : null;

    if (gMeanMark !== null) {
      totalGradeMarkSum += gMeanMark;
      totalGradeMarkCnt += 1;
    }
    if (gPtsCnt > 0) {
      totalGradePtsSum += gPtsSum / gPtsCnt;
      totalGradePtsCnt += 1;
    }
    if (gDelta !== null) {
      deltaSum += gDelta;
      deltaCnt += 1;
    }
    schoolEeMe += gEeMe;
    schoolSat += gSat;

    const sortedGradeSubjs = [...activeSubjs].sort(
      (a, b) => (b.meanMark ?? 0) - (a.meanMark ?? 0)
    );

    gradeSummaries.push({
      gradeLabel: formatGradeLabel(grade),
      learnerCount: data.learnersCount,
      assessedCount: assessedRows.length,
      meanMark: gMeanMark,
      meanPointsPerSubj: gPtsCnt > 0 ? gPtsSum / gPtsCnt : null,
      eeMeRatePct: gSat > 0 ? (gEeMe / gSat) * 100 : null,
      prevMeanMark: gPrevMeanMark,
      markDelta: gDelta,
      topSubject: sortedGradeSubjs[0]?.subject ?? null,
      weakSubject:
        sortedGradeSubjs.length > 1
          ? sortedGradeSubjs[sortedGradeSubjs.length - 1]?.subject ?? null
          : null,
    });
  }

  const subjectInsights: SubjectInsightItem[] = Array.from(subjAggMap.entries())
    .map(([subject, agg]) => {
      const meanMark = agg.satCount > 0 ? agg.markWeightedSum / agg.satCount : null;
      const meanPoints = agg.satCount > 0 ? agg.ptsWeightedSum / agg.satCount : null;
      const prevMeanMark =
        agg.prevSatCount > 0 ? agg.prevMarkWeightedSum / agg.prevSatCount : null;
      const markDelta =
        meanMark !== null && prevMeanMark !== null ? meanMark - prevMeanMark : null;
      const meanLevel =
        meanMark !== null ? markToCbc(Math.round(meanMark))?.level ?? null : null;
      return {
        subject,
        meanMark,
        meanPoints,
        meanLevel,
        markDelta,
        pointsDelta: null,
        satCount: agg.satCount,
        eeCount: agg.eeCount,
        meCount: agg.meCount,
        aeBeCount: agg.aeBeCount,
        passRatePct:
          agg.satCount > 0 ? ((agg.eeCount + agg.meCount) / agg.satCount) * 100 : null,
      };
    })
    .filter((s) => s.satCount > 0);

  const bestSubjects = [...subjectInsights]
    .sort((a, b) => (b.meanPoints ?? b.meanMark ?? 0) - (a.meanPoints ?? a.meanMark ?? 0))
    .slice(0, 4);

  const attentionSubjects = [...subjectInsights]
    .sort((a, b) => (a.meanPoints ?? a.meanMark ?? 99) - (b.meanPoints ?? b.meanMark ?? 99))
    .slice(0, 4);

  allGifted.sort((a, b) => (b.meanMark ?? b.totalPoints) - (a.meanMark ?? a.totalPoints));
  allToHelp.sort((a, b) => (a.meanMark ?? a.totalPoints) - (b.meanMark ?? b.totalPoints));

  const schoolMeanMark =
    totalGradeMarkCnt > 0 ? totalGradeMarkSum / totalGradeMarkCnt : null;
  const schoolMeanPointsPerSubj =
    totalGradePtsCnt > 0 ? totalGradePtsSum / totalGradePtsCnt : null;
  const schoolEeMeRatePct = schoolSat > 0 ? (schoolEeMe / schoolSat) * 100 : null;
  const schoolMarkDelta = deltaCnt > 0 ? deltaSum / deltaCnt : null;

  const meaningSummary: string[] = [];
  const assessedGrades = gradeSummaries.filter((g) => g.meanMark !== null);
  const highestGrade = [...assessedGrades].sort(
    (a, b) => (b.meanMark ?? 0) - (a.meanMark ?? 0)
  )[0];
  const lowestGrade = [...assessedGrades].sort(
    (a, b) => (a.meanMark ?? 99) - (b.meanMark ?? 99)
  )[0];

  if (schoolMeanMark !== null) {
    meaningSummary.push(
      `Across the school (${totalAssessed} assessed learners), the average score is ${schoolMeanMark.toFixed(1)}% with ${schoolEeMeRatePct?.toFixed(0) ?? '—'}% meeting or exceeding CBC expectations.`
    );
  }
  if (schoolMarkDelta !== null) {
    meaningSummary.push(
      schoolMarkDelta >= 1.5
        ? `School trend is upward (+${schoolMarkDelta.toFixed(1)}% vs prior exam), showing consistent teaching traction across streams.`
        : schoolMarkDelta <= -1.5
        ? `School average slipped ${schoolMarkDelta.toFixed(1)}% vs the previous exam — prioritize departmental check-ins before the next mid-term.`
        : `Overall school mean is steady (${schoolMarkDelta >= 0 ? '+' : ''}${schoolMarkDelta.toFixed(1)}% vs prior exam).`
    );
  }
  if (highestGrade && lowestGrade && highestGrade.gradeLabel !== lowestGrade.gradeLabel) {
    meaningSummary.push(
      `${highestGrade.gradeLabel} leads at ${highestGrade.meanMark?.toFixed(1)}% while ${lowestGrade.gradeLabel} (${lowestGrade.meanMark?.toFixed(1)}%) needs extra instructional support.`
    );
  }
  if (attentionSubjects[0]) {
    meaningSummary.push(
      `At subject level, ${attentionSubjects[0].subject} shows the highest AE/BE concentration (${attentionSubjects[0].aeBeCount} entries) across classes.`
    );
  }

  const recommendations: PracticalRecommendation[] = [];
  const topFocusSubj = attentionSubjects[0]?.subject ?? 'core subjects';

  recommendations.push({
    title: 'Cross-grade teacher peer observation',
    action: `Pair teachers achieving strong EE/ME outcomes in ${bestSubjects[0]?.subject ?? topFocusSubj} with colleagues handling lower-scoring grades for one 30-minute lesson observation and scheme alignment this week.`,
    target: 'Staff & HODs',
    effort: 'Zero cost',
  });

  if (lowestGrade) {
    recommendations.push({
      title: `20-minute morning catch-up focus for ${lowestGrade.gradeLabel}`,
      action: `Dedicate two 20-minute assembly/prep slots per week in ${lowestGrade.gradeLabel} exclusively to ${lowestGrade.weakSubject ?? topFocusSubj} fundamentals using existing class textbooks and board drills.`,
      target: lowestGrade.gradeLabel,
      effort: 'Zero cost',
    });
  }

  if (allToHelp.length > 0) {
    recommendations.push({
      title: 'Early parent partnership via targeted SMS & academic clinics',
      action: `Invite parents/guardians of the ${allToHelp.length} priority learners for a brief 15-minute progress chat or send actionable home revision tips (e.g. 20 mins daily silent reading/practice) via Bulk SMS.`,
      target: `${allToHelp.length} learners across school`,
      effort: 'Low resource',
    });
  }

  if (allGifted.length > 0) {
    recommendations.push({
      title: 'School-wide academic mentors & challenge board',
      action: `Recognize the top ${Math.min(allGifted.length, 10)} gifted learners at assembly and invite them to lead small revision groups during prep hours.`,
      target: `${allGifted.length} gifted learners`,
      effort: 'Zero cost',
    });
  }

  return {
    totalGrades: assessedGrades.length,
    totalAssessed,
    schoolMeanMark,
    schoolMeanPointsPerSubj,
    schoolEeMeRatePct,
    schoolMarkDelta,
    trends,
    gradeSummaries,
    bestSubjects,
    attentionSubjects,
    giftedLearners: allGifted.slice(0, 10),
    learnersToHelp: allToHelp.slice(0, 12),
    meaningSummary,
    recommendations,
  };
}

export function buildLearnerPersonalAnalysis(
  activeReport: {
    examId: string;
    title: string;
    totalPoints: number;
    meanMark: number | null;
    meanLevel: string | null;
    subjects: Array<{
      code: string;
      absent: boolean;
      mark: number | null;
      level: string | null;
      points: number | null;
      category: CbcCategory | null;
    }>;
  },
  chronologicalReports: ReadonlyArray<{
    examId: string;
    title: string;
    totalPoints: number;
    meanMark: number | null;
    subjects: Array<{
      code: string;
      mark: number | null;
      points: number | null;
    }>;
  }>
): LearnerPersonalAnalysisResult {
  const activeIdx = chronologicalReports.findIndex(
    (r) => r.examId === activeReport.examId
  );
  const prevReport = activeIdx > 0 ? chronologicalReports[activeIdx - 1] : null;

  const deltaMarks =
    activeReport.meanMark !== null &&
    prevReport?.meanMark !== null &&
    prevReport?.meanMark !== undefined
      ? activeReport.meanMark - prevReport.meanMark
      : null;

  const deltaPoints =
    prevReport !== null ? activeReport.totalPoints - prevReport.totalPoints : null;

  const assessed = activeReport.subjects.filter(
    (s) => !s.absent && (s.mark !== null || s.points !== null)
  );

  const bestSubjects = [...assessed]
    .sort((a, b) => (b.mark ?? b.points ?? 0) - (a.mark ?? a.points ?? 0))
    .slice(0, 3)
    .map((s) => ({ code: s.code, mark: s.mark, level: s.level, points: s.points }));

  const attentionSubjects = [...assessed]
    .sort((a, b) => (a.mark ?? a.points ?? 99) - (b.mark ?? b.points ?? 99))
    .slice(0, 3)
    .map((s) => {
      const prevSubj = prevReport?.subjects.find((ps) => ps.code === s.code);
      const subjDelta =
        s.mark !== null && prevSubj?.mark !== null && prevSubj?.mark !== undefined
          ? s.mark - prevSubj.mark
          : null;
      return {
        code: s.code,
        mark: s.mark,
        level: s.level,
        points: s.points,
        delta: subjDelta,
      };
    });

  const trendDirection: 'improving' | 'steady' | 'needs_attention' =
    deltaMarks !== null && deltaMarks >= 2
      ? 'improving'
      : (deltaMarks !== null && deltaMarks <= -2) ||
        (activeReport.meanMark !== null && activeReport.meanMark < 50)
      ? 'needs_attention'
      : 'steady';

  const meaningSummary: string[] = [];
  if (activeReport.meanMark !== null) {
    if (activeReport.meanMark >= 75) {
      meaningSummary.push(
        `You averaged ${activeReport.meanMark.toFixed(1)}% (${activeReport.meanLevel ?? 'EE'}), placing you in Exceeding Expectations. Keep stretching with deeper reasoning tasks.`
      );
    } else if (activeReport.meanMark >= 50) {
      meaningSummary.push(
        `You averaged ${activeReport.meanMark.toFixed(1)}% (${activeReport.meanLevel ?? 'ME'}), meaning you meet core CBC grade expectations and are well-positioned to push your weakest 2 subjects into EE.`
      );
    } else {
      meaningSummary.push(
        `Your average of ${activeReport.meanMark.toFixed(1)}% (${activeReport.meanLevel ?? 'AE/BE'}) shows you need focused daily practice on core basics before exams.`
      );
    }
  }

  if (deltaMarks !== null) {
    meaningSummary.push(
      deltaMarks >= 2
        ? `Great momentum: you gained +${deltaMarks.toFixed(1)}% compared with ${prevReport?.title}.`
        : deltaMarks <= -2
        ? `Noticeable dip of ${deltaMarks.toFixed(1)}% compared with ${prevReport?.title} — check which topics caused lost marks.`
        : `Consistent performance (${deltaMarks >= 0 ? '+' : ''}${deltaMarks.toFixed(1)}% vs ${prevReport?.title}).`
    );
  }

  if (bestSubjects[0] && attentionSubjects[0] && bestSubjects[0].code !== attentionSubjects[0].code) {
    meaningSummary.push(
      `Your strongest area is ${bestSubjects[0].code} (${bestSubjects[0].mark ?? bestSubjects[0].level ?? ''}%), while ${attentionSubjects[0].code} offers the fastest room to raise your total points.`
    );
  }

  const topFocus = attentionSubjects[0]?.code ?? 'focus subjects';
  const secondFocus = attentionSubjects[1]?.code;
  const focusJoined = secondFocus ? `${topFocus} and ${secondFocus}` : topFocus;

  const recommendations: PracticalRecommendation[] = [
    {
      title: `20-minute daily active recall for ${focusJoined}`,
      action: `Instead of just re-reading notes, close your book and solve 3 worked problems or write key points from memory in ${focusJoined}, then check mistakes right away.`,
      target: focusJoined,
      effort: 'Zero cost',
    },
    {
      title: 'Fix mistakes directly from this exam script',
      action:
        'List the exact topics where you lost marks in this paper and ask your teacher or a classmate during break time to walk you through one example.',
      target: 'Exam corrections',
      effort: 'Zero cost',
    },
    {
      title: 'Use your strengths to teach peers',
      action:
        bestSubjects[0]
          ? `Explaining ${bestSubjects[0].code} concepts to a study partner keeps your strong subjects sharp while giving you courage to ask for help in ${topFocus}.`
          : 'Study with one classmate twice a week to quiz each other aloud.',
      target: bestSubjects[0]?.code ?? 'Study routine',
      effort: 'Low resource',
    },
  ];

  return {
    currentMeanMark: activeReport.meanMark,
    currentTotalPoints: activeReport.totalPoints,
    currentMeanLevel: activeReport.meanLevel,
    deltaMarks,
    deltaPoints,
    trendDirection,
    bestSubjects,
    attentionSubjects,
    meaningSummary,
    recommendations,
  };
}

export interface WafulaCareerSuggestion {
  pathway: string;
  headline: string;
  reason: string;
  careers: string[];
  nextStep: string;
}

export interface KnecPathwayBucket {
  key: 'arts_sports' | 'social_science' | 'stem';
  label: string;
  pct: number | null;
  subjectCount: number;
  subjects: string[];
}

export interface KnecPathwayBreakdown {
  artsSports: KnecPathwayBucket;
  socialScience: KnecPathwayBucket;
  stem: KnecPathwayBucket;
  topPathway: KnecPathwayBucket | null;
}

const ARTS_SPORTS_KEYS = [
  'CAS',
  'CAR',
  'ART',
  'MUS',
  'PHE',
  'PE',
  'HOME',
  'CRA',
  'CREATIVE ARTS',
  'MUSIC',
  'SPORTS',
];
const SOCIAL_SCIENCE_KEYS = [
  'ENG',
  'KIS',
  'IND',
  'SST',
  'SOC',
  'CRE',
  'IRE',
  'HRE',
  'HIST',
  'GEO',
  'BUS',
  'LIT',
  'ENGLISH',
  'KISWAHILI',
  'SOCIAL STUDIES',
  'CHRISTIAN RELIGIOUS',
  'ISLAMIC RELIGIOUS',
  'HINDU RELIGIOUS',
];
const STEM_KEYS = [
  'MAT',
  'MATH',
  'INT',
  'SCI',
  'SCT',
  'AGR',
  'PRE',
  'TECH',
  'COMP',
  'ENV',
  'BIO',
  'PHY',
  'CHE',
  'MATHEMATICS',
  'INTEGRATED SCIENCE',
  'AGRICULTURE',
  'PRE-TECH',
  'PRE TECHNICAL',
];

function classifySubjectToKnecPathway(
  rawCode: string
): 'arts_sports' | 'social_science' | 'stem' | null {
  const upper = rawCode.trim().toUpperCase();
  if (!upper) return null;
  if (STEM_KEYS.some((k) => upper === k || upper.startsWith(k) || upper.includes(k))) {
    return 'stem';
  }
  if (
    ARTS_SPORTS_KEYS.some((k) => upper === k || upper.startsWith(k) || upper.includes(k))
  ) {
    return 'arts_sports';
  }
  if (
    SOCIAL_SCIENCE_KEYS.some(
      (k) => upper === k || upper.startsWith(k) || upper.includes(k)
    )
  ) {
    return 'social_science';
  }
  return null;
}

export function computeKnecPathwayPercentages(
  subjects: ReadonlyArray<{
    code: string;
    absent?: boolean;
    mark: number | null;
    points?: number | null;
  }>
): KnecPathwayBreakdown {
  const buckets: Record<
    'arts_sports' | 'social_science' | 'stem',
    { values: number[]; codes: string[] }
  > = {
    arts_sports: { values: [], codes: [] },
    social_science: { values: [], codes: [] },
    stem: { values: [], codes: [] },
  };

  for (const subj of subjects) {
    if (subj.absent) continue;
    let pctVal: number | null =
      typeof subj.mark === 'number' && Number.isFinite(subj.mark) ? subj.mark : null;
    if (pctVal === null && typeof subj.points === 'number' && Number.isFinite(subj.points)) {
      pctVal = (subj.points / 8) * 100;
    }
    if (pctVal === null) continue;
    const pathway = classifySubjectToKnecPathway(subj.code);
    if (!pathway) continue;
    buckets[pathway].values.push(pctVal);
    buckets[pathway].codes.push(subj.code);
  }

  const makeBucket = (
    key: 'arts_sports' | 'social_science' | 'stem',
    label: string
  ): KnecPathwayBucket => {
    const entry = buckets[key];
    const avg =
      entry.values.length > 0
        ? entry.values.reduce((acc, v) => acc + v, 0) / entry.values.length
        : null;
    return {
      key,
      label,
      pct: avg !== null ? Math.round(avg * 100) / 100 : null,
      subjectCount: entry.values.length,
      subjects: entry.codes,
    };
  };

  const artsSports = makeBucket('arts_sports', 'Arts & Sports Pathway');
  const socialScience = makeBucket('social_science', 'Social Science Pathway');
  const stem = makeBucket('stem', 'STEM Pathway');

  const scored = [artsSports, socialScience, stem].filter((b) => b.pct !== null);
  scored.sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));

  return {
    artsSports,
    socialScience,
    stem,
    topPathway: scored[0] ?? null,
  };
}

export interface FullYearSubjectTrajectory {
  code: string;
  earliestMark: number | null;
  latestMark: number | null;
  peakMark: number | null;
  meanMark: number | null;
  meanLevel: string | null;
  deltaFromStart: number | null;
  latestStepDelta: number | null;
  trend: 'dropping' | 'rising' | 'steady';
  droppedFlag: boolean;
  history: Array<{
    examId: string;
    title: string;
    dateLabel?: string;
    mark: number | null;
    points: number | null;
  }>;
}

export interface FullYearLearnerAnalysis {
  yearLabel: string;
  availableYears: string[];
  examCount: number;
  examsInYear: Array<{
    examId: string;
    title: string;
    term?: string;
    dateLabel?: string;
    meanMark: number | null;
    totalPoints: number;
  }>;
  overallYearMean: number | null;
  overallYearLevel: string | null;
  yearDelta: number | null;
  pathways: KnecPathwayBreakdown;
  droppingSubjects: FullYearSubjectTrajectory[];
  improvingSubjects: FullYearSubjectTrajectory[];
  strongestSubjects: FullYearSubjectTrajectory[];
  weakestSubjects: FullYearSubjectTrajectory[];
  subjectTrajectories: FullYearSubjectTrajectory[];
  wafulaStatements: string[];
  careerGuidance: WafulaCareerSuggestion;
}

function extractReportYear(report: {
  dateMs?: number | null;
  dateLabel?: string;
  title?: string;
  term?: string;
}): string {
  if (typeof report.dateMs === 'number' && Number.isFinite(report.dateMs) && report.dateMs > 0) {
    const yr = new Date(report.dateMs).getFullYear();
    if (yr >= 2020 && yr <= 2100) return String(yr);
  }
  const combined = `${report.title ?? ''} ${report.term ?? ''} ${report.dateLabel ?? ''}`;
  const match = combined.match(/\b(20\d{2})\b/);
  if (match) return match[1];
  return String(new Date().getFullYear());
}

export function buildFullYearLearnerAnalysis(
  chronologicalReports: ReadonlyArray<{
    examId: string;
    title: string;
    term?: string;
    dateMs?: number | null;
    dateLabel?: string;
    totalPoints: number;
    meanMark: number | null;
    subjects: Array<{
      code: string;
      absent?: boolean;
      mark: number | null;
      points: number | null;
    }>;
  }>,
  targetYear?: string | null,
  learnerName?: string | null
): FullYearLearnerAnalysis {
  const yearSet = new Set<string>();
  for (const r of chronologicalReports) {
    yearSet.add(extractReportYear(r));
  }
  const availableYears = Array.from(yearSet).sort((a, b) => Number(b) - Number(a));
  const yearLabel =
    targetYear && availableYears.includes(targetYear)
      ? targetYear
      : availableYears[0] ?? String(new Date().getFullYear());

  const yearReports = chronologicalReports.filter((r) => extractReportYear(r) === yearLabel);
  const examsInYear = yearReports.map((r) => ({
    examId: r.examId,
    title: r.title,
    term: r.term,
    dateLabel: r.dateLabel,
    meanMark: r.meanMark,
    totalPoints: r.totalPoints,
  }));

  const validExamMeans = yearReports
    .map((r) => r.meanMark)
    .filter((m): m is number => m !== null && Number.isFinite(m));
  const overallYearMean =
    validExamMeans.length > 0
      ? validExamMeans.reduce((sum, v) => sum + v, 0) / validExamMeans.length
      : null;
  const overallYearLevel =
    overallYearMean !== null ? markToCbc(Math.round(overallYearMean))?.level ?? null : null;
  const yearDelta =
    validExamMeans.length >= 2
      ? validExamMeans[validExamMeans.length - 1] - validExamMeans[0]
      : null;

  const subjMap = new Map<
    string,
    Array<{
      examId: string;
      title: string;
      dateLabel?: string;
      mark: number | null;
      points: number | null;
    }>
  >();

  for (const report of yearReports) {
    for (const subj of report.subjects) {
      if (subj.absent) continue;
      if (subj.mark === null && subj.points === null) continue;
      const pct =
        subj.mark !== null
          ? subj.mark
          : subj.points !== null
          ? Math.round((subj.points / 8) * 100)
          : null;
      if (pct === null) continue;
      const list = subjMap.get(subj.code) ?? [];
      list.push({
        examId: report.examId,
        title: report.title,
        dateLabel: report.dateLabel,
        mark: pct,
        points: subj.points,
      });
      subjMap.set(subj.code, list);
    }
  }

  const subjectTrajectories: FullYearSubjectTrajectory[] = [];
  for (const [code, history] of subjMap.entries()) {
    const marks = history
      .map((h) => h.mark)
      .filter((m): m is number => m !== null && Number.isFinite(m));
    if (marks.length === 0) continue;

    const earliestMark = marks[0];
    const latestMark = marks[marks.length - 1];
    const peakMark = Math.max(...marks);
    const meanMark = marks.reduce((sum, m) => sum + m, 0) / marks.length;
    const meanLevel = markToCbc(Math.round(meanMark))?.level ?? null;
    const deltaFromStart = marks.length >= 2 ? latestMark - earliestMark : null;
    const latestStepDelta =
      marks.length >= 2 ? latestMark - marks[marks.length - 2] : null;

    const droppedFlag =
      (deltaFromStart !== null && deltaFromStart <= -3) ||
      (latestStepDelta !== null && latestStepDelta <= -4);
    const trend: 'dropping' | 'rising' | 'steady' = droppedFlag
      ? 'dropping'
      : deltaFromStart !== null && deltaFromStart >= 3
      ? 'rising'
      : 'steady';

    subjectTrajectories.push({
      code,
      earliestMark,
      latestMark,
      peakMark,
      meanMark,
      meanLevel,
      deltaFromStart,
      latestStepDelta,
      trend,
      droppedFlag,
      history,
    });
  }

  const droppingSubjects = subjectTrajectories
    .filter((s) => s.droppedFlag)
    .sort((a, b) => (a.deltaFromStart ?? 0) - (b.deltaFromStart ?? 0));

  const improvingSubjects = subjectTrajectories
    .filter((s) => s.trend === 'rising')
    .sort((a, b) => (b.deltaFromStart ?? 0) - (a.deltaFromStart ?? 0));

  const strongestSubjects = [...subjectTrajectories]
    .sort((a, b) => (b.meanMark ?? 0) - (a.meanMark ?? 0))
    .slice(0, 3);

  const weakestSubjects = [...subjectTrajectories]
    .sort((a, b) => (a.meanMark ?? 999) - (b.meanMark ?? 999))
    .slice(0, 3);

  const pathways = computeKnecPathwayPercentages(
    subjectTrajectories.map((s) => ({
      code: s.code,
      mark: s.meanMark,
      points: null,
    }))
  );

  const firstName = (learnerName || '').trim().split(/\s+/)[0] || 'Friend';
  const wafulaStatements: string[] = [];

  if (droppingSubjects.length > 0) {
    const primaryDrop = droppingSubjects[0];
    const dropDiff =
      primaryDrop.deltaFromStart !== null
        ? Math.abs(Math.round(primaryDrop.deltaFromStart))
        : primaryDrop.latestStepDelta !== null
        ? Math.abs(Math.round(primaryDrop.latestStepDelta))
        : 0;
    wafulaStatements.push(
      `Wafula alert for ${firstName}: You have a problem in ${primaryDrop.code} and I've noticed a drop (${dropDiff > 0 ? `-${dropDiff}%` : 'downward trend'} across ${yearLabel} exams) — put more effort there right away.`
    );
    if (droppingSubjects.length > 1) {
      const others = droppingSubjects
        .slice(1, 3)
        .map((s) => s.code)
        .join(' & ');
      wafulaStatements.push(
        `Also watch ${others} — scores dipped compared to earlier ${yearLabel} papers, so review those corrections with your teacher.`
      );
    }
  } else if (weakestSubjects[0] && (weakestSubjects[0].meanMark ?? 100) < 58) {
    wafulaStatements.push(
      `Wafula alert for ${firstName}: Put extra daily effort into ${weakestSubjects[0].code} (year average ${Math.round(
        weakestSubjects[0].meanMark ?? 0
      )}%) to unlock higher total points.`
    );
  }

  if (improvingSubjects[0]) {
    const bestRise = improvingSubjects[0];
    wafulaStatements.push(
      `Strong upward climb in ${bestRise.code} (+${Math.round(
        bestRise.deltaFromStart ?? 0
      )}% across ${yearLabel}) — keep using that same study routine.`
    );
  }

  if (strongestSubjects[0] && !droppingSubjects.some((d) => d.code === strongestSubjects[0].code)) {
    wafulaStatements.push(
      `Your most dependable strength across ${yearLabel} is ${strongestSubjects[0].code} (${Math.round(
        strongestSubjects[0].meanMark ?? 0
      )}% year average).`
    );
  }

  if (pathways.topPathway && pathways.topPathway.pct !== null) {
    wafulaStatements.push(
      `Across all ${yearReports.length} exam${
        yearReports.length === 1 ? '' : 's'
      } in ${yearLabel}, your highest CBC fit is ${pathways.topPathway.label} (${pathways.topPathway.pct.toFixed(
        1
      )}%).`
    );
  }

  const syntheticPersonalAnalysis: LearnerPersonalAnalysisResult = {
    currentMeanMark: overallYearMean,
    currentTotalPoints: yearReports[yearReports.length - 1]?.totalPoints ?? 0,
    currentMeanLevel: overallYearLevel,
    deltaMarks: yearDelta,
    deltaPoints: null,
    trendDirection:
      droppingSubjects.length > 0 || (yearDelta !== null && yearDelta <= -2)
        ? 'needs_attention'
        : yearDelta !== null && yearDelta >= 2
        ? 'improving'
        : 'steady',
    bestSubjects: strongestSubjects.map((s) => ({
      code: s.code,
      mark: s.meanMark !== null ? Math.round(s.meanMark) : null,
      level: s.meanLevel,
      points: null,
    })),
    attentionSubjects: weakestSubjects.map((s) => ({
      code: s.code,
      mark: s.meanMark !== null ? Math.round(s.meanMark) : null,
      level: s.meanLevel,
      points: null,
      delta: s.deltaFromStart,
    })),
    meaningSummary: wafulaStatements,
    recommendations: [],
  };

  const careerGuidance = buildWafulaCareerGuidance(syntheticPersonalAnalysis, learnerName);

  return {
    yearLabel,
    availableYears,
    examCount: yearReports.length,
    examsInYear,
    overallYearMean,
    overallYearLevel,
    yearDelta,
    pathways,
    droppingSubjects,
    improvingSubjects,
    strongestSubjects,
    weakestSubjects,
    subjectTrajectories,
    wafulaStatements,
    careerGuidance,
  };
}

export function buildWafulaCareerGuidance(
  analysis: LearnerPersonalAnalysisResult,
  learnerName?: string | null
): WafulaCareerSuggestion {
  const firstName = (learnerName || '').trim().split(/\s+/)[0] || 'Friend';
  const topCodes = analysis.bestSubjects.map((s) => s.code.toUpperCase());

  const has = (patterns: string[]) =>
    topCodes.some((code) => patterns.some((p) => code.includes(p)));

  if (has(['MAT', 'MATH', 'SCI', 'INT', 'AGR', 'PRE', 'TECH', 'COMP', 'BIO', 'PHY', 'CHE'])) {
    return {
      pathway: 'STEM & Applied Technology Pathway',
      headline: `Hey ${firstName}, Wafula sees strong STEM problem-solving momentum!`,
      reason: `Your top subjects (${analysis.bestSubjects
        .map((s) => s.code)
        .join(', ')}) align well with Senior School STEM and technical innovation tracks.`,
      careers: ['Software & Data Engineering', 'Medicine & Nursing', 'Civil & Electrical Engineering', 'Agri-Business & Food Science'],
      nextStep: 'Keep practicing Science & Mathematics worked examples and join a school STEM or coding club project.',
    };
  }

  if (has(['ENG', 'KIS', 'LIT', 'CRE', 'IRE', 'HRE', 'SOC', 'HIST', 'GEO'])) {
    return {
      pathway: 'Social Sciences, Languages & Leadership Pathway',
      headline: `Hey ${firstName}, Wafula spots great communication and people skills!`,
      reason: `Your leading subjects (${analysis.bestSubjects
        .map((s) => s.code)
        .join(', ')}) suit pathways focused on writing, law, education, and civic leadership.`,
      careers: ['Law & Public Policy', 'Journalism & Media', 'Teaching & Education Leadership', 'Hospitality & Diplomacy'],
      nextStep: 'Practice writing structured essays in English & Kiswahili and take part in debate or reading clubs.',
    };
  }

  if (has(['ART', 'CAS', 'MUS', 'PE', 'PHE', 'HOME'])) {
    return {
      pathway: 'Arts, Sports Science & Creative Design Pathway',
      headline: `Hey ${firstName}, Wafula sees standout creative and practical talent!`,
      reason: `Your top performance in ${analysis.bestSubjects
        .map((s) => s.code)
        .join(', ')} fits CBC Arts, Sports, and Design specializations.`,
      careers: ['Architecture & Product Design', 'Digital Media & Film', 'Sports Science & Coaching', 'Fashion & Culinary Arts'],
      nextStep: 'Build a small portfolio of projects, sketches, or performances alongside your core subjects.',
    };
  }

  return {
    pathway: 'Balanced CBC Multi-Pathway Exploration',
    headline: `Hey ${firstName}, Wafula encourages exploring your interests steadily!`,
    reason:
      analysis.bestSubjects.length > 0
        ? `Your results in ${analysis.bestSubjects
            .map((s) => s.code)
            .join(', ')} give you a solid base to choose your strongest Junior-to-Senior School track.`
        : 'As more exam scores come in, Wafula will match your best subjects with Senior School CBC pathways.',
    careers: ['Entrepreneurship & Business', 'Health & Community Service', 'Applied Sciences', 'Education & Media'],
    nextStep: 'Pick your top 2 favorite subjects and aim to lift every score above 58% (ME1) this term.',
  };
}

