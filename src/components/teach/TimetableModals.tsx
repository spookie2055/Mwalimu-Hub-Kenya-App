import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Hash,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { MarksRowLike } from '../../lib/cbc';
import { getSubjectDisplayName } from '../../lib/schemes';
import { formatGradeLabel } from '../../lib/teachHelpers';
import {
  DAYS,
  DAY_FULL,
  DEFAULT_JSS_PERIODS,
  DEFAULT_UPPER_PERIODS,
  JSS_GRADES,
  UPPER_PRIMARY_GRADES,
  findCrossLevelTeacherClashes,
  formatTimeRange12h,
  getEligibleTeachersForGradeSubject,
  getLevelForGrade,
  getSubjectsForTimetableGrade,
  getWholeColumnRoutineLabel,
  isNonTeachingPeriod,
  sortPeriodsByStartTime,
  type ClubConfig,
  type CrossLevelClashPair,
  type CrossLevelClashSlot,
  type DayKey,
  type PeriodKind,
  type PeriodsByLevel,
  type SlotsMap,
  type TeacherCodeEntry,
  type TimetableLevel,
  type TimetablePeriod,
  type TimetableSlotData,
} from '../../lib/timetableHelpers';
import type { UserProfile } from '../../types/app';
import { M3FullScreenPage } from '../m3/M3FullScreenPage';
import { Chip, GlassCard, Pill, SaveButton, Sheet } from '../ui';

/* -------------------------------------------------------------------------- */
/*  1. Add / Edit Lesson Cell Bottom Sheet (with Cross-Level Clash Guard)     */
/* -------------------------------------------------------------------------- */

interface TimetableSlotModalProps {
  grade: string;
  day: DayKey;
  period: TimetablePeriod;
  initialSlot: TimetableSlotData | null;
  allowTargetPick?: boolean;
  slotsMap: SlotsMap;
  periodsByLevel: PeriodsByLevel;
  markDocs: ReadonlyArray<MarksRowLike>;
  teachers: ReadonlyArray<UserProfile>;
  saving: boolean;
  onSave: (
    slot: TimetableSlotData | null,
    target?: { grade: string; day: DayKey; period: TimetablePeriod }
  ) => void;
  onClose: () => void;
}

