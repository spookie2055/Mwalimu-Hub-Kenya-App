import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  ExternalLink,
  Layers,
  Pencil,
  Plus,
  Save,
  Send,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { GoogleFormQuizBuilder } from '../../components/teach/GoogleFormQuizBuilder';
import { M3FullScreenPage } from '../../components/m3/M3FullScreenPage';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  Chip,
  EmptyState,
  Fab,
  GlassCard,
  Pill,
  SaveButton,
  Sheet,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { trackAnalyticsEvent } from '../../lib/analyticsTracker';
import { getSubjectsForGrade } from '../../lib/cbc';
import { saveDoc } from '../../lib/docs';
import {
  QUESTION_TYPE_LABELS,
  createEmptyFormQuestion,
  createSectionId,
  normalizeFormConfig,
  type FormAssignmentConfig,
  type SubmissionAnswerValue,
} from '../../lib/formQuizTypes';
import { formatShortDate, getSafeExternalUrl, parseDateMs } from '../../lib/learnHelpers';
import { supabase } from '../../lib/supabase';
import {
  formatGradeLabel,
  getAssignEntries,
  getDocIdFromPath,
  gradesMatch,
  isHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

const PAGE_SIZE = 15;

function createInitialFormConfig(): FormAssignmentConfig {
  const secId = createSectionId();
  return {
    isQuiz: false,
    sections: [{ id: secId, title: 'Section 1', description: '' }],
    questions: [createEmptyFormQuestion(secId)],
    openAt: null,
    closeAt: null,
    maxAttempts: 1,
    timerMinutes: 0,
    releaseMode: 'immediate',
  };
}

function getAllowedGradesList(body: Record<string, unknown> | null | undefined): string[] {
  if (!body) return [];
  if (Array.isArray(body.allowedGrades) && body.allowedGrades.length > 0) {
    return (body.allowedGrades as unknown[]).map(String).filter(Boolean);
  }
  if (body.grade) return [String(body.grade)];
  return [];
}

export function TeachAssignmentsScreen() {
  const { profile, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const {
    docs: assignmentDocs,
    loading: loadingAssignments,
    error: assignmentsError,
    refetch: refetchAssignments,
  } = useDocs('assignments');
  const { docs: testDocs, refetch: refetchTests } = useDocs('tests');
  const { docs: submissionDocs, refetch: refetchSubmissions } = useDocs('submissions');
  const { docs: learnerDocs } = useDocs('learners');
  const { docs: markDocs } = useDocs('marks');

  const headTeacher = isHeadTeacher(profile);
  const assignEntries = useMemo(() => getAssignEntries(profile), [profile]);

  const allowedGrades = useMemo(() => {
    if (assignEntries.length > 0) {
      return assignEntries.map((e) => ({ grade: e.grade, subjects: e.subjects }));
    }
    if (!headTeacher) return [];

    const map = new Map<string, string>();
    for (const doc of learnerDocs) {
      if (!isLearnerArchived(doc.body) && doc.body?.grade) {
        const g = String(doc.body.grade).trim();
        const norm = normalizeGradeKey(g);
        if (norm && !map.has(norm)) map.set(norm, g);
      }
    }
    return sortGrades(Array.from(map.values())).map((grade) => ({
      grade,
      subjects: getSubjectsForGrade(grade, markDocs),
    }));
  }, [assignEntries, headTeacher, learnerDocs, markDocs]);

  const [filterGrade, setFilterGrade] = useState<string>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // [UX] Form modal starts collapsed; opens on Create / Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [subj, setSubj] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [url, setUrl] = useState('');
  const [formConfig, setFormConfig] = useState<FormAssignmentConfig>(createInitialFormConfig);
  const [saving, setSaving] = useState(false);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);

  // [10] Submissions inspection, written scan marking & revision library notes sheet
  const [gradingAssignment, setGradingAssignment] =
    useState<DocRecord<Record<string, unknown>> | null>(null);
  const [manualScoreDrafts, setManualScoreDrafts] = useState<
    Record<string, Record<string, number>>
  >({});
  const [writtenScoreDrafts, setWrittenScoreDrafts] = useState<
    Record<string, { score?: number; maxScore?: number; corrections?: string; markingScheme?: string; revisionNotes?: string }>
  >({});
  const [sharedCorrections, setSharedCorrections] = useState('');
  const [sharedScheme, setSharedScheme] = useState('');
  const [sharedRevisionNotes, setSharedRevisionNotes] = useState('');
  const [savingSharedNotes, setSavingSharedNotes] = useState(false);
  const [savingSubmissionPath, setSavingSubmissionPath] = useState<string | null>(null);
  const [zoomedScanUrl, setZoomedScanUrl] = useState<string | null>(null);

  const testsById = useMemo(() => {
    const map = new Map<string, DocRecord<Record<string, unknown>>>();
    for (const doc of testDocs) {
      const id = doc.path.replace(/^tests\//, '');
      map.set(id, doc);
    }
    return map;
  }, [testDocs]);

  const submissionsByAssignment = useMemo(() => {
    const map = new Map<string, DocRecord<Record<string, unknown>>[]>();
    for (const sub of submissionDocs) {
      const asgId = String(sub.body?.assignmentId ?? '');
      if (!asgId) continue;
      const list = map.get(asgId) ?? [];
      list.push(sub);
      map.set(asgId, list);
    }
    return map;
  }, [submissionDocs]);

  const sortedAssignments = useMemo(() => {
    return [...assignmentDocs]
      .filter((doc) => {
        if (filterGrade === 'all') return true;
        const grades = getAllowedGradesList(doc.body);
        return grades.some((g) => gradesMatch(g, filterGrade));
      })
      .sort((a, b) => {
        const ta = Number(a.body?.ts ?? parseDateMs(a.body?.due) ?? 0);
        const tb = Number(b.body?.ts ?? parseDateMs(b.body?.due) ?? 0);
        return tb - ta;
      });
  }, [assignmentDocs, filterGrade]);

  const pagedAssignments = useMemo(
    () => sortedAssignments.slice(0, visibleCount),
    [sortedAssignments, visibleCount]
  );

  const quizCount = useMemo(
    () =>
      sortedAssignments.filter((doc) => {
        const cfg = normalizeFormConfig(doc.body?.formConfig);
        return Boolean(doc.body?.testId || cfg?.isQuiz);
      }).length,
    [sortedAssignments]
  );

  const openCreateModal = () => {
    const firstGrade = allowedGrades[0]?.grade ?? '';
    const firstSubj = allowedGrades[0]?.subjects[0] ?? '';
    setEditingPath(null);
    setTitle('');
    setText('');
    setSelectedClasses(firstGrade ? [firstGrade] : []);
    setSubj(firstSubj);
    setDueDate('');
    setDueTime('23:59');
    setUrl('');
    setFormConfig(createInitialFormConfig());
    setModalOpen(true);
  };

  const openEditModal = (doc: DocRecord<Record<string, unknown>>) => {
    const body = doc.body ?? {};
    const grades = getAllowedGradesList(body);
    const parsedConfig = normalizeFormConfig(body.formConfig) ?? createInitialFormConfig();
    const rawDue = typeof body.due === 'string' ? body.due : '';
    const [dPart, tPart] = rawDue.includes('T') ? rawDue.split('T') : [rawDue, '23:59'];

    setEditingPath(doc.path);
    setTitle(String(body.title ?? ''));
    setText(String(body.text ?? ''));
    setSelectedClasses(grades.length > 0 ? grades : allowedGrades[0]?.grade ? [allowedGrades[0].grade] : []);
    setSubj(String(body.subj ?? ''));
    setDueDate(dPart.slice(0, 10));
    setDueTime((tPart ?? '23:59').slice(0, 5));
    setUrl(typeof body.url === 'string' ? body.url : '');
    setFormConfig(parsedConfig);
    setModalOpen(true);
  };

  const handleSave = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!profile) return;

    if (!title.trim()) {
      showError('Enter an assignment title.');
      return;
    }
    if (selectedClasses.length === 0) {
      showError('Select at least one allowed class.');
      return;
    }
    if (!subj.trim()) {
      showError('Choose a subject.');
      return;
    }
    if (url.trim() && !getSafeExternalUrl(url)) {
      showError('Enter a valid http:// or https:// link.');
      return;
    }

    const validQuestions = formConfig.questions.filter((q) => q.prompt.trim().length > 0);
    if (formConfig.isQuiz && validQuestions.length === 0) {
      showError('Add at least one question with prompt text for this quiz.');
      return;
    }

    setSaving(true);
    try {
      const ts = Date.now();
      const byName = profile.name || profile.username;
      const uid =
        editingPath
          ? getDocIdFromPath(editingPath).replace(/^asg_/, '')
          : typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${ts.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

      const dueCombined = dueDate
        ? dueTime
          ? `${dueDate}T${dueTime}`
          : dueDate
        : null;

      const cleanConfig: FormAssignmentConfig = {
        ...formConfig,
        questions:
          validQuestions.length > 0
            ? validQuestions.map((q) => ({
                ...q,
                prompt: q.prompt.trim(),
                options: q.options?.map((o) => o.trim()).filter(Boolean),
              }))
            : [],
      };

      const totalMarks = cleanConfig.questions.reduce(
        (sum, q) => sum + (Number.isFinite(q.marks) ? q.marks : 0),
        0
      );

      let testId: string | undefined;
      if (cleanConfig.isQuiz && cleanConfig.questions.length > 0) {
        testId = `quiz_${uid}`;
        await saveDoc(`tests/${testId}`, {
          title: title.trim(),
          kind: 'quiz',
          isFormQuiz: true,
          grade: selectedClasses[0],
          allowedGrades: selectedClasses,
          subj: subj.trim(),
          instr: text.trim(),
          questions: cleanConfig.questions,
          formConfig: cleanConfig,
          settings: {
            minutes: cleanConfig.timerMinutes,
            attempts: cleanConfig.maxAttempts,
            deadline: dueCombined,
            openAt: cleanConfig.openAt,
            closeAt: cleanConfig.closeAt,
            showScore: cleanConfig.releaseMode === 'immediate',
          },
          published: true,
          owner: profile.id,
          byName,
          ts,
        });
      }

      const targetPath = editingPath ?? `assignments/asg_${uid}`;
      const assignmentPayload: Record<string, unknown> = {
        id: `asg_${uid}`,
        title: title.trim(),
        text: text.trim(),
        subj: subj.trim(),
        grade: selectedClasses[0],
        allowedGrades: selectedClasses,
        due: dueCombined,
        url: url.trim() || null,
        totalMarks,
        formConfig: cleanConfig.questions.length > 0 ? cleanConfig : null,
        isFormQuiz: cleanConfig.isQuiz,
        owner: profile.id,
        byName,
        ts,
      };
      if (testId) {
        assignmentPayload.testId = testId;
      }

      await saveDoc(targetPath, assignmentPayload);
      showSuccess(editingPath ? 'Assignment updated.' : 'Assignment published.');
      setModalOpen(false);
      await Promise.all([refetchAssignments(), refetchTests()]);
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (doc: DocRecord<Record<string, unknown>>) => {
    if (!activeSchoolId) return;
    setDeletingPath(doc.path);
    const snapshot = doc.body ?? {};
    try {
      const { error } = await supabase
        .from('docs')
        .delete()
        .eq('school', activeSchoolId)
        .eq('path', doc.path);
      if (error) throw error;
      showSuccess('Assignment removed.', {
        actionLabel: 'Undo',
        onAction: () => {
          void saveDoc(doc.path, snapshot).then(() => refetchAssignments());
        },
      });
      await refetchAssignments();
    } catch (err) {
      showError(err);
    } finally {
      setDeletingPath(null);
    }
  };

  const openGradingSheet = (doc: DocRecord<Record<string, unknown>>) => {
    const b = doc.body ?? {};
    setManualScoreDrafts({});
    setWrittenScoreDrafts({});
    setSharedCorrections(String(b.corrections ?? ''));
    setSharedScheme(String(b.markingScheme ?? ''));
    setSharedRevisionNotes(String(b.revisionNotes ?? ''));
    setGradingAssignment(doc);
  };

  const handleSaveSharedRevisionNotes = async () => {
    if (!gradingAssignment) return;
    setSavingSharedNotes(true);
    try {
      await saveDoc(gradingAssignment.path, {
        corrections: sharedCorrections.trim(),
        markingScheme: sharedScheme.trim(),
        revisionNotes: sharedRevisionNotes.trim(),
      });
      showSuccess('Assignment corrections, marking scheme & revision notes saved.');
      await refetchAssignments();
    } catch (err) {
      showError(err);
    } finally {
      setSavingSharedNotes(false);
    }
  };

  // [10] Save quiz or scanned written marks + revision library notes & optionally release results
  const handleSaveSubmissionMark = async (
    subDoc: DocRecord<Record<string, unknown>>,
    config: FormAssignmentConfig | null,
    release: boolean
  ) => {
    setSavingSubmissionPath(subDoc.path);
    try {
      const subBody = subDoc.body ?? {};
      const writtenDraft = writtenScoreDrafts[subDoc.path] ?? {};
      const finalCorrections = (
        writtenDraft.corrections ??
        (typeof subBody.corrections === 'string' && subBody.corrections.trim()
          ? subBody.corrections
          : sharedCorrections)
      ).trim();
      const finalScheme = (
        writtenDraft.markingScheme ??
        (typeof subBody.markingScheme === 'string' && subBody.markingScheme.trim()
          ? subBody.markingScheme
          : sharedScheme)
      ).trim();
      const finalRevisionNotes = (
        writtenDraft.revisionNotes ??
        (typeof subBody.revisionNotes === 'string' && subBody.revisionNotes.trim()
          ? subBody.revisionNotes
          : sharedRevisionNotes)
      ).trim();

      let totalScore = 0;
      let maxScore = 20;
      let mergedManual: Record<string, number> | undefined;

      if (config && subBody.mode !== 'scan') {
        const draft = manualScoreDrafts[subDoc.path] ?? {};
        const existingManual =
          subBody.manualScores && typeof subBody.manualScores === 'object'
            ? (subBody.manualScores as Record<string, number>)
            : {};
        mergedManual = { ...existingManual, ...draft };
        const autoScore = Number(subBody.autoScore ?? 0);
        const manualSum = Object.values(mergedManual).reduce(
          (acc, v) => acc + (Number.isFinite(Number(v)) ? Number(v) : 0),
          0
        );
        totalScore = autoScore + manualSum;
        maxScore =
          Number(subBody.maxScore ?? 0) ||
          config.questions.reduce((s, q) => s + (Number(q.marks) || 0), 0);
      } else {
        const defaultMax =
          Number(subBody.maxScore ?? 0) ||
          Number(gradingAssignment?.body?.totalMarks ?? 0) ||
          20;
        maxScore = Math.max(1, Number(writtenDraft.maxScore ?? defaultMax) || 20);
        const rawScore = Number(writtenDraft.score ?? subBody.totalScore ?? 0);
        totalScore = Math.min(maxScore, Math.max(0, Number.isFinite(rawScore) ? rawScore : 0));
      }

      const payload: Record<string, unknown> = {
        totalScore,
        maxScore,
        percentage: maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0,
        corrections: finalCorrections,
        markingScheme: finalScheme,
        revisionNotes: finalRevisionNotes,
        released: release ? true : Boolean(subBody.released),
        gradedBy: profile?.name || profile?.username || 'Teacher',
        gradedAt: new Date().toISOString(),
      };
      if (mergedManual) {
        payload.manualScores = mergedManual;
      }

      await saveDoc(subDoc.path, payload);
      trackAnalyticsEvent({
        type: 'feature_action',
        feature: release ? 'assignment_release_result' : 'assignment_save_marks',
        label: String(subBody.title ?? gradingAssignment?.body?.title ?? ''),
      });
      showSuccess(
        release
          ? 'Marks saved & released to learner Revision Library.'
          : 'Marks & revision notes saved.'
      );
      await refetchSubmissions();
    } catch (err) {
      showError(err);
    } finally {
      setSavingSubmissionPath(null);
    }
  };

  const handleReleaseAllForAssignment = async (
    asgId: string,
    subs: DocRecord<Record<string, unknown>>[]
  ) => {
    if (subs.length === 0) return;
    setSavingSubmissionPath(asgId);
    try {
      await Promise.all(
        subs.map((sub) => {
          const sb = sub.body ?? {};
          const draft = writtenScoreDrafts[sub.path] ?? {};
          const corr = (
            draft.corrections ??
            (typeof sb.corrections === 'string' && sb.corrections.trim()
              ? sb.corrections
              : sharedCorrections)
          ).trim();
          const scheme = (
            draft.markingScheme ??
            (typeof sb.markingScheme === 'string' && sb.markingScheme.trim()
              ? sb.markingScheme
              : sharedScheme)
          ).trim();
          const rev = (
            draft.revisionNotes ??
            (typeof sb.revisionNotes === 'string' && sb.revisionNotes.trim()
              ? sb.revisionNotes
              : sharedRevisionNotes)
          ).trim();

          return saveDoc(sub.path, {
            corrections: corr,
            markingScheme: scheme,
            revisionNotes: rev,
            released: true,
            releasedAt: new Date().toISOString(),
          });
        })
      );
      showSuccess(`Released results & revision notes for ${subs.length} submission(s).`);
      await refetchSubmissions();
    } catch (err) {
      showError(err);
    } finally {
      setSavingSubmissionPath(null);
    }
  };

  const gradingConfig = gradingAssignment
    ? normalizeFormConfig(gradingAssignment.body?.formConfig)
    : null;
  const gradingAsgId = gradingAssignment
    ? getDocIdFromPath(gradingAssignment.path)
    : '';
  const gradingSubmissions = gradingAsgId
    ? submissionsByAssignment.get(gradingAsgId) ?? []
    : [];

  return (
    <M3PullToRefresh
      onRefresh={() => Promise.all([refetchAssignments(), refetchTests(), refetchSubmissions()])}
    >
      <div className="space-y-4 pb-20">
        {allowedGrades.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            <Chip
              selected={filterGrade === 'all'}
              onClick={() => {
                setFilterGrade('all');
                setVisibleCount(PAGE_SIZE);
              }}
            >
              All grades
            </Chip>
            {allowedGrades.map((g) => (
              <Chip
                key={g.grade}
                selected={gradesMatch(filterGrade, g.grade)}
                onClick={() => {
                  setFilterGrade(g.grade);
                  setVisibleCount(PAGE_SIZE);
                }}
              >
                {formatGradeLabel(g.grade)}
              </Chip>
            ))}
          </div>
        )}

        <StatGrid>
          <StatTile
            icon={ClipboardList}
            label="Assignments"
            value={sortedAssignments.length}
          />
          <StatTile
            icon={CheckSquare}
            label="Online quizzes"
            value={quizCount}
            gradientClass="bg-gradient-to-b from-[#178b5c] to-[#0b6e47]"
          />
          <StatTile
            icon={Layers}
            label="Submissions"
            value={submissionDocs.length}
            gradientClass="bg-gradient-to-b from-[#233a99] to-[#0d1b5e]"
          />
        </StatGrid>

        {assignmentsError && (
          <QueryErrorBanner
            error={assignmentsError}
            title="Could not load assignments"
            onRetry={() => void refetchAssignments()}
          />
        )}

        {loadingAssignments ? (
          <Skeleton variant="listRow" count={4} />
        ) : assignmentsError && sortedAssignments.length === 0 ? null : sortedAssignments.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No assignments yet"
            description={
              allowedGrades.length === 0
                ? 'You need assigned grades in your profile before creating assignments.'
                : 'Tap + to build a Google Forms-style assignment or timed quiz.'
            }
          />
        ) : (
          <div className="space-y-3">
            <GlassCard padding="none" className="overflow-hidden divide-y divide-[var(--mh-line)]">
              {pagedAssignments.map((doc) => {
                const body = doc.body ?? {};
                const asgId = getDocIdFromPath(doc.path);
                const itemTitle = String(body.title ?? 'Untitled');
                const itemSubj = body.subj ? String(body.subj) : null;
                const gradesList = getAllowedGradesList(body).map(formatGradeLabel);
                const itemDue = body.due ? formatShortDate(body.due) : null;
                const itemText = body.text ? String(body.text) : null;
                const byName = body.byName ? String(body.byName) : null;
                const safeUrl = getSafeExternalUrl(body.url);
                const testId = body.testId ? String(body.testId) : null;
                const linkedTest = testId ? testsById.get(testId) : null;
                const cfg = normalizeFormConfig(body.formConfig);
                const subCount = (submissionsByAssignment.get(asgId) ?? []).length;
                const canEdit = headTeacher || body.owner === profile?.id;

                return (
                    <article key={doc.path} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--mh-muted)]">
                            {gradesList.map((g) => (
                              <Pill key={g} tone="me">
                                {g}
                              </Pill>
                            ))}
                            {itemSubj && (
                              <span className="font-bold text-[var(--mh-text)]">{itemSubj}</span>
                            )}
                            {itemDue && <span className="num">· Due {itemDue}</span>}
                            {byName && <span>· By {byName}</span>}
                          </div>
                          <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words">
                            {itemTitle}
                          </h3>
                        </div>

                        {canEdit && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditModal(doc)}
                              aria-label={`Edit ${itemTitle}`}
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[12px] border border-[var(--mh-line)] text-[var(--mh-text)]"
                            >
                              <Pencil className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={deletingPath === doc.path}
                              onClick={() => void handleDelete(doc)}
                              aria-label={`Delete ${itemTitle}`}
                              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[12px] border border-[rgba(168,42,34,.25)] bg-[var(--mh-be-bg)] text-[var(--mh-be)] disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>

                      {itemText && (
                        <p className="text-sm text-[var(--mh-muted)] whitespace-pre-line break-words">
                          {itemText}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                        {(cfg?.isQuiz || testId) && (
                          <Pill tone="ee" className="num">
                            {cfg?.isQuiz ? 'Quiz' : 'Form'} ·{' '}
                            {cfg
                              ? `${cfg.questions.length} qns`
                              : linkedTest && Array.isArray(linkedTest.body?.questions)
                              ? `${(linkedTest.body.questions as unknown[]).length} qns`
                              : 'Attached'}
                            {cfg?.timerMinutes ? ` · ${cfg.timerMinutes}m` : ''}
                            {cfg?.releaseMode === 'manual' ? ' · Manual release' : ''}
                          </Pill>
                        )}

                        <button
                          type="button"
                          onClick={() => openGradingSheet(doc)}
                          className="btn-tonal !min-h-[40px] !px-3.5 !text-xs inline-flex items-center gap-1.5"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Submissions ({subCount})</span>
                        </button>

                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-tonal !min-h-[40px] !px-3.5 !text-xs inline-flex items-center gap-1.5"
                          >
                            <span>Open attachment</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </article>
                );
              })}
            </GlassCard>

            {sortedAssignments.length > visibleCount && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="btn-tonal !min-h-[44px] !px-5 text-xs"
                >
                  Load more ({sortedAssignments.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </div>
        )}

        <Fab
          icon={Plus}
          label="New assignment"
          disabled={allowedGrades.length === 0}
          onClick={openCreateModal}
        />

        {/* [6] [10] [UX] Collapsed by default: Google Forms-style Assignment & Quiz Builder */}
        <M3FullScreenPage
          open={modalOpen}
          onClose={() => {
            if (!saving) setModalOpen(false);
          }}
          title={editingPath ? 'Edit assignment' : 'New assignment'}
          subtitle="Google Forms-style builder & quiz settings"
          onSave={() => void handleSave()}
          saveLabel={editingPath ? 'Update' : 'Publish'}
          saving={saving}
        >
          <form onSubmit={(e) => void handleSave(e)} noValidate>
            <GoogleFormQuizBuilder
              title={title}
              onTitleChange={setTitle}
              description={text}
              onDescriptionChange={setText}
              selectedClasses={selectedClasses}
              onSelectedClassesChange={setSelectedClasses}
              allowedGrades={allowedGrades}
              subj={subj}
              onSubjChange={setSubj}
              dueDate={dueDate}
              onDueDateChange={setDueDate}
              dueTime={dueTime}
              onDueTimeChange={setDueTime}
              resourceUrl={url}
              onResourceUrlChange={setUrl}
              config={formConfig}
              onConfigChange={setFormConfig}
            />
          </form>
        </M3FullScreenPage>

        {/* [10] Teacher Submissions, Scan Marking, Corrections & Result Release Sheet */}
        <Sheet
          open={Boolean(gradingAssignment)}
          onClose={() => setGradingAssignment(null)}
          title={
            gradingAssignment
              ? `Submissions · ${String(gradingAssignment.body?.title ?? 'Assignment')}`
              : 'Submissions'
          }
          subtitle={`${gradingSubmissions.length} learner response(s)`}
          maxWidthClass="min-[600px]:max-w-2xl"
        >
          {gradingAssignment && (
            <div className="space-y-4">
              {/* Shared Corrections, Marking Scheme & Revision Notes */}
              <GlassCard padding="sm" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Shared Corrections, Marking Scheme &amp; Revision Notes
                    </p>
                    <p className="text-[11px] text-[var(--mh-muted)]">
                      Automatically attached to released submissions in learners&apos; Revision Library.
                    </p>
                  </div>
                  <SaveButton
                    saving={savingSharedNotes}
                    idleLabel="Save notes"
                    savingLabel="Saving..."
                    icon={<Save className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => void handleSaveSharedRevisionNotes()}
                    className="!min-h-[38px] !px-3 text-xs shrink-0"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="mh-label block">Corrections</label>
                    <textarea
                      rows={2}
                      value={sharedCorrections}
                      onChange={(e) => setSharedCorrections(e.target.value)}
                      placeholder="Key corrections..."
                      className="w-full text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="mh-label block">Marking scheme</label>
                    <textarea
                      rows={2}
                      value={sharedScheme}
                      onChange={(e) => setSharedScheme(e.target.value)}
                      placeholder="Mark breakdown..."
                      className="w-full text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="mh-label block">Revision notes</label>
                    <textarea
                      rows={2}
                      value={sharedRevisionNotes}
                      onChange={(e) => setSharedRevisionNotes(e.target.value)}
                      placeholder="Takeaway revision summary..."
                      className="w-full text-xs"
                    />
                  </div>
                </div>
              </GlassCard>

              {gradingSubmissions.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--mh-line)]">
                  <span className="text-xs text-[var(--mh-muted)]">
                    Mark scanned pages or open quiz questions, then release to Revision Library.
                  </span>
                  <button
                    type="button"
                    disabled={savingSubmissionPath === gradingAsgId}
                    onClick={() =>
                      void handleReleaseAllForAssignment(gradingAsgId, gradingSubmissions)
                    }
                    className="btn-primary !min-h-[42px] !px-4 !text-xs inline-flex items-center gap-1.5"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Release all scores</span>
                  </button>
                </div>
              )}

              {gradingSubmissions.length === 0 ? (
                <EmptyState
                  icon={ClipboardList}
                  title="No submissions yet"
                  description="Learner responses and scanned written work will appear here once submitted."
                />
              ) : (
                <div className="space-y-3">
                  {gradingSubmissions.map((sub) => {
                    const sb = sub.body ?? {};
                    const learnerName = String(sb.learnerName ?? 'Learner');
                    const learnerGrade = String(sb.grade ?? '');
                    const attempts = Number(sb.attempts ?? 1);
                    const released = sb.released === true;
                    const isScanMode = sb.mode === 'scan' || !gradingConfig;
                    const scannedPages = Array.isArray(sb.scannedPages)
                      ? (sb.scannedPages as unknown[]).filter(
                          (x): x is string => typeof x === 'string' && x.startsWith('data:image/')
                        )
                      : [];
                    const writtenDraft = writtenScoreDrafts[sub.path] ?? {};

                    const autoScore = Number(sb.autoScore ?? 0);
                    const manualScores =
                      sb.manualScores && typeof sb.manualScores === 'object'
                        ? (sb.manualScores as Record<string, number>)
                        : {};
                    const draft = manualScoreDrafts[sub.path] ?? {};
                    const currentManualTotal = gradingConfig
                      ? gradingConfig.questions.reduce((acc, q) => {
                          const val = draft[q.id] ?? manualScores[q.id] ?? 0;
                          return acc + (Number.isFinite(Number(val)) ? Number(val) : 0);
                        }, 0)
                      : 0;

                    const defaultMax =
                      Number(sb.maxScore ?? 0) ||
                      (gradingConfig
                        ? gradingConfig.questions.reduce((s, q) => s + q.marks, 0)
                        : Number(gradingAssignment.body?.totalMarks ?? 0)) ||
                      20;

                    const maxTotal = isScanMode
                      ? Math.max(1, Number(writtenDraft.maxScore ?? defaultMax) || 20)
                      : defaultMax;

                    const total = isScanMode
                      ? Math.min(
                          maxTotal,
                          Math.max(0, Number(writtenDraft.score ?? sb.totalScore ?? 0))
                        )
                      : autoScore + currentManualTotal;

                    const answers =
                      sb.answers && typeof sb.answers === 'object'
                        ? (sb.answers as Record<string, SubmissionAnswerValue>)
                        : {};

                    const subCorr =
                      writtenDraft.corrections ??
                      (typeof sb.corrections === 'string' ? sb.corrections : sharedCorrections);
                    const subScheme =
                      writtenDraft.markingScheme ??
                      (typeof sb.markingScheme === 'string' ? sb.markingScheme : sharedScheme);
                    const subRev =
                      writtenDraft.revisionNotes ??
                      (typeof sb.revisionNotes === 'string' ? sb.revisionNotes : sharedRevisionNotes);

                    return (
                      <GlassCard key={sub.path} padding="sm" className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                              {learnerName}{' '}
                              {learnerGrade ? `(${formatGradeLabel(learnerGrade)})` : ''}
                            </p>
                            <p className="text-[11px] text-[var(--mh-muted)] num">
                              {isScanMode ? 'Scanned written work' : `Attempt ${attempts}`} · Total{' '}
                              {total}/{maxTotal} marks
                            </p>
                          </div>
                          <Pill tone={released ? 'ee' : 'ae'}>
                            {released ? 'Released' : 'Pending release'}
                          </Pill>
                        </div>

                        {/* Scanned Pages Viewer + Direct Mark Input */}
                        {scannedPages.length > 0 && (
                          <div className="space-y-2 border-t border-[var(--mh-line)] pt-2">
                            <p className="mh-label">
                              Submitted B&amp;W Scans ({scannedPages.length} page
                              {scannedPages.length === 1 ? '' : 's'} — tap to enlarge)
                            </p>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                              {scannedPages.map((pUrl, pIdx) => (
                                <button
                                  key={pIdx}
                                  type="button"
                                  onClick={() => setZoomedScanUrl(pUrl)}
                                  className="group relative rounded-[12px] border border-[var(--mh-line)] bg-white overflow-hidden text-left"
                                >
                                  <img
                                    src={pUrl}
                                    alt={`${learnerName} page ${pIdx + 1}`}
                                    className="w-full h-36 object-contain bg-slate-100"
                                  />
                                  <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-slate-900/75 text-white px-2 py-0.5 text-[10px] font-bold">
                                    <ZoomIn className="h-3 w-3" aria-hidden="true" />
                                    <span>Pg {pIdx + 1}</span>
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {typeof sb.writtenNotes === 'string' && sb.writtenNotes.trim() && (
                          <div className="rounded-[12px] bg-[var(--mh-bg)]/55 p-2.5 text-xs">
                            <span className="font-bold text-[var(--mh-text)]">Learner note: </span>
                            <span className="text-[var(--mh-muted)]">{sb.writtenNotes}</span>
                          </div>
                        )}

                        {isScanMode && (
                          <div className="grid grid-cols-2 gap-3 rounded-[12px] bg-[var(--mh-bg)]/55 p-3">
                            <div className="space-y-1">
                              <label className="mh-label block">Score awarded</label>
                              <input
                                type="number"
                                min={0}
                                max={maxTotal}
                                value={writtenDraft.score ?? Number(sb.totalScore ?? 0)}
                                onChange={(e) => {
                                  const val = Math.max(0, Number(e.target.value) || 0);
                                  setWrittenScoreDrafts((prev) => ({
                                    ...prev,
                                    [sub.path]: { ...(prev[sub.path] ?? {}), score: val },
                                  }));
                                }}
                                className="w-full !min-h-[42px] text-sm font-extrabold num"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="mh-label block">Out of (Max marks)</label>
                              <input
                                type="number"
                                min={1}
                                max={500}
                                value={maxTotal}
                                onChange={(e) => {
                                  const m = Math.max(1, Number(e.target.value) || 20);
                                  setWrittenScoreDrafts((prev) => ({
                                    ...prev,
                                    [sub.path]: { ...(prev[sub.path] ?? {}), maxScore: m },
                                  }));
                                }}
                                className="w-full !min-h-[42px] text-sm font-bold num"
                              />
                            </div>
                          </div>
                        )}

                        {!isScanMode && gradingConfig && (
                          <div className="space-y-2 border-t border-[var(--mh-line)] pt-2">
                            {gradingConfig.questions.map((q, qIdx) => {
                              const ans = answers[q.id];
                              const hasKey =
                                Array.isArray(q.answerKey)
                                  ? q.answerKey.length > 0
                                  : typeof q.answerKey === 'string' &&
                                    q.answerKey.trim().length > 0;
                              const isManual =
                                q.type === 'paragraph' ||
                                q.type === 'file_upload' ||
                                (q.type === 'short_answer' && !hasKey);
                              const autoMap =
                                sb.perQuestionAuto && typeof sb.perQuestionAuto === 'object'
                                  ? (sb.perQuestionAuto as Record<string, number>)
                                  : {};

                              const displayAnswer =
                                q.type === 'checkboxes'
                                  ? (ans?.values ?? []).join(', ') || '—'
                                  : q.type === 'file_upload'
                                  ? ans?.fileName || 'Uploaded attachment'
                                  : ans?.value || '—';

                              return (
                                <div
                                  key={q.id}
                                  className="rounded-[12px] bg-[var(--mh-bg)]/55 p-2.5 text-xs space-y-1.5"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <span className="font-bold text-[var(--mh-text)]">
                                      Q{qIdx + 1} ({QUESTION_TYPE_LABELS[q.type]}): {q.prompt}
                                    </span>
                                    {!isManual ? (
                                      <span className="font-bold text-[#0b6e47] num shrink-0">
                                        Auto: {autoMap[q.id] ?? 0}/{q.marks}
                                      </span>
                                    ) : null}
                                  </div>

                                  <p className="text-[var(--mh-muted)] break-words">
                                    Answer: <strong className="text-[var(--mh-text)]">{displayAnswer}</strong>
                                  </p>

                                  {ans?.fileDataUrl && (
                                    <img
                                      src={ans.fileDataUrl}
                                      alt={ans.fileName || 'Submitted file'}
                                      className="max-h-36 rounded-[10px] border border-[var(--mh-line)] object-contain"
                                    />
                                  )}

                                  {isManual && (
                                    <div className="flex items-center gap-2 pt-1">
                                      <label className="mh-label">Manual mark (max {q.marks}):</label>
                                      <input
                                        type="number"
                                        min={0}
                                        max={q.marks}
                                        value={draft[q.id] ?? manualScores[q.id] ?? 0}
                                        onChange={(e) => {
                                          const val = Math.min(
                                            q.marks,
                                            Math.max(0, Number(e.target.value) || 0)
                                          );
                                          setManualScoreDrafts((prev) => ({
                                            ...prev,
                                            [sub.path]: {
                                              ...(prev[sub.path] ?? {}),
                                              [q.id]: val,
                                            },
                                          }));
                                        }}
                                        className="w-20 !min-h-[36px] !py-1 !text-xs num text-center"
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Per-submission Corrections, Marking Scheme & Revision Notes */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 border-t border-[var(--mh-line)] pt-2">
                          <div className="space-y-1">
                            <label className="mh-label block">Learner corrections</label>
                            <textarea
                              rows={2}
                              value={subCorr}
                              onChange={(e) =>
                                setWrittenScoreDrafts((prev) => ({
                                  ...prev,
                                  [sub.path]: { ...(prev[sub.path] ?? {}), corrections: e.target.value },
                                }))
                              }
                              placeholder="Specific corrections..."
                              className="w-full text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="mh-label block">Marking scheme</label>
                            <textarea
                              rows={2}
                              value={subScheme}
                              onChange={(e) =>
                                setWrittenScoreDrafts((prev) => ({
                                  ...prev,
                                  [sub.path]: { ...(prev[sub.path] ?? {}), markingScheme: e.target.value },
                                }))
                              }
                              placeholder="Mark breakdown..."
                              className="w-full text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="mh-label block">Revision notes</label>
                            <textarea
                              rows={2}
                              value={subRev}
                              onChange={(e) =>
                                setWrittenScoreDrafts((prev) => ({
                                  ...prev,
                                  [sub.path]: { ...(prev[sub.path] ?? {}), revisionNotes: e.target.value },
                                }))
                              }
                              placeholder="Revision summary..."
                              className="w-full text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap justify-end gap-2 pt-1">
                          <SaveButton
                            saving={savingSubmissionPath === sub.path}
                            idleLabel="Save marks"
                            savingLabel="Saving..."
                            onClick={() =>
                              void handleSaveSubmissionMark(sub, gradingConfig, false)
                            }
                            className="btn-tonal !min-h-[42px] !px-4 !text-xs"
                          />
                          <button
                            type="button"
                            disabled={savingSubmissionPath === sub.path}
                            onClick={() =>
                              void handleSaveSubmissionMark(sub, gradingConfig, true)
                            }
                            className="btn-primary !min-h-[42px] !px-4 !text-xs inline-flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{released ? 'Update & keep released' : 'Save & release'}</span>
                          </button>
                        </div>
                      </GlassCard>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Sheet>

        {/* Lightbox for Enlarged Scanned Page Inspection */}
        {zoomedScanUrl && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Scanned page preview"
            className="fixed inset-0 z-[110] bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-center p-4"
            onClick={() => setZoomedScanUrl(null)}
          >
            <div className="w-full max-w-3xl flex justify-end mb-2">
              <button
                type="button"
                onClick={() => setZoomedScanUrl(null)}
                aria-label="Close zoomed preview"
                className="min-h-[44px] min-w-[44px] rounded-full bg-white/15 text-white flex items-center justify-center"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <img
              src={zoomedScanUrl}
              alt="Enlarged learner work"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[82vh] rounded-[16px] bg-white object-contain shadow-2xl"
            />
          </div>
        )}
      </div>
    </M3PullToRefresh>
  );
}
