import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Coffee,
  Download,
  FileStack,
  Hash,
  Pencil,
  Plus,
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
  TimetableClashesModal,
  TimetableSlotModal,
  TimetableTeacherCodesModal,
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
  DAY_SHORT_UPPER,
  JSS_GRADES,
  UPPER_PRIMARY_GRADES,
  autoFillTimetableSlots,
  buildCrossLevelClashIndex,
  buildTeacherCodeEntries,
  buildTeacherCodeLookup,
  buildTeacherUnifiedDaySchedule,
  computeRoutineColumnSegments,
  formatMatrixCellLabel,
  formatTime12h,
  formatTimeRange12h,
  getClubSpanRange,
  getGradesForLevel,
  getLevelForGrade,
  getTodayDayKey,
  getWholeColumnRoutineLabel,
  isClubCell,
  isNonTeachingPeriod,
  listCrossLevelClashPairs,
  normalizeClubConfig,
  normalizePeriodsByLevel,
  normalizeSlots,
  normalizeTeacherCodes,
  sortTimetableGrades,
  type ClubConfig,
  type CrossLevelClashSlot,
  type DayKey,
  type PeriodKind,
  type PeriodsByLevel,
  type SlotsMap,
  type TimetableLevel,
  type TimetablePeriod,
  type TimetableSlotData,
  type TimetableTab,
} from '../../lib/timetableHelpers';
import {
  auditTimetableCompliance,
  autoOptimizeTimetable,
  type AutoOptimizeResult,
} from '../../lib/timetableOptimizer';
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
  allowTargetPick?: boolean;
}

interface TimesModalTarget {
  level: TimetableLevel;
  focusPeriodId?: string;
  initialAddKind?: PeriodKind;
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
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return null;
  }
}

function shortGradeNum(grade: string): string {
  const num = parseGradeNumber(grade);
  return num !== null ? String(num) : formatGradeLabel(grade).replace(/^Grade\s+/i, '');
}

