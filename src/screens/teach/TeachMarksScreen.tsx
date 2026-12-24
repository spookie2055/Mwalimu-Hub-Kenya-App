import './teachPrint.css';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardEdit,
  Download,
  Lock,
  RefreshCw,
  Settings2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { ExamsManagerSection } from '../../components/teach/ExamsManagerSection';
import { RatManagerPanel } from '../../components/teach/RatManagerPanel';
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
  Pill,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import {
  CBC_CATEGORY_CLASSES,
  computeMean,
  isAbsentOrBlank,
  markToCbc,
  parseMark,
} from '../../lib/cbc';
import { saveDoc } from '../../lib/docs';
import { formatServerError } from '../../lib/errors';
import { exportMarksheetPdf } from '../../lib/reportExports';
import { getExamTimestamp, getExamVisibility } from '../../lib/resultsHelpers';
import {
  canControlAcademic,
  formatGradeLabel,
  getAssignEntries,
  getDocIdFromPath,
  getLearnerIdFromPath,
  gradesMatch,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

type MarksSectionMode = 'exams' | 'rats' | 'manage';
type RowSaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'retrying' | 'error' | 'invalid';
type MarksPdfMode = 'marks' | 'levels';

interface RowStatusInfo {
  state: RowSaveState;
  message?: string;
}

function validateMarkInput(raw: string): {
  valid: boolean;
  normalizedDisplay: string;
  storedValue: number | 'A' | null;
  error?: string;
} {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { valid: true, normalizedDisplay: '', storedValue: null };
  }
  if (trimmed.toUpperCase() === 'A') {
    return { valid: true, normalizedDisplay: 'A', storedValue: 'A' };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return {
      valid: false,
      normalizedDisplay: raw,
      storedValue: null,
      error: 'Enter 0–100 or A',
    };
  }
  return { valid: true, normalizedDisplay: trimmed, storedValue: num };
}

function getExamParticipatingAssignments(
  examDoc: DocRecord<Record<string, unknown>>,
  assignEntries: ReadonlyArray<{ grade: string; subjects: string[] }>
): Array<{ grade: string; subjects: string[] }> {
  const examGrades = Array.isArray(examDoc.body?.grades)
    ? (examDoc.body.grades as unknown[]).map(String).filter(Boolean)
    : [];
  const isSelectedSubjects =
    examDoc.body?.subjectMode === 'selected' &&
    Array.isArray(examDoc.body?.subjects) &&
    examDoc.body.subjects.length > 0;
  const allowedSubjSet = isSelectedSubjects
    ? new Set((examDoc.body?.subjects as unknown[]).map((s) => String(s).trim().toUpperCase()))
    : null;

  const eligible: Array<{ grade: string; subjects: string[] }> = [];
  for (const entry of assignEntries) {
    const gradeMatches =
      examGrades.length === 0 || examGrades.some((eg) => gradesMatch(eg, entry.grade));
    if (!gradeMatches) continue;
    const filteredSubjects = allowedSubjSet
      ? entry.subjects.filter((s) => allowedSubjSet.has(s.trim().toUpperCase()))
      : [...entry.subjects];
    if (filteredSubjects.length > 0) {
      eligible.push({
        grade: formatGradeLabel(entry.grade),
        subjects: filteredSubjects,
      });
    }
  }
  return eligible;
}

