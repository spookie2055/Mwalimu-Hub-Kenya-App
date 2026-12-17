import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { MarksRowLike } from '../../lib/cbc';
import { getSubjectDisplayName } from '../../lib/schemes';
import { formatGradeLabel } from '../../lib/teachHelpers';
import {
  DAYS,
  DAY_FULL,
  findSlotTeacherClashes,
  getEligibleTeachersForGradeSubject,
  getSubjectsForTimetableGrade,
  sortPeriodsByStartTime,
  type ClubConfig,
  type DayKey,
  type PeriodKind,
  type SlotsMap,
  type TimetableLevel,
  type TimetablePeriod,
  type TimetableSlotData,
} from '../../lib/timetableHelpers';
import type { UserProfile } from '../../types/app';
import { M3FullScreenPage } from '../m3/M3FullScreenPage';
import { GlassCard, SaveButton, Sheet } from '../ui';

/* -------------------------------------------------------------------------- */
/*  1. Edit Single Lesson Cell Bottom Sheet                                   */
/* -------------------------------------------------------------------------- */

interface TimetableSlotModalProps {
  grade: string;
  day: DayKey;
  period: TimetablePeriod;
  initialSlot: TimetableSlotData | null;
  slotsMap: SlotsMap;
  markDocs: ReadonlyArray<MarksRowLike>;
  teachers: ReadonlyArray<UserProfile>;
  saving: boolean;
  onSave: (slot: TimetableSlotData | null) => void;
  onClose: () => void;
}

