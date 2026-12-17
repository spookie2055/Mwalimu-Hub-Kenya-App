import './teachPrint.css';
import { useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  Check,
  CheckCircle2,
  Clock,
  Download,
  HeartPulse,
  Search,
  Square,
  SquareCheck,
  Users,
  XCircle,
} from 'lucide-react';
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
  SaveButton,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { triggerPdfDownload } from '../../lib/download';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { supabase } from '../../lib/supabase';
import {
  formatGradeLabel,
  getLearnerIdFromPath,
  gradesMatch,
  isDosOrHeadTeacher,
  isLearnerArchived,
  sortGrades,
} from '../../lib/teachHelpers';

type BoardingMark = 'p' | 'a' | 's';

interface LearnerItem {
  id: string;
  name: string;
  adm: string;
  grade: string;
}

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

async function readMergeReplaceField(
  schoolId: string,
  path: string,
  coll: string,
  patch: Record<string, unknown>
): Promise<void> {
  const { data: existing, error: readErr } = await supabase
    .from('docs')
    .select('body')
    .eq('school', schoolId)
    .eq('path', path)
    .maybeSingle();

  if (readErr) throw readErr;

  const base =
    existing?.body && typeof existing.body === 'object' && !Array.isArray(existing.body)
      ? (existing.body as Record<string, unknown>)
      : {};

  const nextBody = {
    ...base,
    ...patch,
  };

  const { error: writeErr } = await supabase
    .from('docs')
    .upsert(
      {
        school: schoolId,
        path,
        coll,
        body: nextBody,
      },
      { onConflict: 'school,path' }
    );

  if (writeErr) throw writeErr;
}