export function TeachMarksScreen() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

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

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const academicControl = useMemo(
    () => canControlAcademic(profile, settingsDoc?.body),
    [profile, settingsDoc?.body]
  );

  const brand = useSchoolBrandSettings(schoolDocs);
  const assignEntries = useMemo(() => getAssignEntries(profile), [profile]);

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([refetchExams(), refetchLearners(), refetchMarks()]);
  }, [refetchExams, refetchLearners, refetchMarks]);

  const [sectionMode, setSectionMode] = useState<MarksSectionMode>(() => {
    const tab = searchParams.get('tab');
    if (tab === 'rats') return 'rats';
    if (tab === 'manage') return 'manage';
    return 'exams';
  });

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab === 'rats') {
      setSectionMode('rats');
    } else if (tab === 'manage' && academicControl) {
      setSectionMode('manage');
    }
  }, [searchParams, academicControl]);

  useEffect(() => {
    if (sectionMode === 'manage' && !academicControl) {
      setSectionMode('exams');
    }
  }, [sectionMode, academicControl]);
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [selectedGrade, setSelectedGrade] = useState<string>('');
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [pdfMode, setPdfMode] = useState<MarksPdfMode>('marks');

  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [rowStatus, setRowStatus] = useState<Record<string, RowStatusInfo>>({});

  const timersRef = useRef<Map<string, number>>(new Map());
  const pendingPayloadRef = useRef<
    Map<
      string,
      { examId: string; learnerId: string; subject: string; storedValue: number | 'A' | null }
    >
  >(new Map());
  const inputRefs = useRef<Map<number, HTMLInputElement>>(new Map());
  const handledUrlExamRef = useRef<string>('');

  const sortedExams = useMemo(() => {
    return [...examDocs].sort((a, b) => {
      const aClosed = a.body?.closed === true ? 1 : 0;
      const bClosed = b.body?.closed === true ? 1 : 0;
      if (aClosed !== bClosed) return aClosed - bClosed;
      return getExamTimestamp(b) - getExamTimestamp(a);
    });
  }, [examDocs]);

  const activeExam = useMemo(
    () =>
      activeExamId
        ? sortedExams.find(
            (e) =>
              String(e.body?.id ?? getDocIdFromPath(e.path)) === activeExamId ||
              getDocIdFromPath(e.path) === activeExamId
          ) ?? null
        : null,
    [sortedExams, activeExamId]
  );

  // If navigated with explicit ?exam= query parameter, open or redirect appropriately once loaded
  useEffect(() => {
    const paramExam = (searchParams.get('exam') ?? '').trim();
    if (!paramExam || sortedExams.length === 0 || handledUrlExamRef.current === paramExam) return;
    const found = sortedExams.find(
      (e) =>
        String(e.body?.id ?? getDocIdFromPath(e.path)) === paramExam ||
        getDocIdFromPath(e.path) === paramExam
    );
    if (!found) return;
    handledUrlExamRef.current = paramExam;
    const examId = String(found.body?.id ?? getDocIdFromPath(found.path));
    if (found.body?.closed === true) {
      navigate(`/teach/results?exam=${encodeURIComponent(examId)}`, { replace: true });
      return;
    }
    const eligible = getExamParticipatingAssignments(found, assignEntries);
    if (eligible.length > 0) {
      setActiveExamId(examId);
    }
  }, [searchParams, sortedExams, assignEntries, navigate]);

  const activeEligibleEntries = useMemo(() => {
    if (!activeExam) return [];
    return getExamParticipatingAssignments(activeExam, assignEntries);
  }, [activeExam, assignEntries]);

  const gradeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of activeEligibleEntries) {
      const k = normalizeGradeKey(entry.grade);
      if (k && !map.has(k)) map.set(k, formatGradeLabel(entry.grade));
    }
    return sortGrades(Array.from(map.values()));
  }, [activeEligibleEntries]);

  useEffect(() => {
    if (gradeOptions.length === 0) {
      setSelectedGrade('');
      return;
    }
    const paramGrade = searchParams.get('grade');
    if (paramGrade) {
      const found = gradeOptions.find((g) => gradesMatch(g, paramGrade));
      if (found) {
        setSelectedGrade(found);
        return;
      }
    }
    if (!selectedGrade || !gradeOptions.some((g) => gradesMatch(g, selectedGrade))) {
      setSelectedGrade(gradeOptions[0]);
    }
  }, [gradeOptions, searchParams, selectedGrade]);

  const availableSubjects = useMemo(() => {
    if (!selectedGrade) return [];
    const entry = activeEligibleEntries.find((e) => gradesMatch(e.grade, selectedGrade));
    return entry?.subjects ?? [];
  }, [activeEligibleEntries, selectedGrade]);

  useEffect(() => {
    if (availableSubjects.length === 0) {
      setSelectedSubject('');
      return;
    }
    if (!selectedSubject || !availableSubjects.includes(selectedSubject)) {
      setSelectedSubject(availableSubjects[0]);
    }
  }, [availableSubjects, selectedSubject]);

  const gradeLearners = useMemo(() => {
    if (!selectedGrade) return [];
    return learnerDocs
      .filter(
        (doc) =>
          !isLearnerArchived(doc.body) &&
          gradesMatch(doc.body?.grade ? String(doc.body.grade) : '', selectedGrade)
      )
      .sort((a, b) =>
        String(a.body?.name ?? '').localeCompare(String(b.body?.name ?? ''))
      );
  }, [learnerDocs, selectedGrade]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  const currentExamId = activeExam
    ? String(activeExam.body?.id ?? getDocIdFromPath(activeExam.path))
    : '';
  const isExamClosed = activeExam?.body?.closed === true;

  const marksByLearnerId = useMemo(() => {
    const map = new Map<string, unknown>();
    if (!currentExamId || !selectedSubject) return map;

    const prefix = `marks/${currentExamId}__`;
    for (const doc of markDocs) {
      if (!doc.path.startsWith(prefix)) continue;
      const lid = String(doc.body?.l ?? doc.path.slice(prefix.length));
      const vObj =
        doc.body?.v && typeof doc.body.v === 'object'
          ? (doc.body.v as Record<string, unknown>)
          : {};
      if (selectedSubject in vObj) {
        map.set(lid, vObj[selectedSubject]);
      }
    }
    return map;
  }, [markDocs, currentExamId, selectedSubject]);

  const getCellKey = useCallback(
    (learnerId: string) => `${currentExamId}__${learnerId}__${selectedSubject}`,
    [currentExamId, selectedSubject]
  );

  const getDisplayValue = useCallback(
    (learnerId: string): string => {
      const key = getCellKey(learnerId);
      if (key in draftValues) {
        return draftValues[key];
      }
      const serverVal = marksByLearnerId.get(learnerId);
      if (serverVal === null || serverVal === undefined) return '';
      return String(serverVal);
    },
    [draftValues, getCellKey, marksByLearnerId]
  );

  const persistRow = useCallback(
    async (
      cellKey: string,
      examId: string,
      learnerId: string,
      subject: string,
      storedValue: number | 'A' | null
    ) => {
      pendingPayloadRef.current.delete(cellKey);
      setRowStatus((prev) => ({ ...prev, [cellKey]: { state: 'saving' } }));
      try {
        const res = await saveDoc(`marks/${examId}__${learnerId}`, {
          e: examId,
          l: learnerId,
          ...(selectedGrade ? { examGrade: formatGradeLabel(selectedGrade) } : {}),
          v: { [subject]: storedValue },
        });
        if (res === null) {
          setRowStatus((prev) => ({ ...prev, [cellKey]: { state: 'retrying' } }));
        } else {
          setRowStatus((prev) => ({ ...prev, [cellKey]: { state: 'saved' } }));
        }
      } catch (err) {
        setRowStatus((prev) => ({
          ...prev,
          [cellKey]: { state: 'error', message: formatServerError(err) },
        }));
      }
    },
    [selectedGrade]
  );

  const handleInputChange = (learnerId: string, nextRaw: string) => {
    if (isExamClosed || !currentExamId || !selectedSubject) return;

    const cellKey = getCellKey(learnerId);
    setDraftValues((prev) => ({ ...prev, [cellKey]: nextRaw }));

    const prevTimer = timersRef.current.get(cellKey);
    if (prevTimer) {
      window.clearTimeout(prevTimer);
      timersRef.current.delete(cellKey);
    }

    const validation = validateMarkInput(nextRaw);
    if (!validation.valid) {
      pendingPayloadRef.current.delete(cellKey);
      setRowStatus((prev) => ({
        ...prev,
        [cellKey]: { state: 'invalid', message: validation.error },
      }));
      return;
    }

    setRowStatus((prev) => ({ ...prev, [cellKey]: { state: 'pending' } }));

    const payload = {
      examId: currentExamId,
      learnerId,
      subject: selectedSubject,
      storedValue: validation.storedValue,
    };
    pendingPayloadRef.current.set(cellKey, payload);

    const timerId = window.setTimeout(() => {
      timersRef.current.delete(cellKey);
      void persistRow(
        cellKey,
        payload.examId,
        payload.learnerId,
        payload.subject,
        payload.storedValue
      );
    }, 600);

    timersRef.current.set(cellKey, timerId);
  };

  const handleInputBlur = (learnerId: string) => {
    const cellKey = getCellKey(learnerId);
    const timer = timersRef.current.get(cellKey);
    const payload = pendingPayloadRef.current.get(cellKey);
    if (timer && payload) {
      window.clearTimeout(timer);
      timersRef.current.delete(cellKey);
      void persistRow(
        cellKey,
        payload.examId,
        payload.learnerId,
        payload.subject,
        payload.storedValue
      );
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>, rowIndex: number) => {
    if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
      const nextInput = inputRefs.current.get(rowIndex + 1);
      if (nextInput) {
        e.preventDefault();
        nextInput.focus();
        nextInput.select();
      }
      return;
    }

    if ((e.key === 'Tab' && e.shiftKey) || e.key === 'ArrowUp') {
      const prevInput = inputRefs.current.get(rowIndex - 1);
      if (prevInput) {
        e.preventDefault();
        prevInput.focus();
        prevInput.select();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      const nextInput = inputRefs.current.get(rowIndex + 1);
      if (nextInput) {
        e.preventDefault();
        nextInput.focus();
        nextInput.select();
      }
    }
  };

  const currentSubjectIdx = availableSubjects.indexOf(selectedSubject);
  const prevSubject = currentSubjectIdx > 0 ? availableSubjects[currentSubjectIdx - 1] : null;
  const nextSubject =
    currentSubjectIdx >= 0 && currentSubjectIdx < availableSubjects.length - 1
      ? availableSubjects[currentSubjectIdx + 1]
      : null;

  const { classMean, classMeanPoints, classMeanCbc } = useMemo(() => {
    const rawValues = gradeLearners.map((doc) => {
      const learnerId = getLearnerIdFromPath(doc.path, doc.body);
      return getDisplayValue(learnerId);
    });
    const mean = computeMean(rawValues);
    let ptsSum = 0;
    let ptsCount = 0;
    for (const raw of rawValues) {
      const cbc = markToCbc(raw);
      if (cbc) {
        ptsSum += cbc.points;
        ptsCount += 1;
      }
    }
    return {
      classMean: mean,
      classMeanPoints: ptsCount > 0 ? ptsSum / ptsCount : null,
      classMeanCbc: mean !== null ? markToCbc(Math.round(mean)) : null,
    };
  }, [gradeLearners, getDisplayValue]);

  const loading = loadingExams || loadingLearners || loadingMarks;

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton variant="statTile" count={3} />
        <Skeleton variant="listRow" count={6} />
      </div>
    );
  }

  const examTitle = String(activeExam?.body?.title ?? activeExam?.body?.name ?? currentExamId);

  return (
    <M3PullToRefresh onRefresh={handleRefreshAll}>
      <div className="space-y-5">
        {/* Top Section Switcher: Exams & marks, RATs, and Manage & publish (DOS/Head/Admin) */}
        <div
          role="tablist"
          aria-label="Exam sections"
          className={`no-print rounded-[18px] bg-white dark:bg-[#141c2f] border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] p-1 grid gap-1 ${
            academicControl ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={sectionMode === 'exams'}
            onClick={() => setSectionMode('exams')}
            className={`min-h-[44px] px-2.5 sm:px-3 rounded-[14px] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-all ${
              sectionMode === 'exams'
                ? 'bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white shadow-[0_6px_14px_-6px_rgba(0,56,199,0.55)]'
                : 'text-[var(--mh-text)]/80 hover:text-[var(--mh-navy)]'
            }`}
          >
            <ClipboardEdit className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">Exams</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={sectionMode === 'rats'}
            onClick={() => {
              setSectionMode('rats');
              setActiveExamId(null);
            }}
            className={`min-h-[44px] px-2.5 sm:px-3 rounded-[14px] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-all ${
              sectionMode === 'rats'
                ? 'bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white shadow-[0_6px_14px_-6px_rgba(0,56,199,0.55)]'
                : 'text-[var(--mh-text)]/80 hover:text-[var(--mh-navy)]'
            }`}
          >
            <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate">RATs</span>
          </button>

          {academicControl && (
            <button
              type="button"
              role="tab"
              aria-selected={sectionMode === 'manage'}
              onClick={() => {
                setSectionMode('manage');
                setActiveExamId(null);
              }}
              className={`min-h-[44px] px-2.5 sm:px-3 rounded-[14px] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-all ${
                sectionMode === 'manage'
                  ? 'bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white shadow-[0_6px_14px_-6px_rgba(0,56,199,0.55)]'
                  : 'text-[var(--mh-text)]/80 hover:text-[var(--mh-navy)]'
              }`}
            >
              <Settings2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Manage</span>
            </button>
          )}
        </div>

        {/* SECTION 1: RANDOM ASSESSMENT TESTS (RATs) */}
        {sectionMode === 'rats' && <RatManagerPanel />}

        {/* SECTION 2: MANAGE & PUBLISH EXAMS (DOS / Head Teacher / Platform Admin) */}
        {sectionMode === 'manage' && academicControl && <ExamsManagerSection />}

        {/* SECTION 3: FORMAL EXAMS TILES LIST OR MARKS ENTRY GRID */}
        {sectionMode === 'exams' && (
          <>
            {sortedExams.length === 0 ? (
              <EmptyState
                icon={ClipboardEdit}
                title="No exams created yet"
                description={
                  academicControl
                    ? 'Open the Manage tab above to create your first exam and start entering marks.'
                    : 'Your Director of Studies (DOS) has not created an exam yet.'
                }
              />
            ) : !activeExam || activeExam.body?.closed === true || activeEligibleEntries.length === 0 ? (
              /* EXAM TILES LANDING VIEW */
              <div className="space-y-4">
                <div className="space-y-0.5">
                  <h2 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Active &amp; published exams
                  </h2>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    Tap Enter marks on an open exam you teach, or View results on a published exam.
                  </p>
                </div>

                {examsError && (
                  <QueryErrorBanner error={examsError} onRetry={() => void refetchExams()} />
                )}

                <div className="space-y-3">
                  {sortedExams.map((examDoc) => {
                    const body = examDoc.body ?? {};
                    const examId = String(body.id ?? getDocIdFromPath(examDoc.path));
                    const title = String(body.title ?? body.name ?? examId);
                    const isClosed = body.closed === true;
                    const vis = getExamVisibility(body);
                    const isPublishedToAll = isClosed && vis === 'all';
                    const isPendingRelease = !isPublishedToAll;
                    const examGrades = Array.isArray(body.grades)
                      ? (body.grades as unknown[]).map(String).filter(Boolean)
                      : [];
                    const isSelectedSubjects =
                      body.subjectMode === 'selected' &&
                      Array.isArray(body.subjects) &&
                      body.subjects.length > 0;
                    const eligible = getExamParticipatingAssignments(examDoc, assignEntries);
                    const canEnterMarks = !isClosed && eligible.length > 0;
                    const firstGrade = eligible[0]?.grade ?? examGrades[0] ?? '';

                    return (
                      <GlassCard
                        key={examDoc.path}
                        padding="md"
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {isPublishedToAll ? (
                              <Pill tone="ee">Published</Pill>
                            ) : isClosed ? (
                              <Pill tone="ae">Pending release</Pill>
                            ) : (
                              <>
                                <Pill tone="primary">Open for marks</Pill>
                                <Pill tone="ae">Pending release</Pill>
                              </>
                            )}
                            <Pill tone={isSelectedSubjects ? 'me' : 'neutral'}>
                              {isSelectedSubjects
                                ? `${(body.subjects as unknown[]).length} selected subjects`
                                : 'Full exam · All subjects'}
                            </Pill>
                          </div>

                          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                            {title}
                          </h3>

                          <p className="text-xs font-semibold text-[var(--mh-muted)]">
                            {examGrades.length > 0
                              ? `Participating classes: ${examGrades.map(formatGradeLabel).join(' · ')}`
                              : 'All active school classes'}
                          </p>

                          {!isClosed && !canEnterMarks && (
                            <p className="text-[11px] font-bold text-[var(--mh-ae)] flex items-center gap-1.5 pt-0.5">
                              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                Only subject teachers assigned to a participating class can enter marks.
                              </span>
                            </p>
                          )}
                          {isClosed && isPendingRelease && (
                            <p className="text-[11px] font-bold text-[var(--mh-ae)]">
                              Marked complete — awaiting DOS release to learners.
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-end gap-2 shrink-0">
                          {isClosed ? (
                            <button
                              type="button"
                              onClick={() => {
                                const qs = new URLSearchParams({ exam: examId });
                                if (firstGrade) qs.set('grade', firstGrade);
                                navigate(`/teach/results?${qs.toString()}`);
                              }}
                              className="btn-tonal !min-h-[44px] !px-4 !bg-[var(--mh-ee-bg)] !text-[var(--mh-ee)] text-xs sm:text-sm whitespace-nowrap"
                            >
                              <BarChart3 className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>View results</span>
                            </button>
                          ) : canEnterMarks ? (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveExamId(examId);
                                setSelectedGrade(eligible[0]?.grade ?? '');
                                setSelectedSubject(eligible[0]?.subjects[0] ?? '');
                              }}
                              className="btn-primary !min-h-[44px] !px-4 text-xs sm:text-sm whitespace-nowrap"
                            >
                              <ClipboardEdit className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>Enter marks</span>
                            </button>
                          ) : (
                            <Pill tone="neutral">Subject teachers only</Pill>
                          )}
                        </div>
                      </GlassCard>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* ENTER MARKS GRID (ONLY AVAILABLE TO PARTICIPATING SUBJECT TEACHERS FOR OPEN EXAMS) */
              <div className="space-y-5">
                <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />

                <div className="print-page-body space-y-5">
                  <SchoolPrintLetterhead
                    brand={brand}
                    reportTitle="Subject Assessment Sheet"
                    subtitle={`${examTitle} · ${formatGradeLabel(selectedGrade)} · ${selectedSubject}`}
                    rightMeta={pdfMode === 'levels' ? 'CBC Levels Only' : 'With Marks & Levels'}
                  />

                  <div className="no-print flex flex-wrap items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveExamId(null)}
                      className="btn-tonal !min-h-[44px] !px-3.5 text-xs sm:text-sm"
                    >
                      <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>All exams</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <Pill tone="ae">Open for marks</Pill>
                      <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        {examTitle}
                      </span>
                    </div>
                  </div>

                  {/* Participating Grade & Subject Selectors + PDF Controls */}
                  <section className="no-print space-y-3">
                    {gradeOptions.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="mh-label">Participating class</p>
                        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                          {gradeOptions.map((g) => (
                            <Chip
                              key={g}
                              selected={gradesMatch(g, selectedGrade)}
                              onClick={() => setSelectedGrade(g)}
                            >
                              {formatGradeLabel(g)}
                            </Chip>
                          ))}
                        </div>
                      </div>
                    )}

                    {availableSubjects.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="mh-label">Your assigned subject</p>
                        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                          {availableSubjects.map((subj) => (
                            <Chip
                              key={subj}
                              selected={subj === selectedSubject}
                              onClick={() => setSelectedSubject(subj)}
                            >
                              {subj}
                            </Chip>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                      <div
                        role="group"
                        aria-label="PDF format choice"
                        className="flex flex-wrap items-center gap-2"
                      >
                        <Chip selected={pdfMode === 'marks'} onClick={() => setPdfMode('marks')}>
                          With marks
                        </Chip>
                        <Chip selected={pdfMode === 'levels'} onClick={() => setPdfMode('levels')}>
                          Levels only
                        </Chip>
                      </div>

                      <button
                        type="button"
                        disabled={!selectedSubject || gradeLearners.length === 0}
                        onClick={() => {
                          const rows = gradeLearners.map((learnerDoc, idx) => {
                            const body = learnerDoc.body ?? {};
                            const learnerId = getLearnerIdFromPath(learnerDoc.path, body);
                            const name = String(body.name ?? 'Unnamed');
                            const adm = body.adm ? String(body.adm) : '—';
                            const rawVal = getDisplayValue(learnerId);
                            const numericVal = parseMark(rawVal);
                            const absent = rawVal.trim().toUpperCase() === 'A';
                            const cbc = numericVal !== null ? markToCbc(numericVal) : null;
                            return {
                              index: idx + 1,
                              adm,
                              name,
                              mark: numericVal,
                              absent,
                              level: cbc?.level ?? null,
                              points: cbc?.points ?? null,
                              category: cbc?.category ?? null,
                            };
                          });
                          exportMarksheetPdf({
                            brand,
                            examTitle,
                            gradeLabel: selectedGrade,
                            subject: selectedSubject,
                            rows,
                            levelsOnly: pdfMode === 'levels',
                            classMean,
                            classMeanPoints,
                            classMeanLevel: classMeanCbc?.level ?? null,
                          });
                        }}
                        className="btn-primary !min-h-[44px] !px-4 text-xs sm:text-sm"
                      >
                        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Download PDF</span>
                      </button>
                    </div>
                  </section>

                  {/* Summary Row */}
                  {gradeLearners.length > 0 && selectedSubject && (
                    <StatGrid className="no-print">
                      <StatTile icon={Users} label="Learners" value={gradeLearners.length} />
                      <StatTile
                        icon={TrendingUp}
                        label="Mean mark"
                        value={classMean !== null ? `${classMean.toFixed(1)}%` : '—'}
                      />
                      <StatTile
                        icon={Award}
                        label="Mean points"
                        value={classMeanPoints !== null ? classMeanPoints.toFixed(2) : '—'}
                        delta={classMeanCbc?.level}
                        deltaTone={classMeanCbc ? 'ee' : 'neutral'}
                        gradientClass="bg-gradient-to-b from-[#118a58] to-[#0b6e47]"
                      />
                    </StatGrid>
                  )}

                  {/* Fast Entry Grid */}
                  {!selectedSubject ? (
                    <div className="no-print">
                      <EmptyState
                        icon={ClipboardEdit}
                        title="No participating subjects for this class"
                        description="Select another participating class or ask your Head Teacher to assign this exam's subjects."
                      />
                    </div>
                  ) : examsError || learnersError || marksError ? (
                    <div className="no-print">
                      <QueryErrorBanner
                        error={examsError || learnersError || marksError}
                        onRetry={() => void handleRefreshAll()}
                      />
                    </div>
                  ) : gradeLearners.length === 0 ? (
                    <div className="no-print">
                      <EmptyState
                        icon={ClipboardEdit}
                        title={`No active learners in ${formatGradeLabel(selectedGrade)}`}
                        description="Learners must be added to this grade before entering marks."
                      />
                    </div>
                  ) : (
                    <>
                      <ListStack className="no-print">
                        {gradeLearners.map((learnerDoc, index) => {
                          const body = learnerDoc.body ?? {};
                          const learnerId = getLearnerIdFromPath(learnerDoc.path, body);
                          const name = String(body.name ?? 'Unnamed');
                          const adm = body.adm ? String(body.adm) : '—';
                          const cellKey = getCellKey(learnerId);
                          const rawVal = getDisplayValue(learnerId);
                          const status = rowStatus[cellKey];

                          const numericVal = parseMark(rawVal);
                          const absent = rawVal.trim().toUpperCase() === 'A';
                          const blank = !absent && isAbsentOrBlank(rawVal);
                          const cbc = numericVal !== null ? markToCbc(numericVal) : null;
                          const catClasses = cbc ? CBC_CATEGORY_CLASSES[cbc.category] : null;
                          const isInvalid = status?.state === 'invalid';

                          return (
                            <GlassCard
                              key={learnerDoc.path}
                              padding="sm"
                              className="!rounded-[20px] min-h-[72px] flex items-center justify-between gap-2.5"
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                                  <span className="num text-xs text-[var(--mh-muted)] mr-2">
                                    {index + 1}.
                                  </span>
                                  {name}
                                </p>
                                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold pl-5">
                                  <span className="text-[var(--mh-muted)] num">Adm {adm}</span>
                                  {status?.state === 'pending' && (
                                    <span className="text-[var(--mh-muted)]">· Typing</span>
                                  )}
                                  {status?.state === 'saving' && (
                                    <span className="text-[var(--mh-primary)] font-bold">
                                      · Saving...
                                    </span>
                                  )}
                                  {status?.state === 'retrying' && (
                                    <span className="inline-flex items-center gap-1 text-[var(--mh-ae)] font-bold">
                                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                      <span>Retrying</span>
                                    </span>
                                  )}
                                  {status?.state === 'saved' && (
                                    <span className="inline-flex items-center gap-1 text-[var(--mh-ee)] font-bold rise">
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Saved</span>
                                    </span>
                                  )}
                                  {(status?.state === 'invalid' || status?.state === 'error') && (
                                    <span className="inline-flex items-center gap-1 text-[var(--mh-be)] font-bold">
                                      <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                      <span className="truncate">{status.message}</span>
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  ref={(el) => {
                                    if (el) inputRefs.current.set(index, el);
                                    else inputRefs.current.delete(index);
                                  }}
                                  type="text"
                                  inputMode="numeric"
                                  aria-label={`Mark for ${name}`}
                                  value={rawVal}
                                  readOnly={isExamClosed}
                                  disabled={isExamClosed}
                                  onChange={(e) => handleInputChange(learnerId, e.target.value)}
                                  onBlur={() => handleInputBlur(learnerId)}
                                  onKeyDown={(e) => handleKeyDown(e, index)}
                                  placeholder="—"
                                  className={`w-[74px] sm:w-[84px] !min-h-[56px] h-[56px] !px-2 text-center num text-lg font-extrabold ${
                                    isInvalid
                                      ? '!border-[var(--mh-be)] !bg-[var(--mh-be-bg)] !text-[var(--mh-be)]'
                                      : isExamClosed
                                      ? 'opacity-65'
                                      : ''
                                  }`}
                                />

                                <div className="w-[78px] flex justify-center">
                                  {cbc && catClasses && !isInvalid ? (
                                    <Pill
                                      tone={
                                        cbc.category === 'EE'
                                          ? 'ee'
                                          : cbc.category === 'ME'
                                          ? 'me'
                                          : cbc.category === 'AE'
                                          ? 'ae'
                                          : 'be'
                                      }
                                      className="w-full justify-center"
                                    >
                                      {cbc.level} · {cbc.points}
                                    </Pill>
                                  ) : absent ? (
                                    <span className="text-xs font-bold text-[var(--mh-muted)]">
                                      Absent
                                    </span>
                                  ) : blank ? (
                                    <span className="text-xs text-[var(--mh-muted)] opacity-60">—</span>
                                  ) : (
                                    <span className="text-xs font-extrabold text-[var(--mh-be)]">!</span>
                                  )}
                                </div>
                              </div>
                            </GlassCard>
                          );
                        })}
                      </ListStack>

                      {availableSubjects.length > 1 && (
                        <div className="no-print sticky bottom-[calc(88px+env(safe-area-inset-bottom))] min-[600px]:bottom-4 z-20 pt-1">
                          <GlassCard padding="none" className="!rounded-[20px] p-2 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              disabled={!prevSubject}
                              onClick={() => prevSubject && setSelectedSubject(prevSubject)}
                              className="btn-tonal min-w-0 flex-1 !min-h-[48px] !px-3 text-xs sm:text-sm"
                            >
                              <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span className="truncate">
                                {prevSubject ? `Previous: ${prevSubject}` : 'Previous'}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={!nextSubject}
                              onClick={() => nextSubject && setSelectedSubject(nextSubject)}
                              className="btn-tonal min-w-0 flex-1 !min-h-[48px] !px-3 text-xs sm:text-sm"
                            >
                              <span className="truncate">
                                {nextSubject ? `Next: ${nextSubject}` : 'Next'}
                              </span>
                              <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                            </button>
                          </GlassCard>
                        </div>
                      )}

                      <section className="hidden print-only space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#0d1b5e]/25 px-3.5 py-2.5 text-xs">
                          <span>
                            <strong>Subject:</strong> {selectedSubject}
                          </span>
                          <span>
                            <strong>Class:</strong> {formatGradeLabel(selectedGrade)} (
                            {gradeLearners.length} learners)
                          </span>
                          {pdfMode === 'marks' && (
                            <span>
                              <strong>Mean Mark:</strong>{' '}
                              {classMean !== null ? `${classMean.toFixed(1)}%` : '—'}
                            </span>
                          )}
                          <span>
                            <strong>Mean Points:</strong>{' '}
                            {classMeanPoints !== null ? `${classMeanPoints.toFixed(2)} / 8` : '—'}
                            {classMeanCbc ? ` (${classMeanCbc.level})` : ''}
                          </span>
                        </div>

                        <table className="w-full text-xs border border-[#0d1b5e]/25">
                          <thead>
                            <tr className="bg-[#eef2fb] border-b border-[#0d1b5e]/25">
                              <th className="py-2 px-2.5 text-left font-bold">#</th>
                              <th className="py-2 px-2.5 text-left font-bold">Adm</th>
                              <th className="py-2 px-2.5 text-left font-bold">Learner Name</th>
                              {pdfMode === 'marks' && (
                                <th className="py-2 px-2.5 text-right font-bold">Mark (%)</th>
                              )}
                              <th className="py-2 px-2.5 text-center font-bold">CBC Level</th>
                              <th className="py-2 px-2.5 text-right font-bold">Points</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#0d1b5e]/15">
                            {gradeLearners.map((learnerDoc, idx) => {
                              const body = learnerDoc.body ?? {};
                              const learnerId = getLearnerIdFromPath(learnerDoc.path, body);
                              const name = String(body.name ?? 'Unnamed');
                              const adm = body.adm ? String(body.adm) : '—';
                              const rawVal = getDisplayValue(learnerId);
                              const numericVal = parseMark(rawVal);
                              const absent = rawVal.trim().toUpperCase() === 'A';
                              const cbc = numericVal !== null ? markToCbc(numericVal) : null;

                              return (
                                <tr key={learnerDoc.path}>
                                  <td className="py-1.5 px-2.5 num">{idx + 1}</td>
                                  <td className="py-1.5 px-2.5 num">{adm}</td>
                                  <td className="py-1.5 px-2.5 font-semibold">{name}</td>
                                  {pdfMode === 'marks' && (
                                    <td className="py-1.5 px-2.5 text-right num">
                                      {absent ? 'A' : numericVal !== null ? numericVal : '—'}
                                    </td>
                                  )}
                                  <td className="py-1.5 px-2.5 text-center font-bold">
                                    {cbc ? cbc.level : absent ? 'Absent' : '—'}
                                  </td>
                                  <td className="py-1.5 px-2.5 text-right num">
                                    {cbc ? cbc.points : '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </section>
                    </>
                  )}
                </div>

                <SchoolPrintFooter
                  brand={brand}
                  note={`${examTitle} · ${formatGradeLabel(selectedGrade)} · ${selectedSubject}`}
                />
              </div>
            )}
          </>
        )}
      </div>
    </M3PullToRefresh>
  );
}
