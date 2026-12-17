import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  MessageSquareText,
  Search,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { useSchoolBrandSettings } from '../../components/teach/SchoolPrintShell';
import {
  Chip,
  EmptyState,
  GlassCard,
  Pill,
  SaveButton,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { downloadCsvFile, downloadReportPdf } from '../../lib/download';
import type { PdfRow } from '../../lib/pdfGenerator';
import {
  formatGradeLabel,
  getLearnerIdFromPath,
  gradesMatch,
  isDosOrHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';

type AttendanceMark = 'p' | 'l' | 'a' | 'e';
type RegisterTab = 'daily' | 'summary';

const MARK_LABELS: Record<AttendanceMark, string> = {
  p: 'Present',
  l: 'Late',
  a: 'Absent',
  e: 'Excused',
};

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatReadableDate(iso: string): string {
  if (!iso) return '';
  const parsed = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-KE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function buildRegisterDocPath(grade: string, dateIso: string): string {
  const gSlug = normalizeGradeKey(grade).replace(/[^a-z0-9]+/g, '') || 'class';
  return `attendance/reg_${gSlug}_${dateIso}`;
}

export function TeachRegisterScreen() {
  const { profile } = useAuth();
  const { showError, showSuccess } = useToast();

  const {
    docs: learnerDocs,
    loading: loadingLearners,
    error: learnersError,
    refetch: refetchLearners,
  } = useDocs('learners');
  const {
    docs: attendanceDocs,
    loading: loadingAttendance,
    error: attendanceError,
    refetch: refetchAttendance,
  } = useDocs('attendance');
  const { docs: schoolDocs } = useDocs('school');

  const brand = useSchoolBrandSettings(schoolDocs);
  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  const isManagement = isDosOrHeadTeacher(profile, settingsDoc?.body);
  const isClassTeacher =
    profile?.role === 'teacher' &&
    profile?.trole === 'class' &&
    Boolean(profile?.cgrade);
  const classTeacherGrade =
    isClassTeacher && profile?.cgrade ? formatGradeLabel(String(profile.cgrade)) : '';

  const [tab, setTab] = useState<RegisterTab>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalTodayIso());
  const [selectedGrade, setSelectedGrade] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);

  // Draft daily edits keyed by `${gradeNorm}::${date}`
  const [draftMarks, setDraftMarks] = useState<Record<string, Record<string, AttendanceMark>>>(
    {}
  );
  const [draftNotes, setDraftNotes] = useState<Record<string, Record<string, string>>>({});
  const [openNoteForId, setOpenNoteForId] = useState<string | null>(null);

  const availableGrades = useMemo(() => {
    const map = new Map<string, string>();
    const add = (raw: string) => {
      const norm = normalizeGradeKey(raw);
      if (norm && !map.has(norm)) map.set(norm, formatGradeLabel(raw));
    };

    if (isClassTeacher && classTeacherGrade && !isManagement) {
      add(classTeacherGrade);
      return [formatGradeLabel(classTeacherGrade)];
    }

    if (isManagement) {
      if (classTeacherGrade) add(classTeacherGrade);
      for (const l of learnerDocs) {
        if (!isLearnerArchived(l.body) && l.body?.grade) {
          add(String(l.body.grade));
        }
      }
      return sortGrades(Array.from(map.values()));
    }

    // Subject teachers & non-teaching staff cannot mark registers unless assigned as Class Teacher
    return [];
  }, [isManagement, isClassTeacher, classTeacherGrade, learnerDocs]);

  const canMarkSelectedGrade = Boolean(
    isClassTeacher &&
      classTeacherGrade &&
      selectedGrade &&
      gradesMatch(selectedGrade, classTeacherGrade)
  );

  useEffect(() => {
    if (availableGrades.length === 0) {
      setSelectedGrade('');
      return;
    }
    if (!selectedGrade || !availableGrades.some((g) => gradesMatch(g, selectedGrade))) {
      setSelectedGrade(availableGrades[0]);
    }
  }, [availableGrades, selectedGrade]);

  const classLearners = useMemo(() => {
    if (!selectedGrade) return [];
    return learnerDocs
      .filter((d) => !isLearnerArchived(d.body) && gradesMatch(String(d.body?.grade ?? ''), selectedGrade))
      .map((d) => ({
        id: getLearnerIdFromPath(d.path, d.body),
        name: String(d.body?.name ?? 'Learner'),
        adm: String(d.body?.adm ?? ''),
        assessmentNo: String(d.body?.assessmentNo ?? d.body?.assessment_no ?? ''),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [learnerDocs, selectedGrade]);

  const activeKey = `${normalizeGradeKey(selectedGrade)}::${selectedDate}`;
  const docPath = selectedGrade ? buildRegisterDocPath(selectedGrade, selectedDate) : '';

  const savedDailyDoc = useMemo(() => {
    if (!selectedGrade) return null;
    return (
      attendanceDocs.find(
        (d) =>
          d.path === docPath ||
          (gradesMatch(String(d.body?.grade ?? ''), selectedGrade) &&
            String(d.body?.date ?? '') === selectedDate)
      ) ?? null
    );
  }, [attendanceDocs, docPath, selectedGrade, selectedDate]);

  const savedMarksMap = useMemo<Record<string, AttendanceMark>>(() => {
    const raw = savedDailyDoc?.body?.records;
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, AttendanceMark> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (v === 'p' || v === 'l' || v === 'a' || v === 'e') {
        out[k] = v;
      }
    }
    return out;
  }, [savedDailyDoc]);

  const savedNotesMap = useMemo<Record<string, string>>(() => {
    const raw = savedDailyDoc?.body?.notes;
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) out[k] = v;
    }
    return out;
  }, [savedDailyDoc]);

  const effectiveMarks = useMemo<Record<string, AttendanceMark>>(() => {
    const draft = draftMarks[activeKey];
    return {
      ...savedMarksMap,
      ...(draft ?? {}),
    };
  }, [savedMarksMap, draftMarks, activeKey]);

  const effectiveNotes = useMemo<Record<string, string>>(() => {
    const draft = draftNotes[activeKey];
    return {
      ...savedNotesMap,
      ...(draft ?? {}),
    };
  }, [savedNotesMap, draftNotes, activeKey]);

  const hasUnsavedChanges = useMemo(() => {
    const dMarks = draftMarks[activeKey];
    const dNotes = draftNotes[activeKey];
    return Boolean(
      (dMarks && Object.keys(dMarks).length > 0) || (dNotes && Object.keys(dNotes).length > 0)
    );
  }, [draftMarks, draftNotes, activeKey]);

  const filteredLearners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return classLearners;
    return classLearners.filter(
      (l) => l.name.toLowerCase().includes(q) || l.adm.toLowerCase().includes(q)
    );
  }, [classLearners, searchQuery]);

  const dailyStats = useMemo(() => {
    let present = 0;
    let late = 0;
    let absent = 0;
    let excused = 0;
    let unmarked = 0;

    for (const l of classLearners) {
      const m = effectiveMarks[l.id];
      if (m === 'p') present += 1;
      else if (m === 'l') late += 1;
      else if (m === 'a') absent += 1;
      else if (m === 'e') excused += 1;
      else unmarked += 1;
    }

    const marked = classLearners.length - unmarked;
    const rate =
      marked > 0 ? Math.round(((present + late) / marked) * 100) : null;

    return {
      total: classLearners.length,
      present,
      late,
      absent,
      excused,
      unmarked,
      rate,
    };
  }, [classLearners, effectiveMarks]);

  const setLearnerMark = (learnerId: string, mark: AttendanceMark) => {
    if (!canMarkSelectedGrade) return;
    setDraftMarks((prev) => ({
      ...prev,
      [activeKey]: {
        ...(prev[activeKey] ?? {}),
        [learnerId]: mark,
      },
    }));
  };

  const setLearnerNote = (learnerId: string, note: string) => {
    if (!canMarkSelectedGrade) return;
    setDraftNotes((prev) => ({
      ...prev,
      [activeKey]: {
        ...(prev[activeKey] ?? {}),
        [learnerId]: note,
      },
    }));
  };

  const handleMarkAllPresent = () => {
    if (!canMarkSelectedGrade || classLearners.length === 0) return;
    const next: Record<string, AttendanceMark> = {};
    for (const l of classLearners) {
      next[l.id] = 'p';
    }
    setDraftMarks((prev) => ({
      ...prev,
      [activeKey]: next,
    }));
  };

  const handleSaveRegister = async () => {
    if (!canMarkSelectedGrade || !selectedGrade || !docPath) return;
    setSaving(true);
    try {
      const recordsToSave: Record<string, AttendanceMark> = {};
      const notesToSave: Record<string, string> = {};
      for (const l of classLearners) {
        recordsToSave[l.id] = effectiveMarks[l.id] ?? 'p';
        const note = (effectiveNotes[l.id] ?? '').trim();
        if (note && recordsToSave[l.id] !== 'p') {
          notesToSave[l.id] = note;
        }
      }

      await saveDoc(docPath, {
        date: selectedDate,
        grade: formatGradeLabel(selectedGrade),
        gradeKey: normalizeGradeKey(selectedGrade),
        records: recordsToSave,
        notes: notesToSave,
        totalLearners: classLearners.length,
        presentCount: Object.values(recordsToSave).filter((m) => m === 'p').length,
        lateCount: Object.values(recordsToSave).filter((m) => m === 'l').length,
        absentCount: Object.values(recordsToSave).filter((m) => m === 'a').length,
        excusedCount: Object.values(recordsToSave).filter((m) => m === 'e').length,
        savedById: profile?.id ?? null,
        savedByName: profile?.name || profile?.username || 'Class Teacher',
        updatedAt: new Date().toISOString(),
      });

      setDraftMarks((prev) => {
        const copy = { ...prev };
        delete copy[activeKey];
        return copy;
      });
      setDraftNotes((prev) => {
        const copy = { ...prev };
        delete copy[activeKey];
        return copy;
      });

      await refetchAttendance();
      showSuccess(`Saved attendance register for ${formatGradeLabel(selectedGrade)} (${formatReadableDate(selectedDate)}).`);
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  // Term summary across saved attendance docs for this class
  const classAttendanceDocs = useMemo(() => {
    if (!selectedGrade) return [];
    return attendanceDocs
      .filter((d) => gradesMatch(String(d.body?.grade ?? ''), selectedGrade))
      .sort((a, b) => String(b.body?.date ?? '').localeCompare(String(a.body?.date ?? '')));
  }, [attendanceDocs, selectedGrade]);

  const termSummaryRows = useMemo(() => {
    return classLearners.map((learner) => {
      let present = 0;
      let late = 0;
      let absent = 0;
      let excused = 0;
      for (const doc of classAttendanceDocs) {
        const records = (doc.body?.records ?? {}) as Record<string, unknown>;
        const mark = records[learner.id];
        if (mark === 'p') present += 1;
        else if (mark === 'l') late += 1;
        else if (mark === 'a') absent += 1;
        else if (mark === 'e') excused += 1;
      }
      const totalDays = present + late + absent + excused;
      const rate = totalDays > 0 ? Math.round(((present + late) / totalDays) * 100) : null;
      return {
        learner,
        present,
        late,
        absent,
        excused,
        totalDays,
        rate,
      };
    });
  }, [classLearners, classAttendanceDocs]);

  const absentLearnersToday = useMemo(
    () => classLearners.filter((l) => effectiveMarks[l.id] === 'a'),
    [classLearners, effectiveMarks]
  );

  const absentFollowUpSmsLink = useMemo(() => {
    const names = absentLearnersToday.map((l) => l.name.split(/\s+/)[0]).slice(0, 6).join(', ');
    const msg = `Dear Parent, your child was marked absent from ${formatGradeLabel(
      selectedGrade
    )} on ${formatReadableDate(selectedDate)}${names ? ` (${names})` : ''}. Kindly contact the school office or class teacher with an update.`;
    return `/teach/communications?tab=sms&text=${encodeURIComponent(msg)}`;
  }, [absentLearnersToday, selectedGrade, selectedDate]);

  const handleDownloadDailyPdf = () => {
    if (classLearners.length === 0) return;
    const rows: PdfRow[] = classLearners.map((l, idx) => {
      const m = effectiveMarks[l.id];
      const note = effectiveNotes[l.id] || '';
      const tone =
        m === 'p' ? 'ee' : m === 'l' ? 'ae' : m === 'a' ? 'be' : m === 'e' ? 'me' : 'muted';
      return {
        cells: [
          { text: String(idx + 1), tone: 'muted' },
          { text: l.adm || '-', tone: 'navy' },
          { text: l.name, bold: true, tone: 'navy' },
          { text: m ? MARK_LABELS[m] : 'Not marked', bold: true, tone },
          { text: note || '-', tone: 'muted' },
        ],
      };
    });

    downloadReportPdf(`register-${normalizeGradeKey(selectedGrade)}-${selectedDate}.pdf`, {
      brand,
      reportTitle: `Class Attendance Register · ${formatGradeLabel(selectedGrade)}`,
      subtitle: `${formatReadableDate(selectedDate)} · Marked by ${
        String(savedDailyDoc?.body?.savedByName ?? profile?.name ?? 'Class Teacher')
      }`,
      footerNote: `${formatGradeLabel(selectedGrade)} · ${selectedDate}`,
      orientation: 'portrait',
      sections: [
        {
          kind: 'stats',
          items: [
            { label: 'Class', value: formatGradeLabel(selectedGrade) },
            { label: 'Present', value: String(dailyStats.present) },
            { label: 'Absent', value: String(dailyStats.absent) },
            { label: 'Late / Excused', value: String(dailyStats.late + dailyStats.excused) },
          ],
        },
        {
          kind: 'table',
          columns: [
            { header: '#', align: 'center', weight: 0.45 },
            { header: 'Adm No.', align: 'left', weight: 0.9 },
            { header: 'Learner Name', align: 'left', weight: 2.0 },
            { header: 'Status', align: 'center', weight: 1.0 },
            { header: 'Remarks', align: 'left', weight: 1.6 },
          ],
          rows,
        },
      ],
    });
  };

  const handleDownloadDailyCsv = () => {
    if (classLearners.length === 0) return;
    const rows: unknown[][] = [['#', 'Adm No.', 'Name', 'Grade', 'Date', 'Status', 'Remarks']];
    classLearners.forEach((l, idx) => {
      const m = effectiveMarks[l.id];
      rows.push([
        idx + 1,
        l.adm,
        l.name,
        formatGradeLabel(selectedGrade),
        selectedDate,
        m ? MARK_LABELS[m] : 'Unmarked',
        effectiveNotes[l.id] || '',
      ]);
    });
    downloadCsvFile(`register-${normalizeGradeKey(selectedGrade)}-${selectedDate}.csv`, rows);
  };

  const handleDownloadSummaryPdf = () => {
    if (termSummaryRows.length === 0) return;
    const rows: PdfRow[] = termSummaryRows.map((r, idx) => ({
      cells: [
        { text: String(idx + 1), tone: 'muted' },
        { text: r.learner.adm || '-', tone: 'navy' },
        { text: r.learner.name, bold: true, tone: 'navy' },
        { text: String(r.present), bold: true, tone: 'ee' },
        { text: String(r.late), tone: 'ae' },
        { text: String(r.absent), bold: r.absent > 0, tone: r.absent > 0 ? 'be' : 'muted' },
        { text: String(r.excused), tone: 'me' },
        {
          text: r.rate !== null ? `${r.rate}%` : '-',
          bold: true,
          tone: r.rate !== null && r.rate < 85 ? 'be' : 'navy',
        },
      ],
    }));

    downloadReportPdf(`register-summary-${normalizeGradeKey(selectedGrade)}.pdf`, {
      brand,
      reportTitle: `Term Attendance Summary · ${formatGradeLabel(selectedGrade)}`,
      subtitle: `Across ${classAttendanceDocs.length} recorded school day${
        classAttendanceDocs.length === 1 ? '' : 's'
      }`,
      footerNote: `${formatGradeLabel(selectedGrade)} Attendance Summary`,
      orientation: 'portrait',
      sections: [
        {
          kind: 'table',
          columns: [
            { header: '#', align: 'center', weight: 0.4 },
            { header: 'Adm', align: 'left', weight: 0.8 },
            { header: 'Learner', align: 'left', weight: 2.0 },
            { header: 'Present', align: 'right', weight: 0.65 },
            { header: 'Late', align: 'right', weight: 0.6 },
            { header: 'Absent', align: 'right', weight: 0.65 },
            { header: 'Excused', align: 'right', weight: 0.7 },
            { header: 'Rate', align: 'right', weight: 0.65 },
          ],
          rows,
        },
      ],
    });
  };

  const handleRefresh = useCallback(async () => {
    await Promise.all([refetchLearners(), refetchAttendance()]);
  }, [refetchLearners, refetchAttendance]);

  const anyError = learnersError ?? attendanceError;
  const loading = loadingLearners || loadingAttendance;

  return (
    <M3PullToRefresh onRefresh={handleRefresh}>
      <div className="space-y-4 pb-8">
        {/* Top Class Register Banner */}
        <GlassCard padding="md" className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone="ee">
                  <UserCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>
                    {isClassTeacher && !isManagement
                      ? `Class Teacher · ${classTeacherGrade}`
                      : 'Class Attendance Register'}
                  </span>
                </Pill>
                {savedDailyDoc && (
                  <Pill tone="me">Saved on server</Pill>
                )}
                {hasUnsavedChanges && (
                  <Pill tone="ae">Unsaved changes</Pill>
                )}
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                {selectedGrade ? `${formatGradeLabel(selectedGrade)} Roll Call` : 'Class Register'}
              </h2>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Mark daily attendance, track lateness or excused absences, and export official register sheets.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setTab('daily')}
                className={tab === 'daily' ? 'btn-primary !min-h-[40px] !px-3.5 text-xs' : 'btn-tonal !min-h-[40px] !px-3.5 text-xs'}
              >
                Daily Roll Call
              </button>
              <button
                type="button"
                onClick={() => setTab('summary')}
                className={tab === 'summary' ? 'btn-primary !min-h-[40px] !px-3.5 text-xs' : 'btn-tonal !min-h-[40px] !px-3.5 text-xs'}
              >
                Term Summary ({classAttendanceDocs.length})
              </button>
            </div>
          </div>

          {availableGrades.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar pt-1 border-t border-[var(--mh-line)]">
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
        </GlassCard>

        {anyError && (
          <QueryErrorBanner
            error={anyError}
            title="Could not load class register"
            onRetry={() => void handleRefresh()}
          />
        )}

        {loading ? (
          <Skeleton variant="listRow" count={5} />
        ) : !selectedGrade ? (
          <EmptyState
            icon={Users}
            title={
              isClassTeacher
                ? 'No learners in your assigned class yet'
                : 'Register reserved for Class Teachers'
            }
            description={
              isClassTeacher
                ? 'Enrol learners in your assigned class to begin marking attendance.'
                : 'Only an assigned Class Teacher can mark and save daily attendance for their class.'
            }
          />
        ) : tab === 'daily' ? (
          <>
            {/* Date, Search & Bulk Actions */}
            <GlassCard padding="md" className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="register-date" className="mh-label block">
                    Register date
                  </label>
                  <div className="relative">
                    <Calendar
                      className="h-4 w-4 text-[var(--mh-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="register-date"
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value || getLocalTodayIso())}
                      className="w-full !pl-10"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="register-search" className="mh-label block">
                    Find learner
                  </label>
                  <div className="relative">
                    <Search
                      className="h-4 w-4 text-[var(--mh-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="register-search"
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by name or Adm No."
                      className="w-full !pl-10"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--mh-line)]">
                <div className="flex flex-wrap items-center gap-2">
                  {canMarkSelectedGrade ? (
                    <button
                      type="button"
                      disabled={classLearners.length === 0}
                      onClick={handleMarkAllPresent}
                      className="btn-tonal !min-h-[42px] !px-3.5 text-xs"
                    >
                      <CheckCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Mark all present</span>
                    </button>
                  ) : (
                    <Pill tone="neutral">
                      Read-only · Marked by Class Teacher
                    </Pill>
                  )}

                  {canMarkSelectedGrade && absentLearnersToday.length > 0 && (
                    <Link
                      to={absentFollowUpSmsLink}
                      className="btn-tonal !min-h-[42px] !px-3.5 !bg-[var(--mh-be-bg)] !text-[var(--mh-be)] text-xs"
                    >
                      <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>SMS {absentLearnersToday.length} absent parent{absentLearnersToday.length === 1 ? '' : 's'}</span>
                    </Link>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={classLearners.length === 0}
                    onClick={handleDownloadDailyCsv}
                    className="btn-tonal !min-h-[42px] !px-3 text-xs"
                  >
                    <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    disabled={classLearners.length === 0}
                    onClick={handleDownloadDailyPdf}
                    className="btn-tonal !min-h-[42px] !px-3 text-xs"
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>PDF</span>
                  </button>
                  {canMarkSelectedGrade && (
                    <SaveButton
                      saving={saving}
                      idleLabel="Save register"
                      savingLabel="Saving..."
                      icon={<Check className="h-4 w-4" aria-hidden="true" />}
                      onClick={() => void handleSaveRegister()}
                      disabled={classLearners.length === 0}
                      className="!min-h-[42px] !px-4 text-xs"
                    />
                  )}
                </div>
              </div>
            </GlassCard>

            {/* Daily KPI Tiles */}
            <StatGrid columns={4}>
              <StatTile
                variant="centered"
                icon={CheckCircle2}
                label="Present"
                value={dailyStats.present}
                iconBgClass="bg-[var(--mh-ee-bg)]"
                iconTextClass="text-[var(--mh-ee)]"
              />
              <StatTile
                variant="centered"
                icon={XCircle}
                label="Absent"
                value={dailyStats.absent}
                iconBgClass="bg-[var(--mh-be-bg)]"
                iconTextClass="text-[var(--mh-be)]"
              />
              <StatTile
                variant="centered"
                icon={Clock}
                label="Late / Excused"
                value={dailyStats.late + dailyStats.excused}
                iconBgClass="bg-[var(--mh-ae-bg)]"
                iconTextClass="text-[var(--mh-ae)]"
              />
              <StatTile
                variant="centered"
                icon={Users}
                label="Rate"
                value={dailyStats.rate !== null ? `${dailyStats.rate}%` : '—'}
                iconBgClass="bg-[var(--mh-me-bg)]"
                iconTextClass="text-[var(--mh-me)]"
              />
            </StatGrid>

            {/* Learner Roll Call Cards */}
            {filteredLearners.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No learners in this list"
                description={
                  searchQuery
                    ? 'Try clearing the search box.'
                    : `Enrol active learners in ${formatGradeLabel(selectedGrade)} to mark the register.`
                }
              />
            ) : (
              <div className="space-y-2.5">
                {filteredLearners.map((learner, idx) => {
                  const mark = effectiveMarks[learner.id];
                  const note = effectiveNotes[learner.id] ?? '';
                  const noteOpen = openNoteForId === learner.id || Boolean(note);

                  return (
                    <GlassCard
                      key={learner.id}
                      padding="sm"
                      className="!rounded-[18px] space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0 flex items-center gap-3">
                          <span className="h-8 w-8 rounded-[10px] bg-[var(--mh-bg)] border border-[var(--mh-line)] inline-flex items-center justify-center text-xs font-extrabold text-[var(--mh-muted)] num shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                              {learner.name}
                            </p>
                            <p className="text-[11px] font-bold text-[var(--mh-muted)] truncate">
                              Adm: {learner.adm || '—'}
                              {learner.assessmentNo ? ` · Assessment: ${learner.assessmentNo}` : ''}
                            </p>
                          </div>
                        </div>

                        {canMarkSelectedGrade ? (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setLearnerMark(learner.id, 'p')}
                              className={`min-h-[38px] px-3 rounded-[12px] text-xs font-extrabold transition-colors ${
                                mark === 'p'
                                  ? 'bg-[var(--mh-ee)] text-white shadow-sm'
                                  : 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] hover:opacity-90'
                              }`}
                            >
                              Present
                            </button>

                            <button
                              type="button"
                              onClick={() => setLearnerMark(learner.id, 'l')}
                              className={`min-h-[38px] px-3 rounded-[12px] text-xs font-extrabold transition-colors ${
                                mark === 'l'
                                  ? 'bg-[var(--mh-ae)] text-white shadow-sm'
                                  : 'bg-[var(--mh-ae-bg)] text-[var(--mh-ae)] hover:opacity-90'
                              }`}
                            >
                              Late
                            </button>

                            <button
                              type="button"
                              onClick={() => setLearnerMark(learner.id, 'a')}
                              className={`min-h-[38px] px-3 rounded-[12px] text-xs font-extrabold transition-colors ${
                                mark === 'a'
                                  ? 'bg-[var(--mh-be)] text-white shadow-sm'
                                  : 'bg-[var(--mh-be-bg)] text-[var(--mh-be)] hover:opacity-90'
                              }`}
                            >
                              Absent
                            </button>

                            <button
                              type="button"
                              onClick={() => setLearnerMark(learner.id, 'e')}
                              className={`min-h-[38px] px-3 rounded-[12px] text-xs font-extrabold transition-colors ${
                                mark === 'e'
                                  ? 'bg-[var(--mh-primary)] text-white shadow-sm'
                                  : 'bg-[var(--mh-me-bg)] text-[var(--mh-me)] hover:opacity-90'
                              }`}
                            >
                              Excused
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setOpenNoteForId((cur) => (cur === learner.id ? null : learner.id))
                              }
                              aria-label={`Add remark for ${learner.name}`}
                              className="min-h-[38px] min-w-[38px] rounded-[12px] bg-[var(--mh-bg)] border border-[var(--mh-line)] text-[var(--mh-muted)] inline-flex items-center justify-center"
                            >
                              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <div className="shrink-0">
                            <Pill
                              tone={
                                mark === 'p'
                                  ? 'ee'
                                  : mark === 'l'
                                  ? 'ae'
                                  : mark === 'a'
                                  ? 'be'
                                  : mark === 'e'
                                  ? 'me'
                                  : 'neutral'
                              }
                            >
                              {mark ? MARK_LABELS[mark] : 'Not marked'}
                            </Pill>
                          </div>
                        )}
                      </div>

                      {noteOpen &&
                        (canMarkSelectedGrade ? (
                          <input
                            type="text"
                            value={note}
                            onChange={(e) => setLearnerNote(learner.id, e.target.value)}
                            placeholder="Optional remark (e.g. Medical appointment, parent called)"
                            className="w-full !min-h-[38px] !py-1.5 !text-xs"
                          />
                        ) : note ? (
                          <p className="text-xs font-semibold text-[var(--mh-muted)]">
                            Remark: {note}
                          </p>
                        ) : null)}
                    </GlassCard>
                  );
                })}
              </div>
            )}
          </>
        ) : (
          /* Term Summary Tab */
          <GlassCard padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                  Cumulative Attendance Summary
                </h3>
                <p className="text-xs font-semibold text-[var(--mh-muted)]">
                  Across {classAttendanceDocs.length} recorded school day
                  {classAttendanceDocs.length === 1 ? '' : 's'} for {formatGradeLabel(selectedGrade)}
                </p>
              </div>
              <button
                type="button"
                disabled={termSummaryRows.length === 0}
                onClick={handleDownloadSummaryPdf}
                className="btn-primary !min-h-[42px] !px-4 text-xs"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download Summary PDF</span>
              </button>
            </div>

            {termSummaryRows.length === 0 || classAttendanceDocs.length === 0 ? (
              <EmptyState
                icon={UserCheck}
                title="No saved registers yet"
                description="Mark and save today's roll call in the Daily tab to build cumulative attendance history."
              />
            ) : (
              <div className="space-y-2">
                {termSummaryRows.map((row) => {
                  const lowAttendance = row.rate !== null && row.rate < 85;
                  return (
                    <div
                      key={row.learner.id}
                      className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                            {row.learner.name}
                          </p>
                          {lowAttendance && (
                            <Pill tone="be">
                              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Follow up</span>
                            </Pill>
                          )}
                        </div>
                        <p className="text-[11px] font-bold text-[var(--mh-muted)]">
                          Adm {row.learner.adm || '—'} · {row.totalDays} days recorded
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold num">
                        <span className="px-2.5 py-1 rounded-[10px] bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]">
                          P: {row.present}
                        </span>
                        <span className="px-2.5 py-1 rounded-[10px] bg-[var(--mh-ae-bg)] text-[var(--mh-ae)]">
                          L: {row.late}
                        </span>
                        <span className="px-2.5 py-1 rounded-[10px] bg-[var(--mh-be-bg)] text-[var(--mh-be)]">
                          A: {row.absent}
                        </span>
                        <span className="px-2.5 py-1 rounded-[10px] bg-[var(--mh-me-bg)] text-[var(--mh-me)]">
                          E: {row.excused}
                        </span>
                        <Pill tone={lowAttendance ? 'be' : 'ee'}>
                          {row.rate !== null ? `${row.rate}%` : '—'}
                        </Pill>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>
        )}
      </div>
    </M3PullToRefresh>
  );
}