export function TimetableSlotModal({
  grade: initialGrade,
  day: initialDay,
  period: initialPeriod,
  initialSlot,
  allowTargetPick = false,
  slotsMap,
  periodsByLevel,
  markDocs,
  teachers,
  saving,
  onSave,
  onClose,
}: TimetableSlotModalProps) {
  const [grade, setGrade] = useState(initialGrade);
  const [day, setDay] = useState<DayKey>(initialDay);
  const [periodId, setPeriodId] = useState(initialPeriod.id);

  const activeLevel = getLevelForGrade(grade);
  const lessonPeriods = useMemo(
    () => periodsByLevel[activeLevel].filter((p) => !isNonTeachingPeriod(p)),
    [periodsByLevel, activeLevel]
  );

  const period = useMemo(
    () =>
      lessonPeriods.find((p) => p.id === periodId) ??
      lessonPeriods[0] ??
      initialPeriod,
    [lessonPeriods, periodId, initialPeriod]
  );

  const resolvedInitialSlot = useMemo(() => {
    if (!allowTargetPick) return initialSlot;
    return slotsMap[grade]?.[day]?.[period.id] ?? null;
  }, [allowTargetPick, initialSlot, slotsMap, grade, day, period.id]);

  const [subj, setSubj] = useState(resolvedInitialSlot?.subj ?? '');
  const [teacherId, setTeacherId] = useState(() => {
    if (resolvedInitialSlot?.teacherId) return resolvedInitialSlot.teacherId;
    if (resolvedInitialSlot?.teacher) {
      const match = teachers.find(
        (t) =>
          (t.name || t.username).trim().toLowerCase() ===
          resolvedInitialSlot.teacher!.trim().toLowerCase()
      );
      if (match) return match.id;
    }
    return '';
  });
  const [room, setRoom] = useState(resolvedInitialSlot?.room ?? '');

  useEffect(() => {
    if (!allowTargetPick) return;
    setSubj(resolvedInitialSlot?.subj ?? '');
    setRoom(resolvedInitialSlot?.room ?? '');
    if (resolvedInitialSlot?.teacherId) {
      setTeacherId(resolvedInitialSlot.teacherId);
    } else if (resolvedInitialSlot?.teacher) {
      const match = teachers.find(
        (t) =>
          (t.name || t.username).trim().toLowerCase() ===
          resolvedInitialSlot.teacher!.trim().toLowerCase()
      );
      setTeacherId(match?.id ?? '');
    } else {
      setTeacherId('');
    }
  }, [allowTargetPick, grade, day, period.id, resolvedInitialSlot, teachers]);

  const subjectOptions = useMemo(() => {
    const base = getSubjectsForTimetableGrade(grade, markDocs, teachers);
    if (
      resolvedInitialSlot?.subj &&
      !base.some((s) => s.toUpperCase() === resolvedInitialSlot.subj.trim().toUpperCase())
    ) {
      return [resolvedInitialSlot.subj.trim().toUpperCase(), ...base];
    }
    return base;
  }, [grade, markDocs, teachers, resolvedInitialSlot]);

  const eligibleTeachers = useMemo(
    () => getEligibleTeachersForGradeSubject(teachers, grade, subj),
    [teachers, grade, subj]
  );

  const otherTeachers = useMemo(() => {
    const eligSet = new Set(eligibleTeachers.map((t) => t.id));
    return teachers
      .filter((t) => !eligSet.has(t.id))
      .sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username));
  }, [teachers, eligibleTeachers]);

  const validTeacher = useMemo(
    () => teachers.find((t) => t.id === teacherId) ?? null,
    [teachers, teacherId]
  );

  const selectedTeacherName = validTeacher
    ? validTeacher.name || validTeacher.username
    : '';

  const clashes = useMemo(() => {
    if (!subj.trim() || !validTeacher) return [];
    return findCrossLevelTeacherClashes(
      slotsMap,
      periodsByLevel,
      day,
      grade,
      period,
      validTeacher.id,
      selectedTeacherName
    );
  }, [slotsMap, periodsByLevel, day, grade, period, validTeacher, selectedTeacherName, subj]);

  const hasCrossLevelClash = clashes.some((c) => c.crossLevel);

  const handleSubjectChange = (nextSubj: string) => {
    setSubj(nextSubj);
    if (!nextSubj.trim()) {
      setTeacherId('');
      return;
    }
    const nextEligible = getEligibleTeachersForGradeSubject(teachers, grade, nextSubj);
    if (!nextEligible.some((t) => t.id === teacherId)) {
      setTeacherId(nextEligible.length === 1 ? nextEligible[0].id : '');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const target = { grade, day, period };
    const cleanSubj = subj.trim();
    if (!cleanSubj) {
      onSave(null, target);
      return;
    }
    if (clashes.length > 0) {
      return;
    }
    onSave(
      {
        subj: cleanSubj,
        teacherId: validTeacher ? validTeacher.id : undefined,
        teacher: validTeacher ? validTeacher.name || validTeacher.username : undefined,
        room: room.trim() || undefined,
      },
      target
    );
  };

  const timeRange = formatTimeRange12h(period.start, period.end) || period.label;

  return (
    <Sheet
      open
      onClose={onClose}
      title={allowTargetPick ? 'Add or edit lesson' : `${formatGradeLabel(grade)} · ${DAY_FULL[day]}`}
      subtitle={allowTargetPick ? `${formatGradeLabel(grade)} · ${DAY_FULL[day]} · ${timeRange}` : timeRange}
      maxWidthClass="min-[600px]:max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {allowTargetPick && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-[16px] bg-[var(--mh-bg)] border border-[var(--mh-line)]">
            <div className="space-y-1">
              <label htmlFor="slot-pick-grade" className="mh-label block text-[10px]">
                Class
              </label>
              <select
                id="slot-pick-grade"
                value={grade}
                onChange={(e) => {
                  const nextGrade = e.target.value;
                  setGrade(nextGrade);
                  const nextLevel = getLevelForGrade(nextGrade);
                  const firstLesson = periodsByLevel[nextLevel].find((p) => !isNonTeachingPeriod(p));
                  if (firstLesson) setPeriodId(firstLesson.id);
                }}
                className="w-full !min-h-[42px] !text-xs"
              >
                <optgroup label="Upper Primary">
                  {UPPER_PRIMARY_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {formatGradeLabel(g)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="JSS">
                  {JSS_GRADES.map((g) => (
                    <option key={g} value={g}>
                      {formatGradeLabel(g)}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="slot-pick-day" className="mh-label block text-[10px]">
                Day
              </label>
              <select
                id="slot-pick-day"
                value={day}
                onChange={(e) => setDay(e.target.value as DayKey)}
                className="w-full !min-h-[42px] !text-xs"
              >
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {DAY_FULL[d]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="slot-pick-time" className="mh-label block text-[10px]">
                Time
              </label>
              <select
                id="slot-pick-time"
                value={period.id}
                onChange={(e) => setPeriodId(e.target.value)}
                className="w-full !min-h-[42px] !text-xs"
              >
                {lessonPeriods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatTimeRange12h(p.start, p.end) || p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        <div className="space-y-1.5">
          <label htmlFor="slot-subject" className="mh-label block">
            Subject
          </label>
          <select
            id="slot-subject"
            value={subj}
            onChange={(e) => handleSubjectChange(e.target.value)}
            className="w-full !text-sm"
          >
            <option value="">— Free / Clear lesson —</option>
            {subjectOptions.map((code) => (
              <option key={code} value={code}>
                {code} — {getSubjectDisplayName(code)}
              </option>
            ))}
          </select>
        </div>

        {subj.trim() !== '' && (
          <>
            <div className="space-y-1.5">
              <label htmlFor="slot-teacher" className="mh-label block">
                Teacher ({formatGradeLabel(grade)} · {subj})
              </label>
              <select
                id="slot-teacher"
                value={validTeacher ? validTeacher.id : ''}
                onChange={(e) => setTeacherId(e.target.value)}
                className="w-full !text-sm"
              >
                <option value="">Unassigned</option>
                {eligibleTeachers.length > 0 && (
                  <optgroup label={`Allocated to ${formatGradeLabel(grade)} ${subj}`}>
                    {eligibleTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name || t.username}
                        {t.trole === 'class' ? ' (Class teacher)' : ''}
                      </option>
                    ))}
                  </optgroup>
                )}
                {otherTeachers.length > 0 && (
                  <optgroup label="Other school teachers">
                    {otherTeachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name || t.username}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              {eligibleTeachers.length === 0 && (
                <p className="text-xs text-[var(--mh-ae)] bg-[var(--mh-ae-bg)] border border-[var(--mh-ae)]/25 rounded-[14px] px-3.5 py-2.5">
                  No teacher is allocated to {subj} in {formatGradeLabel(grade)} yet. You can pick any teacher above or allocate them on the Teachers screen.
                </p>
              )}
            </div>

            {clashes.length > 0 && (
              <div
                role="alert"
                className="rounded-[16px] border border-[var(--mh-be)]/45 bg-[var(--mh-be-bg)] px-3.5 py-3 flex items-start gap-2.5 text-xs text-[var(--mh-be)]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="font-bold">
                    {hasCrossLevelClash
                      ? `Cross-level clash blocked: ${selectedTeacherName}`
                      : `Clash blocked: ${selectedTeacherName} is busy`}
                  </p>
                  <p>
                    Already scheduled on {DAY_FULL[day]} in{' '}
                    {clashes
                      .map(
                        (c) =>
                          `${formatGradeLabel(c.grade)} (${c.slot.subj}${
                            c.start && c.end ? `, ${formatTimeRange12h(c.start, c.end)}` : ''
                          })`
                      )
                      .join(', ')}
                    . Choose another teacher or free slot to avoid colliding across Upper Primary and JSS.
                  </p>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="slot-room" className="mh-label block">
                Room / Venue (optional)
              </label>
              <input
                id="slot-room"
                type="text"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="e.g. Science Lab, Room 4B"
                className="w-full !text-sm"
              />
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--mh-line)]">
          {resolvedInitialSlot ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => onSave(null, { grade, day, period })}
              className="min-h-[48px] px-4 rounded-[14px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Clear lesson</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="btn-tonal !min-h-[48px] !text-xs"
            >
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={saving}
              disabled={clashes.length > 0}
              idleLabel={subj.trim() ? 'Save lesson' : 'Clear slot'}
              savingLabel="Saving..."
              className="!min-h-[48px] !px-5 !text-xs"
            />
          </div>
        </div>
      </form>
    </Sheet>
  );
}

/* -------------------------------------------------------------------------- */
/*  2. Edit Times & Clubs Full-Screen Page (Independent JSS & Upper Primary)  */
/* -------------------------------------------------------------------------- */

interface TimetableTimesModalProps {
  initialPeriodsByLevel: PeriodsByLevel;
  initialClub: ClubConfig;
  initialLevel?: TimetableLevel;
  focusPeriodId?: string;
  initialAddKind?: PeriodKind;
  saving: boolean;
  onSave: (periodsByLevel: PeriodsByLevel, club: ClubConfig) => void;
  onClose: () => void;
}

export function TimetableTimesModal({
  initialPeriodsByLevel,
  initialClub,
  initialLevel = 'jss',
  focusPeriodId,
  initialAddKind,
  saving,
  onSave,
  onClose,
}: TimetableTimesModalProps) {
  const [editingLevel, setEditingLevel] = useState<TimetableLevel>(initialLevel);
  const [highlightedId, setHighlightedId] = useState<string | null>(focusPeriodId ?? null);
  const [byLevel, setByLevel] = useState<PeriodsByLevel>(() => {
    const base: PeriodsByLevel = {
      jss: initialPeriodsByLevel.jss.map((p) => ({
        ...p,
        days: p.days ? [...p.days] : undefined,
      })),
      upper: initialPeriodsByLevel.upper.map((p) => ({
        ...p,
        days: p.days ? [...p.days] : undefined,
      })),
    };
    if (initialAddKind) {
      const prefix = initialLevel === 'jss' ? 'j' : 'u';
      const newId = `${prefix}_${initialAddKind[0]}_${Date.now().toString(36)}`;
      const lastEnd = base[initialLevel][base[initialLevel].length - 1]?.end || '13:00';
      const defaultLabel =
        initialAddKind === 'assembly'
          ? 'Assembly'
          : initialAddKind === 'lunch'
          ? 'Lunch Break'
          : initialAddKind === 'games'
          ? 'Games'
          : initialAddKind === 'break'
          ? 'Morning Break'
          : formatTimeRange12h(lastEnd, '');
      const nonTeaching =
        initialAddKind === 'break' ||
        initialAddKind === 'assembly' ||
        initialAddKind === 'lunch' ||
        initialAddKind === 'games';
      base[initialLevel] = [
        ...base[initialLevel],
        {
          id: newId,
          label: defaultLabel || 'New Break',
          start: lastEnd,
          end: '',
          kind: initialAddKind,
          isBreak: nonTeaching,
          isClub: initialAddKind === 'club',
        },
      ];
    }
    return base;
  });
  const [clubLabel, setClubLabel] = useState(initialClub.label || 'CLUBS');
  const [clubDays, setClubDays] = useState<DayKey[]>(
    initialClub.days.length > 0 ? [...initialClub.days] : ['Tue']
  );
  const [jssClubIds, setJssClubIds] = useState<string[]>(
    initialClub.jssPeriodIds ?? ['j_p6', 'j_p7', 'j_b3', 'j_p8', 'j_p9']
  );
  const [upperClubIds, setUpperClubIds] = useState<string[]>(
    initialClub.upperPeriodIds ?? []
  );
  const [clubNotes, setClubNotes] = useState(initialClub.notes ?? '');

  const periods = byLevel[editingLevel];

  const updateCurrentPeriods = (
    updater: (prev: TimetablePeriod[]) => TimetablePeriod[]
  ) => {
    setByLevel((prev) => ({
      ...prev,
      [editingLevel]: updater(prev[editingLevel]),
    }));
  };

  const updatePeriod = (idx: number, patch: Partial<TimetablePeriod>) => {
    updateCurrentPeriods((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const nextKind: PeriodKind = patch.kind ?? item.kind;
        const nonTeaching =
          nextKind === 'break' ||
          nextKind === 'assembly' ||
          nextKind === 'lunch' ||
          nextKind === 'games';
        return {
          ...item,
          ...patch,
          kind: nextKind,
          isBreak: nonTeaching,
          isClub: nextKind === 'club',
        };
      })
    );
  };

  const movePeriod = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= periods.length) return;
    updateCurrentPeriods((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const removePeriod = (idx: number) => {
    if (periods.length <= 1) return;
    updateCurrentPeriods((prev) => prev.filter((_, i) => i !== idx));
  };

  const addPeriod = (kind: PeriodKind) => {
    const prefix = editingLevel === 'jss' ? 'j' : 'u';
    const uniqueId = `${prefix}_${kind[0]}_${Date.now().toString(36)}`;
    const lastEnd = periods[periods.length - 1]?.end || '15:20';
    const defaultLabel =
      kind === 'assembly'
        ? 'Assembly'
        : kind === 'break'
        ? 'Break'
        : kind === 'lunch'
        ? 'Lunch Break'
        : kind === 'games'
        ? 'Games'
        : kind === 'club'
        ? clubLabel.trim() || 'CLUBS'
        : formatTimeRange12h(lastEnd, '') || 'Lesson';
    const nonTeaching =
      kind === 'break' || kind === 'assembly' || kind === 'lunch' || kind === 'games';
    setHighlightedId(uniqueId);
    updateCurrentPeriods((prev) => [
      ...prev,
      {
        id: uniqueId,
        label: defaultLabel,
        start: lastEnd,
        end: '',
        kind,
        isBreak: nonTeaching,
        isClub: kind === 'club',
      },
    ]);
  };

  const resetToTemplate = () => {
    setByLevel({
      jss: DEFAULT_JSS_PERIODS.map((p) => ({ ...p })),
      upper: DEFAULT_UPPER_PERIODS.map((p) => ({ ...p })),
    });
    setClubLabel('CLUBS');
    setClubDays(['Tue']);
    setJssClubIds(['j_p6', 'j_p7', 'j_b3', 'j_p8', 'j_p9']);
    setUpperClubIds([]);
  };

  const toggleClubDay = (day: DayKey) => {
    setClubDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const toggleClubPeriodForLevel = (levelKey: TimetableLevel, pid: string) => {
    if (levelKey === 'jss') {
      setJssClubIds((prev) =>
        prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]
      );
    } else {
      setUpperClubIds((prev) =>
        prev.includes(pid) ? prev.filter((x) => x !== pid) : [...prev, pid]
      );
    }
  };

  const submitTimes = () => {
    const clean = (list: TimetablePeriod[]) =>
      sortPeriodsByStartTime(
        list.map((p, idx) => {
          const nonTeaching =
            p.kind === 'break' ||
            p.kind === 'assembly' ||
            p.kind === 'lunch' ||
            p.kind === 'games';
          const timeRange = formatTimeRange12h(p.start, p.end);
          const rawLabel = p.label.trim();
          const finalLabel = nonTeaching
            ? rawLabel || getWholeColumnRoutineLabel(p)
            : !rawLabel || /^(?:period|lesson)\s+\d+$/i.test(rawLabel)
            ? timeRange || 'Lesson'
            : rawLabel;
          return {
            id: p.id || `p${idx + 1}`,
            label: finalLabel,
            start: p.start.trim(),
            end: p.end.trim(),
            kind: p.kind,
            isBreak: nonTeaching,
            isClub: p.kind === 'club',
          };
        })
      );

    const nextByLevel: PeriodsByLevel = {
      jss: clean(byLevel.jss),
      upper: clean(byLevel.upper),
    };

    const cleanClub: ClubConfig = {
      label: clubLabel.trim() || 'CLUBS',
      days: clubDays.length > 0 ? clubDays : ['Tue'],
      periodId: jssClubIds[0] ?? upperClubIds[0] ?? 'j_p6',
      jssPeriodIds: jssClubIds,
      upperPeriodIds: upperClubIds,
      notes: clubNotes.trim() || undefined,
    };

    onSave(nextByLevel, cleanClub);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitTimes();
  };

  const activeClubIds = editingLevel === 'jss' ? jssClubIds : upperClubIds;

  return (
    <M3FullScreenPage
      open
      onClose={onClose}
      title="Edit school bell times"
      subtitle="Separate bell schedules for JSS (40-min) and Upper Primary (35-min) with automatic cross-level clash checks"
      onSave={submitTimes}
      saveLabel="Save times"
      saving={saving}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Chip selected={editingLevel === 'jss'} onClick={() => setEditingLevel('jss')}>
              JSS (Grades 7–9)
            </Chip>
            <Chip selected={editingLevel === 'upper'} onClick={() => setEditingLevel('upper')}>
              Upper Primary (Grades 4–6)
            </Chip>
          </div>
          <button
            type="button"
            onClick={resetToTemplate}
            className="btn-tonal !min-h-[40px] !px-3 !text-xs inline-flex items-center gap-1.5"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Apply template times</span>
          </button>
        </div>

        {/* Periods list */}
        <GlassCard as="section" padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="mh-label">
              {editingLevel === 'jss' ? 'JSS periods' : 'Upper Primary periods'}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => addPeriod('lesson')}
                className="btn-tonal !min-h-[40px] !px-3 !text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Lesson
              </button>
              <button
                type="button"
                onClick={() => addPeriod('assembly')}
                className="min-h-[40px] px-3 rounded-[12px] bg-[var(--mh-me-bg)] text-xs font-extrabold text-[var(--mh-me)] inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Assembly
              </button>
              <button
                type="button"
                onClick={() => addPeriod('break')}
                className="min-h-[40px] px-3 rounded-[12px] bg-[var(--mh-ae-bg)] text-xs font-extrabold text-[var(--mh-ae)] inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Break
              </button>
              <button
                type="button"
                onClick={() => addPeriod('lunch')}
                className="min-h-[40px] px-3 rounded-[12px] bg-[var(--mh-ae-bg)] text-xs font-extrabold text-[var(--mh-ae)] inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Lunch
              </button>
              <button
                type="button"
                onClick={() => addPeriod('games')}
                className="min-h-[40px] px-3 rounded-[12px] bg-[var(--mh-ee-bg)] text-xs font-extrabold text-[var(--mh-ee)] inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Games
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {periods.map((p, idx) => {
              const isHighlighted = highlightedId === p.id;
              const liveTime = formatTimeRange12h(p.start, p.end);
              return (
              <div
                key={p.id}
                className={`grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-3 rounded-[16px] border ${
                  isHighlighted
                    ? 'ring-2 ring-[var(--mh-primary)] border-[var(--mh-primary)] bg-blue-50/60 dark:bg-blue-950/30'
                    : p.kind === 'break' || p.kind === 'lunch'
                    ? 'bg-[var(--mh-ae-bg)] border-[var(--mh-ae)]/25'
                    : p.kind === 'games' || p.kind === 'club'
                    ? 'bg-[var(--mh-ee-bg)] border-[var(--mh-ee)]/25'
                    : p.kind === 'assembly'
                    ? 'bg-[var(--mh-me-bg)] border-[var(--mh-me)]/25'
                    : 'bg-[var(--mh-bg)] dark:bg-[#10182e]/80 border-[var(--mh-line)]'
                }`}
              >
                <div className="sm:col-span-3 space-y-0.5">
                  <input
                    type="text"
                    aria-label={`Slot ${idx + 1} label`}
                    value={isNonTeachingPeriod(p) ? p.label : p.label}
                    onChange={(e) => updatePeriod(idx, { label: e.target.value })}
                    placeholder={isNonTeachingPeriod(p) ? 'e.g. Lunch Break' : 'e.g. 8:00 am – 8:40 am'}
                    className="w-full !min-h-[42px] !text-xs font-semibold"
                  />
                  {liveTime && (
                    <p className="text-[10px] font-bold text-[var(--mh-muted)] px-1">
                      {liveTime}
                    </p>
                  )}
                </div>
                <input
                  type="time"
                  aria-label={`Slot ${idx + 1} start`}
                  value={p.start}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    const patch: Partial<TimetablePeriod> = { start: nextStart };
                    if (!isNonTeachingPeriod(p) && /^(?:|(?:\d{1,2}:\d{2}\s*[ap]m.*)|(?:period|lesson)\s+\d+)$/i.test(p.label.trim())) {
                      patch.label = formatTimeRange12h(nextStart, p.end);
                    }
                    updatePeriod(idx, patch);
                  }}
                  className="sm:col-span-2 !min-h-[44px] !px-2.5 !text-xs font-mono"
                />
                <input
                  type="time"
                  aria-label={`Slot ${idx + 1} end`}
                  value={p.end}
                  onChange={(e) => {
                    const nextEnd = e.target.value;
                    const patch: Partial<TimetablePeriod> = { end: nextEnd };
                    if (!isNonTeachingPeriod(p) && /^(?:|(?:\d{1,2}:\d{2}\s*[ap]m.*)|(?:period|lesson)\s+\d+)$/i.test(p.label.trim())) {
                      patch.label = formatTimeRange12h(p.start, nextEnd);
                    }
                    updatePeriod(idx, patch);
                  }}
                  className="sm:col-span-2 !min-h-[44px] !px-2.5 !text-xs font-mono"
                />
                <select
                  aria-label={`Period ${idx + 1} type`}
                  value={p.kind}
                  onChange={(e) =>
                    updatePeriod(idx, { kind: e.target.value as PeriodKind })
                  }
                  className="sm:col-span-3 !min-h-[44px] !px-2.5 !text-xs"
                >
                  <option value="lesson">Lesson</option>
                  <option value="assembly">Assembly band</option>
                  <option value="break">Break band</option>
                  <option value="lunch">Lunch band</option>
                  <option value="games">Games band</option>
                  <option value="club">Clubs</option>
                </select>
                <div className="sm:col-span-2 flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => movePeriod(idx, -1)}
                    disabled={idx === 0}
                    aria-label={`Move ${p.label} up`}
                    className="min-h-[40px] min-w-[36px] inline-flex items-center justify-center rounded-[12px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] text-[var(--mh-muted)] disabled:opacity-35"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => movePeriod(idx, 1)}
                    disabled={idx === periods.length - 1}
                    aria-label={`Move ${p.label} down`}
                    className="min-h-[40px] min-w-[36px] inline-flex items-center justify-center rounded-[12px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] text-[var(--mh-muted)] disabled:opacity-35"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removePeriod(idx)}
                    disabled={periods.length <= 1}
                    aria-label={`Remove ${p.label}`}
                    className="min-h-[40px] min-w-[36px] inline-flex items-center justify-center rounded-[12px] border border-[var(--mh-be)]/30 bg-[var(--mh-be-bg)] text-[var(--mh-be)] disabled:opacity-35"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </GlassCard>

        {/* Clubs merged span settings */}
        <GlassCard as="section" padding="md" className="!border-[var(--mh-ee)]/25 space-y-3">
          <p className="text-xs font-extrabold text-[var(--mh-ee)]">
            Merged CLUBS block schedule
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="club-label" className="mh-label block">
                Label
              </label>
              <input
                id="club-label"
                type="text"
                value={clubLabel}
                onChange={(e) => setClubLabel(e.target.value)}
                className="w-full !text-sm"
              />
            </div>
            <div className="space-y-1.5 min-w-0">
              <span className="mh-label block">Club days</span>
              <div className="grid grid-cols-5 gap-1.5">
                {DAYS.map((d) => {
                  const active = clubDays.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => toggleClubDay(d)}
                      className={`min-h-[44px] min-w-0 px-1 rounded-[12px] text-xs font-extrabold truncate transition-colors ${
                        active
                          ? 'bg-[var(--mh-ee)] text-white shadow-[var(--mh-shadow-sm)]'
                          : 'border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] text-[var(--mh-muted)]'
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="mh-label block">
              Periods merged into CLUBS ({editingLevel === 'jss' ? 'JSS' : 'Upper Primary'})
            </span>
            <div className="flex flex-wrap gap-1.5">
              {periods.map((p) => {
                const selected = activeClubIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleClubPeriodForLevel(editingLevel, p.id)}
                    className={`min-h-[34px] px-2.5 rounded-[10px] text-[11px] font-bold border ${
                      selected
                        ? 'border-[var(--mh-ee)] bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
                        : 'border-[var(--mh-line)] text-[var(--mh-muted)]'
                    }`}
                  >
                    {formatTimeRange12h(p.start, p.end) || p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="club-notes" className="mh-label block">
              Notes (optional)
            </label>
            <input
              id="club-notes"
              type="text"
              value={clubNotes}
              onChange={(e) => setClubNotes(e.target.value)}
              placeholder="e.g. Science Club, Scouting, Drama, Athletics"
              className="w-full !text-sm"
            />
          </div>
        </GlassCard>
      </form>
    </M3FullScreenPage>
  );
}

/* -------------------------------------------------------------------------- */
/*  3. Auto-fill Confirmation Bottom Sheet                                    */
/* -------------------------------------------------------------------------- */

interface TimetableAutofillModalProps {
  activeLevel: TimetableLevel;
  levelExistingCount: number;
  allExistingCount: number;
  saving: boolean;
  onConfirmAutofill: (scope: 'level' | 'all', overwriteExisting: boolean) => void;
  onClose: () => void;
}

export function TimetableAutofillModal({
  activeLevel,
  levelExistingCount,
  allExistingCount,
  saving,
  onConfirmAutofill,
  onClose,
}: TimetableAutofillModalProps) {
  const [scope, setScope] = useState<'level' | 'all'>('all');
  const [overwriteArmed, setOverwriteArmed] = useState(false);

  const selectedExistingCount = scope === 'level' ? levelExistingCount : allExistingCount;
  const levelLabel =
    activeLevel === 'upper' ? 'Upper primary (Grades 4–6)' : 'JSS (Grades 7–9)';

  return (
    <Sheet
      open
      onClose={onClose}
      title="Auto-fill timetable"
      subtitle="Schedules Upper Primary and JSS together using real clock times so shared teachers never collide."
      maxWidthClass="min-[600px]:max-w-lg"
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 mh-label">
            <Sparkles className="h-4 w-4 text-[#d9a21b]" aria-hidden="true" />
            <span>Which classes to auto-fill</span>
          </span>
          <div className="m3-tile-grid">
            <button
              type="button"
              onClick={() => {
                setScope('all');
                setOverwriteArmed(false);
              }}
              className={`min-h-[64px] text-left p-3.5 rounded-[16px] border text-xs transition-colors ${
                scope === 'all'
                  ? 'border-[#0029b7] bg-[#0029b7]/10 dark:bg-[#8da2ff]/15 text-[var(--mh-navy)] dark:text-[#8da2ff]'
                  : 'border-[var(--mh-line)] text-[var(--mh-muted)]'
              }`}
            >
              <p className="font-extrabold line-clamp-2">Both (Grades 4–9 unified)</p>
              <p className="text-[11px] text-[var(--mh-muted)] mt-0.5">
                {allExistingCount} lesson{allExistingCount === 1 ? '' : 's'} already set
              </p>
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('level');
                setOverwriteArmed(false);
              }}
              className={`min-h-[64px] text-left p-3.5 rounded-[16px] border text-xs transition-colors ${
                scope === 'level'
                  ? 'border-[#0029b7] bg-[#0029b7]/10 dark:bg-[#8da2ff]/15 text-[var(--mh-navy)] dark:text-[#8da2ff]'
                  : 'border-[var(--mh-line)] text-[var(--mh-muted)]'
              }`}
            >
              <p className="font-extrabold line-clamp-2">{levelLabel}</p>
              <p className="text-[11px] text-[var(--mh-muted)] mt-0.5">
                {levelExistingCount} lesson{levelExistingCount === 1 ? '' : 's'} already set
              </p>
            </button>
          </div>
        </div>

        <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#10182e] p-3.5 text-xs text-[var(--mh-muted)]">
          Shared teachers across Grade 4–6 and Grade 7–9 are checked by real clock overlap (for example, Grade 5 at 9:15 am – 9:50 am will never clash with Grade 7 at 8:50 am – 9:30 am).
        </div>

        {overwriteArmed && selectedExistingCount > 0 && (
          <div
            role="alert"
            className="rounded-[16px] border border-[var(--mh-be)]/35 bg-[var(--mh-be-bg)] p-4 space-y-3"
          >
            <p className="text-xs font-extrabold text-[var(--mh-be)] flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              Confirm overwrite of {selectedExistingCount} existing lesson
              {selectedExistingCount === 1 ? '' : 's'}?
            </p>
            <p className="text-xs text-[var(--mh-be)]/90">
              All currently saved lessons in{' '}
              {scope === 'level' ? levelLabel : 'Grades 4–9'} will be cleared and rebuilt.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setOverwriteArmed(false)}
                className="btn-tonal !min-h-[46px] !text-xs"
              >
                Keep existing
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => onConfirmAutofill(scope, true)}
                className="min-h-[46px] px-4 rounded-[14px] bg-[var(--mh-be)] text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <span>{saving ? 'Overwriting...' : 'Yes, overwrite and auto-fill'}</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--mh-line)]">
          {selectedExistingCount > 0 && !overwriteArmed ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => setOverwriteArmed(true)}
              className="min-h-[48px] px-4 rounded-[14px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] text-xs font-extrabold"
            >
              Overwrite existing...
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="btn-tonal !min-h-[48px] !text-xs"
            >
              Cancel
            </button>
            <SaveButton
              saving={saving}
              idleLabel={selectedExistingCount > 0 ? 'Fill empty slots only' : 'Auto-fill timetable'}
              savingLabel="Saving..."
              onClick={() => onConfirmAutofill(scope, false)}
              className="!min-h-[48px] !px-4 !text-xs"
            />
          </div>
        </div>
      </div>
    </Sheet>
  );
}

/* -------------------------------------------------------------------------- */
/*  4. Cross-Level Clash Resolver Sheet                                       */
/* -------------------------------------------------------------------------- */

interface TimetableClashesModalProps {
  clashes: ReadonlyArray<CrossLevelClashPair>;
  canEdit: boolean;
  saving: boolean;
  onAutoFixAll: () => void;
  onEditSlot: (slot: CrossLevelClashSlot, day: DayKey) => void;
  onClearSlot: (slot: CrossLevelClashSlot, day: DayKey) => void;
  onClose: () => void;
}

export function TimetableClashesModal({
  clashes,
  canEdit,
  saving,
  onAutoFixAll,
  onEditSlot,
  onClearSlot,
  onClose,
}: TimetableClashesModalProps) {
  const crossCount = clashes.filter((c) => c.crossLevel).length;

  const renderSlotCard = (slot: CrossLevelClashSlot, day: DayKey) => {
    const timeText = formatTimeRange12h(slot.start, slot.end) || slot.periodId;
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#11192e] px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-slate-100 truncate">
            {slot.grade} · {slot.slot.subj}
          </p>
          <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
            {timeText} · {slot.level === 'jss' ? 'JSS' : 'Upper Primary'}
            {slot.slot.room ? ` · ${slot.slot.room}` : ''}
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => onEditSlot(slot, day)}
              className="min-h-[34px] px-2.5 rounded-[10px] border border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#17213a] text-[11px] font-extrabold text-[var(--mh-navy)] dark:text-slate-100 inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => onClearSlot(slot, day)}
              className="min-h-[34px] px-2.5 rounded-[10px] border border-[var(--mh-be)]/30 bg-[var(--mh-be-bg)] text-[11px] font-extrabold text-[var(--mh-be)] inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={clashes.length > 0 ? `Fix timetable clashes (${clashes.length})` : 'Timetable clashes'}
      subtitle={
        clashes.length > 0
          ? `${crossCount} Primary↔JSS conflict${crossCount === 1 ? '' : 's'} checked against real clock times.`
          : 'All lessons across Upper Primary and JSS are clash-free.'
      }
      maxWidthClass="min-[600px]:max-w-xl"
    >
      <div className="space-y-4">
        {clashes.length === 0 ? (
          <div className="rounded-[18px] border border-[var(--mh-ee)]/35 bg-[var(--mh-ee-bg)] p-5 text-center space-y-2">
            <CheckCircle2 className="h-8 w-8 text-[var(--mh-ee)] mx-auto" aria-hidden="true" />
            <p className="text-sm font-extrabold text-[var(--mh-ee)]">
              All clear — zero clashes!
            </p>
            <p className="text-xs text-[var(--mh-muted)]">
              No teacher is double-booked across Upper Primary or JSS at the same clock time.
            </p>
          </div>
        ) : (
          <>
            {canEdit && (
              <div className="rounded-[16px] border border-[var(--mh-primary)]/25 bg-[rgba(var(--mh-primary-rgb),0.07)] p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-slate-100">
                    One-click automatic fix
                  </p>
                  <p className="text-[11px] text-[var(--mh-muted)]">
                    Moves colliding lessons to free, clash-free slots in the same class without touching breaks or CLUBS.
                  </p>
                </div>
                <SaveButton
                  saving={saving}
                  idleLabel="Auto-fix all clashes"
                  savingLabel="Fixing..."
                  onClick={onAutoFixAll}
                  className="!min-h-[44px] !px-4 !text-xs shrink-0"
                />
              </div>
            )}

            <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
              {clashes.map((clash) => (
                <div
                  key={clash.id}
                  className="rounded-[18px] border border-[var(--mh-be)]/35 bg-[var(--mh-be-bg)]/60 dark:bg-red-950/20 p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[var(--mh-be)] flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{clash.teacherName}</span>
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--mh-muted)]">
                        {DAY_FULL[clash.day]}
                      </p>
                    </div>
                    <Pill tone={clash.crossLevel ? 'be' : 'ae'}>
                      {clash.crossLevel ? 'Primary ↔ JSS' : 'Same level'}
                    </Pill>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    {renderSlotCard(clash.a, clash.day)}
                    {renderSlotCard(clash.b, clash.day)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="flex items-center justify-end pt-3 border-t border-[var(--mh-line)]">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="btn-tonal !min-h-[46px] !px-5 !text-xs"
          >
            Close
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/* -------------------------------------------------------------------------- */
/*  5. Edit Teacher Number Allocation Sheet                                   */
/* -------------------------------------------------------------------------- */

interface TimetableTeacherCodesModalProps {
  entries: ReadonlyArray<TeacherCodeEntry>;
  saving: boolean;
  onSave: (codes: Record<string, number>) => void;
  onClose: () => void;
}

export function TimetableTeacherCodesModal({
  entries,
  saving,
  onSave,
  onClose,
}: TimetableTeacherCodesModalProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const entry of entries) {
      init[entry.teacher.id] = String(entry.code);
    }
    return init;
  });

  const validation = useMemo(() => {
    const seen = new Map<number, string[]>();
    const invalidIds = new Set<string>();
    const parsed: Record<string, number> = {};

    for (const entry of entries) {
      const id = entry.teacher.id;
      const raw = (drafts[id] ?? '').trim();
      const num = Number(raw);
      if (!raw || !Number.isInteger(num) || num < 1 || num > 999) {
        invalidIds.add(id);
        continue;
      }
      parsed[id] = num;
      const list = seen.get(num) ?? [];
      list.push(id);
      seen.set(num, list);
    }

    const duplicateIds = new Set<string>();
    const duplicateNumbers: number[] = [];
    for (const [num, ids] of seen.entries()) {
      if (ids.length > 1) {
        duplicateNumbers.push(num);
        ids.forEach((id) => duplicateIds.add(id));
      }
    }

    return {
      parsed,
      invalidIds,
      duplicateIds,
      duplicateNumbers: duplicateNumbers.sort((a, b) => a - b),
      hasErrors: invalidIds.size > 0 || duplicateIds.size > 0,
    };
  }, [entries, drafts]);

  const handleAutoNumber = () => {
    const sorted = [...entries].sort((a, b) =>
      (a.teacher.name || a.teacher.username).localeCompare(b.teacher.name || b.teacher.username)
    );
    const next: Record<string, string> = {};
    sorted.forEach((entry, idx) => {
      next[entry.teacher.id] = String(idx + 1);
    });
    setDrafts(next);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (validation.hasErrors) return;
    onSave(validation.parsed);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit teacher numbers"
      subtitle="Customize the number shown beside each teacher's subjects across Master, Class, and PDF timetables."
      maxWidthClass="min-[600px]:max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--mh-muted)]">
            <Hash className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
            <span>Each teacher needs a unique number (1–999)</span>
          </span>
          <button
            type="button"
            disabled={saving || entries.length === 0}
            onClick={handleAutoNumber}
            className="btn-tonal !min-h-[38px] !px-3 !text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Auto-number (A–Z)</span>
          </button>
        </div>

        {validation.duplicateNumbers.length > 0 && (
          <div
            role="alert"
            className="rounded-[14px] border border-[var(--mh-be)]/40 bg-[var(--mh-be-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--mh-be)] flex items-center gap-2"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Duplicate teacher number{validation.duplicateNumbers.length === 1 ? '' : 's'}:{' '}
              {validation.duplicateNumbers.join(', ')}. Make each number unique before saving.
            </span>
          </div>
        )}

        {entries.length === 0 ? (
          <p className="text-xs text-[var(--mh-muted)] py-4 text-center">
            No teachers found yet. Add teachers on the Teachers screen first.
          </p>
        ) : (
          <div className="space-y-2 max-h-[52vh] overflow-y-auto pr-1">
            {entries.map((entry) => {
              const id = entry.teacher.id;
              const isInvalid = validation.invalidIds.has(id);
              const isDup = validation.duplicateIds.has(id);
              const hasRowErr = isInvalid || isDup;
              return (
                <div
                  key={id}
                  className={`flex items-center justify-between gap-3 rounded-[14px] border px-3 py-2.5 ${
                    hasRowErr
                      ? 'border-[var(--mh-be)]/50 bg-[var(--mh-be-bg)]/60'
                      : 'border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#10182e]/80'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-slate-100 truncate">
                      {entry.teacher.name || entry.teacher.username}
                    </p>
                    <p className="text-[11px] text-[var(--mh-muted)] truncate">
                      {entry.subjects.length > 0 ? entry.subjects.join(', ') : 'Assigned subjects'}
                      {entry.levels.length > 0
                        ? ` · ${entry.levels.map((l) => (l === 'jss' ? 'JSS' : 'UP')).join(' & ')}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <label htmlFor={`teacher-code-${id}`} className="sr-only">
                      Number for {entry.teacher.name || entry.teacher.username}
                    </label>
                    <input
                      id={`teacher-code-${id}`}
                      type="number"
                      min={1}
                      max={999}
                      step={1}
                      inputMode="numeric"
                      value={drafts[id] ?? ''}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [id]: e.target.value,
                        }))
                      }
                      className={`w-[72px] !min-h-[42px] !px-2.5 text-center font-mono text-sm font-extrabold ${
                        hasRowErr ? '!border-[var(--mh-be)] !text-[var(--mh-be)]' : ''
                      }`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--mh-line)]">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="btn-tonal !min-h-[46px] !text-xs"
          >
            Cancel
          </button>
          <SaveButton
            type="submit"
            saving={saving}
            disabled={validation.hasErrors || entries.length === 0}
            idleLabel="Save numbers"
            savingLabel="Saving..."
            className="!min-h-[46px] !px-5 !text-xs"
          />
        </div>
      </form>
    </Sheet>
  );
}
