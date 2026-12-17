import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  FileStack,
  Pencil,
  Sparkles,
} from 'lucide-react';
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
import type { PdfColumn, PdfRow } from '../../lib/pdfGenerator';
import { exportTimetablePdf } from '../../lib/reportExports';
import {
  SchoolPrintFooter,
  SchoolPrintLetterhead,
  SchoolPrintWatermark,
  useSchoolBrandSettings,
} from '../../components/teach/SchoolPrintShell';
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
import {
  formatGradeLabel,
  getAssignEntries,
  gradesMatch,
  isHeadTeacher,
  normalizeGradeKey,
} from '../../lib/teachHelpers';
import {
  DAYS,
  DAY_FULL,
  DEFAULT_PERIODS,
  JSS_GRADES,
  UPPER_PRIMARY_GRADES,
  autoFillTimetableSlots,
  buildClashIndex,
  findTeacherHitsInSlot,
  getGradesForLevel,
  getLevelForGrade,
  getTodayDayKey,
  isClubCell,
  normalizeClubConfig,
  normalizePeriods,
  normalizeSlots,
  sortPeriodsByStartTime,
  sortTimetableGrades,
  type ClubConfig,
  type DayKey,
  type SlotsMap,
  type TimetableLevel,
  type TimetablePeriod,
  type TimetableSlotData,
  type TimetableTab,
} from '../../lib/timetableHelpers';
import type { UserProfile } from '../../types/app';
import './teachPrint.css';

interface EditingSlotTarget {
  grade: string;
  day: DayKey;
  period: TimetablePeriod;
  current: TimetableSlotData | null;
}

/**
 * Builds a patch object for `docs.body.slots` where any removed grade, day, or period key
 * from the previous raw slots map is explicitly set to `null` so `saveDoc` read-merge-write
 * removes cleared slots instead of merging stale entries back in.
 */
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

function formatPeriodTimeRange(p: TimetablePeriod): string {
  if (p.start && p.end) return `${p.start} to ${p.end}`;
  return p.start || p.end || '';
}

