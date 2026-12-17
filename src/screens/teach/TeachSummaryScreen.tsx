import './teachPrint.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  Calendar,
  Download,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Link } from 'react-router';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from '../../components/teach/SchoolPrintShell';
import {
  EmptyState,
  GlassCard,
  Pill,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { CBC_CATEGORY_CLASSES, markToCbc, type CbcCategory } from '../../lib/cbc';
import { triggerPdfDownload } from '../../lib/download';
import {
  buildMeritList,
  extractGradeLearners,
  getExamMarksMap,
  getExamTimestamp,
  resolveGradeSubjects,
} from '../../lib/resultsHelpers';
import {
  formatGradeLabel,
  getDocIdFromPath,
  isHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

interface GradeSummaryRow {
  grade: string;
  totalLearners: number;
  assessedLearners: number;
  meanMark: number | null;
  meanPoints: number | null;
  meanLevel: string | null;
  markDelta: number | null;
  pointsDelta: number | null;
  counts: Record<CbcCategory, number>;
}

interface SubjectSummaryRow {
  subject: string;
  scopeLabel: string;
  satCount: number;
  meanMark: number | null;
  meanPoints: number | null;
  meanLevel: string | null;
  markDelta: number | null;
  pointsDelta: number | null;
  counts: Record<CbcCategory, number>;
}

function formatDelta(val: number | null, suffix = '', decimals = 1): string {
  if (val === null) return '—';
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(val * factor) / factor;
  if (rounded === 0) return `0.${'0'.repeat(decimals)}${suffix}`;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(decimals)}${suffix}`;
}

function DeltaBadge({
  value,
  suffix = '',
  decimals = 1,
}: {
  value: number | null;
  suffix?: string;
  decimals?: number;
}) {
  if (value === null) {
    return <span className="text-xs num text-[var(--mh-muted)]">—</span>;
  }
  const positive = value > 0;
  const negative = value < 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs num font-bold ${
        positive
          ? 'text-[var(--mh-ee)]'
          : negative
          ? 'text-[var(--mh-be)]'
          : 'text-[var(--mh-muted)]'
      }`}
    >
      {positive && <TrendingUp className="h-3 w-3 shrink-0" aria-hidden="true" />}
      {negative && <TrendingDown className="h-3 w-3 shrink-0" aria-hidden="true" />}
      <span>{formatDelta(value, suffix, decimals)}</span>
    </span>
  );
}

