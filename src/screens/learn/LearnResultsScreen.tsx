import '../teach/teachPrint.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  Check,
  Download,
  FileSpreadsheet,
  Medal,
  Star,
  Trophy,
  Users,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { MeritListSection } from '../../components/results/MeritListSection';
import {
  KnecPathwaysCard,
  LearnerPersonalAnalysisPanel,
} from '../../components/results/ResultsAnalysisPanel';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from '../../components/teach/SchoolPrintShell';
import {
  Chip,
  EmptyState,
  GlassCard,
  ListStack,
  SectionHeader,
  Skeleton,
  StatGrid,
  StatTile,
  SubjectRow,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import {
  CBC_POINTS_PER_SUBJECT,
  computeMean,
  getSubjectsForGrade,
  isAbsentOrBlank,
  markToCbc,
  parseGradeNumber,
} from '../../lib/cbc';
import { formatShortDate, getDocIdFromPath, parseDateMs } from '../../lib/learnHelpers';
import {
  exportLearnerReportPdf,
  exportMeritListCsv,
  exportMeritListPdf,
} from '../../lib/reportExports';
import {
  buildLearnerPersonalAnalysis,
  computeKnecPathwayPercentages,
} from '../../lib/resultsAnalysis';
import {
  buildMeritList,
  extractGradeLearners,
  getExamApprovalInfo,
  getExamMarksMap,
  getExamTimestamp,
  isExamVisibleToLearner,
  normalizeRpcMeritRows,
  resolveGradeSubjects,
  type MeritRow,
} from '../../lib/resultsHelpers';
import { supabase } from '../../lib/supabase';
import {
  formatGradeLabel,
  gradesMatch,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';

type LearnResultsTab = 'merit' | 'report' | 'analysis';

const DEFAULT_FALLBACK_GRADES = [
  'Grade 4',
  'Grade 5',
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
];

interface ExamReportSummary {
  examId: string;
  title: string;
  term?: string;
  dateMs: number;
  dateLabel: string;
  subjects: Array<{
    code: string;
    rawMark: unknown;
    absent: boolean;
    mark: number | null;
    level: string | null;
    points: number | null;
    category: 'EE' | 'ME' | 'AE' | 'BE' | null;
  }>;
  totalPoints: number;
  meanMark: number | null;
  meanLevel: string | null;
}

export function LearnResultsScreen() {
  const { profile } = useAuth();
  const {
    docs: examDocs,
    loading: loadingExams,
    error: examsError,
    refetch: refetchExams,
  } = useDocs('exams');
  const {
    docs: markDocs,
    loading: loadingMarks,
    refetch: refetchMarks,
  } = useDocs('marks');
  const { docs: learnerDocs, refetch: refetchLearners } = useDocs('learners');
  const { docs: schoolDocs, refetch: refetchSchool } = useDocs('school');

  const brand = useSchoolBrandSettings(schoolDocs);
  const positionLast = brand.examOpts.positionPlacement === 'last';
  const learnerId = profile?.learner_id || profile?.id || '';

  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [selectedGrade, setSelectedGrade] = useState<string>('');
  const [activeTab, setActiveTab] = useState<LearnResultsTab>('merit');
  const [levelsOnly, setLevelsOnly] = useState<boolean>(brand.examOpts.levelsOnly);
  const initializedLevelsRef = useRef(false);

  useEffect(() => {
    if (!initializedLevelsRef.current && schoolDocs.length > 0) {
      initializedLevelsRef.current = true;
      setLevelsOnly(brand.examOpts.levelsOnly);
    }
  }, [schoolDocs.length, brand.examOpts.levelsOnly]);

  // Learners see an exam ONLY when body.closed === true && body.vis === 'all'
  const visibleExams = useMemo(() => {
    return examDocs
      .filter((doc) => isExamVisibleToLearner(doc.body))
      .sort((a, b) => {
        const diff = getExamTimestamp(b) - getExamTimestamp(a);
        if (diff !== 0) return diff;
        return a.path.localeCompare(b.path);
      });
  }, [examDocs]);

  useEffect(() => {
    if (visibleExams.length === 0) {
      if (selectedExamId) setSelectedExamId('');
      return;
    }
    if (
      !selectedExamId ||
      !visibleExams.some(
        (e) => String(e.body?.id ?? getDocIdFromPath(e.path)) === selectedExamId
      )
    ) {
      const first = visibleExams[0];
      setSelectedExamId(String(first.body?.id ?? getDocIdFromPath(first.path)));
    }
  }, [visibleExams, selectedExamId]);

  const selectedExam = useMemo(() => {
    if (visibleExams.length === 0) return null;
    return (
      visibleExams.find(
        (e) => String(e.body?.id ?? getDocIdFromPath(e.path)) === selectedExamId
      ) ?? visibleExams[0]
    );
  }, [visibleExams, selectedExamId]);

  const currentExamId = selectedExam
    ? String(selectedExam.body?.id ?? getDocIdFromPath(selectedExam.path))
    : '';
  const currentExamPathId = selectedExam ? getDocIdFromPath(selectedExam.path) : '';

  const availableGrades = useMemo(() => {
    const map = new Map<string, string>();
    const addGrade = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && !map.has(norm)) map.set(norm, formatGradeLabel(g));
    };

    const examGrades = Array.isArray(selectedExam?.body?.grades)
      ? (selectedExam?.body?.grades as unknown[]).map(String).filter(Boolean)
      : [];

    if (examGrades.length > 0) {
      examGrades.forEach(addGrade);
    }
    if (profile?.cgrade) {
      addGrade(profile.cgrade);
    }
    if (map.size === 0) {
      DEFAULT_FALLBACK_GRADES.forEach(addGrade);
    }

    return sortGrades(Array.from(map.values()));
  }, [selectedExam, profile?.cgrade]);

  useEffect(() => {
    if (availableGrades.length === 0) {
      setSelectedGrade('');
      return;
    }
    if (!selectedGrade || !availableGrades.some((g) => gradesMatch(g, selectedGrade))) {
      const ownMatch = profile?.cgrade
        ? availableGrades.find((g) => gradesMatch(g, profile.cgrade))
        : undefined;
      setSelectedGrade(ownMatch ?? availableGrades[0]);
    }
  }, [availableGrades, selectedGrade, profile?.cgrade]);

  // Fallback merit builder from docs if RPC merit_list is unavailable or returns empty
  const buildDocsMeritFallback = useCallback(
    (examId: string, pathId: string, gradeStr: string): { rows: MeritRow[]; subjects: string[] } => {
      const marksMap = getExamMarksMap(markDocs, examId, pathId);
      let gradeLearners = extractGradeLearners(learnerDocs, gradeStr);

      if (gradeLearners.length === 0 && marksMap.size > 0) {
        const derived: Array<{ id: string; name: string; adm: string; grade: string }> = [];
        marksMap.forEach((mDoc, lId) => {
          const isSelf =
            lId === learnerId ||
            lId === profile?.id ||
            (profile?.username && String(mDoc.body?.adm ?? '') === profile.username);
          const docGrade = mDoc.body?.g ? String(mDoc.body.g) : profile?.cgrade || gradeStr;
          if (!gradesMatch(docGrade, gradeStr) && !isSelf) return;
          derived.push({
            id: lId,
            name: String(
              mDoc.body?.name ?? (isSelf ? profile?.name || profile?.username : `Learner ${lId.slice(0, 6)}`)
            ),
            adm: String(mDoc.body?.adm ?? (isSelf ? profile?.username : '—')),
            grade: docGrade,
          });
        });
        gradeLearners = derived;
      }

      if (gradeLearners.length === 0 || marksMap.size === 0) {
        return { rows: [], subjects: [] };
      }
      const subjects = resolveGradeSubjects(gradeStr, gradeLearners, marksMap);
      const rows = buildMeritList(gradeLearners, subjects, marksMap);
      return { rows, subjects };
    },
    [markDocs, learnerDocs, learnerId, profile?.id, profile?.username, profile?.name, profile?.cgrade]
  );

  // RPC merit_list(p_exam text, p_grade int) with resilient ID & docs fallback
  const rpcSeqRef = useRef(0);
  const [meritData, setMeritData] = useState<{ rows: MeritRow[]; subjects: string[] }>({
    rows: [],
    subjects: [],
  });
  const [loadingMerit, setLoadingMerit] = useState(false);
  const [meritError, setMeritError] = useState<string | null>(null);

  const fetchMeritList = useCallback(
    async (examId: string, pathId: string, gradeStr: string) => {
      const gradeNum = parseGradeNumber(gradeStr);
      if (!examId || gradeNum === null) {
        setMeritData({ rows: [], subjects: [] });
        setLoadingMerit(false);
        setMeritError(null);
        return;
      }

      const seq = (rpcSeqRef.current += 1);
      setLoadingMerit(true);
      setMeritError(null);

      try {
        let normalized: { rows: MeritRow[]; subjects: string[] } = { rows: [], subjects: [] };
        let lastError: unknown = null;

        const candidateIds = Array.from(new Set([examId, pathId].filter(Boolean)));
        for (const candidateId of candidateIds) {
          const { data, error } = await supabase.rpc('merit_list', {
            p_exam: candidateId,
            p_grade: gradeNum,
          });
          if (seq !== rpcSeqRef.current) return;
          if (error) {
            lastError = error;
            continue;
          }
          const parsed = normalizeRpcMeritRows(data, gradeStr);
          if (parsed.rows.length > 0) {
            normalized = parsed;
            break;
          }
        }

        if (normalized.rows.length === 0) {
          const fallback = buildDocsMeritFallback(examId, pathId, gradeStr);
          if (fallback.rows.length > 0) {
            normalized = fallback;
            lastError = null;
          }
        }

        if (normalized.rows.length === 0 && lastError) {
          throw lastError;
        }

        setMeritData(normalized);
      } catch (err) {
        if (seq !== rpcSeqRef.current) return;
        const fallback = buildDocsMeritFallback(examId, pathId, gradeStr);
        if (fallback.rows.length > 0) {
          setMeritData(fallback);
          setMeritError(null);
        } else {
          setMeritData({ rows: [], subjects: [] });
          const msg =
            err instanceof Error
              ? err.message
              : typeof err === 'object' && err !== null && 'message' in err
              ? String((err as { message?: unknown }).message)
              : String(err ?? 'Could not load merit list');
          setMeritError(msg || 'Could not load merit list');
        }
      } finally {
        if (seq === rpcSeqRef.current) {
          setLoadingMerit(false);
        }
      }
    },
    [buildDocsMeritFallback]
  );

  useEffect(() => {
    void fetchMeritList(currentExamId, currentExamPathId, selectedGrade);
  }, [currentExamId, currentExamPathId, selectedGrade, fetchMeritList]);

  const isOwnRow = useCallback(
    (row: MeritRow) => {
      const pid = learnerId.trim();
      if (pid && row.learner.id === pid) return true;
      const rowAdm = row.learner.adm.trim().toLowerCase();
      const uname = (profile?.username || '').trim().toLowerCase();
      if (uname && rowAdm && rowAdm !== '—' && rowAdm === uname) return true;
      const rowName = row.learner.name.trim().toLowerCase();
      const pname = (profile?.name || '').trim().toLowerCase();
      if (pname && rowName && rowName === pname) return true;
      return false;
    },
    [learnerId, profile?.username, profile?.name]
  );

  const ownMeritRow = useMemo(
    () => meritData.rows.find(isOwnRow) ?? null,
    [meritData.rows, isOwnRow]
  );

  // Personal report card summaries over visible published exams
  const reportSummaries = useMemo<ExamReportSummary[]>(() => {
    const summaries: ExamReportSummary[] = [];
    const candidateLearnerIds = Array.from(
      new Set([learnerId, profile?.id, profile?.learner_id].filter((v): v is string => Boolean(v && v.trim())))
    );

    for (const exam of visibleExams) {
      const body = exam.body ?? {};
      const examId = String(body.id ?? getDocIdFromPath(exam.path));
      const examPathId = getDocIdFromPath(exam.path);
      const examMarks = getExamMarksMap(markDocs, examId, examPathId);

      let markDoc = candidateLearnerIds
        .map((id) => examMarks.get(id))
        .find((d): d is NonNullable<typeof d> => Boolean(d));

      if (!markDoc && profile?.username) {
        const uname = profile.username.trim().toLowerCase();
        for (const [, doc] of examMarks) {
          if (String(doc.body?.adm ?? '').trim().toLowerCase() === uname) {
            markDoc = doc;
            break;
          }
        }
      }
      if (!markDoc && examMarks.size === 1) {
        markDoc = Array.from(examMarks.values())[0];
      }

      const dateRaw = body.date ?? body.closed_at ?? body.created_at ?? body.created;
      const dateMs = parseDateMs(dateRaw) ?? getExamTimestamp(exam);

      if (markDoc) {
        const values =
          markDoc.body?.v && typeof markDoc.body.v === 'object'
            ? (markDoc.body.v as Record<string, unknown>)
            : {};

        const gradeSubjects = getSubjectsForGrade(profile?.cgrade, [markDoc]);
        const extraKeys = Object.keys(values).filter((k) => !gradeSubjects.includes(k));
        const subjectCodes = [...gradeSubjects, ...extraKeys];

        const subjects = subjectCodes.map((code) => {
          const rawMark = values[code];
          const absent = isAbsentOrBlank(rawMark);
          const cbc = markToCbc(rawMark);
          return {
            code,
            rawMark,
            absent,
            mark: cbc?.mark ?? null,
            level: cbc?.level ?? null,
            points: cbc?.points ?? null,
            category: cbc?.category ?? null,
          };
        });

        const totalPoints = subjects.reduce((sum, s) => sum + (s.points ?? 0), 0);
        const meanMark = computeMean(subjects.map((s) => s.rawMark));
        const meanLevel =
          meanMark !== null ? markToCbc(Math.round(meanMark))?.level ?? null : null;

        summaries.push({
          examId,
          title: String(body.title ?? body.name ?? examId),
          term: body.term ? String(body.term) : undefined,
          dateMs,
          dateLabel: formatShortDate(dateRaw),
          subjects,
          totalPoints,
          meanMark,
          meanLevel,
        });
      } else if (examId === currentExamId && ownMeritRow) {
        const subjects = meritData.subjects.map((code) => {
          const cell = ownMeritRow.scores[code];
          return {
            code,
            rawMark: cell?.raw ?? null,
            absent: cell?.absent ?? false,
            mark: cell?.mark ?? null,
            level: cell?.level ?? null,
            points: cell?.points ?? null,
            category: cell?.category ?? null,
          };
        });
        summaries.push({
          examId,
          title: String(body.title ?? body.name ?? examId),
          term: body.term ? String(body.term) : undefined,
          dateMs,
          dateLabel: formatShortDate(dateRaw),
          subjects,
          totalPoints: ownMeritRow.totalPoints,
          meanMark: ownMeritRow.meanMark,
          meanLevel: ownMeritRow.meanLevel,
        });
      }
    }

    return summaries;
  }, [visibleExams, markDocs, learnerId, profile?.cgrade, currentExamId, ownMeritRow, meritData.subjects]);

  const activeReport = useMemo(
    () => reportSummaries.find((s) => s.examId === currentExamId) ?? null,
    [reportSummaries, currentExamId]
  );

  const chronologicalTrend = useMemo(
    () => [...reportSummaries].reverse(),
    [reportSummaries]
  );

  const personalAnalysis = useMemo(() => {
    if (!activeReport) return null;
    return buildLearnerPersonalAnalysis(activeReport, chronologicalTrend);
  }, [activeReport, chronologicalTrend]);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      refetchExams(),
      refetchMarks(),
      refetchLearners(),
      refetchSchool(),
      fetchMeritList(currentExamId, currentExamPathId, selectedGrade),
    ]);
  }, [
    refetchExams,
    refetchMarks,
    refetchLearners,
    refetchSchool,
    fetchMeritList,
    currentExamId,
    currentExamPathId,
    selectedGrade,
  ]);

  if (loadingExams) {
    return (
      <div className="space-y-4">
        <Skeleton variant="statTile" count={3} />
        <Skeleton variant="subjectRow" count={4} />
      </div>
    );
  }

  if (examsError) {
    return (
      <QueryErrorBanner
        error={examsError}
        title="Could not load published exams"
        onRetry={() => void refreshAll()}
      />
    );
  }

  if (visibleExams.length === 0) {
    return (
      <M3PullToRefresh onRefresh={refreshAll}>
        <EmptyState
          icon={Award}
          title="No published results yet"
          description="Exam merit lists and report cards appear once an exam is published and released by the head teacher."
        />
      </M3PullToRefresh>
    );
  }

  const examTitle = String(
    selectedExam?.body?.title ?? selectedExam?.body?.name ?? currentExamId
  );
  const approval = getExamApprovalInfo(selectedExam?.body);
  const maxPossiblePoints = meritData.subjects.length * CBC_POINTS_PER_SUBJECT;
  const topPointsValue = meritData.rows[0]?.validCount
    ? maxPossiblePoints > 0
      ? `${meritData.rows[0].totalPoints}/${maxPossiblePoints}`
      : `${meritData.rows[0].totalPoints}`
    : '—';

  const handleDownloadPdf = () => {
    if (activeTab === 'merit') {
      exportMeritListPdf({
        brand,
        examTitle,
        gradeLabel: selectedGrade,
        rows: meritData.rows,
        subjects: meritData.subjects,
        levelsOnly,
        approval,
        positionLast,
      });
    } else if (activeReport) {
      exportLearnerReportPdf({
        brand,
        learnerName: profile?.name || profile?.username || 'Learner',
        adm: profile?.username,
        gradeLabel: profile?.cgrade || selectedGrade,
        examTitle: activeReport.title,
        term: activeReport.term,
        dateLabel: activeReport.dateLabel,
        totalPoints: activeReport.totalPoints,
        meanLevel: activeReport.meanLevel,
        meanMark: activeReport.meanMark,
        position: ownMeritRow?.position ?? null,
        cohortSize: meritData.rows.length,
        subjects: activeReport.subjects,
        levelsOnly,
        approval,
      });
    }
  };

  const handleDownloadCsv = () => {
    exportMeritListCsv({
      examTitle,
      gradeLabel: selectedGrade,
      rows: meritData.rows,
      subjects: meritData.subjects,
      levelsOnly,
      positionLast,
    });
  };

  const canDownloadPdf =
    activeTab === 'merit' ? meritData.rows.length > 0 : Boolean(activeReport);

  const tabs: Array<{ id: LearnResultsTab; label: string }> = [
    { id: 'merit', label: 'Merit list' },
    { id: 'report', label: 'My report card' },
    { id: 'analysis', label: 'Analysis' },
  ];

  return (
    <M3PullToRefresh onRefresh={refreshAll}>
      <div className="space-y-4">
        <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />

        <div className="print-page-body space-y-4">
          <SchoolPrintLetterhead
            brand={brand}
            reportTitle={
              activeTab === 'merit'
                ? levelsOnly
                  ? 'CBC Levels Merit List'
                  : 'Official Merit List'
                : 'Learner Report Card'
            }
            subtitle={
              activeTab === 'merit'
                ? `${examTitle}${selectedGrade ? ` · ${formatGradeLabel(selectedGrade)}` : ''}`
                : `${profile?.name || profile?.username || 'Learner'}${
                    profile?.cgrade ? ` · ${formatGradeLabel(profile.cgrade)}` : ''
                  } · ${examTitle}`
            }
          />

          {/* Exam Selector, Grade Chips, Segmented Tabs & Unified Download Bar */}
          <section className="no-print space-y-2.5">
            <div
              className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
              role="tablist"
              aria-label="Published exams"
            >
              {visibleExams.map((exam) => {
                const id = String(exam.body?.id ?? getDocIdFromPath(exam.path));
                const title = String(exam.body?.title ?? exam.body?.name ?? id);
                return (
                  <Chip
                    key={exam.path}
                    selected={id === currentExamId}
                    onClick={() => setSelectedExamId(id)}
                  >
                    {title}
                  </Chip>
                );
              })}
            </div>

            {activeTab === 'merit' && availableGrades.length > 0 && (
              <div
                className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
                role="tablist"
                aria-label="Grades"
              >
                {availableGrades.map((g) => (
                  <Chip
                    key={g}
                    selected={gradesMatch(g, selectedGrade)}
                    onClick={() => setSelectedGrade(g)}
                  >
                    {formatGradeLabel(g)}
                  </Chip>
                ))}
              </div>
            )}

            {/* Segmented Tab Control */}
            <div
              role="tablist"
              aria-label="Results views"
              className="rounded-[18px] bg-white dark:bg-[#141c2f] border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] p-1 grid grid-cols-3 items-center"
            >
              {tabs.map((tab, idx) => {
                const selected = activeTab === tab.id;
                const prevSelected = idx > 0 && activeTab === tabs[idx - 1].id;
                return (
                  <div key={tab.id} className="relative flex items-center min-w-0">
                    {idx > 0 && !selected && !prevSelected && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2.5 bottom-2.5 w-px bg-[var(--mh-line)]"
                      />
                    )}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveTab(tab.id)}
                      className={`w-full min-h-[42px] px-2 rounded-[14px] text-xs sm:text-sm font-extrabold font-[var(--font-head)] transition-all truncate ${
                        selected
                          ? 'bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white shadow-[0_6px_14px_-6px_rgba(0,56,199,0.55)]'
                          : 'text-[var(--mh-text)]/80 hover:text-[var(--mh-navy)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Unified Include marks + CSV + Download PDF Control Card */}
            <div className="rounded-[18px] bg-white dark:bg-[#141c2f] border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <button
                type="button"
                role="checkbox"
                aria-checked={!levelsOnly}
                onClick={() => setLevelsOnly((v) => !v)}
                className="inline-flex items-center gap-2.5 min-h-[44px] self-start sm:self-auto text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
              >
                <span
                  className={`h-5 w-5 rounded-[6px] inline-flex items-center justify-center border transition-colors shrink-0 ${
                    !levelsOnly
                      ? 'bg-[#1b5cff] border-[#0038c7] text-white'
                      : 'bg-white dark:bg-[#18223a] border-[var(--mh-muted)]/40 text-transparent'
                  }`}
                >
                  <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />
                </span>
                <span>Include marks</span>
              </button>

              <div className="flex flex-wrap items-center justify-end gap-2.5 w-full sm:w-auto">
                {activeTab === 'merit' && meritData.rows.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDownloadCsv}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-[14px] bg-[rgba(0,41,183,0.09)] dark:bg-[rgba(141,162,255,0.14)] text-[var(--mh-primary)] text-xs font-extrabold whitespace-nowrap active:scale-[0.98] transition-transform"
                  >
                    <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>CSV</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canDownloadPdf}
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-[14px] bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white text-xs sm:text-sm font-extrabold whitespace-nowrap shadow-[0_8px_18px_-6px_rgba(0,56,199,0.5)] disabled:opacity-55 active:scale-[0.98] transition-transform"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{activeTab === 'report' ? 'Download report' : 'Download PDF'}</span>
                </button>
              </div>
            </div>
          </section>

          {/* 1. FULL MERIT LIST TAB */}
          {activeTab === 'merit' && (
            <>
              <StatGrid columns={3} className="no-print">
                <StatTile
                  variant="centered"
                  icon={Users}
                  label="Learners"
                  value={meritData.rows.length}
                  iconBgClass="bg-[#dce8fb] dark:bg-[#1d2e5c]"
                  iconTextClass="text-[#0038c7] dark:text-[#8da2ff]"
                />

                <StatTile
                  variant="centered"
                  icon={Medal}
                  label="Your Pos"
                  value={ownMeritRow?.position ? `#${ownMeritRow.position}` : '—'}
                  iconBgClass="bg-[#fcecd0] dark:bg-[#3d2d0d]"
                  iconTextClass="text-[#945900] dark:text-[#fcd34d]"
                />

                <StatTile
                  variant="centered"
                  icon={Trophy}
                  label="Top Pts"
                  value={topPointsValue}
                  iconBgClass="bg-[#12874b]"
                  iconTextClass="text-white"
                />
              </StatGrid>

              {loadingMerit ? (
                <Skeleton variant="listRow" count={6} />
              ) : meritError ? (
                <QueryErrorBanner
                  error={meritError}
                  title="Could not load merit list"
                  onRetry={() =>
                    void fetchMeritList(currentExamId, currentExamPathId, selectedGrade)
                  }
                />
              ) : (
                <MeritListSection
                  rows={meritData.rows}
                  subjects={meritData.subjects}
                  levelsOnly={levelsOnly}
                  positionLast={positionLast}
                  approval={approval}
                  isOwnRow={isOwnRow}
                  emptyTitle="No merit list results for this grade"
                  emptyDescription="No published marks were found for the selected exam and grade."
                />
              )}
            </>
          )}

          {/* 2. MY REPORT CARD TAB */}
          {activeTab === 'report' && (
            <>
              {loadingMarks && !activeReport ? (
                <Skeleton variant="subjectRow" count={4} />
              ) : !activeReport ? (
                <EmptyState
                  icon={Award}
                  title="No personal marks recorded for this exam"
                  description="Check the Merit list tab to view class standings or select another published exam."
                />
              ) : (
                <>
                  {chronologicalTrend.length > 1 && (
                    <GlassCard as="section" padding="md" className="no-print space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          Performance trend
                        </h3>
                        <span className="text-xs font-semibold text-[var(--mh-muted)]">
                          Mean mark across exams
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        {chronologicalTrend.map((item) => {
                          const meanRounded =
                            item.meanMark !== null ? Math.round(item.meanMark) : null;
                          const meanCbc =
                            meanRounded !== null ? markToCbc(meanRounded) : null;
                          const barClass =
                            meanCbc?.category === 'EE'
                              ? 'lvl-bar-ee'
                              : meanCbc?.category === 'ME'
                              ? 'lvl-bar-me'
                              : meanCbc?.category === 'AE'
                              ? 'lvl-bar-ae'
                              : 'lvl-bar-be';

                          return (
                            <div key={item.examId} className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-[var(--mh-text)] truncate">
                                  {item.title}
                                </span>
                                <span className="num text-[var(--mh-muted)] shrink-0">
                                  {!levelsOnly && meanRounded !== null
                                    ? `${meanRounded}% · `
                                    : ''}
                                  {item.totalPoints} pts
                                </span>
                              </div>
                              <div className="h-[6px] w-full rounded-full bg-[var(--mh-navy)]/10 dark:bg-white/10 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    meanRounded !== null ? barClass : 'bg-[var(--mh-line)]'
                                  }`}
                                  style={{
                                    width: `${Math.max(4, Math.min(100, meanRounded ?? 0))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </GlassCard>
                  )}

                  <section className="space-y-3.5 pb-4">
                    <StatGrid columns={3}>
                      <StatTile
                        variant="centered"
                        icon={Star}
                        label="Total Pts"
                        value={activeReport.totalPoints}
                        iconBgClass="bg-[#dce8fb] dark:bg-[#1d2e5c]"
                        iconTextClass="text-[#0038c7] dark:text-[#8da2ff]"
                      />

                      <StatTile
                        variant="centered"
                        icon={BarChart3}
                        label="Mean"
                        value={activeReport.meanLevel ?? '—'}
                        sublabel={
                          !levelsOnly && activeReport.meanMark !== null
                            ? `${Math.round(activeReport.meanMark)}%`
                            : undefined
                        }
                        iconBgClass="bg-[#12874b]"
                        iconTextClass="text-white"
                      />

                      <StatTile
                        variant="centered"
                        icon={Medal}
                        label="Position"
                        value={ownMeritRow?.position ? `#${ownMeritRow.position}` : '—'}
                        sublabel={
                          meritData.rows.length > 0
                            ? `of ${meritData.rows.length}`
                            : undefined
                        }
                        iconBgClass="bg-[#fcecd0] dark:bg-[#3d2d0d]"
                        iconTextClass="text-[#945900] dark:text-[#fcd34d]"
                      />
                    </StatGrid>

                    <SectionHeader
                      title={activeReport.title}
                      subtitle={
                        [activeReport.term, activeReport.dateLabel].filter(Boolean).join(' · ') ||
                        undefined
                      }
                    />

                    <ListStack>
                      {activeReport.subjects.map((subj) => {
                        const displayMark = subj.absent
                          ? 'A'
                          : levelsOnly
                          ? subj.level ?? '—'
                          : subj.mark !== null
                          ? `${subj.mark}%`
                          : '—';
                        return (
                          <SubjectRow
                            key={subj.code}
                            name={subj.code}
                            mark={displayMark}
                            pct={subj.mark ?? 0}
                            level={subj.level}
                            detail={
                              subj.absent
                                ? 'Absent'
                                : subj.points !== null
                                ? `${subj.points} ${subj.points === 1 ? 'pt' : 'pts'}`
                                : 'No mark'
                            }
                          />
                        );
                      })}
                    </ListStack>

                    <KnecPathwaysCard
                      pathways={computeKnecPathwayPercentages(activeReport.subjects)}
                      subtitle="KJSEA pathway percentages based on your scores in this exam"
                    />

                    {approval && (
                      <GlassCard
                        padding="md"
                        className="print-avoid-break flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <p className="mh-label">Official approval</p>
                          <p className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] print:text-[#0d1b5e]">
                            Published by {approval.publishedBy}, {approval.publishedDateLabel}
                          </p>
                        </div>
                        {approval.publishedSignature && (
                          <div className="bg-white rounded-[14px] border border-[var(--mh-line)] px-3 py-1.5 shadow-[var(--mh-shadow-sm)]">
                            <img
                              src={approval.publishedSignature}
                              alt={`Signature of ${approval.publishedBy}`}
                              className="h-10 w-auto object-contain select-none"
                            />
                          </div>
                        )}
                      </GlassCard>
                    )}
                  </section>
                </>
              )}
            </>
          )}

          {/* 3. PERSONAL ANALYSIS TAB */}
          {activeTab === 'analysis' && (
            <>
              {loadingMarks && !activeReport ? (
                <Skeleton variant="subjectRow" count={4} />
              ) : !activeReport || !personalAnalysis ? (
                <EmptyState
                  icon={BarChart3}
                  title="No personal marks to analyze yet"
                  description="Your personal trend, strongest subjects, and study tips appear once your marks are published for this exam."
                />
              ) : (
                <LearnerPersonalAnalysisPanel
                  analysis={personalAnalysis}
                  activeSubjects={activeReport.subjects}
                  chronologicalReports={chronologicalTrend}
                  levelsOnly={levelsOnly}
                  learnerName={profile?.name || profile?.username}
                />
              )}
            </>
          )}
        </div>

        <SchoolPrintFooter
          brand={brand}
          note={
            activeTab === 'merit'
              ? `${examTitle}${selectedGrade ? ` · ${formatGradeLabel(selectedGrade)}` : ''}${
                  approval
                    ? ` · Published by ${approval.publishedBy}, ${approval.publishedDateLabel}`
                    : ''
                }`
              : `${profile?.name || profile?.username || 'Learner'} · ${examTitle}${
                  approval
                    ? ` · Published by ${approval.publishedBy}, ${approval.publishedDateLabel}`
                    : ''
                }`
          }
        />
      </div>
    </M3PullToRefresh>
  );
}
