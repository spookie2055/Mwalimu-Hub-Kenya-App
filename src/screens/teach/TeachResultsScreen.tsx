import './teachPrint.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  Award,
  BarChart3,
  BookOpen,
  Check,
  Download,
  FileSpreadsheet,
  Share2,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { MeritListSection } from '../../components/results/MeritListSection';
import {
  SchoolManagementAnalysisPanel,
  TeacherOrGradeAnalysisPanel,
} from '../../components/results/ResultsAnalysisPanel';
import { WeightedProgressPanel } from '../../components/results/WeightedProgressPanel';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from '../../components/teach/SchoolPrintShell';
import { ShareParentPortalSheet } from '../../components/teach/ShareParentPortalSheet';
import {
  Chip,
  EmptyState,
  GlassCard,
  ListRow,
  ListStack,
  Pill,
  SectionHeader,
  Skeleton,
  StatGrid,
  StatTile,
  levelToPillTone,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { CBC_CATEGORY_CLASSES, CBC_POINTS_PER_SUBJECT, markToCbc } from '../../lib/cbc';
import {
  exportAnalysisPdf,
  exportMeritListCsv,
  exportMeritListPdf,
  exportSubjectRankingPdf,
} from '../../lib/reportExports';
import {
  buildCohortAnalysis,
  buildSchoolLevelAnalysis,
  getTeacherScopedSubjectsForGrade,
  type ExamTrendPoint,
} from '../../lib/resultsAnalysis';
import {
  buildMeritList,
  buildSubjectAnalysis,
  buildSubjectRanking,
  extractGradeLearners,
  getExamApprovalInfo,
  getExamMarksMap,
  getExamTimestamp,
  getExamVisibility,
  isExamVisibleToTeacher,
  resolveGradeSubjects,
  type MeritRow,
  type SubjectAnalysisRow,
} from '../../lib/resultsHelpers';
import {
  formatGradeLabel,
  getAssignEntries,
  getDocIdFromPath,
  gradesMatch,
  isDosOrHeadTeacher,
  isHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import { gradeHasExamParticipation } from '../../lib/weightedProgress';

type ResultsTab = 'merit' | 'subjects' | 'analysis' | 'progress';

function formatDelta(val: number | null, suffix = ''): string {
  if (val === null) return '—';
  const rounded = Math.round(val * 10) / 10;
  if (rounded === 0) return `0.0${suffix}`;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}${suffix}`;
}

export function TeachResultsScreen() {
  const { profile } = useAuth();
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
  const {
    docs: schoolDocs,
    error: schoolError,
    refetch: refetchSchool,
  } = useDocs('school');

  const brand = useSchoolBrandSettings(schoolDocs);
  const positionLast = brand.examOpts.positionPlacement === 'last';

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([refetchExams(), refetchLearners(), refetchMarks(), refetchSchool()]);
  }, [refetchExams, refetchLearners, refetchMarks, refetchSchool]);

  const [searchParams] = useSearchParams();
  const queryExamId = (searchParams.get('exam') ?? '').trim();
  const queryGrade = (searchParams.get('grade') ?? '').trim();
  const queryTab = (searchParams.get('tab') ?? '').trim();
  const appliedQueryRef = useRef<string>('');

  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [selectedGrade, setSelectedGrade] = useState<string>('');
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ResultsTab>(() =>
    queryTab === 'progress' || queryTab === 'analysis' || queryTab === 'subjects'
      ? queryTab
      : 'merit'
  );
  const [levelsOnly, setLevelsOnly] = useState<boolean>(brand.examOpts.levelsOnly);
  const [sharePortalOpen, setSharePortalOpen] = useState(false);
  const initializedLevelsDefaultRef = useRef(false);

  useEffect(() => {
    if (!initializedLevelsDefaultRef.current && schoolDocs.length > 0) {
      initializedLevelsDefaultRef.current = true;
      setLevelsOnly(brand.examOpts.levelsOnly);
    }
  }, [schoolDocs.length, brand.examOpts.levelsOnly]);

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const headTeacher = isHeadTeacher(profile);
  const isManagement = isDosOrHeadTeacher(profile, settingsDoc?.body);
  const assignEntries = useMemo(() => getAssignEntries(profile), [profile]);
  const [analysisScope, setAnalysisScope] = useState<'school' | 'grade'>(() =>
    headTeacher ? 'school' : 'grade'
  );

  const visibleChronological = useMemo(() => {
    return examDocs
      .filter((doc) => isExamVisibleToTeacher(doc.body, isManagement))
      .sort((a, b) => {
        const ta = getExamTimestamp(a);
        const tb = getExamTimestamp(b);
        if (ta !== tb) return ta - tb;
        return a.path.localeCompare(b.path);
      });
  }, [examDocs, isManagement]);

  const visibleNewestFirst = useMemo(
    () => [...visibleChronological].reverse(),
    [visibleChronological]
  );

  useEffect(() => {
    if (visibleNewestFirst.length === 0) {
      if (selectedExamId) setSelectedExamId('');
      return;
    }
    const qKey = `${queryExamId}::${queryGrade}`;
    if (queryExamId && appliedQueryRef.current !== qKey) {
      const matched = visibleNewestFirst.find(
        (e) =>
          String(e.body?.id ?? getDocIdFromPath(e.path)) === queryExamId ||
          getDocIdFromPath(e.path) === queryExamId
      );
      if (matched) {
        appliedQueryRef.current = qKey;
        setSelectedExamId(String(matched.body?.id ?? getDocIdFromPath(matched.path)));
        if (queryGrade) setSelectedGrade(queryGrade);
        return;
      }
    }
    if (
      !selectedExamId ||
      !visibleNewestFirst.some(
        (e) => String(e.body?.id ?? getDocIdFromPath(e.path)) === selectedExamId
      )
    ) {
      const first = visibleNewestFirst[0];
      setSelectedExamId(String(first.body?.id ?? getDocIdFromPath(first.path)));
    }
  }, [visibleNewestFirst, selectedExamId, queryExamId, queryGrade]);

  const selectedExamIndex = useMemo(
    () =>
      visibleChronological.findIndex(
        (e) => String(e.body?.id ?? getDocIdFromPath(e.path)) === selectedExamId
      ),
    [visibleChronological, selectedExamId]
  );

  const selectedExam =
    selectedExamIndex >= 0 ? visibleChronological[selectedExamIndex] : null;
  const previousExam =
    selectedExamIndex > 0 ? visibleChronological[selectedExamIndex - 1] : null;

  const availableGrades = useMemo(() => {
    const map = new Map<string, string>();
    const addGrade = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && !map.has(norm)) map.set(norm, formatGradeLabel(g));
    };

    const examGrades = Array.isArray(selectedExam?.body?.grades)
      ? (selectedExam?.body?.grades as unknown[]).map(String).filter(Boolean)
      : [];

    if (isManagement) {
      if (examGrades.length > 0) {
        examGrades.forEach(addGrade);
      } else {
        for (const doc of learnerDocs) {
          if (!isLearnerArchived(doc.body) && doc.body?.grade) {
            addGrade(String(doc.body.grade));
          }
        }
        assignEntries.forEach((e) => addGrade(e.grade));
      }
    } else {
      const assigned = assignEntries.map((e) => e.grade);
      if (profile?.cgrade) assigned.push(String(profile.cgrade));

      for (const g of assigned) {
        if (examGrades.length === 0 || examGrades.some((eg) => gradesMatch(eg, g))) {
          addGrade(g);
        }
      }
    }

    return sortGrades(Array.from(map.values()));
  }, [selectedExam, isManagement, learnerDocs, assignEntries, profile?.cgrade]);

  useEffect(() => {
    if (queryTab === 'progress' || queryTab === 'analysis' || queryTab === 'subjects' || queryTab === 'merit') {
      setActiveTab(queryTab);
    }
  }, [queryTab]);

  // Identify classes that actually have at least one exam entry for the selected exam.
  // Classes with zero entries did not participate and must not appear as blank in analysis.
  const currentExamId = selectedExam
    ? String(selectedExam.body?.id ?? getDocIdFromPath(selectedExam.path))
    : '';
  const currentExamPathId = selectedExam ? getDocIdFromPath(selectedExam.path) : '';
  const prevExamId = previousExam
    ? String(previousExam.body?.id ?? getDocIdFromPath(previousExam.path))
    : '';
  const prevExamPathId = previousExam ? getDocIdFromPath(previousExam.path) : '';

  const currentMarksMap = useMemo(
    () => (currentExamId ? getExamMarksMap(markDocs, currentExamId, currentExamPathId) : new Map()),
    [markDocs, currentExamId, currentExamPathId]
  );

  const prevMarksMap = useMemo(
    () => (prevExamId ? getExamMarksMap(markDocs, prevExamId, prevExamPathId) : null),
    [markDocs, prevExamId, prevExamPathId]
  );

  const selectedExamSubjects = useMemo(() => {
    if (selectedExam?.body?.subjectMode === 'selected' && Array.isArray(selectedExam.body.subjects)) {
      return (selectedExam.body.subjects as unknown[]).map(String).filter(Boolean);
    }
    return null;
  }, [selectedExam]);

  const { participatingGrades, excludedAnalysisGrades } = useMemo(() => {
    const participating: string[] = [];
    const excluded: string[] = [];
    for (const g of availableGrades) {
      const gLearners = extractGradeLearners(learnerDocs, g);
      const gSubjs = resolveGradeSubjects(g, gLearners, currentMarksMap, selectedExamSubjects);
      const gMerit = buildMeritList(gLearners, gSubjs, currentMarksMap);
      if (gradeHasExamParticipation(gMerit)) {
        participating.push(g);
      } else {
        excluded.push(g);
      }
    }
    return { participatingGrades: participating, excludedAnalysisGrades: excluded };
  }, [availableGrades, learnerDocs, currentMarksMap, selectedExamSubjects]);

  const displayedGradeChips =
    activeTab === 'analysis' && participatingGrades.length > 0
      ? participatingGrades
      : availableGrades;

  useEffect(() => {
    const pool = activeTab === 'analysis' && participatingGrades.length > 0 ? participatingGrades : availableGrades;
    if (pool.length === 0) {
      setSelectedGrade('');
      return;
    }
    if (!selectedGrade || !pool.some((g) => gradesMatch(g, selectedGrade))) {
      setSelectedGrade(pool[0]);
    }
  }, [activeTab, participatingGrades, availableGrades, selectedGrade]);

  const gradeLearners = useMemo(
    () => (selectedGrade ? extractGradeLearners(learnerDocs, selectedGrade) : []),
    [learnerDocs, selectedGrade]
  );

  const subjects = useMemo(
    () =>
      selectedGrade
        ? resolveGradeSubjects(selectedGrade, gradeLearners, currentMarksMap, selectedExamSubjects)
        : [],
    [selectedGrade, gradeLearners, currentMarksMap, selectedExamSubjects]
  );

  useEffect(() => {
    if (subjects.length === 0) {
      setSelectedSubject('');
      return;
    }
    if (!selectedSubject || !subjects.includes(selectedSubject)) {
      setSelectedSubject(subjects[0]);
    }
  }, [subjects, selectedSubject]);

  const meritList = useMemo(
    () => buildMeritList(gradeLearners, subjects, currentMarksMap),
    [gradeLearners, subjects, currentMarksMap]
  );

  const prevMeritList = useMemo(
    () =>
      prevMarksMap
        ? buildMeritList(gradeLearners, subjects, prevMarksMap)
        : [],
    [gradeLearners, subjects, prevMarksMap]
  );

  const subjectRanking = useMemo(
    () =>
      selectedSubject
        ? buildSubjectRanking(gradeLearners, selectedSubject, currentMarksMap)
        : [],
    [gradeLearners, selectedSubject, currentMarksMap]
  );

  const analysisRows = useMemo(
    () => buildSubjectAnalysis(gradeLearners, subjects, currentMarksMap, prevMarksMap),
    [gradeLearners, subjects, currentMarksMap, prevMarksMap]
  );

  const teacherTaughtSubjects = useMemo(() => {
    if (isManagement || !selectedGrade) return null;
    const assigned = getTeacherScopedSubjectsForGrade(profile, selectedGrade);
    if (!assigned || assigned.length === 0) return null;
    const matched = subjects.filter((s) =>
      assigned.some((a) => a.trim().toUpperCase() === s.trim().toUpperCase())
    );
    return matched.length > 0 ? matched : null;
  }, [isManagement, profile, selectedGrade, subjects]);

  const scopedSubjectsForCohort = teacherTaughtSubjects ?? subjects;

  const gradeTrends = useMemo<ExamTrendPoint[]>(() => {
    if (!selectedGrade || gradeLearners.length === 0) return [];
    return visibleChronological.map((exam) => {
      const eid = String(exam.body?.id ?? getDocIdFromPath(exam.path));
      const ePathId = getDocIdFromPath(exam.path);
      const mMap = getExamMarksMap(markDocs, eid, ePathId);
      const eSubjects = resolveGradeSubjects(selectedGrade, gradeLearners, mMap);
      const activeSubjs =
        teacherTaughtSubjects && teacherTaughtSubjects.length > 0
          ? eSubjects.filter((s) =>
              teacherTaughtSubjects.some(
                (t) => t.trim().toUpperCase() === s.trim().toUpperCase()
              )
            )
          : eSubjects;
      const rows = buildSubjectAnalysis(
        gradeLearners,
        activeSubjs.length > 0 ? activeSubjs : eSubjects,
        mMap,
        null
      ).filter((r) => r.satCount > 0);
      const markVals = rows.map((r) => r.meanMark).filter((v): v is number => v !== null);
      const ptVals = rows.map((r) => r.meanPoints).filter((v): v is number => v !== null);
      const eeMe = rows.reduce((sum, r) => sum + r.counts.EE + r.counts.ME, 0);
      const sat = rows.reduce((sum, r) => sum + r.satCount, 0);
      const meritRows = buildMeritList(gradeLearners, activeSubjs.length > 0 ? activeSubjs : eSubjects, mMap);
      return {
        examId: eid,
        title: String(exam.body?.title ?? exam.body?.name ?? eid),
        meanMark: markVals.length > 0 ? markVals.reduce((a, b) => a + b, 0) / markVals.length : null,
        meanPoints: ptVals.length > 0 ? ptVals.reduce((a, b) => a + b, 0) / ptVals.length : null,
        assessedCount: meritRows.filter((r) => r.validCount > 0).length,
        eeMeRate: sat > 0 ? (eeMe / sat) * 100 : null,
      };
    });
  }, [selectedGrade, gradeLearners, visibleChronological, markDocs, teacherTaughtSubjects]);

  const cohortAnalysis = useMemo(() => {
    const scopeLabel = teacherTaughtSubjects
      ? `Your taught subjects (${teacherTaughtSubjects.join(', ')}) · ${formatGradeLabel(selectedGrade)}`
      : `${formatGradeLabel(selectedGrade)} overview`;
    return buildCohortAnalysis({
      scopeLabel,
      scopedSubjects: scopedSubjectsForCohort,
      meritList,
      prevMeritList,
      analysisRows,
      trends: gradeTrends,
      gradeLabel: selectedGrade,
      isSubjectTeacherScope: Boolean(teacherTaughtSubjects),
    });
  }, [
    teacherTaughtSubjects,
    selectedGrade,
    scopedSubjectsForCohort,
    meritList,
    prevMeritList,
    analysisRows,
    gradeTrends,
  ]);

  const schoolLevelAnalysis = useMemo(() => {
    if (!isManagement || participatingGrades.length === 0) return null;

    const gradeDataMap = new Map<
      string,
      {
        learnersCount: number;
        meritList: MeritRow[];
        prevMeritList: MeritRow[];
        subjects: string[];
        analysisRows: SubjectAnalysisRow[];
      }
    >();

    for (const g of participatingGrades) {
      const gLearners = extractGradeLearners(learnerDocs, g);
      const gSubjects = resolveGradeSubjects(g, gLearners, currentMarksMap, selectedExamSubjects);
      const gMerit = buildMeritList(gLearners, gSubjects, currentMarksMap);
      const gPrevMerit = prevMarksMap ? buildMeritList(gLearners, gSubjects, prevMarksMap) : [];
      const gAnalysis = buildSubjectAnalysis(gLearners, gSubjects, currentMarksMap, prevMarksMap);
      gradeDataMap.set(normalizeGradeKey(g), {
        learnersCount: gLearners.length,
        meritList: gMerit,
        prevMeritList: gPrevMerit,
        subjects: gSubjects,
        analysisRows: gAnalysis,
      });
    }

    const schoolTrends: ExamTrendPoint[] = visibleChronological.map((exam) => {
      const eid = String(exam.body?.id ?? getDocIdFromPath(exam.path));
      const ePathId = getDocIdFromPath(exam.path);
      const mMap = getExamMarksMap(markDocs, eid, ePathId);
      const examGrades = Array.isArray(exam.body?.grades)
        ? (exam.body?.grades as unknown[]).map(String).filter(Boolean)
        : availableGrades;
      const scopeGrades = examGrades.length > 0 ? examGrades : availableGrades;
      let markSum = 0;
      let markCnt = 0;
      let ptsSum = 0;
      let ptsCnt = 0;
      let eeMe = 0;
      let sat = 0;
      let assessedTotal = 0;

      for (const g of scopeGrades) {
        const gLearners = extractGradeLearners(learnerDocs, g);
        const gSubjs = resolveGradeSubjects(g, gLearners, mMap);
        const gMerit = buildMeritList(gLearners, gSubjs, mMap);
        if (!gradeHasExamParticipation(gMerit)) continue;
        const rows = buildSubjectAnalysis(gLearners, gSubjs, mMap, null).filter(
          (r) => r.satCount > 0
        );
        for (const r of rows) {
          if (r.meanMark !== null) {
            markSum += r.meanMark;
            markCnt += 1;
          }
          if (r.meanPoints !== null) {
            ptsSum += r.meanPoints;
            ptsCnt += 1;
          }
          eeMe += r.counts.EE + r.counts.ME;
          sat += r.satCount;
        }
        assessedTotal += gMerit.filter((r) => r.validCount > 0).length;
      }

      return {
        examId: eid,
        title: String(exam.body?.title ?? exam.body?.name ?? eid),
        meanMark: markCnt > 0 ? markSum / markCnt : null,
        meanPoints: ptsCnt > 0 ? ptsSum / ptsCnt : null,
        assessedCount: assessedTotal,
        eeMeRate: sat > 0 ? (eeMe / sat) * 100 : null,
      };
    });

    return buildSchoolLevelAnalysis({
      grades: participatingGrades,
      gradeDataMap,
      trends: schoolTrends,
    });
  }, [
    isManagement,
    participatingGrades,
    availableGrades,
    learnerDocs,
    currentMarksMap,
    prevMarksMap,
    selectedExamSubjects,
    visibleChronological,
    markDocs,
  ]);

  // Overall CBC performance distribution across assessed learners
  const overallDistribution = useMemo(() => {
    const counts = { EE: 0, ME: 0, AE: 0, BE: 0 };
    let total = 0;
    for (const row of meritList) {
      const cat = row.meanLevel
        ? (row.meanLevel.slice(0, 2).toUpperCase() as 'EE' | 'ME' | 'AE' | 'BE')
        : null;
      if (cat && cat in counts) {
        counts[cat] += 1;
        total += 1;
      }
    }
    return {
      total,
      bands: [
        { key: 'EE' as const, label: 'EE (75–100)', count: counts.EE, bar: 'bg-[#12874b]' },
        { key: 'ME' as const, label: 'ME (50–74)', count: counts.ME, bar: 'bg-[#1b5cff]' },
        { key: 'AE' as const, label: 'AE (25–49)', count: counts.AE, bar: 'bg-[#f59e0b]' },
        { key: 'BE' as const, label: 'BE (Below 25)', count: counts.BE, bar: 'bg-[#dc2626]' },
      ],
    };
  }, [meritList]);

  const loading = loadingExams || loadingLearners || loadingMarks;
  const dataError = examsError ?? learnersError ?? marksError ?? schoolError;

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton variant="statTile" count={3} />
        <Skeleton variant="listRow" count={5} />
      </div>
    );
  }

  if (dataError) {
    return (
      <QueryErrorBanner
        error={dataError}
        title="Could not load exam results"
        onRetry={() => void handleRefreshAll()}
      />
    );
  }

  if (visibleNewestFirst.length === 0) {
    return (
      <M3PullToRefresh onRefresh={handleRefreshAll}>
        <EmptyState
          icon={Award}
          title="No visible exams yet"
          description={
            headTeacher
              ? 'Create an exam in Settings > Exams to view results and merit lists.'
              : 'Exam results appear once the head teacher sets visibility to Teachers only or Learners and teachers.'
          }
        />
      </M3PullToRefresh>
    );
  }

  const examTitle = String(
    selectedExam?.body?.title ?? selectedExam?.body?.name ?? currentExamId
  );
  const approval = getExamApprovalInfo(selectedExam?.body);
  const maxPossiblePoints = subjects.length * CBC_POINTS_PER_SUBJECT;
  const topPointsValue = meritList[0]?.validCount
    ? maxPossiblePoints > 0
      ? `${meritList[0].totalPoints}/${maxPossiblePoints}`
      : `${meritList[0].totalPoints}`
    : '—';

  const meritDisplayMode: 'names' | 'adm' =
    (settingsDoc?.body?.examOpts as Record<string, unknown> | undefined)?.meritDisplayMode === 'adm'
      ? 'adm'
      : 'names';
  const classTeacherName = (() => {
    const examCt = selectedExam?.body?.classTeacher;
    if (typeof examCt === 'string' && examCt.trim()) return examCt.trim();
    if (
      examCt &&
      typeof examCt === 'object' &&
      selectedGrade
    ) {
      const map = examCt as Record<string, unknown>;
      const matchKey = Object.keys(map).find((k) => gradesMatch(k, selectedGrade));
      if (matchKey && typeof map[matchKey] === 'string' && String(map[matchKey]).trim()) {
        return String(map[matchKey]).trim();
      }
    }
    if (profile?.cgrade && selectedGrade && gradesMatch(String(profile.cgrade), selectedGrade)) {
      return String(profile.name ?? '').trim();
    }
    return '';
  })();

  const handleDownloadPdf = () => {
    if (activeTab === 'merit') {
      exportMeritListPdf({
        brand,
        examTitle,
        gradeLabel: selectedGrade,
        classTeacherName,
        rows: meritList,
        subjects,
        levelsOnly,
        approval,
        positionLast,
        displayMode: meritDisplayMode,
      });
    } else if (activeTab === 'subjects') {
      exportSubjectRankingPdf({
        brand,
        examTitle,
        gradeLabel: selectedGrade,
        subject: selectedSubject,
        ranking: subjectRanking,
        levelsOnly,
        approval,
      });
    } else {
      exportAnalysisPdf({
        brand,
        examTitle,
        gradeLabel: selectedGrade,
        previousExamTitle: previousExam
          ? String(previousExam.body?.title ?? getDocIdFromPath(previousExam.path))
          : null,
        analysisRows,
        levelsOnly,
        approval,
      });
    }
  };

  const handleDownloadCsv = () => {
    exportMeritListCsv({
      examTitle,
      gradeLabel: selectedGrade,
      rows: meritList,
      subjects,
      levelsOnly,
      positionLast,
    });
  };

  const tabs: Array<{ id: ResultsTab; label: string }> = [
    { id: 'merit', label: 'Merit list' },
    { id: 'subjects', label: 'Subjects' },
    { id: 'analysis', label: 'Analysis' },
    { id: 'progress', label: 'Progress' },
  ];

  return (
    <M3PullToRefresh onRefresh={handleRefreshAll}>
      <div className="space-y-4">
        <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />

        <div className="print-page-body space-y-4">
          {/* Print-Only School Letterhead */}
          <SchoolPrintLetterhead
            brand={brand}
            reportTitle={
              activeTab === 'merit'
                ? levelsOnly
                  ? 'CBC Levels Merit List'
                  : 'Official Merit List'
                : levelsOnly
                ? 'CBC Levels Assessment Report'
                : 'Merit & Assessment Report'
            }
            subtitle={`${examTitle}${selectedGrade ? ` · ${formatGradeLabel(selectedGrade)}` : ''}`}
          />

          {/* Exam & Grade Chips + Segmented Control + Action Bar */}
          <section className="no-print space-y-2.5">
            {activeTab !== 'progress' && (
              <div
                className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
                role="tablist"
                aria-label="Exams"
              >
                {visibleNewestFirst.map((exam) => {
                  const id = String(exam.body?.id ?? getDocIdFromPath(exam.path));
                  const title = String(exam.body?.title ?? exam.body?.name ?? id);
                  const vis = getExamVisibility(exam.body);
                  const isClosed = exam.body?.closed === true;
                  const tag =
                    headTeacher && vis === 'draft'
                      ? 'Draft'
                      : !isClosed
                      ? 'Open'
                      : null;

                  return (
                    <Chip
                      key={exam.path}
                      selected={id === currentExamId}
                      onClick={() => setSelectedExamId(id)}
                      count={tag ?? undefined}
                    >
                      {title}
                    </Chip>
                  );
                })}
              </div>
            )}

            {activeTab !== 'progress' && displayedGradeChips.length > 0 && (
              <div
                className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
                role="tablist"
                aria-label="Grades"
              >
                {displayedGradeChips.map((g) => (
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
              className="rounded-[18px] bg-white dark:bg-[#141c2f] border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] p-1 grid grid-cols-4 items-center"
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
                      className={`w-full min-h-[42px] px-1.5 sm:px-2 rounded-[14px] text-[11px] sm:text-sm font-extrabold font-[var(--font-head)] transition-all truncate ${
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

            {/* Unified Action Control Bar: Include marks checkbox + Share + CSV + Download PDF */}
            {activeTab !== 'progress' && gradeLearners.length > 0 && (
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
                  {selectedExam && (
                    <button
                      type="button"
                      onClick={() => setSharePortalOpen(true)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-[14px] bg-[rgba(0,41,183,0.09)] dark:bg-[rgba(141,162,255,0.14)] text-[var(--mh-primary)] text-xs font-extrabold whitespace-nowrap active:scale-[0.98] transition-transform"
                    >
                      <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Parent link</span>
                    </button>
                  )}

                  {activeTab === 'merit' && meritList.length > 0 && (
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
                    disabled={meritList.length === 0}
                    onClick={handleDownloadPdf}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-[14px] bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white text-xs sm:text-sm font-extrabold whitespace-nowrap shadow-[0_8px_18px_-6px_rgba(0,56,199,0.5)] disabled:opacity-55 active:scale-[0.98] transition-transform"
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Download PDF</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 3-Column Centered Summary Stat Row */}
          {activeTab !== 'progress' && gradeLearners.length > 0 && (
            <StatGrid columns={3} className="no-print">
              <StatTile
                variant="centered"
                icon={Users}
                label="Learners"
                value={meritList.length}
                iconBgClass="bg-[#dce8fb] dark:bg-[#1d2e5c]"
                iconTextClass="text-[#0038c7] dark:text-[#8da2ff]"
              />
              <StatTile
                variant="centered"
                icon={BookOpen}
                label="Subjects"
                value={subjects.length}
                iconBgClass="bg-[#dce8fb] dark:bg-[#1d2e5c]"
                iconTextClass="text-[#0038c7] dark:text-[#8da2ff]"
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
          )}

          {/* Active Content */}
          {activeTab === 'progress' ? (
            <WeightedProgressPanel
              examDocs={visibleChronological}
              learnerDocs={learnerDocs}
              markDocs={markDocs}
              brand={brand}
              levelsOnly={levelsOnly}
              canEdit={isManagement || Boolean(profile?.role && profile.role !== 'student')}
            />
          ) : gradeLearners.length === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No learners in this grade"
              description="Add learners to this grade to view merit lists and subject analysis."
            />
          ) : (
            <>
              {/* 1. FULL MERIT LIST */}
              {activeTab === 'merit' && (() => {
                const levelInfo = (() => {
                  const m = String(selectedGrade ?? '').match(/\b(\d{1,2})\b/);
                  const n = m ? Number(m[1]) : null;
                  if (n === null || n < 1 || n > 12) return null;
                  if (n <= 3) return 'Lower Primary (Grades 1-3)';
                  if (n <= 6) return 'Upper Primary (Grades 4-6)';
                  if (n <= 9) return 'Junior School (Grades 7-9)';
                  return 'Senior School (Grades 10-12)';
                })();
                return (
                  <div className="space-y-2.5">
                    {levelInfo && (
                      <p className="text-xs font-extrabold text-[var(--mh-muted)] px-1 no-print">
                        Education level: <span className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{levelInfo}</span> · {formatGradeLabel(selectedGrade)}
                      </p>
                    )}
                    <MeritListSection
                      rows={meritList}
                      subjects={subjects}
                      levelsOnly={levelsOnly}
                      positionLast={positionLast}
                      approval={approval}
                      displayMode={meritDisplayMode}
                      pageSize={25}
                      examTitle={examTitle}
                      gradeLabel={selectedGrade}
                      classTeacherName={classTeacherName}
                      showSummaryAndChampions
                    />
                  </div>
                );
              })()}

              {/* 2. SUBJECT RANKINGS */}
              {activeTab === 'subjects' && (
                <section className="space-y-3.5">
                  <div className="no-print flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                    {subjects.map((subj) => (
                      <Chip
                        key={subj}
                        selected={selectedSubject === subj}
                        onClick={() => setSelectedSubject(subj)}
                      >
                        {subj}
                      </Chip>
                    ))}
                  </div>

                  <SectionHeader
                    title={`${selectedSubject} ranking`}
                    rightNode={
                      <span className="text-xs font-bold text-[var(--mh-muted)] num">
                        {subjectRanking.length} learners
                      </span>
                    }
                    className="!mt-0"
                  />

                  <ListStack>
                    {subjectRanking.map((entry) => {
                      const cbc = entry.mark !== null ? markToCbc(entry.mark) : null;
                      return (
                        <ListRow
                          key={entry.item.id}
                          avatarText={!positionLast ? String(entry.position ?? '—') : undefined}
                          leadingTone={entry.position && entry.position <= 3 ? 'gold' : 'me'}
                          title={entry.item.name}
                          subtitle={`Adm ${entry.item.adm}`}
                          pill={
                            cbc
                              ? { label: cbc.level, tone: levelToPillTone(cbc.level) }
                              : entry.isAbsent
                              ? { label: 'Absent', tone: 'ae' }
                              : undefined
                          }
                          trailing={
                            <div className="flex items-center gap-2 shrink-0">
                              {!levelsOnly && (
                                <span className="num text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                  {entry.isAbsent ? 'A' : entry.mark !== null ? `${entry.mark}%` : '—'}
                                </span>
                              )}
                              {positionLast && (
                                <span className="h-8 w-8 rounded-full bg-[var(--mh-bg)] text-[var(--mh-navy)] dark:text-[var(--mh-text)] num text-xs font-extrabold flex items-center justify-center shrink-0">
                                  {entry.position ?? '—'}
                                </span>
                              )}
                            </div>
                          }
                        />
                      );
                    })}
                  </ListStack>
                </section>
              )}

              {/* 3. SUBJECT & ROLE-BASED ANALYSIS */}
              {activeTab === 'analysis' && (
                <section className="space-y-4">
                  {excludedAnalysisGrades.length > 0 && participatingGrades.length > 0 && (
                    <p className="no-print rounded-[12px] bg-[var(--mh-bg)] border border-[var(--mh-line)] px-3 py-2 text-[11px] font-semibold text-[var(--mh-muted)]">
                      {excludedAnalysisGrades.length}{' '}
                      {excludedAnalysisGrades.length === 1 ? 'class' : 'classes'} had zero exam entries and{' '}
                      {excludedAnalysisGrades.length === 1 ? 'was' : 'were'} automatically excluded:{' '}
                      <strong className="text-[var(--mh-text)]">
                        {excludedAnalysisGrades.map(formatGradeLabel).join(', ')}
                      </strong>
                    </p>
                  )}

                  {participatingGrades.length === 0 ? (
                    <EmptyState
                      icon={BarChart3}
                      title="No exam entries recorded yet"
                      description="Enter marks for at least one participating class to generate exam analysis. Classes with zero entries are excluded automatically."
                    />
                  ) : (
                    <>
                  {isManagement && schoolLevelAnalysis && (
                    <div className="no-print flex items-center gap-2">
                      <Chip
                        selected={analysisScope === 'school'}
                        onClick={() => setAnalysisScope('school')}
                      >
                        School overview ({participatingGrades.length} {participatingGrades.length === 1 ? 'class' : 'classes'})
                      </Chip>
                      <Chip
                        selected={analysisScope === 'grade'}
                        onClick={() => setAnalysisScope('grade')}
                      >
                        {formatGradeLabel(selectedGrade)} details
                      </Chip>
                    </div>
                  )}

                  {isManagement && analysisScope === 'school' && schoolLevelAnalysis ? (
                    <SchoolManagementAnalysisPanel
                      schoolAnalysis={schoolLevelAnalysis}
                      levelsOnly={levelsOnly}
                    />
                  ) : (
                    <TeacherOrGradeAnalysisPanel
                      analysis={cohortAnalysis}
                      levelsOnly={levelsOnly}
                    />
                  )}

                  {/* Overall Performance Distribution Card */}
                  {overallDistribution.total > 0 && (
                    <GlassCard padding="md" className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          Performance Distribution ({formatGradeLabel(selectedGrade)})
                        </h3>
                        <span className="text-xs font-bold text-[var(--mh-muted)] num">
                          {overallDistribution.total} assessed
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        {overallDistribution.bands.map((band) => {
                          const pct =
                            overallDistribution.total > 0
                              ? (band.count / overallDistribution.total) * 100
                              : 0;
                          return (
                            <div
                              key={band.key}
                              className="grid grid-cols-[106px_1fr_48px] items-center gap-2.5"
                            >
                              <span className="text-xs font-bold text-[var(--mh-text)] truncate">
                                {band.label}
                              </span>
                              <div className="h-2.5 w-full rounded-full bg-[var(--mh-bg-2)] dark:bg-white/10 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${band.bar} transition-all duration-300`}
                                  style={{ width: `${pct > 0 ? Math.max(6, pct) : 0}%` }}
                                />
                              </div>
                              <span className="text-xs font-extrabold num text-right text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                                {pct.toFixed(1)}%
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </GlassCard>
                  )}

                  {previousExam && (
                    <p className="text-xs font-semibold text-[var(--mh-muted)] px-0.5">
                      Change compared with{' '}
                      <span className="font-bold text-[var(--mh-text)]">
                        {String(previousExam.body?.title ?? getDocIdFromPath(previousExam.path))}
                      </span>
                    </p>
                  )}

                  <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]">
                    {analysisRows.map((row) => {
                      const deltaValue = levelsOnly ? row.pointsDelta : row.markDelta;
                      const deltaFormatted = levelsOnly
                        ? formatDelta(row.pointsDelta, ' pts')
                        : formatDelta(row.markDelta, '%');

                      return (
                        <GlassCard
                          key={row.subject}
                          as="article"
                          padding="md"
                          className="print-avoid-break space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-0.5">
                              <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                                {row.subject}
                              </h3>
                              <p className="text-xs font-semibold text-[var(--mh-muted)] num">
                                {row.satCount} assessed
                              </p>
                            </div>

                            {row.meanLevel && (
                              <Pill tone={levelToPillTone(row.meanLevel)}>
                                {row.meanLevel}
                              </Pill>
                            )}
                          </div>

                          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--mh-line)]">
                            {!levelsOnly && (
                              <div className="min-w-0">
                                <p className="mh-label !text-[10.5px] truncate">
                                  Mean mark
                                </p>
                                <p className="text-sm num text-[var(--mh-text)] mt-0.5">
                                  {row.meanMark !== null ? `${row.meanMark.toFixed(1)}%` : '—'}
                                </p>
                              </div>
                            )}

                            <div className="min-w-0">
                              <p className="mh-label !text-[10.5px] truncate">
                                Mean points
                              </p>
                              <p className="text-sm num text-[var(--mh-text)] mt-0.5">
                                {row.meanPoints !== null ? row.meanPoints.toFixed(2) : '—'}
                              </p>
                            </div>

                            <div className={levelsOnly ? 'col-span-2 min-w-0' : 'min-w-0'}>
                              <p className="mh-label !text-[10.5px] truncate">
                                vs previous
                              </p>
                              <p
                                className={`text-sm num inline-flex items-center gap-1 mt-0.5 ${
                                  deltaValue === null
                                    ? 'text-[var(--mh-muted)]'
                                    : deltaValue > 0
                                    ? 'text-[var(--mh-ee)]'
                                    : deltaValue < 0
                                    ? 'text-[var(--mh-be)]'
                                    : 'text-[var(--mh-muted)]'
                                }`}
                              >
                                {deltaValue !== null && deltaValue > 0 && (
                                  <TrendingUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                )}
                                {deltaValue !== null && deltaValue < 0 && (
                                  <TrendingDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                )}
                                <span>{deltaFormatted}</span>
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 min-[380px]:grid-cols-4 gap-1.5 pt-2 border-t border-[var(--mh-line)]">
                            {(['EE', 'ME', 'AE', 'BE'] as const).map((cat) => {
                              const cls = CBC_CATEGORY_CLASSES[cat];
                              return (
                                <div
                                  key={cat}
                                  className={`min-w-0 rounded-[12px] px-2 py-1.5 text-center ${cls.bg}`}
                                >
                                  <p className={`text-[10px] font-extrabold ${cls.text}`}>{cat}</p>
                                  <p className={`text-sm num ${cls.text}`}>
                                    {row.counts[cat]}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </GlassCard>
                      );
                    })}
                  </div>
                    </>
                  )}
                </section>
              )}
            </>
          )}
        </div>

        <SchoolPrintFooter
          brand={brand}
          note={`${examTitle}${selectedGrade ? ` · ${formatGradeLabel(selectedGrade)}` : ''}${
            approval ? ` · Published by ${approval.publishedBy}, ${approval.publishedDateLabel}` : ''
          }`}
        />

        <ShareParentPortalSheet
          open={sharePortalOpen}
          onClose={() => setSharePortalOpen(false)}
          examDoc={selectedExam}
          schoolDocs={schoolDocs}
          learnerDocs={learnerDocs}
          markDocs={markDocs}
          levelsOnlyOverride={levelsOnly}
        />
      </div>
    </M3PullToRefresh>
  );
}