function computeGradeStatsForExam(
  grades: ReadonlyArray<string>,
  learnerDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>,
  marksMap: Map<string, DocRecord<Record<string, unknown>>>
) {
  const byGrade = new Map<
    string,
    {
      totalLearners: number;
      assessedLearners: number;
      meanMark: number | null;
      meanPoints: number | null;
      meanLevel: string | null;
      counts: Record<CbcCategory, number>;
      subjectStats: Map<
        string,
        {
          satCount: number;
          marksSum: number;
          pointsSum: number;
          counts: Record<CbcCategory, number>;
        }
      >;
    }
  >();

  const schoolSubjectTotals = new Map<
    string,
    {
      satCount: number;
      marksSum: number;
      pointsSum: number;
      counts: Record<CbcCategory, number>;
    }
  >();

  const schoolCounts: Record<CbcCategory, number> = { EE: 0, ME: 0, AE: 0, BE: 0 };
  let totalMarksSum = 0;
  let totalPointsSum = 0;
  let totalEntries = 0;
  let totalAssessedLearners = 0;

  for (const grade of grades) {
    const learners = extractGradeLearners(learnerDocs, grade);
    if (learners.length === 0) continue;

    const subjects = resolveGradeSubjects(grade, learners, marksMap);
    const merit = buildMeritList(learners, subjects, marksMap);

    const gCounts: Record<CbcCategory, number> = { EE: 0, ME: 0, AE: 0, BE: 0 };
    const gradeSubjectStats = new Map<
      string,
      {
        satCount: number;
        marksSum: number;
        pointsSum: number;
        counts: Record<CbcCategory, number>;
      }
    >();
    let gMarksSum = 0;
    let gPointsSum = 0;
    let gEntries = 0;
    let gAssessed = 0;

    for (const row of merit) {
      if (row.validCount > 0) gAssessed += 1;
      for (const subj of subjects) {
        const cell = row.scores[subj];
        if (cell?.mark !== null && cell.points !== null && cell.category) {
          gMarksSum += cell.mark;
          gPointsSum += cell.points;
          gEntries += 1;
          gCounts[cell.category] += 1;

          totalMarksSum += cell.mark;
          totalPointsSum += cell.points;
          totalEntries += 1;
          schoolCounts[cell.category] += 1;

          let gSubj = gradeSubjectStats.get(subj);
          if (!gSubj) {
            gSubj = {
              satCount: 0,
              marksSum: 0,
              pointsSum: 0,
              counts: { EE: 0, ME: 0, AE: 0, BE: 0 },
            };
            gradeSubjectStats.set(subj, gSubj);
          }
          gSubj.satCount += 1;
          gSubj.marksSum += cell.mark;
          gSubj.pointsSum += cell.points;
          gSubj.counts[cell.category] += 1;

          let sSubj = schoolSubjectTotals.get(subj);
          if (!sSubj) {
            sSubj = {
              satCount: 0,
              marksSum: 0,
              pointsSum: 0,
              counts: { EE: 0, ME: 0, AE: 0, BE: 0 },
            };
            schoolSubjectTotals.set(subj, sSubj);
          }
          sSubj.satCount += 1;
          sSubj.marksSum += cell.mark;
          sSubj.pointsSum += cell.points;
          sSubj.counts[cell.category] += 1;
        }
      }
    }

    totalAssessedLearners += gAssessed;
    const gMeanMark = gEntries > 0 ? gMarksSum / gEntries : null;
    const gMeanPoints = gEntries > 0 ? gPointsSum / gEntries : null;
    const gMeanLevel =
      gMeanMark !== null ? markToCbc(Math.round(gMeanMark))?.level ?? null : null;

    byGrade.set(grade, {
      totalLearners: learners.length,
      assessedLearners: gAssessed,
      meanMark: gMeanMark,
      meanPoints: gMeanPoints,
      meanLevel: gMeanLevel,
      counts: gCounts,
      subjectStats: gradeSubjectStats,
    });
  }

  const sMeanMark = totalEntries > 0 ? totalMarksSum / totalEntries : null;
  const sMeanPoints = totalEntries > 0 ? totalPointsSum / totalEntries : null;
  const sMeanLevel =
    sMeanMark !== null ? markToCbc(Math.round(sMeanMark))?.level ?? null : null;

  return {
    byGrade,
    schoolSubjectTotals,
    school: {
      assessedLearners: totalAssessedLearners,
      totalEntries,
      meanMark: sMeanMark,
      meanPoints: sMeanPoints,
      meanLevel: sMeanLevel,
      counts: schoolCounts,
    },
  };
}