export function TeachBoardingScreen() {
  const { activeSchoolId, profile } = useAuth();
  const { showError, showSuccess } = useToast();

  const {
    docs: learnerDocs,
    loading: loadingLearners,
    error: learnersError,
    refetch: refetchLearners,
  } = useDocs('learners');
  const {
    docs: rollDocs,
    loading: loadingRoll,
    error: rollError,
    refetch: refetchRoll,
  } = useDocs('roll');
  const {
    docs: boardingDocs,
    loading: loadingBoarding,
    error: boardingError,
    refetch: refetchBoarding,
  } = useDocs('boarding');
  const { docs: schoolDocs } = useDocs('school');
  const brand = useSchoolBrandSettings(schoolDocs);
  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const isManagement = isDosOrHeadTeacher(profile, settingsDoc?.body);
  const classTeacherGrade =
    !isManagement &&
    profile?.role === 'teacher' &&
    profile?.trole === 'class' &&
    profile?.cgrade
      ? formatGradeLabel(String(profile.cgrade))
      : '';

  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalTodayIso());
  const [gradeFilter, setGradeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // "Who is boarding?" modal state
  const [rollModalOpen, setRollModalOpen] = useState(false);
  const [rollDraft, setRollDraft] = useState<Record<string, boolean>>({});
  const [rollQuery, setRollQuery] = useState('');
  const [savingRoll, setSavingRoll] = useState(false);

  // Optimistic daily marks per date
  const [optimisticMarksByDate, setOptimisticMarksByDate] = useState<
    Record<string, Record<string, BoardingMark>>
  >({});
  const [savingMarks, setSavingMarks] = useState(false);

  const activeLearners = useMemo<LearnerItem[]>(() => {
    return learnerDocs
      .filter((d) => {
        if (isLearnerArchived(d.body)) return false;
        if (classTeacherGrade) {
          return gradesMatch(String(d.body?.grade ?? ''), classTeacherGrade);
        }
        return true;
      })
      .map((d) => ({
        id: getLearnerIdFromPath(d.path, d.body),
        name: String(d.body?.name ?? 'Learner').trim() || 'Learner',
        adm: String(d.body?.adm ?? '').trim(),
        grade: formatGradeLabel(d.body?.grade ?? ''),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [learnerDocs, classTeacherGrade]);

  const rollDoc = useMemo(
    () => rollDocs.find((d) => d.path === 'roll/main') ?? rollDocs[0],
    [rollDocs]
  );

  const boardingIdsSet = useMemo(() => {
    const rawB = rollDoc?.body?.b;
    const set = new Set<string>();
    if (rawB && typeof rawB === 'object' && !Array.isArray(rawB)) {
      for (const [id, flag] of Object.entries(rawB as Record<string, unknown>)) {
        if (flag === true) set.add(id);
      }
    }
    return set;
  }, [rollDoc]);

  const allBoarders = useMemo(
    () => activeLearners.filter((l) => boardingIdsSet.has(l.id)),
    [activeLearners, boardingIdsSet]
  );

  const gradeOptions = useMemo(() => {
    const unique = new Set<string>();
    allBoarders.forEach((b) => {
      if (b.grade) unique.add(b.grade);
    });
    return sortGrades(Array.from(unique));
  }, [allBoarders]);

  useEffect(() => {
    if (gradeFilter !== 'all' && !gradeOptions.some((g) => gradesMatch(g, gradeFilter))) {
      setGradeFilter('all');
    }
  }, [gradeFilter, gradeOptions]);

  const dayDoc = useMemo(
    () => boardingDocs.find((d) => d.path === `boarding/${selectedDate}`),
    [boardingDocs, selectedDate]
  );

  const serverMarksForDate = useMemo<Record<string, BoardingMark>>(() => {
    const rawM = dayDoc?.body?.m;
    const result: Record<string, BoardingMark> = {};
    if (rawM && typeof rawM === 'object' && !Array.isArray(rawM)) {
      for (const [id, code] of Object.entries(rawM as Record<string, unknown>)) {
        if (code === 'p' || code === 'a' || code === 's') {
          result[id] = code;
        }
      }
    }
    return result;
  }, [dayDoc]);

  const currentMarks = optimisticMarksByDate[selectedDate] ?? serverMarksForDate;

  const filteredBoarders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allBoarders.filter((b) => {
      if (gradeFilter !== 'all' && !gradesMatch(b.grade, gradeFilter)) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.adm.toLowerCase().includes(q) ||
        b.grade.toLowerCase().includes(q)
      );
    });
  }, [allBoarders, gradeFilter, searchQuery]);

  const counts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let sick = 0;
    let unmarked = 0;
    for (const b of filteredBoarders) {
      const m = currentMarks[b.id];
      if (m === 'p') present += 1;
      else if (m === 'a') absent += 1;
      else if (m === 's') sick += 1;
      else unmarked += 1;
    }
    return {
      total: filteredBoarders.length,
      present,
      absent,
      sick,
      unmarked,
    };
  }, [filteredBoarders, currentMarks]);

  // Learners grouped by grade for "Who is boarding?" popup
  const learnersByGradeForModal = useMemo(() => {
    const q = rollQuery.trim().toLowerCase();
    const groups = new Map<string, LearnerItem[]>();
    for (const lr of activeLearners) {
      if (
        q &&
        !lr.name.toLowerCase().includes(q) &&
        !lr.adm.toLowerCase().includes(q) &&
        !lr.grade.toLowerCase().includes(q)
      ) {
        continue;
      }
      const key = lr.grade || 'Unassigned';
      const arr = groups.get(key) ?? [];
      arr.push(lr);
      groups.set(key, arr);
    }
    const orderedGrades = sortGrades(Array.from(groups.keys()));
    return orderedGrades.map((g) => ({
      grade: g,
      learners: groups.get(g) ?? [],
    }));
  }, [activeLearners, rollQuery]);

  const openRollModal = () => {
    const initial: Record<string, boolean> = {};
    boardingIdsSet.forEach((id) => {
      initial[id] = true;
    });
    setRollDraft(initial);
    setRollQuery('');
    setRollModalOpen(true);
  };

  const toggleRollLearner = (id: string) => {
    setRollDraft((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = true;
      return next;
    });
  };

  const toggleRollGrade = (learners: LearnerItem[], selectAll: boolean) => {
    setRollDraft((prev) => {
      const next = { ...prev };
      for (const l of learners) {
        if (selectAll) next[l.id] = true;
        else delete next[l.id];
      }
      return next;
    });
  };

  const handleSaveRoll = async () => {
    if (!activeSchoolId) return;
    setSavingRoll(true);
    try {
      const cleanMap: Record<string, true> = {};
      if (classTeacherGrade) {
        const ownIds = new Set(activeLearners.map((l) => l.id));
        boardingIdsSet.forEach((id) => {
          if (!ownIds.has(id)) cleanMap[id] = true;
        });
      }
      for (const [id, val] of Object.entries(rollDraft)) {
        if (val) cleanMap[id] = true;
      }
      await readMergeReplaceField(activeSchoolId, 'roll/main', 'roll', {
        b: cleanMap,
      });
      await refetchRoll();
      showSuccess(
        `Boarding roll updated (${Object.keys(cleanMap).length} boarder${
          Object.keys(cleanMap).length === 1 ? '' : 's'
        }).`
      );
      setRollModalOpen(false);
    } catch (err) {
      showError(err);
    } finally {
      setSavingRoll(false);
    }
  };

  const saveDailyMarks = async (nextMarks: Record<string, BoardingMark>) => {
    if (!activeSchoolId) return;
    const dateKey = selectedDate;
    setOptimisticMarksByDate((prev) => ({
      ...prev,
      [dateKey]: nextMarks,
    }));
    setSavingMarks(true);
    try {
      await readMergeReplaceField(
        activeSchoolId,
        `boarding/${dateKey}`,
        'boarding',
        {
          d: dateKey,
          m: nextMarks,
        }
      );
      await refetchBoarding();
    } catch (err) {
      setOptimisticMarksByDate((prev) => {
        const copy = { ...prev };
        delete copy[dateKey];
        return copy;
      });
      showError(err);
    } finally {
      setSavingMarks(false);
    }
  };

  const handleSetStatus = (learnerId: string, status: BoardingMark) => {
    const nextMarks: Record<string, BoardingMark> = { ...currentMarks };
    if (nextMarks[learnerId] === status) {
      delete nextMarks[learnerId];
    } else {
      nextMarks[learnerId] = status;
    }
    void saveDailyMarks(nextMarks);
  };

  const handleMarkAllPresent = () => {
    if (filteredBoarders.length === 0) return;
    const nextMarks: Record<string, BoardingMark> = { ...currentMarks };
    for (const b of filteredBoarders) {
      nextMarks[b.id] = 'p';
    }
    void saveDailyMarks(nextMarks);
  };

  const handleDownloadPdf = () => {
    triggerPdfDownload(() => window.print());
  };

  const loading = loadingLearners || loadingRoll || loadingBoarding;
  const anyError = learnersError ?? rollError ?? boardingError;
  const rollDraftCount = Object.values(rollDraft).filter(Boolean).length;

  return (
    <>
      <div className="no-print">
        <M3PullToRefresh
          onRefresh={() =>
            Promise.all([refetchLearners(), refetchRoll(), refetchBoarding()])
          }
        >
          <div className="space-y-4">
            {/* Filters: Date Picker + Class Filter + Search + Actions */}
            <GlassCard padding="md" className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="min-w-0 space-y-1">
                  <label
                    htmlFor="boarding-date"
                    className="mh-label block"
                  >
                    Register date
                  </label>
                  <input
                    id="boarding-date"
                    type="date"
                    value={selectedDate}
                    onChange={(e) => {
                      if (e.target.value) setSelectedDate(e.target.value);
                    }}
                    className="w-full sm:w-auto !text-sm num"
                  />
                </div>

                <div className="min-w-0 sm:w-44 space-y-1">
                  <label
                    htmlFor="boarding-grade"
                    className="mh-label block"
                  >
                    Class
                  </label>
                  <select
                    id="boarding-grade"
                    value={gradeFilter}
                    onChange={(e) => setGradeFilter(e.target.value)}
                    className="w-full !text-sm"
                  >
                    <option value="all">All classes ({allBoarders.length})</option>
                    {gradeOptions.map((g) => (
                      <option key={g} value={g}>
                        {formatGradeLabel(g)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <label
                    htmlFor="boarding-search"
                    className="mh-label block"
                  >
                    Search boarders
                  </label>
                  <div className="relative">
                    <Search
                      className="h-4 w-4 text-[var(--mh-muted)] pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      id="boarding-search"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Name or admission no..."
                      className="w-full !pl-10 !text-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={openRollModal}
                    className="btn-tonal !min-h-[48px] !px-4 !text-xs sm:!text-sm inline-flex items-center gap-2"
                  >
                    <Users className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                    <span>Who is boarding?</span>
                  </button>

                  <button
                    type="button"
                    disabled={allBoarders.length === 0}
                    onClick={handleDownloadPdf}
                    className="btn-primary !min-h-[48px] !px-4 !text-xs sm:!text-sm inline-flex items-center gap-2 disabled:opacity-45"
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Download register PDF</span>
                  </button>
                </div>

                {savingMarks && (
                  <span className="text-xs font-bold text-[var(--mh-primary)] shrink-0">
                    Saving...
                  </span>
                )}
              </div>
            </GlassCard>

            {anyError && (
              <QueryErrorBanner
                error={anyError}
                title="Could not load boarding register"
                onRetry={() => {
                  void refetchLearners();
                  void refetchRoll();
                  void refetchBoarding();
                }}
              />
            )}

            {loading ? (
              <Skeleton variant="listRow" count={5} />
            ) : allBoarders.length === 0 ? (
              <EmptyState
                icon={BedDouble}
                title="No boarders yet"
                description='Use "Who is boarding?" above to choose which learners stay in the boarding section.'
              />
            ) : (
              <>
                {/* Counts Summary */}
                <StatGrid>
                  <StatTile
                    icon={BedDouble}
                    label="Boarders"
                    value={counts.total}
                  />
                  <StatTile
                    icon={CheckCircle2}
                    label="Present"
                    value={counts.present}
                    gradientClass="bg-gradient-to-b from-[#178b5c] to-[#0b6e47]"
                  />
                  <StatTile
                    icon={XCircle}
                    label="Absent"
                    value={counts.absent}
                    gradientClass="bg-gradient-to-b from-[#cb4138] to-[#a82a22]"
                  />
                  <StatTile
                    icon={HeartPulse}
                    label="Sick"
                    value={counts.sick}
                    gradientClass="bg-gradient-to-b from-[#e0a925] to-[#b37000]"
                  />
                  <StatTile
                    icon={Clock}
                    label="Unmarked"
                    value={counts.unmarked}
                    gradientClass="bg-gradient-to-b from-[#6e7ba0] to-[#566182]"
                  />
                </StatGrid>

                {/* Register Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    Register for{' '}
                    <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {formatReadableDate(selectedDate)}
                    </strong>
                    {gradeFilter !== 'all' ? ` · ${formatGradeLabel(gradeFilter)}` : ''}
                  </p>

                  {filteredBoarders.length > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAllPresent}
                      className="min-h-[48px] px-4 rounded-[14px] border border-[rgba(11,110,71,.28)] bg-[var(--mh-ee-bg)] text-xs font-bold text-[var(--mh-ee)] inline-flex items-center gap-1.5"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>Mark all present</span>
                    </button>
                  )}
                </div>

                {/* Daily Register List */}
                {filteredBoarders.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title="No boarders match these filters"
                    description="Try clearing your search text or selecting All classes."
                  />
                ) : (
                  <GlassCard padding="none" className="divide-y divide-[var(--mh-line)] overflow-hidden">
                    {filteredBoarders.map((boarder, idx) => {
                      const status = currentMarks[boarder.id];
                      return (
                        <div
                          key={boarder.id}
                          className="min-h-[68px] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-7 text-xs font-bold num text-[var(--mh-muted)] shrink-0">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                                {boarder.name}
                              </p>
                              <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                                {[boarder.grade, boarder.adm ? `Adm ${boarder.adm}` : null]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                          </div>

                          <div
                            role="group"
                            aria-label={`Attendance for ${boarder.name}`}
                            className="grid grid-cols-3 sm:inline-flex gap-1.5 w-full sm:w-auto shrink-0"
                          >
                            <button
                              type="button"
                              aria-pressed={status === 'p'}
                              onClick={() => handleSetStatus(boarder.id, 'p')}
                              className={`min-w-0 min-h-[48px] px-2 sm:px-3 rounded-[14px] border text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                                status === 'p'
                                  ? 'bg-[#0b6e47] border-[#0b6e47] text-white'
                                  : 'bg-[var(--mh-surface-solid)] border-[var(--mh-line)] text-[var(--mh-text)]'
                              }`}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">Present</span>
                            </button>

                            <button
                              type="button"
                              aria-pressed={status === 'a'}
                              onClick={() => handleSetStatus(boarder.id, 'a')}
                              className={`min-w-0 min-h-[48px] px-2 sm:px-3 rounded-[14px] border text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                                status === 'a'
                                  ? 'bg-[#a82a22] border-[#a82a22] text-white'
                                  : 'bg-[var(--mh-surface-solid)] border-[var(--mh-line)] text-[var(--mh-text)]'
                              }`}
                            >
                              <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">Absent</span>
                            </button>

                            <button
                              type="button"
                              aria-pressed={status === 's'}
                              onClick={() => handleSetStatus(boarder.id, 's')}
                              className={`min-w-0 min-h-[48px] px-2 sm:px-3 rounded-[14px] border text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                                status === 's'
                                  ? 'bg-[#b37000] border-[#b37000] text-white'
                                  : 'bg-[var(--mh-surface-solid)] border-[var(--mh-line)] text-[var(--mh-text)]'
                              }`}
                            >
                              <HeartPulse className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span className="truncate">Sick</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </GlassCard>
                )}
              </>
            )}
          </div>
        </M3PullToRefresh>
      </div>

      {/* "Who is boarding?" Bottom Sheet */}
      <Sheet
        open={rollModalOpen}
        onClose={() => {
          if (!savingRoll) setRollModalOpen(false);
        }}
        title="Who is boarding?"
        subtitle={`Tick all learners staying in boarding (${rollDraftCount} selected)`}
        maxWidthClass="min-[600px]:max-w-2xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={savingRoll}
              onClick={() => setRollModalOpen(false)}
              className="btn-tonal !min-h-[48px] !px-4 !text-xs sm:!text-sm disabled:opacity-50"
            >
              Cancel
            </button>
            <SaveButton
              saving={savingRoll}
              idleLabel="Save boarding roll"
              savingLabel="Saving..."
              onClick={() => void handleSaveRoll()}
            />
          </div>
        }
      >
        <div className="space-y-4">
          <div className="relative">
            <Search
              className="h-4 w-4 text-[var(--mh-muted)] pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={rollQuery}
              onChange={(e) => setRollQuery(e.target.value)}
              placeholder="Search learner name, admission no, or grade..."
              className="w-full !pl-10 !text-sm"
            />
          </div>

          {learnersByGradeForModal.length === 0 ? (
            <p className="text-sm text-[var(--mh-muted)] text-center py-6">
              No active learners match your search.
            </p>
          ) : (
            <div className="space-y-5">
              {learnersByGradeForModal.map((group) => {
                const selectedInGrade = group.learners.filter(
                  (l) => rollDraft[l.id]
                ).length;
                const allChecked = selectedInGrade === group.learners.length;

                return (
                  <div key={group.grade} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="mh-label num">
                        {group.grade} ({selectedInGrade}/{group.learners.length})
                      </h4>
                      <button
                        type="button"
                        onClick={() => toggleRollGrade(group.learners, !allChecked)}
                        className="min-h-[44px] px-2 text-xs font-bold text-[var(--mh-primary)]"
                      >
                        {allChecked ? 'Clear class' : 'Select all in class'}
                      </button>
                    </div>

                    <div className="grid [grid-template-columns:repeat(auto-fill,minmax(min(220px,100%),1fr))] gap-1.5">
                      {group.learners.map((lr) => {
                        const checked = Boolean(rollDraft[lr.id]);
                        return (
                          <button
                            key={lr.id}
                            type="button"
                            onClick={() => toggleRollLearner(lr.id)}
                            className={`min-w-0 min-h-[48px] px-3 py-2 rounded-[14px] border text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                              checked
                                ? 'border-[var(--mh-primary)] bg-[var(--mh-me-bg)] text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
                                : 'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] text-[var(--mh-text)]'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              {checked ? (
                                <SquareCheck
                                  className="h-4 w-4 text-[var(--mh-primary)] shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Square
                                  className="h-4 w-4 text-[var(--mh-muted)] shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="truncate font-bold">{lr.name}</span>
                            </span>
                            {lr.adm && (
                              <span className="text-[11px] font-semibold num text-[var(--mh-muted)] shrink-0">
                                {lr.adm}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Sheet>

      {/* Printable Boarding Register PDF */}
      <div className="hidden print-only">
        <SchoolPrintWatermark schoolName={brand.schoolName} badgeUrl={brand.badgeUrl} />
        <div className="print-page-body">
          <SchoolPrintLetterhead
            brand={brand}
            reportTitle="Boarding Attendance Register"
            subtitle={`${formatReadableDate(selectedDate)}${
              gradeFilter !== 'all' ? ` · ${formatGradeLabel(gradeFilter)}` : ' · All classes'
            }`}
          />

          <div className="grid grid-cols-5 gap-2 mb-4 text-xs">
            <div className="border border-slate-300 rounded px-2.5 py-1.5">
              <div className="text-[10px] text-slate-500">Total boarders</div>
              <div className="font-bold font-mono">{counts.total}</div>
            </div>
            <div className="border border-slate-300 rounded px-2.5 py-1.5">
              <div className="text-[10px] text-slate-500">Present</div>
              <div className="font-bold font-mono text-emerald-800">{counts.present}</div>
            </div>
            <div className="border border-slate-300 rounded px-2.5 py-1.5">
              <div className="text-[10px] text-slate-500">Absent</div>
              <div className="font-bold font-mono text-rose-800">{counts.absent}</div>
            </div>
            <div className="border border-slate-300 rounded px-2.5 py-1.5">
              <div className="text-[10px] text-slate-500">Sick</div>
              <div className="font-bold font-mono text-amber-800">{counts.sick}</div>
            </div>
            <div className="border border-slate-300 rounded px-2.5 py-1.5">
              <div className="text-[10px] text-slate-500">Unmarked</div>
              <div className="font-bold font-mono">{counts.unmarked}</div>
            </div>
          </div>

          <table className="w-full text-xs border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 px-2.5 py-1.5 text-left w-10">#</th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left w-24">Adm No.</th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left">Learner name</th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left w-24">Grade</th>
                <th className="border border-slate-300 px-2.5 py-1.5 text-left w-28">Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredBoarders.map((b, i) => {
                const st = currentMarks[b.id];
                const label =
                  st === 'p' ? 'Present' : st === 'a' ? 'Absent' : st === 's' ? 'Sick' : 'Unmarked';
                return (
                  <tr key={b.id}>
                    <td className="border border-slate-300 px-2.5 py-1 font-mono">{i + 1}</td>
                    <td className="border border-slate-300 px-2.5 py-1 font-mono">{b.adm || '—'}</td>
                    <td className="border border-slate-300 px-2.5 py-1 font-medium">{b.name}</td>
                    <td className="border border-slate-300 px-2.5 py-1">{b.grade || '—'}</td>
                    <td className="border border-slate-300 px-2.5 py-1 font-semibold">{label}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <SchoolPrintFooter
          brand={brand}
          note={`Boarding Register · ${selectedDate}`}
        />
      </div>
    </>
  );
}