function buildRoutineSegmentMap(
  periods: ReadonlyArray<TimetablePeriod>,
  clubConfig: ClubConfig,
  level: TimetableLevel
): Map<string, number> {
  const map = new Map<string, number>();
  periods.forEach((p, pIdx) => {
    if (!isNonTeachingPeriod(p)) return;
    const segs = computeRoutineColumnSegments(periods, pIdx, clubConfig, level);
    segs.forEach((seg) => {
      map.set(`${p.id}:${seg.startDayIdx}`, seg.daySpan);
    });
  });
  return map;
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

  // Single-DOS governance + Platform Admin full override powers for support fixes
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
  const [timesModal, setTimesModal] = useState<TimesModalTarget | null>(null);
  const [showAutofillModal, setShowAutofillModal] = useState(false);
  const [showClashesModal, setShowClashesModal] = useState(false);
  const [optimizationPreview, setOptimizationPreview] = useState<AutoOptimizeResult | null>(null);
  const [showTeacherCodesModal, setShowTeacherCodesModal] = useState(false);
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

  const teacherCodes = useMemo(
    () => normalizeTeacherCodes(ttDoc?.body?.teacherCodes),
    [ttDoc]
  );

  const teacherEntries = useMemo(
    () => buildTeacherCodeEntries(teachers, teacherCodes),
    [teachers, teacherCodes]
  );
  const teacherLookup = useMemo(
    () => buildTeacherCodeLookup(teacherEntries),
    [teacherEntries]
  );

  const clashIndex = useMemo(
    () => buildCrossLevelClashIndex(slotsMap, periodsByLevel),
    [slotsMap, periodsByLevel]
  );

  const clashPairs = useMemo(
    () => listCrossLevelClashPairs(slotsMap, periodsByLevel),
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

  const auditReport = useMemo(
    () =>
      auditTimetableCompliance({
        slotsMap,
        periodsByLevel,
        clubConfig,
        teachers,
        grades: allOrderedGrades,
        schoolSettings: settingsDoc?.body ?? null,
      }),
    [slotsMap, periodsByLevel, clubConfig, teachers, allOrderedGrades, settingsDoc?.body]
  );

  const persistTimetable = async (params: {
    nextPeriodsByLevel: PeriodsByLevel;
    nextSlots: SlotsMap;
    nextClub: ClubConfig;
    nextTeacherCodes?: Record<string, number>;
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
        periods: params.nextPeriodsByLevel.jss,
        slots: slotsPatch,
        wk: [...DAYS],
        club: params.nextClub,
        teacherCodes: params.nextTeacherCodes ?? teacherCodes,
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

  const handleSaveSlot = async (
    nextSlot: TimetableSlotData | null,
    overrideTarget?: { grade: string; day: DayKey; period: TimetablePeriod }
  ) => {
    const activeTarget = overrideTarget ?? editingSlot;
    if (!activeTarget) return;
    const nextSlots: SlotsMap = structuredClone(slotsMap);
    const existingGradeKey =
      Object.keys(nextSlots).find((k) => gradesMatch(k, activeTarget.grade)) ??
      activeTarget.grade;

    if (!nextSlot) {
      if (nextSlots[existingGradeKey]?.[activeTarget.day]) {
        delete nextSlots[existingGradeKey][activeTarget.day][activeTarget.period.id];
        if (Object.keys(nextSlots[existingGradeKey][activeTarget.day]).length === 0) {
          delete nextSlots[existingGradeKey][activeTarget.day];
        }
        if (Object.keys(nextSlots[existingGradeKey]).length === 0) {
          delete nextSlots[existingGradeKey];
        }
      }
    } else {
      if (!nextSlots[existingGradeKey]) nextSlots[existingGradeKey] = {};
      if (!nextSlots[existingGradeKey][activeTarget.day]) {
        nextSlots[existingGradeKey][activeTarget.day] = {};
      }
      nextSlots[existingGradeKey][activeTarget.day][activeTarget.period.id] = nextSlot;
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
      successMessage: 'Times and breaks saved.',
    });
    if (ok) setTimesModal(null);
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

  const handleSaveTeacherCodes = async (nextCodes: Record<string, number>) => {
    const ok = await persistTimetable({
      nextPeriodsByLevel: periodsByLevel,
      nextSlots: slotsMap,
      nextClub: clubConfig,
      nextTeacherCodes: nextCodes,
      successMessage: 'Teacher numbers updated.',
    });
    if (ok) setShowTeacherCodesModal(false);
  };

  const handleRunOptimizePreview = () => {
    const result = autoOptimizeTimetable({
      slotsMap,
      periodsByLevel,
      clubConfig,
      teachers,
      grades: allOrderedGrades,
      schoolSettings: settingsDoc?.body ?? null,
    });
    setOptimizationPreview(result);
    if (result.actions.length === 0) {
      showError(
        result.afterAudit.clashCount > 0
          ? 'No automatic swap or free slot could resolve the remaining clash. Check teacher assignments or bell periods.'
          : 'Timetable is already balanced — no automatic changes needed.'
      );
    } else {
      showSuccess(
        `Preview ready: rating ${result.beforeAudit.overallScore} → ${result.afterAudit.overallScore}/100 (${result.actions.length} change${result.actions.length === 1 ? '' : 's'}).`
      );
    }
  };

  const handleApplyOptimizePreview = async () => {
    if (!optimizationPreview || optimizationPreview.actions.length === 0) return;
    const { nextSlots, beforeAudit, afterAudit, counts } = optimizationPreview;
    const parts: string[] = [];
    if (counts.clashesFixed > 0) parts.push(`${counts.clashesFixed} clash fix${counts.clashesFixed === 1 ? '' : 'es'}`);
    if (counts.kicdAdjusted > 0) parts.push(`${counts.kicdAdjusted} KICD`);
    if (counts.workloadsBalanced > 0) parts.push(`${counts.workloadsBalanced} load transfer${counts.workloadsBalanced === 1 ? '' : 's'}`);
    if (counts.spacingImproved > 0) parts.push(`${counts.spacingImproved} spread`);
    const ok = await persistTimetable({
      nextPeriodsByLevel: periodsByLevel,
      nextSlots,
      nextClub: clubConfig,
      successMessage: `Autonomous fix saved: ${beforeAudit.overallScore} → ${afterAudit.overallScore}/100 (${parts.join(', ')}).`,
    });
    if (ok) setOptimizationPreview(null);
  };

  const handleAutoFixClashes = async () => {
    const result = autoOptimizeTimetable({
      slotsMap,
      periodsByLevel,
      clubConfig,
      teachers,
      grades: allOrderedGrades,
      schoolSettings: settingsDoc?.body ?? null,
    });
    if (result.actions.length === 0) {
      setOptimizationPreview(result);
      showError(
        result.afterAudit.clashCount > 0
          ? 'No free clash-free slot or substitute teacher was available. Edit or clear a colliding lesson below.'
          : 'Timetable is already balanced against KICD/TSC rules.'
      );
      return;
    }
    const parts: string[] = [];
    if (result.counts.clashesFixed > 0) {
      parts.push(`${result.counts.clashesFixed} clash fix${result.counts.clashesFixed === 1 ? '' : 'es'}`);
    }
    if (result.counts.kicdAdjusted > 0) {
      parts.push(`${result.counts.kicdAdjusted} KICD balance`);
    }
    if (result.counts.workloadsBalanced > 0) {
      parts.push(`${result.counts.workloadsBalanced} load transfer${result.counts.workloadsBalanced === 1 ? '' : 's'}`);
    }
    if (result.counts.spacingImproved > 0) {
      parts.push(`${result.counts.spacingImproved} spacing swap${result.counts.spacingImproved === 1 ? '' : 's'}`);
    }
    const message =
      result.afterAudit.clashCount === 0
        ? `Fixed & balanced: ${result.beforeAudit.overallScore} → ${result.afterAudit.overallScore}/100 (${parts.join(', ')}).`
        : `Improved ${result.beforeAudit.overallScore} → ${result.afterAudit.overallScore}/100 (${parts.join(', ')}). ${result.afterAudit.clashCount} clash${result.afterAudit.clashCount === 1 ? '' : 'es'} still need manual review.`;
    const ok = await persistTimetable({
      nextPeriodsByLevel: periodsByLevel,
      nextSlots: result.nextSlots,
      nextClub: clubConfig,
      successMessage: message,
    });
    if (ok) setOptimizationPreview(result.afterAudit.clashCount > 0 ? result : null);
  };

  const handleEditClashSlot = (slot: CrossLevelClashSlot, day: DayKey) => {
    const targetPeriod = periodsByLevel[slot.level].find((p) => p.id === slot.periodId) ?? {
      id: slot.periodId,
      label: formatTimeRange12h(slot.start, slot.end) || slot.periodId,
      start: slot.start,
      end: slot.end,
      kind: 'lesson' as const,
      isBreak: false,
      isClub: false,
    };
    setShowClashesModal(false);
    setEditingSlot({
      grade: slot.grade,
      day,
      period: targetPeriod,
      current: slot.slot,
      allowTargetPick: true,
    });
  };

  const handleClearClashSlot = async (slot: CrossLevelClashSlot, day: DayKey) => {
    const nextSlots: SlotsMap = structuredClone(slotsMap);
    const existingGradeKey =
      Object.keys(nextSlots).find((k) => gradesMatch(k, slot.grade)) ?? slot.gradeKey;
    if (nextSlots[existingGradeKey]?.[day]) {
      delete nextSlots[existingGradeKey][day][slot.periodId];
      if (Object.keys(nextSlots[existingGradeKey][day]).length === 0) {
        delete nextSlots[existingGradeKey][day];
      }
      if (Object.keys(nextSlots[existingGradeKey]).length === 0) {
        delete nextSlots[existingGradeKey];
      }
    }
    await persistTimetable({
      nextPeriodsByLevel: periodsByLevel,
      nextSlots,
      nextClub: clubConfig,
      successMessage: `Cleared ${slot.grade} ${slot.slot.subj} to resolve clash.`,
    });
  };

  const openQuickAddLesson = () => {
    const defaultGrade =
      activeTab === 'by_class' || activeTab === 'student'
        ? selectedGrade
        : masterScope === 'upper'
        ? UPPER_PRIMARY_GRADES[0]
        : JSS_GRADES[0];
    const targetLevel = getLevelForGrade(defaultGrade);
    const firstLesson =
      periodsByLevel[targetLevel].find((p) => !isNonTeachingPeriod(p)) ??
      periodsByLevel[targetLevel][0];
    if (!firstLesson) return;
    setEditingSlot({
      grade: defaultGrade,
      day: selectedDay,
      period: firstLesson,
      current: null,
      allowTargetPick: true,
    });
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
      teacherCodes,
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
        teacherCodes,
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
        clubConfig,
        filename: `${schoolSlug}-${(targetTeacher.name || targetTeacher.username)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')}-timetable.pdf`,
      });
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  Shared 12-Hour Column Header Renderer (identical across ALL views)    */
  /* ---------------------------------------------------------------------- */

  const renderTimeHeaderCell = (p: TimetablePeriod, targetLevel: TimetableLevel) => {
    const isBand = isNonTeachingPeriod(p);
    const startLabel = formatTime12h(p.start) || p.label;
    const endLabel = formatTime12h(p.end);
    const fullRange = formatTimeRange12h(p.start, p.end);

    return (
      <th
        key={p.id}
        className={`border border-slate-400/70 dark:border-slate-600 p-0 text-[10px] leading-tight whitespace-nowrap ${
          isBand
            ? 'w-[40px] bg-slate-100/90 dark:bg-[#1e293b]'
            : 'min-w-[68px]'
        }`}
      >
        {canEdit ? (
          <button
            type="button"
            onClick={() => setTimesModal({ level: targetLevel, focusPeriodId: p.id })}
            title={`Edit ${isBand ? getWholeColumnRoutineLabel(p) : 'time slot'} (${fullRange})`}
            className="w-full h-full px-1 py-1.5 hover:bg-blue-50/75 dark:hover:bg-blue-900/30 transition-colors"
          >
            <div className="font-bold text-[var(--mh-navy)] dark:text-slate-100">
              {startLabel}
            </div>
            {endLabel && (
              <div className="font-medium text-[var(--mh-muted)] mt-0.5">
                {endLabel}
              </div>
            )}
          </button>
        ) : (
          <div className="px-1 py-1.5">
            <div className="font-bold text-[var(--mh-navy)] dark:text-slate-100">
              {startLabel}
            </div>
            {endLabel && (
              <div className="font-medium text-[var(--mh-muted)] mt-0.5">
                {endLabel}
              </div>
            )}
          </div>
        )}
      </th>
    );
  };

  /* ---------------------------------------------------------------------- */
  /*  Shared Whole-Column Routine Cell (e.g. LUNCH BREAK, MORNING BREAK)    */
  /* ---------------------------------------------------------------------- */

  const renderWholeRoutineCell = (
    period: TimetablePeriod,
    dayIdx: number,
    rowSpan: number,
    targetLevel: TimetableLevel
  ) => {
    const routineLabel = getWholeColumnRoutineLabel(period);
    const fullRange = formatTimeRange12h(period.start, period.end);
    return (
      <td
        key={`band-${period.id}-${dayIdx}`}
        rowSpan={rowSpan}
        title={canEdit ? `Click to edit ${routineLabel} (${fullRange})` : `${routineLabel} (${fullRange})`}
        className="border border-slate-400/80 dark:border-slate-600 bg-slate-100/85 dark:bg-[#1a243d] p-0 align-middle"
      >
        {canEdit ? (
          <button
            type="button"
            onClick={() => setTimesModal({ level: targetLevel, focusPeriodId: period.id })}
            className="w-full h-full min-h-[56px] px-0.5 py-2 flex items-center justify-center hover:bg-amber-100/70 dark:hover:bg-amber-900/30 transition-colors"
          >
            <span className="inline-block [writing-mode:vertical-rl] rotate-180 font-extrabold text-[10px] tracking-[0.16em] text-[var(--mh-navy)] dark:text-slate-200 whitespace-nowrap select-none">
              {routineLabel}
            </span>
          </button>
        ) : (
          <div className="px-0.5 py-2 flex items-center justify-center">
            <span className="inline-block [writing-mode:vertical-rl] rotate-180 font-extrabold text-[10px] tracking-[0.16em] text-[var(--mh-navy)] dark:text-slate-200 whitespace-nowrap select-none">
              {routineLabel}
            </span>
          </div>
        )}
      </td>
    );
  };

  /* ---------------------------------------------------------------------- */
  /*  1. Master Timetable Matrix (JSS & Upper Primary)                      */
  /* ---------------------------------------------------------------------- */

  const renderTemplateMasterMatrix = (targetLevel: TimetableLevel) => {
    const isJss = targetLevel === 'jss';
    const levelPeriods = periodsByLevel[targetLevel];
    const grades = sortTimetableGrades(isJss ? JSS_GRADES : UPPER_PRIMARY_GRADES);
    const usedTeacherCodes = new Set<number>();
    const routineSegments = buildRoutineSegmentMap(levelPeriods, clubConfig, targetLevel);

    const sectionTitle = isJss
      ? 'JSS MASTER TIMETABLE'
      : 'UPPER PRIMARY MASTER TIMETABLE';
    const sectionSubtitle = isJss
      ? 'Grades 7–9 · Monday to Friday'
      : 'Grades 4–6 · Monday to Friday';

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

        <div className="overflow-x-auto bg-white dark:bg-[#0f172a]">
          <table className="w-full min-w-[1040px] border-collapse text-center text-[11px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#17213a] text-[var(--mh-navy)] dark:text-slate-100">
                <th className="w-[46px] border border-slate-400/70 dark:border-slate-600 px-1 py-2 font-extrabold tracking-wide">
                  DAY
                </th>
                <th className="w-[34px] border border-slate-400/70 dark:border-slate-600 px-1 py-2 font-extrabold tracking-wide">
                  GR
                </th>
                {levelPeriods.map((p) => renderTimeHeaderCell(p, targetLevel))}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day, dayIdx) => {
                const clubSpan = getClubSpanRange(levelPeriods, day, clubConfig, targetLevel);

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

                            if (isNonTeachingPeriod(period)) {
                              if (!isFirstGrade) return null;
                              const segDays = routineSegments.get(`${period.id}:${dayIdx}`);
                              if (!segDays) return null;
                              return renderWholeRoutineCell(
                                period,
                                dayIdx,
                                segDays * grades.length,
                                targetLevel
                              );
                            }

                            const slot = getSlotForCell(grade, day, period.id);
                            const cellKey = `${normalizeGradeKey(grade)}|${day}|${period.id}`;
                            const cellClashes = clashIndex.cellClashMap.get(cellKey);
                            const cellLabel = slot
                              ? formatMatrixCellLabel(slot, teacherLookup)
                              : '';
                            const timeRange = formatTimeRange12h(period.start, period.end);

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
                                        ? `${getSubjectDisplayName(slot.subj)} · ${slot.teacher || 'Unassigned'} (${timeRange})`
                                        : `Add lesson (${formatGradeLabel(grade)} · ${day} ${timeRange})`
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
                                        ? `${getSubjectDisplayName(slot.subj)} · ${slot.teacher || 'Unassigned'} (${timeRange})`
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

        <div className="px-4 sm:px-6 py-3.5 bg-slate-50/60 dark:bg-[#11192e] border-t border-[var(--mh-line)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-navy)] dark:text-slate-200">
              Teachers
            </p>
            {canEdit && teachers.length > 0 && (
              <button
                type="button"
                onClick={() => setShowTeacherCodesModal(true)}
                className="min-h-[30px] px-2.5 rounded-[10px] border border-[var(--mh-line)] bg-white dark:bg-[#17213a] text-[11px] font-extrabold text-[var(--mh-primary)] inline-flex items-center gap-1 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                <span>Edit teacher numbers</span>
              </button>
            )}
          </div>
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
  /*  2. Class / Student Timetable Matrix (exact same format)               */
  /* ---------------------------------------------------------------------- */

  const renderClassMatrix = (studentPrivacy: boolean) => {
    const gLevel = getLevelForGrade(selectedGrade);
    const gPeriods = periodsByLevel[gLevel];
    const routineSegments = buildRoutineSegmentMap(gPeriods, clubConfig, gLevel);

    return (
      <div className="space-y-4">
        <GlassCard padding="none" className="overflow-hidden border border-[var(--mh-line)]">
          <div className="relative bg-white dark:bg-[#0f172a] border-b-2 border-[var(--mh-navy)] px-4 sm:px-6 pt-4 pb-3 text-center">
            <div className="absolute top-0 left-0 right-0 h-1 bg-[var(--mh-navy)]" />
            <div className="absolute top-0 left-0 w-24 h-1 bg-[#d9a21b]" />
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--mh-muted)]">
              {brand.schoolName}
            </p>
            <h2 className="font-[var(--font-head)] text-lg sm:text-xl font-extrabold uppercase tracking-wide text-[var(--mh-navy)] dark:text-white mt-0.5">
              {formatGradeLabel(selectedGrade).toUpperCase()} {studentPrivacy ? 'STUDENT' : 'CLASS'} TIMETABLE
            </h2>
            <p className="text-[11px] font-semibold text-[var(--mh-muted)] mt-0.5">
              {gLevel === 'jss' ? 'Junior Secondary (Grades 7–9)' : 'Upper Primary (Grades 4–6)'} · Monday to Friday
              {studentPrivacy ? ' · Teacher subject labels only' : ''}
            </p>
          </div>

          <div className="overflow-x-auto bg-white dark:bg-[#0f172a]">
            <table className="w-full min-w-[980px] border-collapse text-center text-[11px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#17213a]">
                  <th className="w-[56px] border border-slate-400/70 dark:border-slate-600 py-2 font-extrabold text-[var(--mh-navy)] dark:text-slate-100">
                    DAY
                  </th>
                  {gPeriods.map((p) => renderTimeHeaderCell(p, gLevel))}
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
                          const segDays = routineSegments.get(`${period.id}:${dayIdx}`);
                          if (!segDays) return null;
                          return renderWholeRoutineCell(period, dayIdx, segDays, gLevel);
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

        {/* Compact Mobile Day List (12-hour times) */}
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
              const timeRange = formatTimeRange12h(period.start, period.end);
              if (isNonTeachingPeriod(period)) {
                return (
                  <button
                    key={period.id}
                    type="button"
                    disabled={!canEdit || studentPrivacy}
                    onClick={() => setTimesModal({ level: gLevel, focusPeriodId: period.id })}
                    className="w-full flex items-center justify-between rounded-[14px] bg-[var(--mh-ae-bg)] px-3.5 py-2 text-xs font-extrabold text-[var(--mh-ae)]"
                  >
                    <span className="num">{timeRange}</span>
                    <span>{getWholeColumnRoutineLabel(period)}</span>
                  </button>
                );
              }
              if (isClubCell(period, selectedDay, clubConfig, gLevel)) {
                return (
                  <div
                    key={period.id}
                    className="flex items-center justify-between rounded-[14px] bg-[var(--mh-ee-bg)] px-3.5 py-2 text-xs font-extrabold text-[var(--mh-ee)]"
                  >
                    <span className="num">{timeRange}</span>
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
                      <span className="w-[74px] text-[11px] font-extrabold num text-[var(--mh-navy)] dark:text-slate-100 leading-tight">
                        {formatTime12h(period.start)}
                      </span>
                    </div>
                  }
                  title={slot ? getSubjectDisplayName(slot.subj) : 'Free'}
                  subtitle={
                    slot
                      ? studentPrivacy
                        ? formatSubjectRoleLabel(slot.subj)
                        : [slot.teacher || 'TBA', slot.room].filter(Boolean).join(' · ')
                      : timeRange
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
  /*  3. Teacher / My Timetable Matrix (exact same DAY | TIME format)       */
  /* ---------------------------------------------------------------------- */

  const renderTeacherLevelMatrix = (teacher: UserProfile, targetLevel: TimetableLevel) => {
    const tName = (teacher.name || teacher.username).trim().toLowerCase();
    const tUser = (teacher.username || '').trim().toLowerCase();
    const levelPeriods = periodsByLevel[targetLevel];
    const grades = sortTimetableGrades(targetLevel === 'jss' ? JSS_GRADES : UPPER_PRIMARY_GRADES);
    const routineSegments = buildRoutineSegmentMap(levelPeriods, clubConfig, targetLevel);

    const isForTeacher = (cell: TimetableSlotData) => {
      if (cell.teacherId && cell.teacherId === teacher.id) return true;
      const cName = (cell.teacher || '').trim().toLowerCase();
      return Boolean(cName && ((tName && cName === tName) || (tUser && cName === tUser)));
    };

    const sectionTitle =
      targetLevel === 'jss'
        ? `${(teacher.name || teacher.username).toUpperCase()} — JSS TIMETABLE`
        : `${(teacher.name || teacher.username).toUpperCase()} — UPPER PRIMARY TIMETABLE`;

    return (
      <GlassCard
        key={`${teacher.id}-${targetLevel}`}
        padding="none"
        className="overflow-hidden border border-[var(--mh-line)]"
      >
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
            {targetLevel === 'jss' ? 'Grades 7–9' : 'Grades 4–6'} · Monday to Friday
            {teacher.tsc ? ` · TSC ${teacher.tsc}` : ''}
          </p>
        </div>

        <div className="overflow-x-auto bg-white dark:bg-[#0f172a]">
          <table className="w-full min-w-[980px] border-collapse text-center text-[11px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#17213a]">
                <th className="w-[56px] border border-slate-400/70 dark:border-slate-600 py-2 font-extrabold text-[var(--mh-navy)] dark:text-slate-100">
                  DAY
                </th>
                {levelPeriods.map((p) => renderTimeHeaderCell(p, targetLevel))}
              </tr>
            </thead>
            <tbody>
              {DAYS.map((day, dayIdx) => {
                const clubSpan = getClubSpanRange(levelPeriods, day, clubConfig, targetLevel);
                return (
                  <tr key={day}>
                    <td className="border border-slate-400/80 dark:border-slate-600 py-4 font-extrabold text-[var(--mh-navy)] dark:text-slate-100 bg-slate-50/70 dark:bg-[#131d35]">
                      {DAY_SHORT_UPPER[day]}
                    </td>
                    {levelPeriods.map((period, pIdx) => {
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
                        const segDays = routineSegments.get(`${period.id}:${dayIdx}`);
                        if (!segDays) return null;
                        return renderWholeRoutineCell(period, dayIdx, segDays, targetLevel);
                      }

                      const hits: Array<{ grade: string; slot: TimetableSlotData }> = [];
                      for (const g of grades) {
                        const s = getSlotForCell(g, day, period.id);
                        if (s && isForTeacher(s)) {
                          hits.push({ grade: g, slot: s });
                        }
                      }
                      const primaryHit = hits[0] ?? null;
                      const hasCellClash =
                        hits.length > 1 ||
                        (primaryHit !== null &&
                          Boolean(
                            clashIndex.cellClashMap.get(
                              `${normalizeGradeKey(primaryHit.grade)}|${day}|${period.id}`
                            )
                          ));

                      return (
                        <td
                          key={`${day}-${period.id}`}
                          className={`border border-slate-400/70 dark:border-slate-600 p-1 ${
                            hasCellClash ? 'bg-red-50 dark:bg-red-950/40' : ''
                          }`}
                        >
                          {primaryHit ? (
                            <button
                              type="button"
                              disabled={!canEdit}
                              onClick={() =>
                                setEditingSlot({
                                  grade: primaryHit.grade,
                                  day,
                                  period,
                                  current: primaryHit.slot,
                                })
                              }
                              className="w-full min-h-[48px] flex flex-col items-center justify-center rounded-[8px] px-1 py-1 hover:bg-blue-50/70 dark:hover:bg-blue-900/30 disabled:cursor-default"
                            >
                              <p
                                className={`font-extrabold ${
                                  hasCellClash
                                    ? 'text-red-700 dark:text-red-300'
                                    : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {primaryHit.slot.subj}
                              </p>
                              <p className="text-[9.5px] font-bold text-[var(--mh-muted)]">
                                {formatGradeLabel(primaryHit.grade)}
                              </p>
                              {hits.length > 1 && (
                                <p className="text-[9px] font-extrabold text-red-600">
                                  +{hits.length - 1} clash
                                </p>
                              )}
                            </button>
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
    );
  };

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

    const levelSet = new Set<TimetableLevel>();
    for (const day of DAYS) {
      const lessons = buildTeacherUnifiedDaySchedule(slotsMap, periodsByLevel, day, teacher);
      lessons.forEach((l) => levelSet.add(l.level));
    }
    const levelsToShow: TimetableLevel[] =
      levelSet.size > 0
        ? (['jss', 'upper'] as TimetableLevel[]).filter((l) => levelSet.has(l))
        : ['jss', 'upper'];

    const weeklyCount = DAYS.reduce(
      (sum, d) =>
        sum + buildTeacherUnifiedDaySchedule(slotsMap, periodsByLevel, d, teacher).length,
      0
    );

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="text-xs font-bold text-[var(--mh-muted)]">
            {teacher.name || teacher.username} · {weeklyCount} weekly lesson
            {weeklyCount === 1 ? '' : 's'} across{' '}
            {levelsToShow.length === 2
              ? 'JSS & Upper Primary'
              : levelsToShow[0] === 'jss'
              ? 'JSS'
              : 'Upper Primary'}
          </p>
          {teacher.tsc && <Pill tone="me">TSC {teacher.tsc}</Pill>}
        </div>
        {levelsToShow.map((lvl) => renderTeacherLevelMatrix(teacher, lvl))}
      </div>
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
          {/* Governance Banner */}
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

            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={openQuickAddLesson}
                  className="btn-primary !min-h-[44px] !px-3.5 !text-xs"
                >
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Add lesson</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTimesModal({
                      level: masterScope === 'upper' ? 'upper' : 'jss',
                      initialAddKind: 'break',
                    })
                  }
                  className="btn-tonal !min-h-[44px] !px-3.5 !text-xs"
                >
                  <Coffee className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Add break</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTimesModal({ level: masterScope === 'upper' ? 'upper' : 'jss' })
                  }
                  className="btn-tonal !min-h-[44px] !text-xs"
                >
                  <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Edit times &amp; breaks</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowTeacherCodesModal(true)}
                  className="btn-tonal !min-h-[44px] !text-xs"
                >
                  <Hash className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Teacher numbers</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAutofillModal(true)}
                  className="min-h-[44px] px-3.5 rounded-[14px] border border-[#d9a21b]/45 bg-[var(--mh-ae-bg)] text-xs font-extrabold text-[var(--mh-ae)] inline-flex items-center gap-1.5"
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Auto-fill</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowClashesModal(true)}
                  className={`min-h-[44px] px-3.5 rounded-[14px] border text-xs font-extrabold inline-flex items-center gap-1.5 ${
                    auditReport.clashCount > 0
                      ? 'border-[var(--mh-be)]/45 bg-[var(--mh-be-bg)] text-[var(--mh-be)]'
                      : 'border-[var(--mh-primary)]/35 bg-[rgba(var(--mh-primary-rgb),0.08)] text-[var(--mh-primary)]'
                  }`}
                >
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Rate &amp; Fix ({auditReport.overallScore}/100)</span>
                </button>
              </>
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
              label="KICD / TSC & Clashes"
              value={clashIndex.totalClashes > 0 ? `${clashIndex.totalClashes} clash${clashIndex.totalClashes === 1 ? '' : 'es'}` : `${auditReport.overallScore}/100`}
              sublabel={
                clashIndex.totalClashes > 0
                  ? `${auditReport.overallScore}/100 · ${auditReport.overloadedTeachers.length} overloaded`
                  : `${auditReport.ratingLabel} · Tap to audit`
              }
              delta={clashIndex.totalClashes > 0 ? 'Fix' : auditReport.overallScore >= 85 ? 'Good' : 'Balance'}
              deltaTone={clashIndex.totalClashes > 0 ? 'be' : auditReport.overallScore >= 85 ? 'ee' : 'ae'}
              onClick={() => setShowClashesModal(true)}
              gradientClass={
                clashIndex.totalClashes > 0
                  ? 'bg-gradient-to-b from-[#c9372e] to-[#a82a22]'
                  : auditReport.overallScore >= 85
                  ? 'bg-gradient-to-b from-[#118a58] to-[#0b6e47]'
                  : 'bg-gradient-to-b from-[#b45309] to-[#92400e]'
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

      {/* Modals (DOS / unassigned Head Teacher / Platform Admin support override) */}
      {canEdit && editingSlot && (
        <TimetableSlotModal
          grade={editingSlot.grade}
          day={editingSlot.day}
          period={editingSlot.period}
          initialSlot={editingSlot.current}
          allowTargetPick={editingSlot.allowTargetPick}
          slotsMap={slotsMap}
          periodsByLevel={periodsByLevel}
          markDocs={markDocs}
          teachers={teachers}
          saving={saving}
          onSave={(slot, target) => void handleSaveSlot(slot, target)}
          onClose={() => {
            if (!saving) setEditingSlot(null);
          }}
        />
      )}

      {canEdit && timesModal && (
        <TimetableTimesModal
          initialPeriodsByLevel={periodsByLevel}
          initialClub={clubConfig}
          initialLevel={timesModal.level}
          focusPeriodId={timesModal.focusPeriodId}
          initialAddKind={timesModal.initialAddKind}
          saving={saving}
          onSave={(nextByLevel, nextClub) => void handleSaveTimes(nextByLevel, nextClub)}
          onClose={() => {
            if (!saving) setTimesModal(null);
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

      {showClashesModal && (
        <TimetableClashesModal
          clashes={clashPairs}
          audit={auditReport}
          optimizationPreview={optimizationPreview}
          canEdit={canEdit}
          saving={saving}
          onAutoFixAll={() => void handleAutoFixClashes()}
          onRunOptimizePreview={handleRunOptimizePreview}
          onApplyOptimizePreview={() => void handleApplyOptimizePreview()}
          onDiscardPreview={() => setOptimizationPreview(null)}
          onEditSlot={handleEditClashSlot}
          onClearSlot={(slot, day) => void handleClearClashSlot(slot, day)}
          onClose={() => {
            if (!saving) {
              setShowClashesModal(false);
              setOptimizationPreview(null);
            }
          }}
        />
      )}

      {canEdit && showTeacherCodesModal && (
        <TimetableTeacherCodesModal
          entries={teacherEntries}
          saving={saving}
          onSave={(nextCodes) => void handleSaveTeacherCodes(nextCodes)}
          onClose={() => {
            if (!saving) setShowTeacherCodesModal(false);
          }}
        />
      )}
    </>
  );
}