export function TeachSummaryScreen() {
  const { profile } = useAuth();
  const headTeacher = isHeadTeacher(profile);

  const {
    docs: examDocs,
    loading: loadingExams,
    error: examsError,
    refetch: refetchExams,
  } = useDocs('exams');
  const {
    docs: learnerDocs,
    loading: loadingLearners,
    error: learnersError,
    refetch: refetchLearners,
  } = useDocs('learners');
  const {
    docs: markDocs,
    loading: loadingMarks,
    error: marksError,
    refetch: refetchMarks,
  } = useDocs('marks');
  const { docs: schoolDocs } = useDocs('school');

  const brand = useSchoolBrandSettings(schoolDocs);

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([refetchExams(), refetchLearners(), refetchMarks()]);
  }, [refetchExams, refetchLearners, refetchMarks]);

  const [selectedExamId, setSelectedExamId] = useState('');
  const [subjectGradeFilter, setSubjectGradeFilter] = useState<string>('ALL');

  const publishedChronological = useMemo(() => {
    return examDocs
      .filter((d) => d.body?.closed === true)
      .sort((a, b) => {
        const ta = getExamTimestamp(a);
        const tb = getExamTimestamp(b);
        if (ta !== tb) return ta - tb;
        return a.path.localeCompare(b.path);
      });
  }, [examDocs]);

  const publishedNewestFirst = useMemo(
    () => [...publishedChronological].reverse(),
    [publishedChronological]
  );

  useEffect(() => {
    if (publishedNewestFirst.length === 0) return;
    if (
      !selectedExamId ||
      !publishedNewestFirst.some(
        (e) => String(e.body?.id ?? getDocIdFromPath(e.path)) === selectedExamId
      )
    ) {
      const first = publishedNewestFirst[0];
      setSelectedExamId(String(first.body?.id ?? getDocIdFromPath(first.path)));
    }
  }, [publishedNewestFirst, selectedExamId]);

  const selectedExamIndex = useMemo(
    () =>
      publishedChronological.findIndex(
        (e) => String(e.body?.id ?? getDocIdFromPath(e.path)) === selectedExamId
      ),
    [publishedChronological, selectedExamId]
  );

  const selectedExam =
    selectedExamIndex >= 0 ? publishedChronological[selectedExamIndex] : null;
  const previousExam =
    selectedExamIndex > 0 ? publishedChronological[selectedExamIndex - 1] : null;

  const currentMarksMap = useMemo(
    () => (selectedExamId ? getExamMarksMap(markDocs, selectedExamId) : new Map()),
    [markDocs, selectedExamId]
  );

  const prevExamId = previousExam
    ? String(previousExam.body?.id ?? getDocIdFromPath(previousExam.path))
    : '';
  const prevMarksMap = useMemo(
    () => (prevExamId ? getExamMarksMap(markDocs, prevExamId) : null),
    [markDocs, prevExamId]
  );

  const allGrades = useMemo(() => {
    const map = new Map<string, string>();
    const add = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && !map.has(norm)) map.set(norm, formatGradeLabel(g));
    };
    const examGrades = Array.isArray(selectedExam?.body?.grades)
      ? (selectedExam.body.grades as unknown[]).map(String).filter(Boolean)
      : [];
    if (examGrades.length > 0) {
      examGrades.forEach(add);
    }
    for (const doc of learnerDocs) {
      if (!isLearnerArchived(doc.body) && doc.body?.grade) {
        add(String(doc.body.grade));
      }
    }
    return sortGrades(Array.from(map.values()));
  }, [selectedExam, learnerDocs]);

  useEffect(() => {
    if (
      subjectGradeFilter !== 'ALL' &&
      !allGrades.includes(subjectGradeFilter)
    ) {
      setSubjectGradeFilter('ALL');
    }
  }, [allGrades, subjectGradeFilter]);

  const { gradeRows, subjectRows, schoolSummary } = useMemo(() => {
    const currStats = computeGradeStatsForExam(allGrades, learnerDocs, currentMarksMap);
    const prevStats = prevMarksMap
      ? computeGradeStatsForExam(allGrades, learnerDocs, prevMarksMap)
      : null;

    const gRows: GradeSummaryRow[] = [];
    for (const grade of allGrades) {
      const curr = currStats.byGrade.get(grade);
      if (!curr) continue;
      const prev = prevStats?.byGrade.get(grade) ?? null;

      const markDelta =
        curr.meanMark !== null && prev?.meanMark !== null && prev?.meanMark !== undefined
          ? curr.meanMark - prev.meanMark
          : null;
      const pointsDelta =
        curr.meanPoints !== null && prev?.meanPoints !== null && prev?.meanPoints !== undefined
          ? curr.meanPoints - prev.meanPoints
          : null;

      gRows.push({
        grade,
        totalLearners: curr.totalLearners,
        assessedLearners: curr.assessedLearners,
        meanMark: curr.meanMark,
        meanPoints: curr.meanPoints,
        meanLevel: curr.meanLevel,
        markDelta,
        pointsDelta,
        counts: curr.counts,
      });
    }

    gRows.sort((a, b) => {
      if (b.meanPoints === null && a.meanPoints === null) return 0;
      if (b.meanPoints === null) return -1;
      if (a.meanPoints === null) return 1;
      if (b.meanPoints !== a.meanPoints) return b.meanPoints - a.meanPoints;
      return (b.meanMark ?? 0) - (a.meanMark ?? 0);
    });

    // Build subject rows (filtered to ALL classes or a specific class)
    const sRows: SubjectSummaryRow[] = [];
    if (subjectGradeFilter === 'ALL') {
      const subjects = Array.from(currStats.schoolSubjectTotals.keys()).sort((a, b) =>
        a.localeCompare(b)
      );
      for (const subj of subjects) {
        const curr = currStats.schoolSubjectTotals.get(subj)!;
        const prev = prevStats?.schoolSubjectTotals.get(subj) ?? null;
        const meanMark = curr.satCount > 0 ? curr.marksSum / curr.satCount : null;
        const meanPoints = curr.satCount > 0 ? curr.pointsSum / curr.satCount : null;
        const prevMeanMark =
          prev && prev.satCount > 0 ? prev.marksSum / prev.satCount : null;
        const prevMeanPoints =
          prev && prev.satCount > 0 ? prev.pointsSum / prev.satCount : null;

        sRows.push({
          subject: subj,
          scopeLabel: 'All classes',
          satCount: curr.satCount,
          meanMark,
          meanPoints,
          meanLevel: meanMark !== null ? markToCbc(Math.round(meanMark))?.level ?? null : null,
          markDelta:
            meanMark !== null && prevMeanMark !== null ? meanMark - prevMeanMark : null,
          pointsDelta:
            meanPoints !== null && prevMeanPoints !== null
              ? meanPoints - prevMeanPoints
              : null,
          counts: curr.counts,
        });
      }
    } else {
      const gradeCurr = currStats.byGrade.get(subjectGradeFilter);
      const gradePrev = prevStats?.byGrade.get(subjectGradeFilter);
      if (gradeCurr) {
        const subjects = Array.from(gradeCurr.subjectStats.keys()).sort((a, b) =>
          a.localeCompare(b)
        );
        for (const subj of subjects) {
          const curr = gradeCurr.subjectStats.get(subj)!;
          const prev = gradePrev?.subjectStats.get(subj) ?? null;
          const meanMark = curr.satCount > 0 ? curr.marksSum / curr.satCount : null;
          const meanPoints = curr.satCount > 0 ? curr.pointsSum / curr.satCount : null;
          const prevMeanMark =
            prev && prev.satCount > 0 ? prev.marksSum / prev.satCount : null;
          const prevMeanPoints =
            prev && prev.satCount > 0 ? prev.pointsSum / prev.satCount : null;

          sRows.push({
            subject: subj,
            scopeLabel: formatGradeLabel(subjectGradeFilter),
            satCount: curr.satCount,
            meanMark,
            meanPoints,
            meanLevel:
              meanMark !== null ? markToCbc(Math.round(meanMark))?.level ?? null : null,
            markDelta:
              meanMark !== null && prevMeanMark !== null ? meanMark - prevMeanMark : null,
            pointsDelta:
              meanPoints !== null && prevMeanPoints !== null
                ? meanPoints - prevMeanPoints
                : null,
            counts: curr.counts,
          });
        }
      }
    }

    sRows.sort((a, b) => {
      if (b.meanPoints === null && a.meanPoints === null) return 0;
      if (b.meanPoints === null) return -1;
      if (a.meanPoints === null) return 1;
      return b.meanPoints - a.meanPoints;
    });

    const schoolMarkDelta =
      currStats.school.meanMark !== null &&
      prevStats?.school.meanMark !== null &&
      prevStats?.school.meanMark !== undefined
        ? currStats.school.meanMark - prevStats.school.meanMark
        : null;
    const schoolPointsDelta =
      currStats.school.meanPoints !== null &&
      prevStats?.school.meanPoints !== null &&
      prevStats?.school.meanPoints !== undefined
        ? currStats.school.meanPoints - prevStats.school.meanPoints
        : null;

    return {
      gradeRows: gRows,
      subjectRows: sRows,
      schoolSummary: {
        ...currStats.school,
        markDelta: schoolMarkDelta,
        pointsDelta: schoolPointsDelta,
      },
    };
  }, [allGrades, learnerDocs, currentMarksMap, prevMarksMap, subjectGradeFilter]);

  if (!headTeacher) {
    return (
      <EmptyState
        icon={Award}
        title="Head teacher access only"
        description="School-wide performance summaries are available to the school administrator."
      />
    );
  }

  const loading = loadingExams || loadingLearners || loadingMarks;
  const dataError = examsError ?? learnersError ?? marksError;

  if (loading) return <Skeleton variant="listRow" count={6} />;
  if (dataError) {
    return (
      <QueryErrorBanner
        error={dataError}
        title="Could not load school assessment summary"
        onRetry={() => void handleRefreshAll()}
      />
    );
  }

  if (publishedNewestFirst.length === 0) {
    return (
      <EmptyState
        icon={BarChart3}
        title="No published exams yet"
        description="Publish an exam in Settings to see cross-grade performance summaries, mean points, and CBC level distribution."
        action={
          <Link
            to="/teach/settings"
            className="btn-primary !min-h-[46px] !px-5 !rounded-[14px] !text-xs"
          >
            <Calendar className="h-4 w-4" aria-hidden="true" />
            <span>Open Settings & Exams</span>
          </Link>
        }
      />
    );
  }

  const examTitle = String(
    selectedExam?.body?.title ?? selectedExam?.body?.name ?? selectedExamId
  );
  const prevExamTitle = previousExam
    ? String(previousExam.body?.title ?? previousExam.body?.name ?? prevExamId)
    : null;

  return (
    <M3PullToRefresh onRefresh={handleRefreshAll}>
      <div className="space-y-5">
        <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />

        <div className="print-page-body space-y-5">
          <SchoolPrintLetterhead
            brand={brand}
            reportTitle="School Assessment Summary"
            subtitle={`${examTitle}${
              prevExamTitle ? ` (vs ${prevExamTitle})` : ''
            }`}
          />

          {/* Exam Selector & Actions */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
            <select
              aria-label="Select published exam"
              value={selectedExamId}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="flex-1 min-w-[min(220px,100%)] sm:flex-none !text-sm"
            >
              {publishedNewestFirst.map((exam) => {
                const id = String(exam.body?.id ?? getDocIdFromPath(exam.path));
                return (
                  <option key={exam.path} value={id}>
                    {String(exam.body?.title ?? exam.body?.name ?? id)}
                  </option>
                );
              })}
            </select>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => triggerPdfDownload(() => window.print())}
                className="btn-primary !min-h-[46px] !px-4 !rounded-[14px] !text-xs sm:!text-sm"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Download summary PDF</span>
              </button>

              <Link
                to="/teach/results"
                className="btn-tonal !px-4 text-xs sm:text-sm"
              >
                <span>Merit lists</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {/* School Overview Strip */}
          <StatGrid>
            <StatTile
              icon={Users}
              label="Assessed learners"
              value={schoolSummary.assessedLearners}
            />

            <StatTile
              icon={TrendingUp}
              label="School mean points"
              value={
                schoolSummary.meanPoints !== null
                  ? `${schoolSummary.meanPoints.toFixed(2)} / 8`
                  : '—'
              }
              delta={
                schoolSummary.pointsDelta !== null
                  ? formatDelta(schoolSummary.pointsDelta, '', 2)
                  : undefined
              }
              deltaTone={
                schoolSummary.pointsDelta !== null && schoolSummary.pointsDelta > 0
                  ? 'ee'
                  : schoolSummary.pointsDelta !== null && schoolSummary.pointsDelta < 0
                  ? 'be'
                  : 'neutral'
              }
            />

            <StatTile
              icon={BarChart3}
              label="School mean mark"
              value={
                schoolSummary.meanMark !== null
                  ? `${schoolSummary.meanMark.toFixed(1)}%`
                  : '—'
              }
              delta={
                schoolSummary.markDelta !== null
                  ? formatDelta(schoolSummary.markDelta, '%', 1)
                  : undefined
              }
              deltaTone={
                schoolSummary.markDelta !== null && schoolSummary.markDelta > 0
                  ? 'ee'
                  : schoolSummary.markDelta !== null && schoolSummary.markDelta < 0
                  ? 'be'
                  : 'neutral'
              }
            />

            <StatTile
              icon={Award}
              label="Overall CBC level"
              value={schoolSummary.meanLevel ?? '—'}
            />
          </StatGrid>

          {/* Category Distribution Bar */}
          <GlassCard
            as="section"
            padding="md"
            className="print-avoid-break print:border-slate-300 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <h3
                style={{ fontFamily: 'var(--font-head)' }}
                className="text-base font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
              >
                School CBC level distribution
              </h3>
              <span className="text-xs font-semibold text-[var(--mh-muted)] num">
                {schoolSummary.totalEntries} subject marks
              </span>
            </div>

            {schoolSummary.totalEntries === 0 ? (
              <p className="text-sm text-[var(--mh-muted)]">
                No marks entered for this exam yet.
              </p>
            ) : (
              <>
                <div className="h-3.5 w-full rounded-full overflow-hidden bg-[var(--mh-line)] flex">
                  {(
                    [
                      { cat: 'EE', color: 'bg-emerald-500' },
                      { cat: 'ME', color: 'bg-blue-500' },
                      { cat: 'AE', color: 'bg-amber-500' },
                      { cat: 'BE', color: 'bg-red-500' },
                    ] as const
                  ).map(({ cat, color }) => {
                    const pct =
                      (schoolSummary.counts[cat] / schoolSummary.totalEntries) * 100;
                    if (pct <= 0) return null;
                    return (
                      <div
                        key={cat}
                        style={{ width: `${pct}%` }}
                        className={color}
                        title={`${cat}: ${schoolSummary.counts[cat]} (${pct.toFixed(1)}%)`}
                      />
                    );
                  })}
                </div>

                <div className="m3-tile-grid">
                  {(['EE', 'ME', 'AE', 'BE'] as const).map((cat) => {
                    const cls = CBC_CATEGORY_CLASSES[cat];
                    const count = schoolSummary.counts[cat];
                    const pct =
                      schoolSummary.totalEntries > 0
                        ? Math.round((count / schoolSummary.totalEntries) * 100)
                        : 0;
                    return (
                      <div
                        key={cat}
                        className={`rounded-[16px] border px-3.5 py-2.5 ${cls.bg} ${cls.border}`}
                      >
                        <p className={`text-xs font-bold ${cls.text}`}>{cat}</p>
                        <p className={`text-lg font-extrabold num ${cls.text}`}>
                          {count}{' '}
                          <span className="text-xs font-semibold opacity-80">({pct}%)</span>
                        </p>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </GlassCard>

          {/* Performance by Class Table */}
          <GlassCard as="section" padding="none" className="print:border-slate-300 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[var(--mh-line)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3
                  style={{ fontFamily: 'var(--font-head)' }}
                  className="text-base font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                >
                  Performance by class
                </h3>
                {prevExamTitle && (
                  <p className="text-xs text-[var(--mh-muted)]">
                    Changes compared with {prevExamTitle}
                  </p>
                )}
              </div>
              <span className="text-xs font-semibold text-[var(--mh-muted)] num">
                {gradeRows.length} {gradeRows.length === 1 ? 'class' : 'classes'}
              </span>
            </div>

            {gradeRows.length === 0 ? (
              <p className="p-5 text-sm text-[var(--mh-muted)]">
                No grade records found for this exam.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--mh-line)] print:border-slate-300 text-xs text-[var(--mh-muted)]">
                      <th className="py-3 px-4 font-bold">Pos</th>
                      <th className="py-3 px-4 font-bold">Class</th>
                      <th className="py-3 px-3 font-bold text-right">Assessed</th>
                      <th className="py-3 px-3 font-bold text-right">Mean mark</th>
                      <th className="py-3 px-3 font-bold text-right">Change</th>
                      <th className="py-3 px-3 font-bold text-right">Mean pts</th>
                      <th className="py-3 px-3 font-bold text-right">Pts Δ</th>
                      <th className="py-3 px-3 font-bold text-center">Level</th>
                      <th className="py-3 px-4 font-bold text-right">EE / ME / AE / BE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--mh-line)] print:divide-slate-200">
                    {gradeRows.map((row, idx) => {
                      const catKey = row.meanLevel?.slice(0, 2) as CbcCategory | undefined;
                      const cat = catKey ? CBC_CATEGORY_CLASSES[catKey] : null;
                      return (
                        <tr key={row.grade}>
                          <td className="py-3 px-4 num font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            {row.meanPoints !== null ? idx + 1 : '—'}
                          </td>
                          <td className="py-3 px-4 font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            {formatGradeLabel(row.grade)}
                          </td>
                          <td className="py-3 px-3 text-right num text-[var(--mh-muted)]">
                            {row.assessedLearners}/{row.totalLearners}
                          </td>
                          <td className="py-3 px-3 text-right num">
                            {row.meanMark !== null ? `${row.meanMark.toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <DeltaBadge value={row.markDelta} suffix="%" decimals={1} />
                          </td>
                          <td className="py-3 px-3 text-right num font-bold">
                            {row.meanPoints !== null ? row.meanPoints.toFixed(2) : '—'}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <DeltaBadge value={row.pointsDelta} decimals={2} />
                          </td>
                          <td className="py-3 px-3 text-center">
                            {row.meanLevel && cat ? (
                              <Pill tone={(catKey?.toLowerCase() as 'ee' | 'me' | 'ae' | 'be') ?? 'neutral'}>
                                {row.meanLevel}
                              </Pill>
                            ) : (
                              <span className="text-[var(--mh-muted)]">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right num text-xs text-[var(--mh-muted)] whitespace-nowrap">
                            {row.counts.EE} / {row.counts.ME} / {row.counts.AE} / {row.counts.BE}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>

          {/* Performance by Subject Table (filterable by All classes or specific class) */}
          <GlassCard as="section" padding="none" className="print:border-slate-300 overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[var(--mh-line)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3
                  style={{ fontFamily: 'var(--font-head)' }}
                  className="text-base font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                >
                  Performance by subject
                  {subjectGradeFilter !== 'ALL' ? ` · ${formatGradeLabel(subjectGradeFilter)}` : ''}
                </h3>
                <p className="text-xs text-[var(--mh-muted)]">
                  Mean mark, mean points, EE/ME/AE/BE counts, and change vs previous exam
                </p>
              </div>

              <div className="no-print flex items-center gap-2">
                <label
                  htmlFor="summary-subject-grade"
                  className="mh-label"
                >
                  Class:
                </label>
                <select
                  id="summary-subject-grade"
                  value={subjectGradeFilter}
                  onChange={(e) => setSubjectGradeFilter(e.target.value)}
                  className="!min-h-[44px] !text-xs font-bold"
                >
                  <option value="ALL">All classes (School-wide)</option>
                  {allGrades.map((g) => (
                    <option key={g} value={g}>
                      {formatGradeLabel(g)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {subjectRows.length === 0 ? (
              <p className="p-5 text-sm text-[var(--mh-muted)]">
                No subject marks entered for this selection yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--mh-line)] print:border-slate-300 text-xs text-[var(--mh-muted)]">
                      <th className="py-3 px-4 font-bold">Subject</th>
                      <th className="py-3 px-3 font-bold text-right">Assessed</th>
                      <th className="py-3 px-3 font-bold text-right">Mean mark</th>
                      <th className="py-3 px-3 font-bold text-right">Change</th>
                      <th className="py-3 px-3 font-bold text-right">Mean pts</th>
                      <th className="py-3 px-3 font-bold text-right">Pts Δ</th>
                      <th className="py-3 px-3 font-bold text-center">Level</th>
                      <th className="py-3 px-4 font-bold text-right">EE / ME / AE / BE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--mh-line)] print:divide-slate-200">
                    {subjectRows.map((row) => {
                      const catKey = row.meanLevel?.slice(0, 2) as CbcCategory | undefined;
                      const cat = catKey ? CBC_CATEGORY_CLASSES[catKey] : null;
                      return (
                        <tr key={row.subject}>
                          <td className="py-3 px-4 font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            {row.subject}
                          </td>
                          <td className="py-3 px-3 text-right num text-[var(--mh-muted)]">
                            {row.satCount}
                          </td>
                          <td className="py-3 px-3 text-right num">
                            {row.meanMark !== null ? `${row.meanMark.toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <DeltaBadge value={row.markDelta} suffix="%" decimals={1} />
                          </td>
                          <td className="py-3 px-3 text-right num font-bold">
                            {row.meanPoints !== null ? row.meanPoints.toFixed(2) : '—'}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <DeltaBadge value={row.pointsDelta} decimals={2} />
                          </td>
                          <td className="py-3 px-3 text-center">
                            {row.meanLevel && cat ? (
                              <Pill tone={(catKey?.toLowerCase() as 'ee' | 'me' | 'ae' | 'be') ?? 'neutral'}>
                                {row.meanLevel}
                              </Pill>
                            ) : (
                              <span className="text-[var(--mh-muted)]">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right num text-xs text-[var(--mh-muted)] whitespace-nowrap">
                            {row.counts.EE} / {row.counts.ME} / {row.counts.AE} / {row.counts.BE}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>

        <SchoolPrintFooter
          brand={brand}
          note={`${examTitle} · School Summary`}
        />
      </div>
    </M3PullToRefresh>
  );
}
