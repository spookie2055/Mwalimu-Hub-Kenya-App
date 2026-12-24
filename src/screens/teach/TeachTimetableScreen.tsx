import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileStack,
  Pencil,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3';
import {
  Chip,
  EmptyState,
  GlassCard,
  ListRow,
  ListStack,
  Pill,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useSchoolBrandSettings } from '../../components/teach/SchoolPrintShell';
import {
  TimetableAutofillModal,
  TimetableSlotModal,
  TimetableTimesModal,
} from '../../components/teach/TimetableModals';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { formatServerError } from '../../lib/errors';
import { getSubjectCoverTheme } from '../../lib/libraryHelpers';
import { getSubjectDisplayName } from '../../lib/schemes';
import { fetchAllRows, supabase } from '../../lib/supabase';
import { formatSubjectRoleLabel } from '../../lib/teacherRoleLabel';
import {
  canManageTimetable,
  formatGradeLabel,
  getAssignEntries,
  getPrimaryDosId,
  gradesMatch,
  isDosOfficer,
  isHeadTeacher,
  normalizeGradeKey,
} from '../../lib/teachHelpers';
import {
  DAYS,
  DAY_FULL,
  DAY_SHORT_UPPER,
  JSS_GRADES,
  UPPER_PRIMARY_GRADES,
  autoFillTimetableSlots,
  buildCrossLevelClashIndex,
  buildTeacherCodeEntries,
  buildTeacherCodeLookup,
  buildTeacherUnifiedDaySchedule,
  formatMatrixCellLabel,
  getClubSpanRange,
  getGradesForLevel,
  getLevelForGrade,
  getTodayDayKey,
  getVerticalBandLetter,
  isClubCell,
  isNonTeachingPeriod,
  normalizeClubConfig,
  normalizePeriodsByLevel,
  normalizeSlots,
  sortTimetableGrades,
  type ClubConfig,
  type DayKey,
  type PeriodsByLevel,
  type SlotsMap,
  type TimetableLevel,
  type TimetablePeriod,
  type TimetableSlotData,
  type TimetableTab,
} from '../../lib/timetableHelpers';
import {
  exportSingleClassTimetablePdf,
  exportTeacherTimetablePdf,
  exportUnifiedMasterTimetablePdf,
} from '../../lib/timetablePdf';
import type { UserProfile } from '../../types/app';
import { parseGradeNumber } from '../../lib/cbc';

interface EditingSlotTarget {
  grade: string;
  day: DayKey;
  period: TimetablePeriod;
  current: TimetableSlotData | null;
}

function buildSlotsMergePatch(
  prevRawSlots: unknown,
  nextSlots: SlotsMap
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};

  for (const [grade, dayMap] of Object.entries(nextSlots)) {
    const gradePatch: Record<string, unknown> = {};
    for (const [day, periodMap] of Object.entries(dayMap)) {
      const periodPatch: Record<string, unknown> = {};
      for (const [periodId, cell] of Object.entries(periodMap)) {
        periodPatch[periodId] = cell;
      }
      gradePatch[day] = periodPatch;
    }
    patch[grade] = gradePatch;
  }

  if (prevRawSlots && typeof prevRawSlots === 'object' && !Array.isArray(prevRawSlots)) {
    for (const [prevGrade, prevDayVal] of Object.entries(
      prevRawSlots as Record<string, unknown>
    )) {
      if (!(prevGrade in nextSlots)) {
        patch[prevGrade] = null;
        continue;
      }
      if (prevDayVal && typeof prevDayVal === 'object' && !Array.isArray(prevDayVal)) {
        const gradePatch = (patch[prevGrade] ?? {}) as Record<string, unknown>;
        for (const [prevDay, prevPeriodVal] of Object.entries(
          prevDayVal as Record<string, unknown>
        )) {
          if (!nextSlots[prevGrade]?.[prevDay]) {
            gradePatch[prevDay] = null;
            continue;
          }
          if (
            prevPeriodVal &&
            typeof prevPeriodVal === 'object' &&
            !Array.isArray(prevPeriodVal)
          ) {
            const periodPatch = (gradePatch[prevDay] ?? {}) as Record<string, unknown>;
            for (const prevPeriodId of Object.keys(
              prevPeriodVal as Record<string, unknown>
            )) {
              if (!nextSlots[prevGrade]?.[prevDay]?.[prevPeriodId]) {
                periodPatch[prevPeriodId] = null;
              }
            }
            gradePatch[prevDay] = periodPatch;
          }
        }
        patch[prevGrade] = gradePatch;
      }
    }
  }

  return patch;
}