export function TimetableSlotModal({
  grade,
  day,
  period,
  initialSlot,
  slotsMap,
  markDocs,
  teachers,
  saving,
  onSave,
  onClose,
}: TimetableSlotModalProps) {
  const [subj, setSubj] = useState(initialSlot?.subj ?? '');
  const [teacherId, setTeacherId] = useState(() => {
    if (initialSlot?.teacherId) return initialSlot.teacherId;
    if (initialSlot?.teacher) {
      const match = teachers.find(
        (t) =>
          (t.name || t.username).trim().toLowerCase() ===
          initialSlot.teacher!.trim().toLowerCase()
      );
      if (match) return match.id;
    }
    return '';
  });
  const [room, setRoom] = useState(initialSlot?.room ?? '');

  const subjectOptions = useMemo(() => {
    const base = getSubjectsForTimetableGrade(grade, markDocs, teachers);
    if (
      initialSlot?.subj &&
      !base.some((s) => s.toUpperCase() === initialSlot.subj.trim().toUpperCase())
    ) {
      return [initialSlot.subj.trim().toUpperCase(), ...base];
    }
    return base;
  }, [grade, markDocs, teachers, initialSlot]);

  const eligibleTeachers = useMemo(
    () => getEligibleTeachersForGradeSubject(teachers, grade, subj),
    [teachers, grade, subj]
  );

  const validTeacher = useMemo(
    () => eligibleTeachers.find((t) => t.id === teacherId) ?? null,
    [eligibleTeachers, teacherId]
  );

  const selectedTeacherName = validTeacher
    ? validTeacher.name || validTeacher.username
    : '';

  const clashes = useMemo(() => {
    if (!subj.trim() || !validTeacher) return [];
    return findSlotTeacherClashes(
      slotsMap,
      day,
      period.id,
      validTeacher.id,
      selectedTeacherName,
      grade
    );
  }, [slotsMap, day, period.id, validTeacher, selectedTeacherName, grade, subj]);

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
    const cleanSubj = subj.trim();
    if (!cleanSubj) {
      onSave(null);
      return;
    }
    onSave({
      subj: cleanSubj,
      teacherId: validTeacher ? validTeacher.id : undefined,
      teacher: validTeacher ? validTeacher.name || validTeacher.username : undefined,
      room: room.trim() || undefined,
    });
  };

  const timeRange =
    period.start && period.end
      ? `${period.start}–${period.end}`
      : period.start || period.label;

  return (
    <Sheet
      open
      onClose={onClose}
      title={`${formatGradeLabel(grade)} · ${DAY_FULL[day]}`}
      subtitle={`${period.label} (${timeRange})`}
      maxWidthClass="min-[600px]:max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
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
                {eligibleTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name || t.username}
                    {t.trole === 'class' ? ' (Class teacher)' : ''}
                  </option>
                ))}
              </select>
              {eligibleTeachers.length === 0 && (
                <p className="text-xs text-[var(--mh-ae)] bg-[var(--mh-ae-bg)] border border-[var(--mh-ae)]/25 rounded-[14px] px-3.5 py-2.5">
                  No teacher is allocated to {subj} in {formatGradeLabel(grade)} yet.
                  Allocate them on the Teachers screen or save as unassigned.
                </p>
              )}
            </div>

            {clashes.length > 0 && (
              <div
                role="alert"
                className="rounded-[16px] border border-[var(--mh-be)]/35 bg-[var(--mh-be-bg)] px-3.5 py-3 flex items-start gap-2.5 text-xs text-[var(--mh-be)]"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5">
                  <p className="font-bold">
                    Clash warning: {selectedTeacherName} is already double-booked
                  </p>
                  <p>
                    Already scheduled on {DAY_FULL[day]} ({period.label}) in{' '}
                    {clashes
                      .map((c) => `${formatGradeLabel(c.grade)} (${c.slot.subj})`)
                      .join(', ')}
                    .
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
          {initialSlot ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => onSave(null)}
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
/*  2. Edit Times & Clubs Full-Screen Page                                    */
/* -------------------------------------------------------------------------- */

interface TimetableTimesModalProps {
  initialPeriods: ReadonlyArray<TimetablePeriod>;
  initialClub: ClubConfig;
  saving: boolean;
  onSave: (periods: TimetablePeriod[], club: ClubConfig) => void;
  onClose: () => void;
}

export function TimetableTimesModal({
  initialPeriods,
  initialClub,
  saving,
  onSave,
  onClose,
}: TimetableTimesModalProps) {
  const [periods, setPeriods] = useState<TimetablePeriod[]>(() =>
    initialPeriods.map((p) => ({ ...p, days: p.days ? [...p.days] : undefined }))
  );
  const [clubLabel, setClubLabel] = useState(initialClub.label);
  const [clubDays, setClubDays] = useState<DayKey[]>(
    initialClub.days.length > 0 ? [...initialClub.days] : ['Wed', 'Fri']
  );
  const [clubNotes, setClubNotes] = useState(initialClub.notes ?? '');

  const updatePeriod = (idx: number, patch: Partial<TimetablePeriod>) => {
    setPeriods((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const nextKind: PeriodKind = patch.kind ?? item.kind;
        return {
          ...item,
          ...patch,
          kind: nextKind,
          isBreak: nextKind === 'break',
          isClub: nextKind === 'club',
        };
      })
    );
  };

  const movePeriod = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= periods.length) return;
    setPeriods((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const removePeriod = (idx: number) => {
    if (periods.length <= 1) return;
    setPeriods((prev) => prev.filter((_, i) => i !== idx));
  };

  const addPeriod = (kind: PeriodKind) => {
    const uniqueId =
      kind === 'break'
        ? `b_${Date.now().toString(36)}`
        : kind === 'club'
        ? `c_${Date.now().toString(36)}`
        : `p_${Date.now().toString(36)}`;
    const lessonCount = periods.filter((p) => p.kind === 'lesson').length + 1;
    const defaultLabel =
      kind === 'break'
        ? 'Break'
        : kind === 'club'
        ? clubLabel.trim() || 'Clubs & Games'
        : `Lesson ${lessonCount}`;
    const lastEnd = periods[periods.length - 1]?.end || '15:20';
    setPeriods((prev) => [
      ...prev,
      {
        id: uniqueId,
        label: defaultLabel,
        start: lastEnd,
        end: '',
        kind,
        isBreak: kind === 'break',
        isClub: kind === 'club',
        days: kind === 'club' ? [...clubDays] : undefined,
      },
    ]);
  };

  const toggleClubDay = (day: DayKey) => {
    setClubDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const submitTimes = () => {
    const cleanPeriods = sortPeriodsByStartTime(
      periods.map((p, idx) => {
        const kind: PeriodKind = p.kind;
        return {
          id: p.id || `p${idx + 1}`,
          label: p.label.trim() || `Period ${idx + 1}`,
          start: p.start.trim(),
          end: p.end.trim(),
          kind,
          isBreak: kind === 'break',
          isClub: kind === 'club',
          days: kind === 'club' ? (clubDays.length > 0 ? clubDays : ['Wed', 'Fri']) : undefined,
        };
      })
    );

    const firstClubPeriod = cleanPeriods.find((p) => p.kind === 'club');
    const cleanClub: ClubConfig = {
      label: clubLabel.trim() || 'Clubs & Societies',
      days: clubDays.length > 0 ? clubDays : ['Wed', 'Fri'],
      periodId: firstClubPeriod?.id ?? initialClub.periodId ?? 'c1',
      notes: clubNotes.trim() || undefined,
    };

    onSave(cleanPeriods, cleanClub);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitTimes();
  };

  return (
    <M3FullScreenPage
      open
      onClose={onClose}
      title="Edit school times"
      subtitle="Applies across Upper Primary and JSS timetables"
      onSave={submitTimes}
      saveLabel="Save times"
      saving={saving}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Periods list */}
        <GlassCard as="section" padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="mh-label">Daily periods</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => addPeriod('lesson')}
                className="btn-tonal !min-h-[44px] !px-3.5 !text-xs"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Lesson
              </button>
              <button
                type="button"
                onClick={() => addPeriod('break')}
                className="min-h-[44px] px-3.5 rounded-[14px] bg-[var(--mh-ae-bg)] text-xs font-extrabold text-[var(--mh-ae)] inline-flex items-center gap-1"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Break
              </button>
              <button
                type="button"
                onClick={() => addPeriod('club')}
                className="min-h-[44px] px-3.5 rounded-[14px] bg-[var(--mh-ee-bg)] text-xs font-extrabold text-[var(--mh-ee)] inline-flex items-center gap-1"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Club
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {periods.map((p, idx) => (
              <div
                key={p.id}
                className={`grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-3 rounded-[16px] border ${
                  p.kind === 'break'
                    ? 'bg-[var(--mh-ae-bg)] border-[var(--mh-ae)]/25'
                    : p.kind === 'club'
                    ? 'bg-[var(--mh-ee-bg)] border-[var(--mh-ee)]/25'
                    : 'bg-[var(--mh-bg)] dark:bg-[#10182e]/80 border-[var(--mh-line)]'
                }`}
              >
                <input
                  type="text"
                  aria-label={`Period ${idx + 1} label`}
                  value={p.label}
                  onChange={(e) => updatePeriod(idx, { label: e.target.value })}
                  placeholder="Label"
                  className="sm:col-span-4 !min-h-[46px] !text-xs font-semibold"
                />
                <input
                  type="time"
                  aria-label={`Period ${idx + 1} start`}
                  value={p.start}
                  onChange={(e) => updatePeriod(idx, { start: e.target.value })}
                  className="sm:col-span-2 !min-h-[46px] !px-2.5 !text-xs font-mono"
                />
                <input
                  type="time"
                  aria-label={`Period ${idx + 1} end`}
                  value={p.end}
                  onChange={(e) => updatePeriod(idx, { end: e.target.value })}
                  className="sm:col-span-2 !min-h-[46px] !px-2.5 !text-xs font-mono"
                />
                <select
                  aria-label={`Period ${idx + 1} type`}
                  value={p.kind}
                  onChange={(e) =>
                    updatePeriod(idx, { kind: e.target.value as PeriodKind })
                  }
                  className="sm:col-span-2 !min-h-[46px] !px-2.5 !text-xs"
                >
                  <option value="lesson">Lesson</option>
                  <option value="break">Break</option>
                  <option value="club">Club</option>
                </select>
                <div className="sm:col-span-2 flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => movePeriod(idx, -1)}
                    disabled={idx === 0}
                    aria-label={`Move ${p.label} up`}
                    className="min-h-[44px] min-w-[42px] inline-flex items-center justify-center rounded-[12px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] text-[var(--mh-muted)] disabled:opacity-35"
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => movePeriod(idx, 1)}
                    disabled={idx === periods.length - 1}
                    aria-label={`Move ${p.label} down`}
                    className="min-h-[44px] min-w-[42px] inline-flex items-center justify-center rounded-[12px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] text-[var(--mh-muted)] disabled:opacity-35"
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removePeriod(idx)}
                    disabled={periods.length <= 1}
                    aria-label={`Remove ${p.label}`}
                    className="min-h-[44px] min-w-[42px] inline-flex items-center justify-center rounded-[12px] border border-[var(--mh-be)]/30 bg-[var(--mh-be-bg)] text-[var(--mh-be)] disabled:opacity-35"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>

        {/* Clubs & Co-curricular settings */}
        <GlassCard as="section" padding="md" className="!border-[var(--mh-ee)]/25 space-y-3">
          <p className="text-xs font-extrabold text-[var(--mh-ee)]">
            Clubs & Games schedule
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="club-label" className="mh-label block">
                Club period label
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
                      className={`min-h-[48px] min-w-0 px-1 rounded-[14px] text-xs font-extrabold truncate transition-colors ${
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
  const [scope, setScope] = useState<'level' | 'all'>('level');
  const [overwriteArmed, setOverwriteArmed] = useState(false);

  const selectedExistingCount = scope === 'level' ? levelExistingCount : allExistingCount;
  const levelLabel =
    activeLevel === 'upper' ? 'Upper primary (Grades 4–6)' : 'JSS (Grades 7–9)';

  return (
    <Sheet
      open
      onClose={onClose}
      title="Auto-fill timetable"
      subtitle="Assigns CBC subjects and allocated teachers without double-booking."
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
              <p className="font-extrabold line-clamp-2">All classes (Grades 4–9)</p>
              <p className="text-[11px] text-[var(--mh-muted)] mt-0.5">
                {allExistingCount} lesson{allExistingCount === 1 ? '' : 's'} already set
              </p>
            </button>
          </div>
        </div>

        <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#10182e] p-3.5 text-xs text-[var(--mh-muted)]">
          Existing lessons are protected and will not be replaced unless you explicitly
          confirm an overwrite below.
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