function formatCompactPeriodTime(p: TimetablePeriod): string {
  if (p.start && p.end) return `${p.start}–${p.end}`;
  return p.start || p.end || '';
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

export function TeachTimetableScreen() {
  const { profile, activeSchoolId } = useAuth();
  const { showSuccess, showError } = useToast();
  const headTeacher = isHeadTeacher(profile);

  const { docs: timetableDocs, loading: loadingTt, error: ttError, refetch } =
    useDocs('timetable');
  const { docs: markDocs } = useDocs('marks');
  const { docs: schoolDocs } = useDocs('school');
  const brand = useSchoolBrandSettings(schoolDocs);

  const [teachers, setTeachers] = useState<UserProfile[]>([]);
  const [teachersError, setTeachersError] = useState<string | null>(null);

  // Default view: "My timetable" for teachers, "My class" (by_class) for head teachers
  const [activeTab, setActiveTab] = useState<TimetableTab>(() =>
    profile?.role === 'teacher' ? 'mine' : 'by_class'
  );
  const [selectedDay, setSelectedDay] = useState<DayKey>(() => getTodayDayKey());

  const [level, setLevel] = useState<TimetableLevel>(() =>
    profile?.cgrade ? getLevelForGrade(profile.cgrade) : 'upper'
  );
  const levelInitializedRef = useRef(false);

  const [selectedGrade, setSelectedGrade] = useState<string>(() => {
    if (profile?.cgrade) {
      const formatted = formatGradeLabel(profile.cgrade);
      if (formatted) return formatted;
    }
    return UPPER_PRIMARY_GRADES[0];
  });
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');

  // Modals & saving status
  const [editingSlot, setEditingSlot] = useState<EditingSlotTarget | null>(null);
  const [showTimesModal, setShowTimesModal] = useState(false);
  const [showAutofillModal, setShowAutofillModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedTs, setLastSavedTs] = useState<number | null>(null);
  const [printMode, setPrintMode] = useState<'current' | 'all_classes' | null>(null);

  useEffect(() => {
    const handleAfterPrint = () => setPrintMode(null);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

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
              'id, school_id, name, username, role, assign, trole, cgrade, must_change, photo, learner_id'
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
          .sort((a, b) =>
            (a.name || a.username).localeCompare(b.name || b.username)
          );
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

  // Initialize default level from profile.cgrade or doc body.lv once loaded
  useEffect(() => {
    if (loadingTt || levelInitializedRef.current) return;
    if (profile?.cgrade) {
      setLevel(getLevelForGrade(profile.cgrade));
      setSelectedGrade(formatGradeLabel(profile.cgrade) || UPPER_PRIMARY_GRADES[0]);
    } else if (ttDoc?.body?.lv === 'jss' || ttDoc?.body?.lv === 'upper') {
      setLevel(ttDoc.body.lv);
    }
    levelInitializedRef.current = true;
  }, [loadingTt, ttDoc, profile?.cgrade]);

  const periods = useMemo<TimetablePeriod[]>(() => {
    const normalized = normalizePeriods(ttDoc?.body?.periods);
    const source = normalized.length > 0 ? normalized : DEFAULT_PERIODS;
    return sortPeriodsByStartTime(source);
  }, [ttDoc]);

  const clubConfig = useMemo<ClubConfig>(
    () => normalizeClubConfig(ttDoc?.body?.club, periods),
    [ttDoc, periods]
  );

  const slotsMap = useMemo<SlotsMap>(
    () => normalizeSlots(ttDoc?.body?.slots, periods),
    [ttDoc, periods]
  );

  const levelGrades = useMemo(() => getGradesForLevel(level), [level]);
  const allOrderedGrades = useMemo(
    () => sortTimetableGrades([...UPPER_PRIMARY_GRADES, ...JSS_GRADES]),
    []
  );

  // Keep selectedGrade aligned with the active level (Grades 4-6 or Grades 7-9)
  useEffect(() => {
    if (!levelGrades.some((g) => gradesMatch(g, selectedGrade))) {
      setSelectedGrade(levelGrades[0]);
    }
  }, [levelGrades, selectedGrade]);

  // Default selectedTeacherId when By teacher tab opens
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

  const clashIndex = useMemo(() => buildClashIndex(slotsMap), [slotsMap]);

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
    nextPeriods: TimetablePeriod[];
    nextSlots: SlotsMap;
    nextClub: ClubConfig;
    nextLevel?: TimetableLevel;
    successMessage: string;
  }) => {
    setSaving(true);
    try {
      const ts = Date.now();
      const sortedPeriods = sortPeriodsByStartTime(params.nextPeriods);
      const slotsPatch = buildSlotsMergePatch(ttDoc?.body?.slots, params.nextSlots);
      const savedBy = profile
        ? { id: profile.id, name: profile.name || profile.username }
        : undefined;

      await saveDoc('timetable/main', {
        periods: sortedPeriods,
        slots: slotsPatch,
        wk: [...DAYS],
        club: params.nextClub,
        lv: params.nextLevel ?? level,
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
      nextPeriods: periods,
      nextSlots,
      nextClub: clubConfig,
      successMessage: nextSlot ? 'Lesson saved.' : 'Lesson cleared.',
    });
    if (ok) {
      setEditingSlot(null);
    }
  };

  const handleSaveTimes = async (
    nextPeriods: TimetablePeriod[],
    nextClub: ClubConfig
  ) => {
    const ok = await persistTimetable({
      nextPeriods,
      nextSlots: slotsMap,
      nextClub,
      successMessage: 'Times and clubs saved.',
    });
    if (ok) {
      setShowTimesModal(false);
    }
  };

  const handleConfirmAutofill = async (
    scope: 'level' | 'all',
    overwriteExisting: boolean
  ) => {
    const targetGrades = scope === 'level' ? levelGrades : allOrderedGrades;

    const { nextSlots, filledCount } = autoFillTimetableSlots({
      existingSlots: slotsMap,
      periods,
      clubConfig,
      grades: targetGrades,
      markDocs,
      teachers,
      overwriteExisting,
    });

    const ok = await persistTimetable({
      nextPeriods: periods,
      nextSlots,
      nextClub: clubConfig,
      successMessage: `Auto-filled ${filledCount} lesson${
        filledCount === 1 ? '' : 's'
      }.`,
    });
    if (ok) {
      setShowAutofillModal(false);
    }
  };

  const buildGradeTimetableTable = (grade: string): {
    title: string;
    columns: PdfColumn[];
    rows: PdfRow[];
  } => {
    const columns: PdfColumn[] = [
      { header: 'Period / Time', align: 'left', weight: 1.3 },
      ...DAYS.map((d) => ({ header: DAY_FULL[d], align: 'center' as const, weight: 1.2 })),
    ];

    const rows: PdfRow[] = periods.map((period) => {
      const isBreak = period.kind === 'break' || period.isBreak;
      const timeStr = formatCompactPeriodTime(period);
      const firstCell = timeStr ? `${period.label} (${timeStr})` : period.label;

      const cells: PdfRow['cells'] = [{ text: firstCell, bold: true, tone: 'navy' }];
      for (const day of DAYS) {
        if (isBreak) {
          cells.push({ text: period.label, tone: 'ae', bold: true });
        } else if (isClubCell(period, day, clubConfig)) {
          cells.push({ text: clubConfig.label, tone: 'ee', bold: true });
        } else {
          const slot = getSlotForCell(grade, day, period.id);
          if (slot) {
            cells.push({
              text: slot.teacher ? `${slot.subj} (${slot.teacher})` : slot.subj,
              bold: true,
              tone: 'navy',
            });
          } else {
            cells.push({ text: 'Free', tone: 'muted' });
          }
        }
      }
      return { cells, highlight: isBreak ? 'tint' : undefined };
    });

    return {
      title: formatGradeLabel(grade),
      columns,
      rows,
    };
  };

  const triggerPrint = (mode: 'current' | 'all_classes') => {
    setPrintMode(mode);
    const schoolSlug = (brand.schoolName || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-');

    if (mode === 'all_classes') {
      exportTimetablePdf({
        brand,
        filename: `${schoolSlug}-all-classes-timetable.pdf`,
        reportTitle: 'School Master Class Timetables',
        subtitle: 'Grades 4 to 9 · Monday to Friday',
        tables: allOrderedGrades.map((g) => buildGradeTimetableTable(g)),
      });
      return;
    }

    if (activeTab === 'mine' && profile) {
      const teacherName = profile.name || profile.username || 'My Timetable';
      const columns: PdfColumn[] = [
        { header: 'Period / Time', align: 'left', weight: 1.3 },
        ...DAYS.map((d) => ({ header: DAY_FULL[d], align: 'center' as const, weight: 1.2 })),
      ];
      const rows: PdfRow[] = periods.map((period) => {
        const isBreak = period.kind === 'break' || period.isBreak;
        const timeStr = formatCompactPeriodTime(period);
        const cells: PdfRow['cells'] = [
          { text: timeStr ? `${period.label} (${timeStr})` : period.label, bold: true, tone: 'navy' },
        ];
        for (const day of DAYS) {
          if (isBreak) {
            cells.push({ text: period.label, tone: 'ae', bold: true });
          } else if (isClubCell(period, day, clubConfig)) {
            cells.push({ text: clubConfig.label, tone: 'ee', bold: true });
          } else {
            const hits = findTeacherHitsInSlot(slotsMap, day, period.id, profile);
            if (hits.length > 0) {
              cells.push({
                text: hits.map((h) => `${h.slot.subj} (${formatGradeLabel(h.grade)})`).join(' / '),
                bold: true,
                tone: 'navy',
              });
            } else {
              cells.push({ text: 'Free', tone: 'muted' });
            }
          }
        }
        return { cells, highlight: isBreak ? 'tint' : undefined };
      });
      exportTimetablePdf({
        brand,
        filename: `${schoolSlug}-my-timetable.pdf`,
        reportTitle: 'Personal Teaching Timetable',
        subtitle: teacherName,
        tables: [{ title: teacherName, columns, rows }],
      });
      return;
    }

    if (activeTab === 'by_teacher' && selectedTeacher) {
      const teacherName = selectedTeacher.name || selectedTeacher.username || 'Teacher';
      const columns: PdfColumn[] = [
        { header: 'Period / Time', align: 'left', weight: 1.3 },
        ...DAYS.map((d) => ({ header: DAY_FULL[d], align: 'center' as const, weight: 1.2 })),
      ];
      const rows: PdfRow[] = periods.map((period) => {
        const isBreak = period.kind === 'break' || period.isBreak;
        const timeStr = formatCompactPeriodTime(period);
        const cells: PdfRow['cells'] = [
          { text: timeStr ? `${period.label} (${timeStr})` : period.label, bold: true, tone: 'navy' },
        ];
        for (const day of DAYS) {
          if (isBreak) {
            cells.push({ text: period.label, tone: 'ae', bold: true });
          } else if (isClubCell(period, day, clubConfig)) {
            cells.push({ text: clubConfig.label, tone: 'ee', bold: true });
          } else {
            const hits = findTeacherHitsInSlot(slotsMap, day, period.id, selectedTeacher, level);
            if (hits.length > 0) {
              cells.push({
                text: hits.map((h) => `${h.slot.subj} (${formatGradeLabel(h.grade)})`).join(' / '),
                bold: true,
                tone: 'navy',
              });
            } else {
              cells.push({ text: 'Free', tone: 'muted' });
            }
          }
        }
        return { cells, highlight: isBreak ? 'tint' : undefined };
      });
      exportTimetablePdf({
        brand,
        filename: `${schoolSlug}-${teacherName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-timetable.pdf`,
        reportTitle: 'Teacher Timetable',
        subtitle: `${teacherName} · ${level === 'upper' ? 'Grades 4–6' : 'Grades 7–9'}`,
        tables: [{ title: teacherName, columns, rows }],
      });
      return;
    }

    if (activeTab === 'master') {
      exportTimetablePdf({
        brand,
        filename: `${schoolSlug}-${level}-master-timetable.pdf`,
        reportTitle: `Master Timetable (${level === 'upper' ? 'Grades 4–6' : 'Grades 7–9'})`,
        subtitle: 'Monday to Friday',
        tables: levelGrades.map((g) => buildGradeTimetableTable(g)),
      });
      return;
    }

    exportTimetablePdf({
      brand,
      filename: `${schoolSlug}-${formatGradeLabel(selectedGrade).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-timetable.pdf`,
      reportTitle: `${formatGradeLabel(selectedGrade)} Class Timetable`,
      subtitle: 'Monday to Friday',
      tables: [buildGradeTimetableTable(selectedGrade)],
    });
  };

  // Summary metrics
  const effectiveSavedTs = lastSavedTs ?? (ttDoc?.body?.ts ? Number(ttDoc.body.ts) : null);
  const savedTimeText = formatSavedTime(effectiveSavedTs);
  const lessonPeriodCount = useMemo(
    () => periods.filter((p) => p.kind === 'lesson' && !p.isBreak).length,
    [periods]
  );

  const summaryStats = useMemo(() => {
    if (activeTab === 'by_class') {
      let scheduledDay = 0;
      let freeDay = 0;
      for (const p of periods) {
        if (p.kind === 'break' || p.isBreak || isClubCell(p, selectedDay, clubConfig)) {
          continue;
        }
        const slot = getSlotForCell(selectedGrade, selectedDay, p.id);
        if (slot) scheduledDay += 1;
        else freeDay += 1;
      }
      return {
        firstLabel: `${DAY_FULL[selectedDay]} lessons`,
        firstValue: String(scheduledDay),
        secondLabel: 'Free periods',
        secondValue: String(freeDay),
      };
    }

    if (activeTab === 'mine' && profile) {
      let myToday = 0;
      let myWeek = 0;
      for (const d of DAYS) {
        for (const p of periods) {
          if (p.kind === 'break' || p.isBreak || isClubCell(p, d, clubConfig)) continue;
          const hits = findTeacherHitsInSlot(slotsMap, d, p.id, profile);
          myWeek += hits.length;
          if (d === selectedDay) myToday += hits.length;
        }
      }
      return {
        firstLabel: `${DAY_FULL[selectedDay]} lessons`,
        firstValue: String(myToday),
        secondLabel: 'Weekly lessons',
        secondValue: String(myWeek),
      };
    }

    if (activeTab === 'by_teacher' && selectedTeacher) {
      let weekLessons = 0;
      for (const d of DAYS) {
        for (const p of periods) {
          if (p.kind === 'break' || p.isBreak || isClubCell(p, d, clubConfig)) continue;
          weekLessons += findTeacherHitsInSlot(slotsMap, d, p.id, selectedTeacher, level).length;
        }
      }
      return {
        firstLabel: 'Weekly lessons',
        firstValue: String(weekLessons),
        secondLabel: 'Daily periods',
        secondValue: String(lessonPeriodCount),
      };
    }

    return {
      firstLabel: level === 'upper' ? 'Upper primary' : 'JSS lessons',
      firstValue: String(levelExistingCount),
      secondLabel: 'Daily lessons',
      secondValue: String(lessonPeriodCount),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeTab,
    periods,
    selectedDay,
    selectedGrade,
    clubConfig,
    slotsMap,
    profile,
    selectedTeacher,
    level,
    levelExistingCount,
    lessonPeriodCount,
  ]);

  const hasAnySlots = Object.keys(slotsMap).length > 0;

  /* ---------------------------------------------------------------------- */
  /*  Mobile Vertical List Renderer (My class / My timetable)               */
  /* ---------------------------------------------------------------------- */

  const renderDayTabs = () => (
    <div
      className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
      role="tablist"
      aria-label="Select weekday"
    >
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
  );

  const renderByClassVerticalList = () => (
    <div className="space-y-3">
      {renderDayTabs()}

      <ListStack>
        {periods.map((period) => {
          const timeText = formatPeriodTimeRange(period);
          const isBreak = period.kind === 'break' || period.isBreak;

          if (isBreak) {
            return (
              <div
                key={period.id}
                className="flex items-center gap-3 rounded-[14px] bg-[var(--mh-ae-bg)] px-3.5 py-2"
              >
                <span className="w-[88px] sm:w-[108px] shrink-0 font-[var(--font-head)] text-[11px] font-extrabold num text-[var(--mh-ae)]">
                  {timeText || '—'}
                </span>
                <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[var(--mh-ae)] truncate">
                    {period.label}
                  </span>
                  <Pill tone="ae">Break</Pill>
                </div>
              </div>
            );
          }

          if (isClubCell(period, selectedDay, clubConfig)) {
            return (
              <div
                key={period.id}
                className="flex items-center gap-3 rounded-[14px] bg-[var(--mh-ee-bg)] px-3.5 py-2"
              >
                <span className="w-[88px] sm:w-[108px] shrink-0 font-[var(--font-head)] text-[11px] font-extrabold num text-[var(--mh-ee)]">
                  {timeText || '—'}
                </span>
                <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[var(--mh-ee)] truncate">
                    {clubConfig.label}
                  </span>
                  <Pill tone="ee">Club</Pill>
                </div>
              </div>
            );
          }

          const slot = getSlotForCell(selectedGrade, selectedDay, period.id);
          const cellKey = `${normalizeGradeKey(selectedGrade)}|${selectedDay}|${period.id}`;
          const cellClashes = clashIndex.cellClashMap.get(cellKey);
          const theme = slot ? getSubjectCoverTheme(slot.subj) : null;
          const barClass = cellClashes
            ? 'bg-[var(--mh-be)]'
            : theme
            ? theme.stripClass
            : 'bg-[var(--mh-line)]';

          return (
            <ListRow
              key={period.id}
              onClick={
                headTeacher
                  ? () =>
                      setEditingSlot({
                        grade: selectedGrade,
                        day: selectedDay,
                        period,
                        current: slot,
                      })
                  : undefined
              }
              className={
                cellClashes
                  ? '!bg-[var(--mh-be-bg)] !border-[var(--mh-be)]/40'
                  : ''
              }
              leading={
                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`block w-1.5 h-11 rounded-full shrink-0 ${barClass}`}
                    aria-hidden="true"
                  />
                  <div className="w-[82px] sm:w-[98px] shrink-0">
                    <p className="font-[var(--font-head)] text-xs font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-tight">
                      {period.start || timeText || period.label}
                    </p>
                    <p className="font-[var(--font-head)] text-[11px] font-bold num text-[var(--mh-muted)] leading-tight mt-0.5">
                      {period.end ? `to ${period.end}` : period.label}
                    </p>
                  </div>
                </div>
              }
              title={
                slot
                  ? `${getSubjectDisplayName(slot.subj)} (${slot.subj})`
                  : 'Free'
              }
              subtitle={
                cellClashes
                  ? `Clash: ${cellClashes[0]}`
                  : slot
                  ? [slot.teacher || 'Teacher TBA', slot.room].filter(Boolean).join(' · ')
                  : period.label
              }
              trailing={
                headTeacher ? (
                  <Pencil className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
                ) : undefined
              }
            />
          );
        })}
      </ListStack>
    </div>
  );

  const renderMyTimetableVerticalList = () => {
    if (!profile) {
      return (
        <EmptyState
          icon={Clock}
          title="No account signed in"
          description="Sign in with a teacher account to view your personal timetable."
        />
      );
    }

    return (
      <div className="space-y-3">
        {renderDayTabs()}

        <ListStack>
          {periods.map((period) => {
            const timeText = formatPeriodTimeRange(period);
            const isBreak = period.kind === 'break' || period.isBreak;

            if (isBreak) {
              return (
                <div
                  key={period.id}
                  className="flex items-center gap-3 rounded-[14px] bg-[var(--mh-ae-bg)] px-3.5 py-2"
                >
                  <span className="w-[88px] sm:w-[108px] shrink-0 font-[var(--font-head)] text-[11px] font-extrabold num text-[var(--mh-ae)]">
                    {timeText || '—'}
                  </span>
                  <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[var(--mh-ae)] truncate">
                      {period.label}
                    </span>
                    <Pill tone="ae">Break</Pill>
                  </div>
                </div>
              );
            }

            if (isClubCell(period, selectedDay, clubConfig)) {
              return (
                <div
                  key={period.id}
                  className="flex items-center gap-3 rounded-[14px] bg-[var(--mh-ee-bg)] px-3.5 py-2"
                >
                  <span className="w-[88px] sm:w-[108px] shrink-0 font-[var(--font-head)] text-[11px] font-extrabold num text-[var(--mh-ee)]">
                    {timeText || '—'}
                  </span>
                  <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[var(--mh-ee)] truncate">
                      {clubConfig.label}
                    </span>
                    <Pill tone="ee">Club</Pill>
                  </div>
                </div>
              );
            }

            const hits = findTeacherHitsInSlot(slotsMap, selectedDay, period.id, profile);
            const hasClash = hits.length > 1;
            const primaryHit = hits[0] ?? null;
            const theme = primaryHit ? getSubjectCoverTheme(primaryHit.slot.subj) : null;
            const barClass = hasClash
              ? 'bg-[var(--mh-be)]'
              : theme
              ? theme.stripClass
              : 'bg-[var(--mh-line)]';

            const canEditHit = headTeacher && hits.length === 1;

            return (
              <ListRow
                key={period.id}
                onClick={
                  canEditHit && primaryHit
                    ? () =>
                        setEditingSlot({
                          grade: primaryHit.grade,
                          day: selectedDay,
                          period,
                          current: primaryHit.slot,
                        })
                    : undefined
                }
                className={
                  hasClash
                    ? '!bg-[var(--mh-be-bg)] !border-[var(--mh-be)]/40'
                    : ''
                }
                leading={
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span
                      className={`block w-1.5 h-11 rounded-full shrink-0 ${barClass}`}
                      aria-hidden="true"
                    />
                    <div className="w-[82px] sm:w-[98px] shrink-0">
                      <p className="font-[var(--font-head)] text-xs font-extrabold num text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-tight">
                        {period.start || timeText || period.label}
                      </p>
                      <p className="font-[var(--font-head)] text-[11px] font-bold num text-[var(--mh-muted)] leading-tight mt-0.5">
                        {period.end ? `to ${period.end}` : period.label}
                      </p>
                    </div>
                  </div>
                }
                title={
                  primaryHit
                    ? `${getSubjectDisplayName(primaryHit.slot.subj)} (${primaryHit.slot.subj})`
                    : 'Free'
                }
                subtitle={
                  hasClash
                    ? `Double-booked (${hits.map((h) => h.grade).join(', ')})`
                    : primaryHit
                    ? [formatGradeLabel(primaryHit.grade), primaryHit.slot.room].filter(Boolean).join(' · ')
                    : period.label
                }
                trailing={
                  canEditHit ? (
                    <Pencil className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
                  ) : undefined
                }
              />
            );
          })}
        </ListStack>
      </div>
    );
  };

  /* ---------------------------------------------------------------------- */
  /*  Table Renderers (Pinned First Column, Sideways Scroll)                */
  /* ---------------------------------------------------------------------- */

  const renderMasterTable = () => (
    <GlassCard padding="none" className="overflow-x-auto">
      <table className="w-full min-w-[1440px] text-left text-xs border-separate border-spacing-0">
        <thead>
          <tr>
            <th
              rowSpan={2}
              className="sticky left-0 z-20 w-[132px] min-w-[132px] px-3 py-2.5 text-left mh-label bg-[var(--mh-bg)] dark:bg-[#111a33] border-b border-r border-[var(--mh-line)] align-middle"
            >
              Period / Time
            </th>
            {DAYS.map((day) => (
              <th
                key={day}
                colSpan={levelGrades.length}
                className="px-2 py-2.5 text-center font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] bg-[var(--mh-bg)] dark:bg-[#111a33] border-b border-r border-[var(--mh-line)] last:border-r-0"
              >
                {DAY_FULL[day]}
              </th>
            ))}
          </tr>
          <tr>
            {DAYS.map((day) =>
              levelGrades.map((grade) => (
                <th
                  key={`${day}-${grade}`}
                  className="min-w-[92px] px-2 py-1.5 text-center mh-label !text-[11px] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] border-b border-r border-[var(--mh-line)]"
                >
                  {formatGradeLabel(grade)}
                </th>
              ))
            )}
          </tr>
        </thead>

        <tbody>
          {periods.map((period) => {
            const isBreak = period.kind === 'break' || period.isBreak;
            const timeStr = formatCompactPeriodTime(period);
            const allDaysClub =
              period.kind === 'club' &&
              DAYS.every((d) => isClubCell(period, d, clubConfig));

            const periodStickyBg = isBreak
              ? 'bg-[var(--mh-ae-bg)]'
              : allDaysClub
              ? 'bg-[var(--mh-ee-bg)]'
              : 'bg-[var(--mh-surface-solid)] dark:bg-[#141c2f]';

            return (
              <tr key={period.id}>
                <th
                  scope="row"
                  className={`sticky left-0 z-10 px-3 py-2.5 text-left font-normal border-b border-r border-[var(--mh-line)] align-middle ${periodStickyBg}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`font-bold ${
                        isBreak
                          ? 'text-[var(--mh-ae)]'
                          : allDaysClub
                          ? 'text-[var(--mh-ee)]'
                          : 'text-[var(--mh-text)]'
                      }`}
                    >
                      {period.label}
                    </span>
                    {isBreak && (
                      <span className="pill ae !h-5 !px-1.5 !text-[10px] uppercase">
                        Break
                      </span>
                    )}
                    {period.kind === 'club' && (
                      <span className="pill ee !h-5 !px-1.5 !text-[10px] uppercase">
                        Club
                      </span>
                    )}
                  </div>
                  {timeStr && (
                    <p className="text-[11px] font-mono tabular-nums text-[var(--mh-muted)] mt-0.5">
                      {timeStr}
                    </p>
                  )}
                </th>

                {isBreak ? (
                  DAYS.map((day) => (
                    <td
                      key={`${period.id}-${day}-break`}
                      colSpan={levelGrades.length}
                      className="px-2 py-2.5 text-center bg-[var(--mh-ae-bg)] border-b border-r border-[var(--mh-line)] text-[11px] font-bold text-[var(--mh-ae)]"
                    >
                      {period.label}
                      {timeStr ? ` (${timeStr})` : ''}
                    </td>
                  ))
                ) : (
                  DAYS.map((day) => {
                    if (isClubCell(period, day, clubConfig)) {
                      return (
                        <td
                          key={`${period.id}-${day}-club`}
                          colSpan={levelGrades.length}
                          className="px-2 py-2.5 text-center bg-[var(--mh-ee-bg)] border-b border-r border-[var(--mh-line)] text-[11px] font-bold text-[var(--mh-ee)]"
                        >
                          {clubConfig.label}
                          {clubConfig.notes ? ` · ${clubConfig.notes}` : ''}
                        </td>
                      );
                    }

                    return levelGrades.map((grade) => {
                      const slot = getSlotForCell(grade, day, period.id);
                      const cellKey = `${normalizeGradeKey(grade)}|${day}|${period.id}`;
                      const cellClashes = clashIndex.cellClashMap.get(cellKey);

                      return (
                        <td
                          key={`${period.id}-${day}-${grade}`}
                          className={`p-1 border-b border-r border-[var(--mh-line)] align-top ${
                            cellClashes
                              ? 'bg-[var(--mh-be-bg)]'
                              : 'bg-transparent'
                          }`}
                        >
                          {headTeacher ? (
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
                              className={`w-full min-h-[54px] rounded-[12px] p-1.5 text-left ${
                                cellClashes
                                  ? 'border border-[var(--mh-be)]/40'
                                  : ''
                              }`}
                            >
                              {slot ? (
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-[var(--mh-text)] truncate">
                                      {slot.subj}
                                    </span>
                                    {cellClashes ? (
                                      <AlertTriangle
                                        className="h-3.5 w-3.5 text-[var(--mh-be)] shrink-0"
                                        aria-label="Teacher clash"
                                      />
                                    ) : (
                                      <Pencil
                                        className="h-3 w-3 text-[var(--mh-muted)] shrink-0"
                                        aria-hidden="true"
                                      />
                                    )}
                                  </div>
                                  {slot.teacher && (
                                    <p className="text-[11px] text-[var(--mh-muted)] truncate">
                                      {slot.teacher}
                                    </p>
                                  )}
                                  {cellClashes && (
                                    <p className="text-[10px] font-bold text-[var(--mh-be)] truncate">
                                      Clash: {cellClashes[0]}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-[var(--mh-muted)]">
                                  + Add
                                </span>
                              )}
                            </button>
                          ) : (
                            <div className="min-h-[54px] p-1.5">
                              {slot ? (
                                <div className="space-y-0.5 min-w-0">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-bold text-[var(--mh-text)] truncate">
                                      {slot.subj}
                                    </span>
                                    {cellClashes && (
                                      <AlertTriangle
                                        className="h-3.5 w-3.5 text-[var(--mh-be)] shrink-0"
                                        aria-label="Teacher clash"
                                      />
                                    )}
                                  </div>
                                  {slot.teacher && (
                                    <p className="text-[11px] text-[var(--mh-muted)] truncate">
                                      {slot.teacher}
                                    </p>
                                  )}
                                  {cellClashes && (
                                    <p className="text-[10px] font-bold text-[var(--mh-be)] truncate">
                                      Clash
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-[var(--mh-muted)]/60">
                                  Free
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    });
                  })
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </GlassCard>
  );

  const renderTeacherTable = (teacher: UserProfile | null, emptyText: string) => {
    if (!teacher) {
      return (
        <EmptyState
          icon={Clock}
          title="No teacher selected"
          description={emptyText}
        />
      );
    }

    return (
      <GlassCard padding="none" className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-left text-xs border-separate border-spacing-0">
          <thead>
            <tr>
              <th className="sticky left-0 z-20 w-[136px] min-w-[136px] px-3 py-2.5 mh-label bg-[var(--mh-bg)] dark:bg-[#111a33] border-b border-r border-[var(--mh-line)]">
                Period / Time
              </th>
              {DAYS.map((day) => (
                <th
                  key={day}
                  className="min-w-[128px] px-3 py-2.5 font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] bg-[var(--mh-bg)] dark:bg-[#111a33] border-b border-r border-[var(--mh-line)] last:border-r-0"
                >
                  {DAY_FULL[day]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periods.map((period) => {
              const isBreak = period.kind === 'break' || period.isBreak;
              const timeStr = formatCompactPeriodTime(period);
              const allDaysClub =
                period.kind === 'club' &&
                DAYS.every((d) => isClubCell(period, d, clubConfig));

              const periodStickyBg = isBreak
                ? 'bg-[var(--mh-ae-bg)]'
                : allDaysClub
                ? 'bg-[var(--mh-ee-bg)]'
                : 'bg-[var(--mh-surface-solid)] dark:bg-[#141c2f]';

              return (
                <tr key={period.id}>
                  <th
                    scope="row"
                    className={`sticky left-0 z-10 px-3 py-2.5 text-left font-normal border-b border-r border-[var(--mh-line)] align-middle ${periodStickyBg}`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`font-bold ${
                          isBreak
                            ? 'text-[var(--mh-ae)]'
                            : allDaysClub
                            ? 'text-[var(--mh-ee)]'
                            : 'text-[var(--mh-text)]'
                        }`}
                      >
                        {period.label}
                      </span>
                      {isBreak && (
                        <span className="pill ae !h-5 !px-1.5 !text-[10px] uppercase">
                          Break
                        </span>
                      )}
                      {period.kind === 'club' && (
                        <span className="pill ee !h-5 !px-1.5 !text-[10px] uppercase">
                          Club
                        </span>
                      )}
                    </div>
                    {timeStr && (
                      <p className="text-[11px] font-mono tabular-nums text-[var(--mh-muted)] mt-0.5">
                        {timeStr}
                      </p>
                    )}
                  </th>

                  {DAYS.map((day) => {
                    if (isBreak) {
                      return (
                        <td
                          key={`${period.id}-${day}`}
                          className="px-3 py-2.5 bg-[var(--mh-ae-bg)] border-b border-r border-[var(--mh-line)] text-center text-[11px] font-bold text-[var(--mh-ae)]"
                        >
                          {period.label}
                        </td>
                      );
                    }

                    if (isClubCell(period, day, clubConfig)) {
                      return (
                        <td
                          key={`${period.id}-${day}`}
                          className="px-3 py-2.5 bg-[var(--mh-ee-bg)] border-b border-r border-[var(--mh-line)] text-center text-[11px] font-bold text-[var(--mh-ee)]"
                        >
                          <p className="font-bold">{clubConfig.label}</p>
                        </td>
                      );
                    }

                    const levelHits = findTeacherHitsInSlot(
                      slotsMap,
                      day,
                      period.id,
                      teacher,
                      level
                    );
                    const allLevelHits = findTeacherHitsInSlot(
                      slotsMap,
                      day,
                      period.id,
                      teacher
                    );
                    const hasClash = allLevelHits.length > 1;

                    return (
                      <td
                        key={`${period.id}-${day}`}
                        className={`p-2 border-b border-r border-[var(--mh-line)] align-top ${
                          hasClash && levelHits.length > 0
                            ? 'bg-[var(--mh-be-bg)]'
                            : 'bg-transparent'
                        }`}
                      >
                        {levelHits.length > 0 ? (
                          <div className="space-y-1.5 min-h-[48px]">
                            {levelHits.map((hit) => (
                              <div
                                key={hit.grade}
                                className="rounded-[12px] bg-[var(--mh-bg)] dark:bg-[#1b2747] px-2.5 py-1.5"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="font-bold text-[var(--mh-text)]">
                                    {formatGradeLabel(hit.grade)} · {hit.slot.subj}
                                  </span>
                                  {hasClash && (
                                    <AlertTriangle
                                      className="h-3.5 w-3.5 text-[var(--mh-be)] shrink-0"
                                      aria-label="Double-booked clash"
                                    />
                                  )}
                                </div>
                                {hit.slot.room && (
                                  <p className="text-[10px] text-[var(--mh-muted)]">
                                    {hit.slot.room}
                                  </p>
                                )}
                              </div>
                            ))}
                            {hasClash && (
                              <p className="text-[10px] font-bold text-[var(--mh-be)]">
                                Double-booked ({allLevelHits.map((h) => h.grade).join(', ')})
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--mh-muted)]/60">
                            Free
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </GlassCard>
    );
  };

  /* ---------------------------------------------------------------------- */
  /*  Print Layout Helpers                                                  */
  /* ---------------------------------------------------------------------- */

  const renderPrintableClassTable = (grade: string) => (
    <div key={grade} className="print-avoid-break mb-6">
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 mb-1.5">
        {formatGradeLabel(grade)} ·{' '}
        {getLevelForGrade(grade) === 'upper' ? 'Upper primary' : 'JSS'}
      </h3>
      <table className="w-full text-[10.5px] border-collapse border border-slate-300">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 px-2 py-1.5 text-left w-28">
              Period / Time
            </th>
            {DAYS.map((day) => (
              <th key={day} className="border border-slate-300 px-2 py-1.5 text-left">
                {DAY_FULL[day]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((period) => {
            const isBreak = period.kind === 'break' || period.isBreak;
            const timeStr = formatCompactPeriodTime(period);
            return (
              <tr key={period.id}>
                <td
                  className={`border border-slate-300 px-2 py-1 font-medium ${
                    isBreak
                      ? 'bg-amber-50'
                      : period.kind === 'club'
                      ? 'bg-emerald-50'
                      : 'bg-white'
                  }`}
                >
                  <div>{period.label}</div>
                  {timeStr && <div className="text-[9px] text-slate-600">{timeStr}</div>}
                </td>
                {DAYS.map((day) => {
                  if (isBreak) {
                    return (
                      <td
                        key={`${period.id}-${day}`}
                        className="border border-slate-300 px-2 py-1 text-center bg-amber-50 text-amber-900 font-medium"
                      >
                        {period.label}
                      </td>
                    );
                  }
                  if (isClubCell(period, day, clubConfig)) {
                    return (
                      <td
                        key={`${period.id}-${day}`}
                        className="border border-slate-300 px-2 py-1 text-center bg-emerald-50 text-emerald-900 font-medium"
                      >
                        {clubConfig.label}
                      </td>
                    );
                  }
                  const slot = getSlotForCell(grade, day, period.id);
                  return (
                    <td key={`${period.id}-${day}`} className="border border-slate-300 px-2 py-1">
                      {slot ? (
                        <div>
                          <div className="font-semibold">{slot.subj}</div>
                          {slot.teacher && (
                            <div className="text-[9.5px] text-slate-700">{slot.teacher}</div>
                          )}
                          {slot.room && (
                            <div className="text-[9px] text-slate-500">{slot.room}</div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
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
  );

  const renderPrintableMasterTable = () => (
    <table className="w-full text-[9px] border-collapse border border-slate-300">
      <thead>
        <tr className="bg-slate-100">
          <th rowSpan={2} className="border border-slate-300 px-1.5 py-1 text-left w-24">
            Period
          </th>
          {DAYS.map((day) => (
            <th
              key={day}
              colSpan={levelGrades.length}
              className="border border-slate-300 px-1 py-1 text-center font-bold"
            >
              {DAY_FULL[day]}
            </th>
          ))}
        </tr>
        <tr className="bg-slate-50">
          {DAYS.map((day) =>
            levelGrades.map((g) => (
              <th
                key={`${day}-${g}`}
                className="border border-slate-300 px-1 py-0.5 text-center font-semibold"
              >
                {formatGradeLabel(g).replace('Grade ', 'G')}
              </th>
            ))
          )}
        </tr>
      </thead>
      <tbody>
        {periods.map((period) => {
          const isBreak = period.kind === 'break' || period.isBreak;
          const timeStr = formatCompactPeriodTime(period);
          return (
            <tr key={period.id}>
              <td
                className={`border border-slate-300 px-1.5 py-1 font-medium ${
                  isBreak ? 'bg-amber-50' : period.kind === 'club' ? 'bg-emerald-50' : ''
                }`}
              >
                <div>{period.label}</div>
                {timeStr && <div className="text-[8px] text-slate-600">{timeStr}</div>}
              </td>
              {isBreak
                ? DAYS.map((day) => (
                    <td
                      key={`${period.id}-${day}-b`}
                      colSpan={levelGrades.length}
                      className="border border-slate-300 px-1 py-1 text-center bg-amber-50 text-amber-900 font-medium"
                    >
                      {period.label}
                    </td>
                  ))
                : DAYS.map((day) => {
                    if (isClubCell(period, day, clubConfig)) {
                      return (
                        <td
                          key={`${period.id}-${day}-c`}
                          colSpan={levelGrades.length}
                          className="border border-slate-300 px-1 py-1 text-center bg-emerald-50 text-emerald-900 font-medium"
                        >
                          {clubConfig.label}
                        </td>
                      );
                    }
                    return levelGrades.map((grade) => {
                      const slot = getSlotForCell(grade, day, period.id);
                      return (
                        <td
                          key={`${period.id}-${day}-${grade}`}
                          className="border border-slate-300 px-1 py-1 align-top"
                        >
                          {slot ? (
                            <>
                              <div className="font-semibold">{slot.subj}</div>
                              {slot.teacher && (
                                <div className="text-[8px] text-slate-700 truncate">
                                  {slot.teacher}
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      );
                    });
                  })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const renderPrintableTeacherTable = (teacher: UserProfile | null) => {
    if (!teacher) return null;
    return (
      <table className="w-full text-[10.5px] border-collapse border border-slate-300">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 px-2 py-1.5 text-left w-28">
              Period / Time
            </th>
            {DAYS.map((day) => (
              <th key={day} className="border border-slate-300 px-2 py-1.5 text-left">
                {DAY_FULL[day]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {periods.map((period) => {
            const isBreak = period.kind === 'break' || period.isBreak;
            const timeStr = formatCompactPeriodTime(period);
            return (
              <tr key={period.id}>
                <td
                  className={`border border-slate-300 px-2 py-1 font-medium ${
                    isBreak ? 'bg-amber-50' : period.kind === 'club' ? 'bg-emerald-50' : ''
                  }`}
                >
                  <div>{period.label}</div>
                  {timeStr && <div className="text-[9px] text-slate-600">{timeStr}</div>}
                </td>
                {DAYS.map((day) => {
                  if (isBreak) {
                    return (
                      <td
                        key={`${period.id}-${day}`}
                        className="border border-slate-300 px-2 py-1 text-center bg-amber-50 text-amber-900 font-medium"
                      >
                        {period.label}
                      </td>
                    );
                  }
                  if (isClubCell(period, day, clubConfig)) {
                    return (
                      <td
                        key={`${period.id}-${day}`}
                        className="border border-slate-300 px-2 py-1 text-center bg-emerald-50 text-emerald-900 font-medium"
                      >
                        {clubConfig.label}
                      </td>
                    );
                  }
                  const hits = findTeacherHitsInSlot(slotsMap, day, period.id, teacher, level);
                  return (
                    <td key={`${period.id}-${day}`} className="border border-slate-300 px-2 py-1">
                      {hits.length > 0 ? (
                        hits.map((h) => (
                          <div key={h.grade} className="font-medium">
                            {formatGradeLabel(h.grade)} · {h.slot.subj}
                          </div>
                        ))
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  const levelDisplayLabel =
    level === 'upper' ? 'Upper primary (Grades 4–6)' : 'JSS (Grades 7–9)';

  const currentPrintTitle =
    activeTab === 'master'
      ? `Master Timetable — ${levelDisplayLabel}`
      : activeTab === 'by_class'
      ? `${formatGradeLabel(selectedGrade)} Timetable`
      : activeTab === 'by_teacher'
      ? `Teacher Timetable — ${selectedTeacher?.name || selectedTeacher?.username || ''}`
      : `My Timetable — ${profile?.name || profile?.username || ''}`;

  const viewTabs: Array<{ id: TimetableTab; label: string }> =
    profile?.role === 'teacher'
      ? [
          { id: 'mine', label: 'My timetable' },
          { id: 'by_class', label: 'My class' },
          { id: 'master', label: 'Master' },
          { id: 'by_teacher', label: 'By teacher' },
        ]
      : [
          { id: 'by_class', label: 'My class' },
          { id: 'mine', label: 'My timetable' },
          { id: 'master', label: 'Master' },
          { id: 'by_teacher', label: 'By teacher' },
        ];

  return (
    <>
      <M3PullToRefresh
        onRefresh={async () => {
          await refetch();
        }}
      >
        <div className="space-y-4 no-print min-w-0">
          {/* 1. One row of filter chips */}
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

          {/* Contextual Selector + Actions Row */}
          <div className="flex flex-wrap items-center gap-2.5">
            {activeTab !== 'mine' && (
              <div className="flex items-center gap-1.5 shrink-0">
                <Chip selected={level === 'upper'} onClick={() => setLevel('upper')}>
                  Grades 4–6
                </Chip>
                <Chip selected={level === 'jss'} onClick={() => setLevel('jss')}>
                  Grades 7–9
                </Chip>
              </div>
            )}

            {activeTab === 'by_class' && (
              <select
                aria-label="Select class"
                value={selectedGrade}
                onChange={(e) => setSelectedGrade(e.target.value)}
                className="!min-h-[48px] min-w-0 max-w-full !text-xs sm:!text-sm"
              >
                {levelGrades.map((g) => (
                  <option key={g} value={g}>
                    {formatGradeLabel(g)}
                  </option>
                ))}
              </select>
            )}

            {activeTab === 'by_teacher' && (
              <select
                aria-label="Select teacher"
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="!min-h-[48px] flex-1 min-w-0 max-w-full sm:flex-none sm:max-w-xs !text-xs sm:!text-sm"
              >
                {teachers.length === 0 ? (
                  <option value="">No teachers found</option>
                ) : (
                  teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name || t.username}
                      {t.trole === 'class' && t.cgrade
                        ? ` (${formatGradeLabel(t.cgrade)})`
                        : ''}
                    </option>
                  ))
                )}
              </select>
            )}

            <button
              type="button"
              onClick={() => triggerPrint('current')}
              className="btn-tonal !min-h-[48px] !text-xs"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Download PDF</span>
            </button>

            {headTeacher && (
              <>
                <button
                  type="button"
                  onClick={() => setShowTimesModal(true)}
                  className="btn-tonal !min-h-[48px] !text-xs"
                >
                  <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Edit times</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAutofillModal(true)}
                  className="min-h-[48px] px-3.5 rounded-[14px] border border-[#d9a21b]/45 bg-[var(--mh-ae-bg)] text-xs font-extrabold text-[var(--mh-ae)] inline-flex items-center gap-1.5"
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Auto-fill</span>
                </button>
                <button
                  type="button"
                  onClick={() => triggerPrint('all_classes')}
                  className="btn-primary !min-h-[48px] !px-4 !text-xs"
                >
                  <FileStack className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>All classes PDF</span>
                </button>
              </>
            )}
          </div>

          {/* 2. Summary row */}
          <StatGrid>
            <StatTile
              icon={CalendarDays}
              label={summaryStats.firstLabel}
              value={summaryStats.firstValue}
            />
            <StatTile
              icon={Clock}
              label={summaryStats.secondLabel}
              value={summaryStats.secondValue}
              gradientClass="bg-gradient-to-b from-[#0d1b5e] to-[#1e317a]"
            />
            <StatTile
              icon={AlertTriangle}
              label="Clashes"
              value={clashIndex.totalClashes}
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
                  : 'Not yet saved'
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

          {/* 3. Main Schedule Content */}
          {loadingTt ? (
            <Skeleton variant="listRow" count={5} />
          ) : !hasAnySlots && !headTeacher ? (
            <EmptyState
              icon={Clock}
              title="No timetable published yet"
              description="The weekly timetable will appear here once set up by the head teacher."
            />
          ) : (
            <>
              {activeTab === 'by_class' && renderByClassVerticalList()}
              {activeTab === 'mine' && renderMyTimetableVerticalList()}
              {activeTab === 'master' && renderMasterTable()}
              {activeTab === 'by_teacher' &&
                renderTeacherTable(
                  selectedTeacher,
                  'Add teachers on the Teachers screen to view their weekly schedule.'
                )}
            </>
          )}
        </div>
      </M3PullToRefresh>

      {/* Modals (Head Teacher only) */}
      {headTeacher && editingSlot && (
        <TimetableSlotModal
          grade={editingSlot.grade}
          day={editingSlot.day}
          period={editingSlot.period}
          initialSlot={editingSlot.current}
          slotsMap={slotsMap}
          markDocs={markDocs}
          teachers={teachers}
          saving={saving}
          onSave={(slot) => void handleSaveSlot(slot)}
          onClose={() => {
            if (!saving) setEditingSlot(null);
          }}
        />
      )}

      {headTeacher && showTimesModal && (
        <TimetableTimesModal
          initialPeriods={periods}
          initialClub={clubConfig}
          saving={saving}
          onSave={(nextPeriods, nextClub) => void handleSaveTimes(nextPeriods, nextClub)}
          onClose={() => {
            if (!saving) setShowTimesModal(false);
          }}
        />
      )}

      {headTeacher && showAutofillModal && (
        <TimetableAutofillModal
          activeLevel={level}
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

      {/* Printable PDF Layout */}
      <div className="hidden print-only">
        <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />
        <div className="print-page-body">
          <SchoolPrintLetterhead
            brand={brand}
            reportTitle={
              printMode === 'all_classes'
                ? 'All Classes Timetable (Grades 4–9)'
                : currentPrintTitle
            }
            subtitle={
              printMode === 'all_classes'
                ? 'Upper Primary & Junior Secondary School'
                : levelDisplayLabel
            }
          />

          {printMode === 'all_classes' ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 border-b border-slate-300 pb-1 mb-3">
                  Upper Primary (Grades 4–6)
                </h2>
                {sortTimetableGrades(UPPER_PRIMARY_GRADES).map((g) =>
                  renderPrintableClassTable(g)
                )}
              </div>
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 border-b border-slate-300 pb-1 mb-3">
                  Junior Secondary School (Grades 7–9)
                </h2>
                {sortTimetableGrades(JSS_GRADES).map((g) => renderPrintableClassTable(g))}
              </div>
            </div>
          ) : activeTab === 'master' ? (
            renderPrintableMasterTable()
          ) : activeTab === 'by_class' ? (
            renderPrintableClassTable(selectedGrade)
          ) : activeTab === 'by_teacher' ? (
            renderPrintableTeacherTable(selectedTeacher)
          ) : (
            renderPrintableTeacherTable(profile)
          )}
        </div>
        <SchoolPrintFooter
          brand={brand}
          note={
            printMode === 'all_classes'
              ? 'All Classes Timetable'
              : currentPrintTitle
          }
        />
      </div>
    </>
  );
}