function formatSavedTime(ts: unknown): string | null {
  const num = typeof ts === 'number' ? ts : Number(ts);
  if (!Number.isFinite(num) || num <= 0) return null;
  try {
    return new Date(num).toLocaleTimeString('en-KE', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return null;
  }
}

function shortGradeNum(grade: string): string {
  const num = parseGradeNumber(grade);
  return num !== null ? String(num) : formatGradeLabel(grade).replace(/^Grade\s+/i, '');
}

export function TeachTimetableScreen() {
  const { profile, activeSchoolId, isPlatformAdmin } = useAuth();
  const { showSuccess, showError } = useToast();

  const { docs: timetableDocs, loading: loadingTt, error: ttError, refetch } =
    useDocs('timetable');
  const { docs: markDocs } = useDocs('marks');
  const { docs: schoolDocs } = useDocs('school');
  const brand = useSchoolBrandSettings(schoolDocs);

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );

  // Strict single-DOS governance:
  // - Only the school's appointed DOS creates/edits timetables.
  // - Head Teacher may set it up only when no DOS is appointed yet.
  // - Platform Admin gets full read/export oversight across all schools without overriding.
  const canEdit = useMemo(
    () => canManageTimetable(profile, settingsDoc?.body, isPlatformAdmin),
    [profile, settingsDoc?.body, isPlatformAdmin]
  );
  const headTeacher = isHeadTeacher(profile);
  const isDos = isDosOfficer(profile, settingsDoc?.body);
  const primaryDosId = getPrimaryDosId(settingsDoc?.body);

  const [teachers, setTeachers] = useState<UserProfile[]>([]);
  const [teachersError, setTeachersError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TimetableTab>(() =>
    profile?.role === 'teacher' && !isDosOfficer(profile, null) ? 'mine' : 'master'
  );
  const [masterScope, setMasterScope] = useState<'both' | 'jss' | 'upper'>('both');
  const [selectedDay, setSelectedDay] = useState<DayKey>(() => getTodayDayKey());
  const [level, setLevel] = useState<TimetableLevel>(() =>
    profile?.cgrade ? getLevelForGrade(profile.cgrade) : 'jss'
  );
  const levelInitializedRef = useRef(false);

  const [selectedGrade, setSelectedGrade] = useState<string>(() => {
    if (profile?.cgrade) {
      const formatted = formatGradeLabel(profile.cgrade);
      if (formatted) return formatted;
    }
    return JSS_GRADES[0];
  });
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');

  const [editingSlot, setEditingSlot] = useState<EditingSlotTarget | null>(null);
  const [showTimesModal, setShowTimesModal] = useState(false);
  const [showAutofillModal, setShowAutofillModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedTs, setLastSavedTs] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    async function loadTeachers() {
      if (!activeSchoolId) {
        if (active) setTeachers([]);
        return;
      }
      setTeachersError(null);
      try {
        const rows = await fetchAllRows<UserProfile>((from, to) =>
          supabase
            .from('profiles')
            .select(
              'id, school_id, name, username, role, assign, trole, cgrade, must_change, photo, learner_id, tsc'
            )
            .eq('school_id', activeSchoolId)
            .range(from, to)
        );
        if (!active) return;
        const staff = rows
          .filter(
            (p) =>
              p.role === 'teacher' ||
              (p.role === 'admin' && getAssignEntries(p).length > 0)
          )
          .sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username));
        setTeachers(staff);
      } catch (err) {
        if (active) {
          setTeachersError(formatServerError(err));
          setTeachers([]);
        }
      }
    }
    void loadTeachers();
    return () => {
      active = false;
    };
  }, [activeSchoolId]);

  const ttDoc = useMemo(
    () => timetableDocs.find((d) => d.path === 'timetable/main') ?? timetableDocs[0],
    [timetableDocs]
  );

  useEffect(() => {
    if (loadingTt || levelInitializedRef.current) return;
    if (profile?.cgrade) {
      setLevel(getLevelForGrade(profile.cgrade));
      setSelectedGrade(formatGradeLabel(profile.cgrade) || JSS_GRADES[0]);
    }
    levelInitializedRef.current = true;
  }, [loadingTt, profile?.cgrade]);

  const periodsByLevel = useMemo<PeriodsByLevel>(
    () => normalizePeriodsByLevel(ttDoc?.body),
    [ttDoc]
  );

  const clubConfig = useMemo<ClubConfig>(
    () => normalizeClubConfig(ttDoc?.body?.club, [...periodsByLevel.jss, ...periodsByLevel.upper]),
    [ttDoc, periodsByLevel]
  );

  const slotsMap = useMemo<SlotsMap>(
    () => normalizeSlots(ttDoc?.body?.slots, [...periodsByLevel.jss, ...periodsByLevel.upper]),
    [ttDoc, periodsByLevel]
  );

  const teacherEntries = useMemo(() => buildTeacherCodeEntries(teachers), [teachers]);
  const teacherLookup = useMemo(
    () => buildTeacherCodeLookup(teacherEntries),
    [teacherEntries]
  );

  const clashIndex = useMemo(
    () => buildCrossLevelClashIndex(slotsMap, periodsByLevel),
    [slotsMap, periodsByLevel]
  );

  const allOrderedGrades = useMemo(
    () => sortTimetableGrades([...UPPER_PRIMARY_GRADES, ...JSS_GRADES]),
    []
  );
  const levelGrades = useMemo(() => getGradesForLevel(level), [level]);

  const appointedDosTeacher = useMemo(
    () =>
      primaryDosId
        ? teachers.find((t) => t.id === primaryDosId || t.username === primaryDosId) ?? null
        : null,
    [teachers, primaryDosId]
  );

  useEffect(() => {
    if (teachers.length === 0) return;
    if (!teachers.some((t) => t.id === selectedTeacherId)) {
      const me = profile ? teachers.find((t) => t.id === profile.id) : null;
      setSelectedTeacherId((me ?? teachers[0]).id);
    }
  }, [teachers, selectedTeacherId, profile]);

  const selectedTeacher = useMemo(
    () => teachers.find((t) => t.id === selectedTeacherId) ?? null,
    [teachers, selectedTeacherId]
  );

  const getSlotForCell = (
    grade: string,
    day: DayKey,
    periodId: string
  ): TimetableSlotData | null => {
    const gKey = Object.keys(slotsMap).find((k) => gradesMatch(k, grade));
    if (!gKey) return null;
    return slotsMap[gKey]?.[day]?.[periodId] ?? null;
  };

  const countSlotsInGrades = (gradesList: ReadonlyArray<string>): number => {
    let count = 0;
    for (const g of gradesList) {
      const gKey = Object.keys(slotsMap).find((k) => gradesMatch(k, g));
      if (!gKey) continue;
      for (const day of DAYS) {
        const dayObj = slotsMap[gKey]?.[day];
        if (!dayObj) continue;
        count += Object.keys(dayObj).length;
      }
    }
    return count;
  };

  const levelExistingCount = useMemo(
    () => countSlotsInGrades(levelGrades),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slotsMap, levelGrades]
  );
  const allExistingCount = useMemo(
    () => countSlotsInGrades(allOrderedGrades),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slotsMap, allOrderedGrades]
  );

  const persistTimetable = async (params: {
    nextPeriodsByLevel: PeriodsByLevel;
    nextSlots: SlotsMap;
    nextClub: ClubConfig;
    successMessage: string;
  }) => {
    if (!canEdit) {
      showError('Only the appointed Director of Studies (DOS) or Platform Admin can edit this timetable.');
      return false;
    }
    setSaving(true);
    try {
      const ts = Date.now();
      const slotsPatch = buildSlotsMergePatch(ttDoc?.body?.slots, params.nextSlots);
      const savedBy = profile
        ? { id: profile.id, name: profile.name || profile.username }
        : undefined;

      await saveDoc('timetable/main', {
        periodsByLevel: params.nextPeriodsByLevel,
        // Keep legacy `periods` synced to active default for older readers
        periods: params.nextPeriodsByLevel.jss,
        slots: slotsPatch,
        wk: [...DAYS],
        club: params.nextClub,
        lv: level,
        by: savedBy,
        ts,
      });

      setLastSavedTs(ts);
      showSuccess(params.successMessage);
      await refetch();
      return true;
    } catch (err) {
      showError(err);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSlot = async (nextSlot: TimetableSlotData | null) => {
    if (!editingSlot) return;
    const nextSlots: SlotsMap = structuredClone(slotsMap);
    const existingGradeKey =
      Object.keys(nextSlots).find((k) => gradesMatch(k, editingSlot.grade)) ??
      editingSlot.grade;

    if (!nextSlot) {
      if (nextSlots[existingGradeKey]?.[editingSlot.day]) {
        delete nextSlots[existingGradeKey][editingSlot.day][editingSlot.period.id];
        if (Object.keys(nextSlots[existingGradeKey][editingSlot.day]).length === 0) {
          delete nextSlots[existingGradeKey][editingSlot.day];
        }
        if (Object.keys(nextSlots[existingGradeKey]).length === 0) {
          delete nextSlots[existingGradeKey];
        }
      }
    } else {
      if (!nextSlots[existingGradeKey]) nextSlots[existingGradeKey] = {};
      if (!nextSlots[existingGradeKey][editingSlot.day]) {
        nextSlots[existingGradeKey][editingSlot.day] = {};
      }
      nextSlots[existingGradeKey][editingSlot.day][editingSlot.period.id] = nextSlot;
    }

    const ok = await persistTimetable({
      nextPeriodsByLevel: periodsByLevel,
      nextSlots,
      nextClub: clubConfig,
      successMessage: nextSlot ? 'Lesson saved.' : 'Lesson cleared.',
    });
    if (ok) setEditingSlot(null);
  };

  const handleSaveTimes = async (
    nextPeriodsByLevel: PeriodsByLevel,
    nextClub: ClubConfig
  ) => {
    const ok = await persistTimetable({
      nextPeriodsByLevel,
      nextSlots: slotsMap,
      nextClub,
      successMessage: 'Bell times and club span saved.',
    });
    if (ok) setShowTimesModal(false);
  };

  const handleConfirmAutofill = async (
    scope: 'level' | 'all',
    overwriteExisting: boolean
  ) => {
    const targetGrades = scope === 'level' ? levelGrades : allOrderedGrades;
    const { nextSlots, filledCount } = autoFillTimetableSlots({
      existingSlots: slotsMap,
      periods: periodsByLevel[level],
      periodsByLevel,
      clubConfig,
      grades: targetGrades,
      markDocs,
      teachers,
      overwriteExisting,
    });

    const ok = await persistTimetable({
      nextPeriodsByLevel: periodsByLevel,
      nextSlots,
      nextClub: clubConfig,
      successMessage: `Auto-filled ${filledCount} clash-free lesson${
        filledCount === 1 ? '' : 's'
      }.`,
    });
    if (ok) setShowAutofillModal(false);
  };

  const schoolSlug = (brand.schoolName || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const preparedByName = appointedDosTeacher
    ? `${appointedDosTeacher.name || appointedDosTeacher.username} (DOS)`
    : isDos && profile
    ? `${profile.name || profile.username} (DOS)`
    : undefined;

  const handleDownloadMasterPdf = (includeClassPages = false) => {
    const levelsToExport: TimetableLevel[] =
      activeTab === 'master' && masterScope !== 'both'
        ? [masterScope]
        : ['jss', 'upper'];
    exportUnifiedMasterTimetablePdf({
      schoolName: brand.schoolName,
      periodsByLevel,
      slotsMap,
      clubConfig,
      teachers,
      levels: includeClassPages ? ['jss', 'upper'] : levelsToExport,
      includeClassPages,
      preparedBy: preparedByName,
      filename: includeClassPages
        ? `${schoolSlug}-complete-timetable-pack.pdf`
        : `${schoolSlug}-master-timetable.pdf`,
    });
  };

  const handleDownloadCurrentPdf = () => {
    if (activeTab === 'master') {
      handleDownloadMasterPdf(false);
      return;
    }
    if (activeTab === 'by_class' || activeTab === 'student') {
      const targetLevel = getLevelForGrade(selectedGrade);
      exportSingleClassTimetablePdf({
        schoolName: brand.schoolName,
        grade: selectedGrade,
        periods: periodsByLevel[targetLevel],
        slotsMap,
        clubConfig,
        teachers,
        studentPrivacy: activeTab === 'student',
        filename: `${schoolSlug}-${formatGradeLabel(selectedGrade)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')}-${activeTab === 'student' ? 'student-' : ''}timetable.pdf`,
      });
      return;
    }
    const targetTeacher = activeTab === 'mine' ? profile : selectedTeacher;
    if (targetTeacher) {
      exportTeacherTimetablePdf({
        schoolName: brand.schoolName,
        teacher: targetTeacher,
        periodsByLevel,
        slotsMap,
        filename: `${schoolSlug}-${(targetTeacher.name || targetTeacher.username)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')}-timetable.pdf`,
      });
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  Exact Template Matrix Renderer (DAY | GR | Time Columns + Teachers)   */
  /* ---------------------------------------------------------------------- */

  const renderTemplateMasterMatrix = (targetLevel: TimetableLevel) => {
    const isJss = targetLevel === 'jss';
    const levelPeriods = periodsByLevel[targetLevel];
    const grades = sortTimetableGrades(isJss ? JSS_GRADES : UPPER_PRIMARY_GRADES);
    const usedTeacherCodes = new Set<number>();

    const sectionTitle = isJss
      ? 'JSS MASTER TIMETABLE'
      : 'UPPER PRIMARY MASTER TIMETABLE';
    const sectionSubtitle = isJss
      ? 'Grades 7–9 · Monday to Friday'
      : 'Grades 4–6 · Monday to Friday';

    // Determine which teacher codes appear on this grid
    for (const day of DAYS) {
      for (const grade of grades) {
        for (const p of levelPeriods) {
          if (isNonTeachingPeriod(p) || isClubCell(p, day, clubConfig, targetLevel)) continue;
          const slot = getSlotForCell(grade, day, p.id);
          if (slot) {
            const label = formatMatrixCellLabel(slot, teacherLookup);
            const m = label.match(/\s(\d+)$/);
            if (m) usedTeacherCodes.add(Number(m[1]));
          }
        }
      }
    }

    const legendEntries = teacherEntries.filter(
      (e) => usedTeacherCodes.has(e.code) || e.levels.includes(targetLevel)
    );
    const shownTeachers = legendEntries.length > 0 ? legendEntries : teacherEntries;

    return (
      <GlassCard key={targetLevel} padding="none" className="overflow-hidden border border-[var(--mh-line)]">
        {/* Crisp Executive Header */}
        <div className="relative bg-white dark:bg-[#0f172a] border-b-2 border-[var(--mh-navy)] px-4 sm:px-6 pt-4 pb-3 text-center">
          <div className="absolute top-0 left-0 right-0 h-1 bg-[var(--mh-navy)]" />
          <div className="absolute top-0 left-0 w-24 h-1 bg-[#d9a21b]" />
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--mh-muted)]">
            {brand.schoolName}
          </p>
          <h2 className="font-[var(--font-head)] text-lg sm:text-xl font-extrabold uppercase tracking-wide text-[var(--mh-navy)] dark:text-white mt-0.5">
            {sectionTitle}
          </h2>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] mt-0.5">
            {sectionSubtitle}
            {preparedByName ? ` · Prepared by ${preparedByName}` : ''}
          </p>
        </div>

        {/* Exact DAY | GR | TIME Matrix */}
        <div className="overflow-x-auto bg-white dark:bg-[#0f172a]">
          <table className="w-full min-w-[980px] border-collapse text-center text-[11px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#17213a] text-[var(--mh-navy)] dark:text-slate-100">
                <th className="w-[46px] border border-slate-400/70 dark:border-slate-600 px-1 py-2 font-extrabold tracking-wide">
                  DAY
                </th>
                <th className="w-[34px] border border-slate-400/70 dark:border-slate-600 px-1 py-2 font-extrabold tracking-wide">
                  GR
                </th>
                {levelPeriods.map((p) => {
                  const isBand = isNonTeachingPeriod(p);
                  return (
                    <th
                      key={p.id}
                      className={`border border-slate-400/70 dark:border-slate-600 px-1 py-1.5 font-mono text-[10px] leading-tight ${
                        isBand
                          ? 'w-[34px] bg-slate-100/90 dark:bg-[#1e293b]'
                          : 'min-w-[58px]'
                      }`}
                    >
                      <div className="font-bold text-[var(--mh-navy)] dark:text-slate-100">
                        {p.start || p.label}
                      </div>
                      {p.end && (
                        <div className="font-normal text-[var(--mh-muted)] mt-0.5">
                          {p.end}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day, dayIdx) => {
                const clubSpan = getClubSpanRange(
                  levelPeriods,
                  day,
                  clubConfig,
                  targetLevel
                );

                return (
                  <Fragment key={day}>
                    {grades.map((grade, gIdx) => {
                      const isFirstGrade = gIdx === 0;
                      const isLastGrade = gIdx === grades.length - 1;
                      const topBorder = isFirstGrade ? 'border-t-2 border-t-slate-700 dark:border-t-slate-400' : '';
                      const botBorder = isLastGrade ? 'border-b-2 border-b-slate-700 dark:border-b-slate-400' : '';

                      return (
                        <tr key={`${day}-${grade}`}>
                          {isFirstGrade && (
                            <td
                              rowSpan={grades.length}
                              className={`border border-slate-400/80 dark:border-slate-600 font-extrabold text-[11px] tracking-wider text-[var(--mh-navy)] dark:text-slate-100 bg-slate-50/70 dark:bg-[#131d35] ${topBorder} ${botBorder}`}
                            >
                              {DAY_SHORT_UPPER[day]}
                            </td>
                          )}
                          <td
                            className={`border border-slate-400/70 dark:border-slate-600 font-extrabold text-[11px] text-slate-900 dark:text-slate-100 py-2.5 ${topBorder} ${botBorder}`}
                          >
                            {shortGradeNum(grade)}
                          </td>

                          {levelPeriods.map((period, pIdx) => {
                            // Merged CLUBS span rendered once on first grade row
                            if (clubSpan && pIdx >= clubSpan.startIdx && pIdx <= clubSpan.endIdx) {
                              if (isFirstGrade && pIdx === clubSpan.startIdx) {
                                return (
                                  <td
                                    key={`club-${day}`}
                                    rowSpan={grades.length}
                                    colSpan={clubSpan.endIdx - clubSpan.startIdx + 1}
                                    className={`border border-slate-500/80 dark:border-slate-500 bg-emerald-50/75 dark:bg-emerald-950/35 text-[var(--mh-navy)] dark:text-emerald-200 font-extrabold tracking-[0.28em] text-sm align-middle ${topBorder} ${botBorder}`}
                                  >
                                    {(clubConfig.label || 'CLUBS').toUpperCase()}
                                  </td>
                                );
                              }
                              return null;
                            }

                            // Merged vertical band (ASSEMBLY / BREAK / LUNCH / GAMES)
                            if (isNonTeachingPeriod(period)) {
                              if (!isFirstGrade) return null;
                              const token = getVerticalBandLetter(period, dayIdx);
                              return (
                                <td
                                  key={`band-${day}-${period.id}`}
                                  rowSpan={grades.length}
                                  title={`${period.label} (${period.start}–${period.end})`}
                                  className={`border border-slate-400/80 dark:border-slate-600 bg-slate-100/70 dark:bg-[#1a243d] font-extrabold text-xs text-[var(--mh-navy)] dark:text-slate-200 align-middle ${topBorder} ${botBorder}`}
                                >
                                  {token}
                                </td>
                              );
                            }

                            const slot = getSlotForCell(grade, day, period.id);
                            const cellKey = `${normalizeGradeKey(grade)}|${day}|${period.id}`;
                            const cellClashes = clashIndex.cellClashMap.get(cellKey);
                            const cellLabel = slot
                              ? formatMatrixCellLabel(slot, teacherLookup)
                              : '';

                            return (
                              <td
                                key={`${day}-${grade}-${period.id}`}
                                className={`border border-slate-400/70 dark:border-slate-600 p-0 align-middle ${topBorder} ${botBorder} ${
                                  cellClashes
                                    ? 'bg-red-50 dark:bg-red-950/40'
                                    : ''
                                }`}
                              >
                                {canEdit ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditingSlot({
                                        grade,
                                        day,
                                        period,
                                        current: slot,
                                      })
                                    }
                                    title={
                                      cellClashes
                                        ? `Clash with ${cellClashes.join(', ')}`
                                        : slot
                                        ? `${getSubjectDisplayName(slot.subj)} · ${slot.teacher || 'Unassigned'}`
                                        : `Add lesson (${formatGradeLabel(grade)} · ${day} ${period.start})`
                                    }
                                    className="w-full h-full min-h-[38px] px-1 py-1.5 flex items-center justify-center gap-0.5 hover:bg-blue-50/80 dark:hover:bg-blue-900/30 transition-colors"
                                  >
                                    {slot ? (
                                      <span
                                        className={`font-extrabold tracking-tight text-[10.5px] whitespace-nowrap ${
                                          cellClashes
                                            ? 'text-red-700 dark:text-red-300'
                                            : 'text-slate-900 dark:text-slate-100'
                                        }`}
                                      >
                                        {cellLabel}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-slate-300 dark:text-slate-600">
                                        +
                                      </span>
                                    )}
                                  </button>
                                ) : (
                                  <div
                                    title={
                                      cellClashes
                                        ? `Clash with ${cellClashes.join(', ')}`
                                        : slot
                                        ? `${getSubjectDisplayName(slot.subj)} · ${slot.teacher || 'Unassigned'}`
                                        : 'Free'
                                    }
                                    className="min-h-[38px] px-1 py-1.5 flex items-center justify-center"
                                  >
                                    {slot ? (
                                      <span
                                        className={`font-extrabold tracking-tight text-[10.5px] whitespace-nowrap ${
                                          cellClashes
                                            ? 'text-red-700 dark:text-red-300'
                                            : 'text-slate-900 dark:text-slate-100'
                                        }`}
                                      >
                                        {cellLabel}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-slate-300 dark:text-slate-700">
                                        —
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Bottom TEACHERS Legend matching uploaded template */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50/60 dark:bg-[#11192e] border-t border-[var(--mh-line)]">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-navy)] dark:text-slate-200 mb-2">
            Teachers
          </p>
          {shownTeachers.length === 0 ? (
            <p className="text-xs text-[var(--mh-muted)]">
              Add teachers on the Teachers screen to populate numbered teacher codes.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-2">
              {shownTeachers.map((entry) => (
                <div key={entry.teacher.id} className="min-w-0 text-[11px] leading-snug">
                  <p className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {entry.code}. {entry.teacher.name || entry.teacher.username}
                  </p>
                  <p className="text-[10px] text-[var(--mh-muted)] truncate pl-3.5">
                    {entry.subjects.length > 0 ? entry.subjects.join(', ') : 'Assigned subjects'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </GlassCard>
    );
  };

  /* ---------------------------------------------------------------------- */
  /*  Individual Class / Student Timetable View (Matrix + Mobile List)      */
  /* ---------------------------------------------------------------------- */

  const renderClassMatrix = (studentPrivacy: boolean) => {
    const gLevel = getLevelForGrade(selectedGrade);
    const gPeriods = periodsByLevel[gLevel];

    return (
      <div className="space-y-4">
        <GlassCard padding="none" className="overflow-hidden border border-[var(--mh-line)]">
          <div className="bg-white dark:bg-[#0f172a] border-b border-[var(--mh-line)] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-white">
                {formatGradeLabel(selectedGrade)} {studentPrivacy ? 'Student' : 'Class'} Timetable
              </h3>
              <p className="text-xs text-[var(--mh-muted)]">
                {gLevel === 'jss' ? 'Junior Secondary (Grades 7–9)' : 'Upper Primary (Grades 4–6)'}
                {studentPrivacy
                  ? ' · Teacher subject labels only (names protected)'
                  : ''}
              </p>
            </div>
            {studentPrivacy && <Pill tone="me">Learner privacy view</Pill>}
          </div>

          <div className="overflow-x-auto bg-white dark:bg-[#0f172a]">
            <table className="w-full min-w-[920px] border-collapse text-center text-[11px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#17213a]">
                  <th className="w-[56px] border border-slate-400/70 dark:border-slate-600 py-2 font-extrabold text-[var(--mh-navy)] dark:text-slate-100">
                    DAY
                  </th>
                  {gPeriods.map((p) => (
                    <th
                      key={p.id}
                      className={`border border-slate-400/70 dark:border-slate-600 px-1 py-1.5 font-mono text-[10px] ${
                        isNonTeachingPeriod(p)
                          ? 'w-[34px] bg-slate-100/90 dark:bg-[#1e293b]'
                          : 'min-w-[66px]'
                      }`}
                    >
                      <div className="font-bold text-[var(--mh-navy)] dark:text-slate-100">
                        {p.start}
                      </div>
                      <div className="text-[var(--mh-muted)]">{p.end}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DAYS.map((day, dayIdx) => {
                  const clubSpan = getClubSpanRange(gPeriods, day, clubConfig, gLevel);
                  return (
                    <tr key={day}>
                      <td className="border border-slate-400/80 dark:border-slate-600 py-4 font-extrabold text-[var(--mh-navy)] dark:text-slate-100 bg-slate-50/70 dark:bg-[#131d35]">
                        {DAY_SHORT_UPPER[day]}
                      </td>
                      {gPeriods.map((period, pIdx) => {
                        if (clubSpan && pIdx >= clubSpan.startIdx && pIdx <= clubSpan.endIdx) {
                          if (pIdx === clubSpan.startIdx) {
                            return (
                              <td
                                key={`club-${day}`}
                                colSpan={clubSpan.endIdx - clubSpan.startIdx + 1}
                                className="border border-slate-400/80 dark:border-slate-600 bg-emerald-50/75 dark:bg-emerald-950/35 font-extrabold tracking-[0.24em] text-xs text-[var(--mh-navy)] dark:text-emerald-200"
                              >
                                {(clubConfig.label || 'CLUBS').toUpperCase()}
                              </td>
                            );
                          }
                          return null;
                        }
                        if (isNonTeachingPeriod(period)) {
                          return (
                            <td
                              key={`band-${day}-${period.id}`}
                              className="border border-slate-400/80 dark:border-slate-600 bg-slate-100/70 dark:bg-[#1a243d] font-extrabold text-xs text-[var(--mh-navy)] dark:text-slate-200"
                            >
                              {getVerticalBandLetter(period, dayIdx)}
                            </td>
                          );
                        }
                        const slot = getSlotForCell(selectedGrade, day, period.id);
                        const cellKey = `${normalizeGradeKey(selectedGrade)}|${day}|${period.id}`;
                        const cellClashes = clashIndex.cellClashMap.get(cellKey);
                        const subText = slot
                          ? studentPrivacy
                            ? formatSubjectRoleLabel(slot.subj).replace(/\s+Teacher$/i, ' Tr.')
                            : slot.teacher || ''
                          : '';
                        return (
                          <td
                            key={`${day}-${period.id}`}
                            className={`border border-slate-400/70 dark:border-slate-600 p-1 ${
                              cellClashes ? 'bg-red-50 dark:bg-red-950/40' : ''
                            }`}
                          >
                            {canEdit && !studentPrivacy ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingSlot({
                                    grade: selectedGrade,
                                    day,
                                    period,
                                    current: slot,
                                  })
                                }
                                className="w-full min-h-[48px] rounded-[8px] px-1 py-1 hover:bg-blue-50/70 dark:hover:bg-blue-900/30"
                              >
                                {slot ? (
                                  <div>
                                    <p className="font-extrabold text-slate-900 dark:text-slate-100">
                                      {slot.subj}
                                    </p>
                                    {subText && (
                                      <p className="text-[9.5px] text-[var(--mh-muted)] truncate">
                                        {subText}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-300 dark:text-slate-600">+</span>
                                )}
                              </button>
                            ) : slot ? (
                              <div className="min-h-[48px] flex flex-col items-center justify-center px-1 py-1">
                                <p className="font-extrabold text-slate-900 dark:text-slate-100">
                                  {slot.subj}
                                </p>
                                {subText && (
                                  <p className="text-[9.5px] text-[var(--mh-muted)] truncate max-w-[82px]">
                                    {subText}
                                  </p>
                                )}
                                {slot.room && (
                                  <p className="text-[9px] text-[var(--mh-muted)] truncate">
                                    {slot.room}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-700">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </GlassCard>

        {/* Compact Mobile Day List */}
        <div className="space-y-3 sm:hidden">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {DAYS.map((day) => (
              <Chip
                key={day}
                selected={selectedDay === day}
                onClick={() => setSelectedDay(day)}
              >
                {day}
              </Chip>
            ))}
          </div>
          <ListStack>
            {gPeriods.map((period) => {
              if (isNonTeachingPeriod(period)) {
                return (
                  <div
                    key={period.id}
                    className="flex items-center justify-between rounded-[14px] bg-[var(--mh-ae-bg)] px-3.5 py-2 text-xs font-extrabold text-[var(--mh-ae)]"
                  >
                    <span className="num">{period.start}–{period.end}</span>
                    <span>{period.label}</span>
                  </div>
                );
              }
              if (isClubCell(period, selectedDay, clubConfig, gLevel)) {
                return (
                  <div
                    key={period.id}
                    className="flex items-center justify-between rounded-[14px] bg-[var(--mh-ee-bg)] px-3.5 py-2 text-xs font-extrabold text-[var(--mh-ee)]"
                  >
                    <span className="num">{period.start}–{period.end}</span>
                    <span>{clubConfig.label}</span>
                  </div>
                );
              }
              const slot = getSlotForCell(selectedGrade, selectedDay, period.id);
              const theme = slot ? getSubjectCoverTheme(slot.subj) : null;
              return (
                <ListRow
                  key={period.id}
                  onClick={
                    canEdit && !studentPrivacy
                      ? () =>
                          setEditingSlot({
                            grade: selectedGrade,
                            day: selectedDay,
                            period,
                            current: slot,
                          })
                      : undefined
                  }
                  leading={
                    <div className="flex items-center gap-2">
                      <span
                        className={`block w-1.5 h-10 rounded-full ${
                          theme ? theme.stripClass : 'bg-[var(--mh-line)]'
                        }`}
                      />
                      <span className="w-[74px] text-xs font-extrabold num text-[var(--mh-navy)] dark:text-slate-100">
                        {period.start}
                      </span>
                    </div>
                  }
                  title={slot ? getSubjectDisplayName(slot.subj) : 'Free'}
                  subtitle={
                    slot
                      ? studentPrivacy
                        ? formatSubjectRoleLabel(slot.subj)
                        : [slot.teacher || 'TBA', slot.room].filter(Boolean).join(' · ')
                      : `${period.start}–${period.end}`
                  }
                  trailing={
                    canEdit && !studentPrivacy ? (
                      <Pencil className="h-4 w-4 text-[var(--mh-muted)]" />
                    ) : undefined
                  }
                />
              );
            })}
          </ListStack>
        </div>
      </div>
    );
  };

  /* ---------------------------------------------------------------------- */
  /*  Unified Teacher Timetable (Combines Upper Primary & JSS Clock-Sorted) */
  /* ---------------------------------------------------------------------- */

  const renderUnifiedTeacherView = (teacher: UserProfile | null, emptyText: string) => {
    if (!teacher) {
      return (
        <EmptyState
          icon={Clock}
          title="No teacher selected"
          description={emptyText}
        />
      );
    }

    const teacherName = teacher.name || teacher.username;
    const weeklyLessons = DAYS.reduce(
      (sum, d) =>
        sum +
        buildTeacherUnifiedDaySchedule(slotsMap, periodsByLevel, d, teacher).length,
      0
    );

    return (
      <GlassCard padding="none" className="overflow-hidden border border-[var(--mh-line)]">
        <div className="bg-white dark:bg-[#0f172a] border-b border-[var(--mh-line)] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-white">
              {teacherName}
            </h3>
            <p className="text-xs text-[var(--mh-muted)]">
              Unified schedule across Upper Primary (Grades 4–6) &amp; JSS (Grades 7–9) · {weeklyLessons} weekly lessons
            </p>
          </div>
          {teacher.tsc && <Pill tone="me">TSC {teacher.tsc}</Pill>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-[var(--mh-line)] bg-white dark:bg-[#0f172a]">
          {DAYS.map((day) => {
            const lessons = buildTeacherUnifiedDaySchedule(
              slotsMap,
              periodsByLevel,
              day,
              teacher
            );
            return (
              <div key={day} className="p-3 space-y-2.5 min-w-0">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--mh-navy)] dark:text-slate-100 border-b border-[var(--mh-line)] pb-1.5 flex items-center justify-between">
                  <span>{DAY_FULL[day]}</span>
                  <span className="num text-[10px] text-[var(--mh-muted)]">
                    {lessons.length}
                  </span>
                </p>

                {lessons.length === 0 ? (
                  <p className="text-xs text-[var(--mh-muted)] py-3 text-center">Free day</p>
                ) : (
                  <div className="space-y-2">
                    {lessons.map((lesson) => (
                      <div
                        key={`${lesson.grade}-${lesson.periodId}`}
                        className={`rounded-[12px] border p-2.5 text-xs space-y-0.5 ${
                          lesson.hasClash
                            ? 'border-red-400 bg-red-50 dark:bg-red-950/35'
                            : lesson.level === 'jss'
                            ? 'border-blue-200/80 bg-blue-50/50 dark:border-blue-900/60 dark:bg-blue-950/25'
                            : 'border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/25'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10.5px] font-bold text-[var(--mh-navy)] dark:text-slate-200">
                            {lesson.start}–{lesson.end}
                          </span>
                          <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-white/80 dark:bg-white/10 text-[var(--mh-muted)]">
                            {lesson.level === 'jss' ? 'JSS' : 'UP'}
                          </span>
                        </div>
                        <p className="font-extrabold text-slate-900 dark:text-white">
                          {formatGradeLabel(lesson.grade)} · {lesson.slot.subj}
                        </p>
                        {lesson.slot.room && (
                          <p className="text-[10px] text-[var(--mh-muted)] truncate">
                            {lesson.slot.room}
                          </p>
                        )}
                        {lesson.hasClash && (
                          <p className="text-[10px] font-bold text-red-700 dark:text-red-300 flex items-center gap-1 pt-0.5">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>Overlaps {lesson.clashDetails[0]}</span>
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </GlassCard>
    );
  };

  const effectiveSavedTs = lastSavedTs ?? (ttDoc?.body?.ts ? Number(ttDoc.body.ts) : null);
  const savedTimeText = formatSavedTime(effectiveSavedTs);

  const viewTabs: Array<{ id: TimetableTab; label: string }> = [
    { id: 'master', label: 'Master timetable' },
    { id: 'by_class', label: 'Class' },
    { id: 'by_teacher', label: 'Teacher' },
    { id: 'mine', label: 'My timetable' },
    { id: 'student', label: 'Student view' },
  ];

  const hasAnySlots = Object.keys(slotsMap).length > 0;

  return (
    <>
      <M3PullToRefresh
        onRefresh={async () => {
          await refetch();
        }}
      >
        <div className="space-y-4 min-w-0">
          {/* Governance Banner (Single DOS owner / Platform Admin override for support fixes) */}
          {isPlatformAdmin ? (
            <div className="rounded-[16px] border border-[var(--mh-primary)]/25 bg-[var(--mh-me-bg)]/55 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 font-bold text-[var(--mh-navy)] dark:text-slate-100">
                <ShieldCheck className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span>
                  Platform Admin override enabled — for support fixes. This timetable is normally managed by the school&apos;s DOS.
                </span>
              </span>
              {appointedDosTeacher && (
                <Pill tone="primary">
                  DOS: {appointedDosTeacher.name || appointedDosTeacher.username}
                </Pill>
              )}
            </div>
          ) : canEdit ? (
            <div className="rounded-[16px] border border-[var(--mh-primary)]/20 bg-[var(--mh-me-bg)]/55 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 font-bold text-[var(--mh-navy)] dark:text-slate-100">
                <ShieldCheck className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span>
                  {isDos
                    ? 'You are the appointed Director of Studies (DOS) — you manage this school timetable.'
                    : 'No DOS appointed yet — you can manage this timetable until you appoint one DOS in Teachers.'}
                </span>
              </span>
              {!isDos && headTeacher && (
                <Link
                  to="/teach/teachers"
                  className="font-extrabold text-[var(--mh-primary)] underline whitespace-nowrap"
                >
                  Appoint DOS
                </Link>
              )}
            </div>
          ) : (
            headTeacher &&
            appointedDosTeacher && (
              <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-[var(--mh-muted)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--mh-primary)] shrink-0" />
                  <span>
                    Managed by the school&apos;s DOS ({appointedDosTeacher.name || appointedDosTeacher.username}). One DOS per school.
                  </span>
                </span>
              </div>
            )
          )}

          {/* 1. Primary View Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {viewTabs.map((tab) => (
              <Chip
                key={tab.id}
                selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </Chip>
            ))}
          </div>

          {/* 2. Contextual Filter & Actions Row */}
          <div className="flex flex-wrap items-center gap-2.5">
            {activeTab === 'master' && (
              <div className="flex items-center gap-1.5 shrink-0">
                <Chip
                  selected={masterScope === 'both'}
                  onClick={() => setMasterScope('both')}
                >
                  Both (Unified)
                </Chip>
                <Chip
                  selected={masterScope === 'jss'}
                  onClick={() => setMasterScope('jss')}
                >
                  JSS (7–9)
                </Chip>
                <Chip
                  selected={masterScope === 'upper'}
                  onClick={() => setMasterScope('upper')}
                >
                  Upper Primary (4–6)
                </Chip>
              </div>
            )}

            {(activeTab === 'by_class' || activeTab === 'student') && (
              <select
                aria-label="Select class"
                value={selectedGrade}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedGrade(next);
                  setLevel(getLevelForGrade(next));
                }}
                className="!min-h-[44px] min-w-[160px] !text-xs sm:!text-sm"
              >
                <optgroup label="Upper Primary (Grades 4–6)">
                  {UPPER_PRIMARY_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {formatGradeLabel(g)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="JSS (Grades 7–9)">
                  {JSS_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {formatGradeLabel(g)}
                    </option>
                  ))}
                </optgroup>
              </select>
            )}

            {activeTab === 'by_teacher' && (
              <select
                aria-label="Select teacher"
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="!min-h-[44px] flex-1 min-w-[180px] sm:flex-none sm:max-w-xs !text-xs sm:!text-sm"
              >
                {teachers.length === 0 ? (
                  <option value="">No teachers found</option>
                ) : (
                  teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {teacherLookup.get(`id:${t.id}`) ? `${teacherLookup.get(`id:${t.id}`)}. ` : ''}
                      {t.name || t.username}
                    </option>
                  ))
                )}
              </select>
            )}

            <button
              type="button"
              onClick={handleDownloadCurrentPdf}
              className="btn-tonal !min-h-[44px] !text-xs"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {activeTab === 'master'
                  ? masterScope === 'both'
                    ? 'Master PDF (2 Pages)'
                    : 'Download PDF'
                  : 'Download PDF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleDownloadMasterPdf(true)}
              className="btn-tonal !min-h-[44px] !text-xs"
            >
              <FileStack className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Full Pack PDF</span>
            </button>

            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => setShowTimesModal(true)}
                  className="btn-tonal !min-h-[44px] !text-xs"
                >
                  <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Edit bell times</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAutofillModal(true)}
                  className="min-h-[44px] px-3.5 rounded-[14px] border border-[#d9a21b]/45 bg-[var(--mh-ae-bg)] text-xs font-extrabold text-[var(--mh-ae)] inline-flex items-center gap-1.5"
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Auto-fill</span>
                </button>
              </>
            )}
          </div>

          {/* 3. Summary KPIs */}
          <StatGrid>
            <StatTile
              icon={CalendarDays}
              label="Total lessons"
              value={allExistingCount}
              sublabel="Grades 4–9 unified"
            />
            <StatTile
              icon={Clock}
              label="Bell schedules"
              value="2 Synced"
              sublabel={`JSS ${periodsByLevel.jss.length} · UP ${periodsByLevel.upper.length}`}
              gradientClass="bg-gradient-to-b from-[#0d1b5e] to-[#1e317a]"
            />
            <StatTile
              icon={AlertTriangle}
              label="Cross-level clashes"
              value={clashIndex.totalClashes}
              sublabel={
                clashIndex.crossLevelClashes > 0
                  ? `${clashIndex.crossLevelClashes} Primary↔JSS`
                  : 'Real-clock checked'
              }
              delta={clashIndex.totalClashes > 0 ? 'Fix' : 'Clear'}
              deltaTone={clashIndex.totalClashes > 0 ? 'be' : 'ee'}
              gradientClass={
                clashIndex.totalClashes > 0
                  ? 'bg-gradient-to-b from-[#c9372e] to-[#a82a22]'
                  : 'bg-gradient-to-b from-[#118a58] to-[#0b6e47]'
              }
            />
            <StatTile
              icon={CheckCircle2}
              label="Status"
              value={saving ? 'Saving' : ttDoc ? 'Saved' : 'Draft'}
              sublabel={
                saving
                  ? 'Updating timetable...'
                  : savedTimeText
                  ? `At ${savedTimeText}`
                  : 'Ready to build'
              }
              gradientClass="bg-gradient-to-b from-[#118a58] to-[#0b6e47]"
            />
          </StatGrid>

          {(ttError || teachersError) && (
            <QueryErrorBanner
              error={ttError || teachersError}
              title="Could not load timetable data"
              onRetry={() => void refetch()}
            />
          )}

          {/* 4. Main Content */}
          {loadingTt ? (
            <Skeleton variant="listRow" count={5} />
          ) : !hasAnySlots && !canEdit ? (
            <EmptyState
              icon={Clock}
              title="No timetable published yet"
              description="The unified Upper Primary and JSS timetable will appear here once created by the school Director of Studies (DOS)."
            />
          ) : (
            <div className="space-y-6">
              {activeTab === 'master' && (
                <>
                  {(masterScope === 'both' || masterScope === 'jss') &&
                    renderTemplateMasterMatrix('jss')}
                  {(masterScope === 'both' || masterScope === 'upper') &&
                    renderTemplateMasterMatrix('upper')}
                </>
              )}
              {activeTab === 'by_class' && renderClassMatrix(false)}
              {activeTab === 'student' && renderClassMatrix(true)}
              {activeTab === 'by_teacher' &&
                renderUnifiedTeacherView(
                  selectedTeacher,
                  'Add teachers on the Teachers screen to view their unified Upper Primary & JSS schedule.'
                )}
              {activeTab === 'mine' &&
                renderUnifiedTeacherView(
                  profile,
                  'Sign in with a teacher account to view your personal schedule.'
                )}
            </div>
          )}
        </div>
      </M3PullToRefresh>

      {/* Modals (DOS / unassigned Head Teacher only — never Platform Admin) */}
      {canEdit && editingSlot && (
        <TimetableSlotModal
          grade={editingSlot.grade}
          day={editingSlot.day}
          period={editingSlot.period}
          initialSlot={editingSlot.current}
          slotsMap={slotsMap}
          periodsByLevel={periodsByLevel}
          markDocs={markDocs}
          teachers={teachers}
          saving={saving}
          onSave={(slot) => void handleSaveSlot(slot)}
          onClose={() => {
            if (!saving) setEditingSlot(null);
          }}
        />
      )}

      {canEdit && showTimesModal && (
        <TimetableTimesModal
          initialPeriodsByLevel={periodsByLevel}
          initialClub={clubConfig}
          initialLevel={masterScope === 'upper' ? 'upper' : 'jss'}
          saving={saving}
          onSave={(nextByLevel, nextClub) => void handleSaveTimes(nextByLevel, nextClub)}
          onClose={() => {
            if (!saving) setShowTimesModal(false);
          }}
        />
      )}

      {canEdit && showAutofillModal && (
        <TimetableAutofillModal
          activeLevel={masterScope === 'upper' ? 'upper' : 'jss'}
          levelExistingCount={levelExistingCount}
          allExistingCount={allExistingCount}
          saving={saving}
          onConfirmAutofill={(scope, overwriteExisting) =>
            void handleConfirmAutofill(scope, overwriteExisting)
          }
          onClose={() => {
            if (!saving) setShowAutofillModal(false);
          }}
        />
      )}
    </>
  );
}
