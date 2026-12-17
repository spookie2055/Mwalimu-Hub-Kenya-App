import { useCallback, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  BookOpenCheck,
  Check,
  ClipboardCheck,
  Eye,
  EyeOff,
  Plus,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { CBC_CATEGORY_CLASSES, LOWER_PRIMARY_SUBJECTS, UPPER_PRIMARY_SUBJECTS, markToCbc } from '../../lib/cbc';
import { saveDoc } from '../../lib/docs';
import { formatShortDate } from '../../lib/learnHelpers';
import { supabase } from '../../lib/supabase';
import {
  formatGradeLabel,
  getAssignEntries,
  getDocIdFromPath,
  getLearnerIdFromPath,
  gradesMatch,
  isDosOrHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';
import {
  Chip,
  ConfirmSheet,
  EmptyState,
  GlassCard,
  ListStack,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
} from '../ui';

const EXTRA_RAT_SUBJECTS = ['INT', 'CAS', 'PRE', 'IRE', 'FRE', 'COM', 'HSc', 'ART', 'MUS'];

export function RatManagerPanel() {
  const { profile, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();

  const {
    docs: ratDocs,
    loading: loadingRats,
    refetch: refetchRats,
  } = useDocs('rats');
  const { docs: learnerDocs, loading: loadingLearners } = useDocs('learners');
  const { docs: schoolDocs } = useDocs('school');

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const isManagement = isDosOrHeadTeacher(profile, settingsDoc?.body);
  const assignEntries = useMemo(() => getAssignEntries(profile), [profile]);

  const [selectedRatId, setSelectedRatId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [savingScoreKey, setSavingScoreKey] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocRecord<Record<string, unknown>> | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Create form state
  const [title, setTitle] = useState('');
  const [grade, setGrade] = useState('');
  const [subj, setSubj] = useState('');
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [maxScoreStr, setMaxScoreStr] = useState('20');
  const [corrections, setCorrections] = useState('');
  const [markingScheme, setMarkingScheme] = useState('');
  const [revisionNotes, setRevisionNotes] = useState('');

  // Draft editing state inside active RAT view
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [draftRemarks, setDraftRemarks] = useState<Record<string, string>>({});
  const [editCorrections, setEditCorrections] = useState<string | null>(null);
  const [editScheme, setEditScheme] = useState<string | null>(null);
  const [editRevisionNotes, setEditRevisionNotes] = useState<string | null>(null);

  const gradeChoices = useMemo(() => {
    if (!isManagement && assignEntries.length > 0) {
      return assignEntries.map((e) => formatGradeLabel(e.grade));
    }
    const map = new Map<string, string>();
    const add = (g: string) => {
      const k = normalizeGradeKey(g);
      if (k && !map.has(k)) map.set(k, formatGradeLabel(g));
    };
    assignEntries.forEach((e) => add(e.grade));
    for (const l of learnerDocs) {
      if (!isLearnerArchived(l.body) && l.body?.grade) add(String(l.body.grade));
    }
    ['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'].forEach(add);
    return sortGrades(Array.from(map.values()));
  }, [isManagement, assignEntries, learnerDocs]);

  const subjectChoicesForCreate = useMemo(() => {
    if (!isManagement) {
      const matched = assignEntries.find((e) => gradesMatch(e.grade, grade));
      if (matched && matched.subjects.length > 0) return matched.subjects;
    }
    const set = new Set<string>([
      ...LOWER_PRIMARY_SUBJECTS,
      ...UPPER_PRIMARY_SUBJECTS,
      ...EXTRA_RAT_SUBJECTS,
    ]);
    assignEntries.forEach((e) => e.subjects.forEach((s) => set.add(s)));
    return Array.from(set);
  }, [isManagement, assignEntries, grade]);

  const visibleRats = useMemo(() => {
    const filtered = ratDocs.filter((doc) => {
      if (isManagement) return true;
      const b = doc.body ?? {};
      if (profile?.id && String(b.owner ?? '') === profile.id) return true;
      const rGrade = String(b.grade ?? '');
      const rSubj = String(b.subj ?? '').trim().toUpperCase();
      return assignEntries.some(
        (e) =>
          gradesMatch(e.grade, rGrade) &&
          (e.subjects.length === 0 || e.subjects.some((s) => s.trim().toUpperCase() === rSubj))
      );
    });
    return [...filtered].sort((a, b) => Number(b.body?.ts ?? 0) - Number(a.body?.ts ?? 0));
  }, [ratDocs, isManagement, profile?.id, assignEntries]);

  const activeRat = useMemo(
    () =>
      selectedRatId
        ? visibleRats.find((r) => String(r.body?.id ?? getDocIdFromPath(r.path)) === selectedRatId) ?? null
        : null,
    [visibleRats, selectedRatId]
  );

  const activeRatLearners = useMemo(() => {
    if (!activeRat) return [];
    const rGrade = String(activeRat.body?.grade ?? '');
    return learnerDocs
      .filter((l) => !isLearnerArchived(l.body) && gradesMatch(String(l.body?.grade ?? ''), rGrade))
      .sort((a, b) => String(a.body?.name ?? '').localeCompare(String(b.body?.name ?? '')));
  }, [activeRat, learnerDocs]);

  const openCreateSheet = () => {
    const initialGrade = gradeChoices[0] ?? 'Grade 7';
    const matched = assignEntries.find((e) => gradesMatch(e.grade, initialGrade));
    setTitle('');
    setGrade(initialGrade);
    setSubj(matched?.subjects[0] ?? 'MAT');
    setDateStr(new Date().toISOString().slice(0, 10));
    setMaxScoreStr('20');
    setCorrections('');
    setMarkingScheme('');
    setRevisionNotes('');
    setCreateOpen(true);
  };

  const handleOpenRat = (doc: DocRecord<Record<string, unknown>>) => {
    const id = String(doc.body?.id ?? getDocIdFromPath(doc.path));
    setSelectedRatId(id);
    setDraftScores({});
    setDraftRemarks({});
    setEditCorrections(null);
    setEditScheme(null);
    setEditRevisionNotes(null);
  };

  const handleCreateRat = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const maxScore = Number(maxScoreStr);
    if (!cleanTitle) {
      showError('Enter a RAT title (e.g. CAT 1 · Antonyms).');
      return;
    }
    if (!grade || !subj) {
      showError('Select both grade and subject.');
      return;
    }
    if (!Number.isFinite(maxScore) || maxScore <= 0 || maxScore > 500) {
      showError('Enter a valid max score (1 to 500).');
      return;
    }

    setCreating(true);
    try {
      const id = `rat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await saveDoc(`rats/${id}`, {
        id,
        title: cleanTitle,
        grade: formatGradeLabel(grade),
        subj: subj.trim().toUpperCase(),
        date: dateStr || new Date().toISOString().slice(0, 10),
        maxScore: Math.round(maxScore),
        owner: profile?.id ?? '',
        ownerName: profile?.name || profile?.username || 'Teacher',
        corrections: corrections.trim(),
        markingScheme: markingScheme.trim(),
        revisionNotes: revisionNotes.trim(),
        released: false,
        scores: {},
        ts: Date.now(),
      });
      setCreateOpen(false);
      showSuccess('Random Assessment Test created.');
      await refetchRats();
      setSelectedRatId(id);
    } catch (err) {
      showError(err);
    } finally {
      setCreating(false);
    }
  };

  const persistRatLearnerScore = useCallback(
    async (
      ratDoc: DocRecord<Record<string, unknown>>,
      learnerId: string,
      rawScore: string,
      remark: string
    ) => {
      const maxScore = Math.max(1, Number(ratDoc.body?.maxScore ?? 100));
      const trimmed = rawScore.trim();
      let storedScore: number | 'A' | null = null;

      if (trimmed.toUpperCase() === 'A') {
        storedScore = 'A';
      } else if (trimmed !== '') {
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > maxScore) {
          showError(`Score must be between 0 and ${maxScore}, or A for absent.`);
          return;
        }
        storedScore = Math.round(parsed * 10) / 10;
      }

      const key = `${ratDoc.path}__${learnerId}`;
      setSavingScoreKey(key);
      try {
        const currentScores =
          ratDoc.body?.scores && typeof ratDoc.body.scores === 'object'
            ? { ...(ratDoc.body.scores as Record<string, unknown>) }
            : {};

        if (storedScore === null && !remark.trim()) {
          delete currentScores[learnerId];
        } else {
          currentScores[learnerId] = {
            score: storedScore,
            remark: remark.trim(),
            updatedAt: Date.now(),
          };
        }

        await saveDoc(ratDoc.path, { scores: currentScores });
        await refetchRats();
      } catch (err) {
        showError(err);
      } finally {
        setSavingScoreKey(null);
      }
    },
    [refetchRats, showError]
  );

  const handleToggleRelease = async (ratDoc: DocRecord<Record<string, unknown>>) => {
    const nextReleased = ratDoc.body?.released !== true;
    try {
      await saveDoc(ratDoc.path, { released: nextReleased });
      showSuccess(
        nextReleased
          ? 'RAT marks & revision notes released to learner Revision Library.'
          : 'RAT hidden from learner Revision Library.'
      );
      await refetchRats();
    } catch (err) {
      showError(err);
    }
  };

  const handleSaveNotesBlock = async (ratDoc: DocRecord<Record<string, unknown>>) => {
    setSavingNotes(true);
    try {
      await saveDoc(ratDoc.path, {
        corrections: (editCorrections ?? String(ratDoc.body?.corrections ?? '')).trim(),
        markingScheme: (editScheme ?? String(ratDoc.body?.markingScheme ?? '')).trim(),
        revisionNotes: (editRevisionNotes ?? String(ratDoc.body?.revisionNotes ?? '')).trim(),
      });
      setEditCorrections(null);
      setEditScheme(null);
      setEditRevisionNotes(null);
      showSuccess('Corrections, marking scheme & revision notes saved.');
      await refetchRats();
    } catch (err) {
      showError(err);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleDeleteRat = async () => {
    if (!deleteTarget || !activeSchoolId) return;
    setDeleting(true);
    try {
      const { error } = await supabase
        .from('docs')
        .delete()
        .eq('school', activeSchoolId)
        .eq('path', deleteTarget.path);
      if (error) throw error;
      setDeleteTarget(null);
      setSelectedRatId(null);
      showSuccess('RAT deleted.');
      await refetchRats();
    } catch (err) {
      showError(err);
    } finally {
      setDeleting(false);
    }
  };

  if (loadingRats || loadingLearners) {
    return (
      <div className="space-y-3">
        <Skeleton variant="statTile" count={2} />
        <Skeleton variant="listRow" count={4} />
      </div>
    );
  }

  if (activeRat) {
    const body = activeRat.body ?? {};
    const ratTitle = String(body.title ?? 'RAT');
    const ratGrade = String(body.grade ?? '');
    const ratSubj = String(body.subj ?? '');
    const maxScore = Math.max(1, Number(body.maxScore ?? 100));
    const released = body.released === true;
    const scoresMap =
      body.scores && typeof body.scores === 'object'
        ? (body.scores as Record<string, { score?: number | string | null; remark?: string }>)
        : {};

    const validPcts: number[] = [];
    for (const l of activeRatLearners) {
      const lid = getLearnerIdFromPath(l.path, l.body);
      const entry = scoresMap[lid];
      const val = entry?.score;
      if (typeof val === 'number' && Number.isFinite(val)) {
        validPcts.push(Math.min(100, Math.round((val / maxScore) * 100)));
      }
    }
    const meanPct =
      validPcts.length > 0 ? validPcts.reduce((a, b) => a + b, 0) / validPcts.length : null;
    const meanCbc = meanPct !== null ? markToCbc(Math.round(meanPct)) : null;

    const currentCorrections = editCorrections ?? String(body.corrections ?? '');
    const currentScheme = editScheme ?? String(body.markingScheme ?? '');
    const currentRevision = editRevisionNotes ?? String(body.revisionNotes ?? '');

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setSelectedRatId(null)}
            className="btn-tonal !min-h-[44px] !px-3.5 text-xs sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Back to RATs</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleToggleRelease(activeRat)}
              className={`inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-[14px] text-xs font-extrabold transition-colors ${
                released
                  ? 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
                  : 'bg-[#dce8fb] dark:bg-[#1d2e5c] text-[#0038c7] dark:text-[#8da2ff]'
              }`}
            >
              {released ? (
                <>
                  <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Released to Revision Library</span>
                </>
              ) : (
                <>
                  <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Release to Learners</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDeleteTarget(activeRat)}
              aria-label="Delete RAT"
              className="btn-tonal !min-h-[44px] !px-3 !bg-[var(--mh-be-bg)] !text-[var(--mh-be)] text-xs"
            >
              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>

        <GlassCard padding="md" className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone="me">{formatGradeLabel(ratGrade)}</Pill>
            <Pill tone="primary">{ratSubj}</Pill>
            <Pill tone={released ? 'ee' : 'ae'}>
              {released ? 'In learner Revision Library' : 'Draft (Teacher only)'}
            </Pill>
          </div>
          <h3 className="text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {ratTitle}
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Date: {body.date ? formatShortDate(String(body.date)) : 'Today'} · Out of {maxScore} marks
          </p>
        </GlassCard>

        <StatGrid columns={3}>
          <StatTile icon={Users} label="Learners" value={activeRatLearners.length} />
          <StatTile icon={ClipboardCheck} label="Marked" value={validPcts.length} />
          <StatTile
            icon={BookOpenCheck}
            label="Mean"
            value={meanPct !== null ? `${meanPct.toFixed(0)}%` : '—'}
            delta={meanCbc?.level}
            deltaTone={meanCbc ? 'ee' : 'neutral'}
          />
        </StatGrid>

        {/* Corrections, Marking Scheme & Revision Notes */}
        <GlassCard padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Corrections, marking scheme & revision notes
              </h4>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Saved for learners to study in their Revision Library once released
              </p>
            </div>
            <SaveButton
              saving={savingNotes}
              idleLabel="Save notes"
              savingLabel="Saving..."
              icon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void handleSaveNotesBlock(activeRat)}
              className="!min-h-[42px] !px-3.5 text-xs shrink-0"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="mh-label block">Corrections</label>
              <textarea
                rows={3}
                value={currentCorrections}
                onChange={(e) => setEditCorrections(e.target.value)}
                placeholder="Key corrections and worked steps..."
                className="w-full text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Marking scheme</label>
              <textarea
                rows={3}
                value={currentScheme}
                onChange={(e) => setEditScheme(e.target.value)}
                placeholder="Mark allocation breakdown (e.g. Q1: 5 mks)..."
                className="w-full text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="mh-label block">Revision notes</label>
              <textarea
                rows={3}
                value={currentRevision}
                onChange={(e) => setEditRevisionNotes(e.target.value)}
                placeholder="Short recap points for learner revision..."
                className="w-full text-xs"
              />
            </div>
          </div>
        </GlassCard>

        {/* Learner Marks Recording List */}
        {activeRatLearners.length === 0 ? (
          <EmptyState
            icon={Users}
            title={`No learners in ${formatGradeLabel(ratGrade)}`}
            description="Add learners to this class to record RAT scores."
          />
        ) : (
          <ListStack>
            {activeRatLearners.map((learnerDoc, idx) => {
              const lBody = learnerDoc.body ?? {};
              const lid = getLearnerIdFromPath(learnerDoc.path, lBody);
              const lName = String(lBody.name ?? 'Unnamed');
              const adm = String(lBody.adm ?? '—');
              const savedEntry = scoresMap[lid];

              const draftScore =
                lid in draftScores
                  ? draftScores[lid]
                  : savedEntry?.score !== null && savedEntry?.score !== undefined
                  ? String(savedEntry.score)
                  : '';
              const draftRemark =
                lid in draftRemarks ? draftRemarks[lid] : String(savedEntry?.remark ?? '');

              const numericRaw =
                draftScore.trim() !== '' && draftScore.trim().toUpperCase() !== 'A'
                  ? Number(draftScore.trim())
                  : null;
              const pct =
                numericRaw !== null && Number.isFinite(numericRaw) && numericRaw >= 0 && numericRaw <= maxScore
                  ? Math.round((numericRaw / maxScore) * 100)
                  : null;
              const cbc = pct !== null ? markToCbc(pct) : null;
              const catCls = cbc ? CBC_CATEGORY_CLASSES[cbc.category] : null;
              const isSavingRow = savingScoreKey === `${activeRat.path}__${lid}`;

              return (
                <GlassCard key={learnerDoc.path} padding="sm" className="!rounded-[18px] space-y-2">
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                        <span className="num text-xs text-[var(--mh-muted)] mr-2">{idx + 1}.</span>
                        {lName}
                      </p>
                      <p className="text-xs font-semibold text-[var(--mh-muted)] pl-5">
                        Adm {adm}
                        {isSavingRow && (
                          <span className="ml-2 text-[var(--mh-primary)] font-bold">· Saving...</span>
                        )}
                        {!isSavingRow && savedEntry && (
                          <span className="ml-2 inline-flex items-center gap-0.5 text-[var(--mh-ee)] font-bold">
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Saved</span>
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={draftScore}
                          onChange={(e) =>
                            setDraftScores((prev) => ({ ...prev, [lid]: e.target.value }))
                          }
                          onBlur={() =>
                            void persistRatLearnerScore(activeRat, lid, draftScore, draftRemark)
                          }
                          placeholder="—"
                          aria-label={`RAT score for ${lName}`}
                          className="w-[68px] !min-h-[48px] h-[48px] !px-2 text-center num text-base font-extrabold"
                        />
                        <span className="text-xs font-bold text-[var(--mh-muted)] num">
                          /{maxScore}
                        </span>
                      </div>

                      <div className="w-[72px] flex justify-center">
                        {cbc && catCls ? (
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
                            {pct}%
                          </Pill>
                        ) : draftScore.trim().toUpperCase() === 'A' ? (
                          <Pill tone="ae">Absent</Pill>
                        ) : (
                          <span className="text-xs text-[var(--mh-muted)]">—</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={draftRemark}
                    onChange={(e) =>
                      setDraftRemarks((prev) => ({ ...prev, [lid]: e.target.value }))
                    }
                    onBlur={() =>
                      void persistRatLearnerScore(activeRat, lid, draftScore, draftRemark)
                    }
                    placeholder="Optional remark for learner..."
                    className="w-full !min-h-[38px] text-xs"
                  />
                </GlassCard>
              );
            })}
          </ListStack>
        )}

        <ConfirmSheet
          open={Boolean(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          onConfirm={() => void handleDeleteRat()}
          title={`Delete ${ratTitle}?`}
          description="This permanently removes this Random Assessment Test and all recorded learner scores."
          confirmLabel="Delete RAT"
          destructive
          busy={deleting}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            Random Assessment Tests (RATs)
          </h3>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            Create quick class tests separately from main exams, record marks, and publish notes to learners&apos; Revision Library.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateSheet}
          className="btn-primary !min-h-[44px] !px-4 text-xs shrink-0"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New RAT</span>
        </button>
      </div>

      {visibleRats.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="No Random Assessment Tests yet"
          description="Tap New RAT to create a subject assessment, record marks, and attach corrections or marking schemes."
        />
      ) : (
        <div className="space-y-2.5">
          {visibleRats.map((doc) => {
            const b = doc.body ?? {};
            const id = String(b.id ?? getDocIdFromPath(doc.path));
            const rTitle = String(b.title ?? 'Untitled RAT');
            const rGrade = String(b.grade ?? '');
            const rSubj = String(b.subj ?? '');
            const maxScore = Math.max(1, Number(b.maxScore ?? 100));
            const released = b.released === true;
            const scoresObj =
              b.scores && typeof b.scores === 'object'
                ? (b.scores as Record<string, unknown>)
                : {};
            const markedCount = Object.keys(scoresObj).length;

            return (
              <GlassCard
                key={doc.path}
                padding="md"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Pill tone="me">{formatGradeLabel(rGrade)}</Pill>
                    <Pill tone="primary">{rSubj}</Pill>
                    <Pill tone={released ? 'ee' : 'neutral'}>
                      {released ? 'Released' : 'Draft'}
                    </Pill>
                  </div>
                  <h4 className="text-sm sm:text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                    {rTitle}
                  </h4>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    Out of {maxScore} · {markedCount} marked ·{' '}
                    {b.date ? formatShortDate(String(b.date)) : 'Recent'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenRat(doc)}
                  className="btn-primary !min-h-[44px] !px-4 text-xs self-end sm:self-auto shrink-0"
                >
                  <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Mark &amp; review</span>
                </button>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Create RAT Sheet */}
      <Sheet
        open={createOpen}
        onClose={() => !creating && setCreateOpen(false)}
        title="New Random Assessment Test"
        subtitle="Tracked separately from official term exams"
      >
        <form onSubmit={handleCreateRat} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="rat-title" className="mh-label block">
              RAT / CAT title
            </label>
            <input
              id="rat-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. CAT 1 · Antonyms or RAT 2 · Fractions"
              className="w-full"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="rat-grade" className="mh-label block">
                Class / Grade
              </label>
              <select
                id="rat-grade"
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                className="w-full"
              >
                {gradeChoices.map((g) => (
                  <option key={g} value={g}>
                    {formatGradeLabel(g)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="rat-subj" className="mh-label block">
                Subject
              </label>
              <select
                id="rat-subj"
                value={subj}
                onChange={(e) => setSubj(e.target.value)}
                className="w-full"
              >
                {subjectChoicesForCreate.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="rat-date" className="mh-label block">
                Assessment date
              </label>
              <input
                id="rat-date"
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                className="w-full"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="rat-max" className="mh-label block">
                Total / Max marks
              </label>
              <input
                id="rat-max"
                type="number"
                min={1}
                max={500}
                value={maxScoreStr}
                onChange={(e) => setMaxScoreStr(e.target.value)}
                className="w-full num"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="rat-corr" className="mh-label block">
              Corrections (Optional — can add after marking)
            </label>
            <textarea
              id="rat-corr"
              rows={2}
              value={corrections}
              onChange={(e) => setCorrections(e.target.value)}
              placeholder="Worked answers or common errors to correct..."
              className="w-full text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="rat-scheme" className="mh-label block">
              Marking scheme (Optional)
            </label>
            <textarea
              id="rat-scheme"
              rows={2}
              value={markingScheme}
              onChange={(e) => setMarkingScheme(e.target.value)}
              placeholder="Point breakdown per question..."
              className="w-full text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="rat-rev" className="mh-label block">
              Revision notes (Optional)
            </label>
            <textarea
              id="rat-rev"
              rows={2}
              value={revisionNotes}
              onChange={(e) => setRevisionNotes(e.target.value)}
              placeholder="Revision summary saved to learner Revision Library..."
              className="w-full text-xs"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[var(--mh-line)]">
            <button
              type="button"
              disabled={creating}
              onClick={() => setCreateOpen(false)}
              className="btn-tonal !min-h-[46px] !px-4 text-sm"
            >
              Cancel
            </button>
            <SaveButton
              type="submit"
              saving={creating}
              idleLabel="Create RAT"
              savingLabel="Creating..."
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              className="!min-h-[46px] !px-5 text-sm"
            />
          </div>
        </form>
      </Sheet>
    </div>
  );
}
