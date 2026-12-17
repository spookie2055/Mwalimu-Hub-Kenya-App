import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  ExternalLink,
  PenTool,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Square,
  SquareCheck,
  StopCircle,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { LiveMeetRoom } from '../../components/live/LiveMeetRoom';
import { LiveWhiteboard } from '../../components/live/LiveWhiteboard';
import {
  Chip,
  ConfirmSheet,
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
import { getSubjectsForGrade } from '../../lib/cbc';
import { saveDoc } from '../../lib/docs';
import {
  formatLiveTimestamp,
  getSafeLiveLink,
  parseLiveClassDoc,
  type LiveClassMode,
  type LiveClassRecord,
  type WhiteboardStroke,
} from '../../lib/liveClassHelpers';
import { supabase } from '../../lib/supabase';
import {
  formatGradeLabel,
  getAssignEntries,
  getLearnerIdFromPath,
  gradesMatch,
  isHeadTeacher,
  isLearnerArchived,
  normalizeGradeKey,
  sortGrades,
} from '../../lib/teachHelpers';

interface LearnerOption {
  id: string;
  name: string;
  adm: string;
  grade: string;
}

export function TeachLiveClassScreen() {
  const { profile, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const {
    docs: liveDocs,
    loading,
    error: liveError,
    refetch,
  } = useDocs('live');
  const { docs: learnerDocs } = useDocs('learners');
  const { docs: markDocs } = useDocs('marks');

  const headTeacher = isHeadTeacher(profile);
  const assignEntries = useMemo(() => getAssignEntries(profile), [profile]);

  // Bottom sheet state for "Start live class"
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [grade, setGrade] = useState('');
  const [subject, setSubject] = useState('');
  const [mode, setMode] = useState<LiveClassMode>('inapp');
  const [link, setLink] = useState('');
  const [selectedLearnerIds, setSelectedLearnerIds] = useState<string[]>([]);
  const [learnerPickerOpen, setLearnerPickerOpen] = useState(false);
  const [learnerQuery, setLearnerQuery] = useState('');
  const [saving, setSaving] = useState(false);

  // Active lesson controls
  const [activeMeetSession, setActiveMeetSession] = useState<LiveClassRecord | null>(null);
  const [expandedBoardId, setExpandedBoardId] = useState<string | null>(null);
  const [endingId, setEndingId] = useState<string | null>(null);
  const [confirmDeleteSession, setConfirmDeleteSession] = useState<LiveClassRecord | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [refreshingJoined, setRefreshingJoined] = useState(false);

  const gradeOptions = useMemo(() => {
    const map = new Map<string, string>();
    const add = (g: string) => {
      const norm = normalizeGradeKey(g);
      if (norm && !map.has(norm)) map.set(norm, formatGradeLabel(g) || g.trim());
    };
    if (headTeacher) {
      learnerDocs.forEach((d) => {
        if (!isLearnerArchived(d.body) && d.body?.grade) add(String(d.body.grade));
      });
      assignEntries.forEach((e) => add(e.grade));
      ['Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'].forEach(add);
    } else {
      assignEntries.forEach((e) => add(e.grade));
      if (profile?.cgrade) add(String(profile.cgrade));
      if (map.size === 0) {
        ['Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'].forEach(add);
      }
    }
    return sortGrades(Array.from(map.values()));
  }, [headTeacher, learnerDocs, assignEntries, profile?.cgrade]);

  const subjectOptions = useMemo(() => {
    if (!grade || grade === 'All') {
      return ['MAT', 'ENG', 'KIS', 'INT', 'SCT', 'SST', 'CRE', 'CAS', 'AGR', 'PRE'];
    }
    const assigned = assignEntries.find(
      (e) => normalizeGradeKey(e.grade) === normalizeGradeKey(grade)
    );
    if (!headTeacher && assigned && assigned.subjects.length > 0) {
      return assigned.subjects;
    }
    const cbc = getSubjectsForGrade(grade, markDocs);
    return Array.from(new Set([...(assigned?.subjects ?? []), ...cbc]));
  }, [grade, assignEntries, headTeacher, markDocs]);

  const activeLearners = useMemo<LearnerOption[]>(() => {
    return learnerDocs
      .filter((d) => !isLearnerArchived(d.body))
      .map((d) => ({
        id: getLearnerIdFromPath(d.path, d.body),
        name: String(d.body?.name ?? 'Learner'),
        adm: String(d.body?.adm ?? ''),
        grade: formatGradeLabel(d.body?.grade ?? ''),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [learnerDocs]);

  const filteredLearnersForPicker = useMemo(() => {
    const q = learnerQuery.trim().toLowerCase();
    return activeLearners.filter((lr) => {
      if (grade && grade !== 'All' && lr.grade && !gradesMatch(lr.grade, grade)) {
        return false;
      }
      if (!q) return true;
      return (
        lr.name.toLowerCase().includes(q) ||
        lr.adm.toLowerCase().includes(q) ||
        lr.grade.toLowerCase().includes(q)
      );
    });
  }, [activeLearners, grade, learnerQuery]);

  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'ended'>('all');

  const parsedSessions = useMemo<LiveClassRecord[]>(() => {
    return liveDocs
      .map((doc) => parseLiveClassDoc(doc))
      .sort((a, b) => b.ts - a.ts);
  }, [liveDocs]);

  const activeSessions = useMemo(
    () => parsedSessions.filter((s) => s.active),
    [parsedSessions]
  );

  const pastSessions = useMemo(
    () => parsedSessions.filter((s) => !s.active),
    [parsedSessions]
  );

  const totalJoinedActive = useMemo(
    () => activeSessions.reduce((sum, s) => sum + s.joined.length, 0),
    [activeSessions]
  );

  // Auto-open the whiteboard for an active whiteboard lesson started by this teacher
  useEffect(() => {
    if (expandedBoardId) return;
    const myBoard = activeSessions.find(
      (s) => s.mode === 'whiteboard' && (!profile || s.teacher === profile.id)
    );
    if (myBoard) {
      setExpandedBoardId(myBoard.id);
    }
  }, [activeSessions, expandedBoardId, profile]);

  // Poll every 6s while an active session exists so "who joined" stays up to date
  useEffect(() => {
    if (activeSessions.length === 0) return;
    const timer = window.setInterval(() => {
      void refetch();
    }, 6000);
    return () => window.clearInterval(timer);
  }, [activeSessions.length, refetch]);

  const openModal = () => {
    const firstGrade = gradeOptions[0] ?? 'Grade 4';
    const subs = getSubjectsForGrade(firstGrade, markDocs);
    const assignedFirst = assignEntries.find(
      (e) => normalizeGradeKey(e.grade) === normalizeGradeKey(firstGrade)
    );
    setTitle('');
    setGrade(firstGrade);
    setSubject(assignedFirst?.subjects[0] ?? subs[0] ?? 'MAT');
    setMode('inapp');
    setLink('');
    setSelectedLearnerIds([]);
    setLearnerPickerOpen(false);
    setLearnerQuery('');
    setModalOpen(true);
  };

  const toggleLearnerId = (id: string) => {
    setSelectedLearnerIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleStartLiveClass = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!profile) return;

    if (!title.trim()) {
      showError('Enter a lesson title.');
      return;
    }

    let safeUrl = '';
    if (mode === 'video') {
      const validated = getSafeLiveLink(link);
      if (!validated) {
        showError('Enter a valid https:// or http:// video meeting link.');
        return;
      }
      safeUrl = validated;
    }

    setSaving(true);
    try {
      const uid =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID().slice(0, 12)
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const id = `lv_${uid}`;
      const path = `live/${id}`;
      const now = Date.now();

      await saveDoc(path, {
        id,
        title: title.trim(),
        subject: subject || 'General',
        grade: grade || 'All',
        ids: selectedLearnerIds,
        active: true,
        link: mode === 'video' ? safeUrl : '',
        mode,
        strokes: [],
        teacher: profile.id,
        tname: profile.name || profile.username,
        ts: now,
      });

      showSuccess('Live class started.');
      setModalOpen(false);
      if (mode === 'whiteboard') {
        setExpandedBoardId(id);
      } else if (mode === 'inapp') {
        setActiveMeetSession({
          path,
          id,
          title: title.trim(),
          subject: subject || 'General',
          grade: grade || 'All',
          ids: selectedLearnerIds,
          active: true,
          link: '',
          mode: 'inapp',
          strokes: [],
          teacher: profile.id,
          tname: profile.name || profile.username,
          ts: now,
          joined: [],
        });
      }
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWhiteboardStrokes = useCallback(
    async (sessionPath: string, strokes: WhiteboardStroke[]) => {
      await saveDoc(sessionPath, { strokes });
    },
    []
  );

  const handleEndLesson = async (session: LiveClassRecord) => {
    setEndingId(session.id);
    try {
      await saveDoc(session.path, {
        active: false,
        endedAt: Date.now(),
      });
      if (expandedBoardId === session.id) {
        setExpandedBoardId(null);
      }
      showSuccess(`Ended "${session.title}".`);
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setEndingId(null);
    }
  };

  const handleDeleteSession = async (session: LiveClassRecord) => {
    if (!activeSchoolId) return;
    setDeletingPath(session.path);
    const rawDoc = liveDocs.find((d) => d.path === session.path)?.body;
    try {
      const { error } = await supabase
        .from('docs')
        .delete()
        .eq('school', activeSchoolId)
        .eq('path', session.path);
      if (error) throw error;
      setConfirmDeleteSession(null);
      if (rawDoc) {
        showSuccess('Lesson removed.', {
          actionLabel: 'Undo',
          onAction: () => {
            void saveDoc(session.path, rawDoc).then(() => refetch());
          },
        });
      } else {
        showSuccess('Lesson removed.');
      }
      await refetch();
    } catch (err) {
      showError(err);
    } finally {
      setDeletingPath(null);
    }
  };

  const handleManualRefresh = async () => {
    setRefreshingJoined(true);
    try {
      await refetch();
    } finally {
      setRefreshingJoined(false);
    }
  };

  // [12] Render in-app Meet-style live classroom when active
  if (activeMeetSession && profile) {
    return (
      <LiveMeetRoom
        roomId={activeMeetSession.id}
        roomTitle={activeMeetSession.title}
        subjectLabel={activeMeetSession.subject}
        userName={profile.name || profile.username || 'Teacher'}
        userId={profile.id}
        role="teacher"
        onLeave={() => setActiveMeetSession(null)}
        onEndForAll={async () => {
          await handleEndLesson(activeMeetSession);
          setActiveMeetSession(null);
        }}
      />
    );
  }

  return (
    <M3PullToRefresh onRefresh={refetch}>
      <div className="space-y-4 pb-20">
        {/* One row of filter chips */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {(
            [
              { id: 'all', label: 'All', count: parsedSessions.length },
              { id: 'active', label: 'Live', count: activeSessions.length },
              { id: 'ended', label: 'Past', count: pastSessions.length },
            ] as const
          ).map((chip) => (
            <Chip
              key={chip.id}
              selected={statusFilter === chip.id}
              onClick={() => setStatusFilter(chip.id)}
              count={chip.count}
            >
              {chip.label}
            </Chip>
          ))}
        </div>

        {/* Summary row */}
        <StatGrid>
          <StatTile icon={Radio} label="Active now" value={activeSessions.length} />
          <StatTile icon={Users} label="Joined learners" value={totalJoinedActive} />
          <StatTile icon={Video} label="Past lessons" value={pastSessions.length} />
        </StatGrid>

        {liveError && (
          <QueryErrorBanner
            error={liveError}
            title="Could not load live classes"
            onRetry={() => void refetch()}
          />
        )}

        {loading ? (
          <Skeleton variant="listRow" count={3} />
        ) : (
          <>
            {/* Active Lessons Section */}
            {statusFilter !== 'ended' && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3
                  className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                  style={{ fontFamily: 'var(--font-head)' }}
                >
                  Active lessons ({activeSessions.length})
                </h3>
                {activeSessions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleManualRefresh()}
                    disabled={refreshingJoined}
                    className="btn-tonal min-h-[48px] px-3.5 text-xs inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{refreshingJoined ? 'Refreshing...' : 'Refresh attendees'}</span>
                  </button>
                )}
              </div>

              {activeSessions.length === 0 ? (
                <EmptyState
                  icon={Video}
                  title="No active live class right now"
                  description="Tap + to launch a video meeting link or interactive whiteboard."
                />
              ) : (
                <div className="space-y-4">
                  {activeSessions.map((session) => {
                    const canManage = headTeacher || session.teacher === profile?.id;
                    const boardOpen = expandedBoardId === session.id;
                    const targetLabel =
                      session.ids.length > 0
                        ? `${session.ids.length} selected learner${
                            session.ids.length === 1 ? '' : 's'
                          }`
                        : session.grade && session.grade !== 'All'
                        ? formatGradeLabel(session.grade)
                        : 'All grades';

                    return (
                      <GlassCard
                        key={session.path}
                        as="article"
                        padding="md"
                        className="!border-[var(--mh-ee)]/35 sm:p-5 space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <Pill tone="ee" className="inline-flex items-center gap-1">
                                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                                LIVE
                              </Pill>
                              <Pill tone="me">
                                {session.mode === 'inapp'
                                  ? 'In-app Meet'
                                  : session.mode === 'whiteboard'
                                  ? 'Whiteboard'
                                  : 'Video link'}
                              </Pill>
                              <span className="font-bold text-[var(--mh-text)]">
                                {session.subject}
                              </span>
                              <span className="text-[var(--mh-muted)]">·</span>
                              <span className="text-[var(--mh-muted)]">
                                {targetLabel}
                              </span>
                              {session.ts > 0 && (
                                <>
                                  <span className="text-[var(--mh-muted)]">·</span>
                                  <span className="text-[var(--mh-muted)] num">
                                    Started {formatLiveTimestamp(session.ts)}
                                  </span>
                                </>
                              )}
                            </div>

                            <h4
                              className="text-lg font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words"
                              style={{ fontFamily: 'var(--font-head)' }}
                            >
                              {session.title}
                            </h4>

                            <p className="text-xs text-[var(--mh-muted)]">
                              Host: {session.tname}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {session.mode === 'inapp' && (
                              <button
                                type="button"
                                onClick={() => setActiveMeetSession(session)}
                                className="btn-primary min-h-[48px] px-4 !rounded-[14px] text-xs inline-flex items-center gap-1.5"
                              >
                                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Enter live room</span>
                              </button>
                            )}

                            {session.mode === 'video' && session.link && (
                              <a
                                href={session.link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-primary min-h-[48px] px-4 !rounded-[14px] text-xs inline-flex items-center gap-1.5"
                              >
                                <span>Open video link</span>
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              </a>
                            )}

                            {session.mode === 'whiteboard' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedBoardId(boardOpen ? null : session.id)
                                }
                                className="btn-tonal min-h-[48px] px-4 text-xs inline-flex items-center gap-1.5"
                              >
                                <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{boardOpen ? 'Hide whiteboard' : 'Open whiteboard'}</span>
                              </button>
                            )}

                            {canManage && (
                              <button
                                type="button"
                                disabled={endingId === session.id}
                                onClick={() => void handleEndLesson(session)}
                                className="min-h-[48px] px-4 rounded-[14px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 active:opacity-90"
                                style={{ fontFamily: 'var(--font-head)' }}
                              >
                                <StopCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{endingId === session.id ? 'Ending...' : 'End lesson'}</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Who Joined */}
                        <div className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/70 px-3.5 py-2.5 space-y-1.5">
                          <div className="flex items-center gap-2 text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                            <Users className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                            <span>Who joined ({session.joined.length})</span>
                          </div>
                          {session.joined.length === 0 ? (
                            <p className="text-xs text-[var(--mh-muted)]">
                              Waiting for learners to join...
                            </p>
                          ) : (
                            <p className="text-xs text-[var(--mh-text)] leading-relaxed">
                              {session.joined
                                .map((j) =>
                                  j.grade ? `${j.name} (${j.grade})` : j.name
                                )
                                .join(' · ')}
                            </p>
                          )}
                        </div>

                        {/* Interactive Whiteboard */}
                        {session.mode === 'whiteboard' && boardOpen && (
                          <div className="pt-1">
                            <LiveWhiteboard
                              strokes={session.strokes}
                              readOnly={!canManage}
                              onSaveStrokes={(nextStrokes) =>
                                handleSaveWhiteboardStrokes(session.path, nextStrokes)
                              }
                            />
                          </div>
                        )}
                      </GlassCard>
                    );
                  })}
                </div>
              )}
            </section>
            )}

            {/* Past / Ended Lessons */}
            {statusFilter !== 'active' && pastSessions.length > 0 && (
              <section className="space-y-3 pt-2">
                <h3
                  className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                  style={{ fontFamily: 'var(--font-head)' }}
                >
                  Past lessons ({pastSessions.length})
                </h3>
                <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]">
                  {pastSessions.map((session) => {
                    const canDelete = headTeacher || session.teacher === profile?.id;
                    const viewingPastBoard = expandedBoardId === session.id;

                    return (
                      <GlassCard
                        key={session.path}
                        as="article"
                        padding="md"
                        className="min-w-0 space-y-3 flex flex-col justify-between"
                      >
                        <div className="space-y-1">
                          <p className="text-xs text-[var(--mh-muted)] num">
                            {[
                              'Ended',
                              session.mode === 'whiteboard' ? 'Whiteboard' : 'Video link',
                              session.grade ? formatGradeLabel(session.grade) : null,
                              session.subject,
                              session.ts ? formatLiveTimestamp(session.ts) : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          <h4
                            className="text-base font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words"
                            style={{ fontFamily: 'var(--font-head)' }}
                          >
                            {session.title}
                          </h4>
                          <p className="text-xs text-[var(--mh-muted)]">
                            {session.tname} · {session.joined.length} joined
                          </p>
                        </div>

                        {viewingPastBoard && session.mode === 'whiteboard' && (
                          <LiveWhiteboard strokes={session.strokes} readOnly />
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--mh-line)]">
                          {session.mode === 'whiteboard' && session.strokes.length > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedBoardId(viewingPastBoard ? null : session.id)
                              }
                              className="btn-tonal min-h-[48px] px-3.5 text-xs"
                            >
                              {viewingPastBoard ? 'Hide board' : 'View whiteboard'}
                            </button>
                          ) : (
                            <span />
                          )}

                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSession(session)}
                              aria-label={`Delete ${session.title}`}
                              className="min-h-[48px] px-3.5 rounded-[14px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] text-xs font-bold inline-flex items-center gap-1.5"
                              style={{ fontFamily: 'var(--font-head)' }}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </GlassCard>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}

        <Fab icon={Plus} label="Start live class" onClick={openModal} />

        {/* Delete confirmation bottom sheet */}
        <ConfirmSheet
          open={Boolean(confirmDeleteSession)}
          onClose={() => {
            if (!deletingPath) setConfirmDeleteSession(null);
          }}
          onConfirm={() => {
            if (confirmDeleteSession) void handleDeleteSession(confirmDeleteSession);
          }}
          title="Delete past lesson?"
          description={`Remove "${confirmDeleteSession?.title ?? 'this lesson'}" from live class history?`}
          confirmLabel="Delete"
          destructive
          busy={Boolean(deletingPath)}
        />

        {/* Start Live Class Bottom Sheet */}
        <Sheet
          open={modalOpen}
          onClose={() => {
            if (!saving) setModalOpen(false);
          }}
          title="Start live class"
          subtitle="Video link or live interactive whiteboard"
          footer={
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="btn-tonal min-h-[48px] px-4 text-xs sm:text-sm disabled:opacity-50"
              >
                Cancel
              </button>
              <SaveButton
                saving={saving}
                idleLabel="Start live class"
                savingLabel="Starting..."
                onClick={() => void handleStartLiveClass()}
              />
            </div>
          }
        >
          <form onSubmit={(e) => void handleStartLiveClass(e)} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="live-title" className="mh-label block">
                Lesson title
              </label>
              <input
                id="live-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Grade 6 Mathematics Revision"
                className="w-full"
              />
            </div>

            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
              <div className="space-y-1.5 min-w-0">
                <label htmlFor="live-grade" className="mh-label block">
                  Grade
                </label>
                <select
                  id="live-grade"
                  value={grade}
                  onChange={(e) => {
                    setGrade(e.target.value);
                    setSelectedLearnerIds([]);
                  }}
                  className="w-full"
                >
                  {gradeOptions.map((g) => (
                    <option key={g} value={g}>
                      {formatGradeLabel(g)}
                    </option>
                  ))}
                  <option value="All">All grades</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="live-subject" className="mh-label block">
                  Subject
                </label>
                <select
                  id="live-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full"
                >
                  {subjectOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  <option value="General">General</option>
                </select>
              </div>
            </div>

            {/* Optional Learners Picker */}
            <div className="space-y-2 rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Specific learners (optional)
                  </p>
                  <p className="text-[11px] text-[var(--mh-muted)]">
                    {selectedLearnerIds.length === 0
                      ? `All learners in ${
                          grade === 'All' ? 'the school' : formatGradeLabel(grade)
                        } can join`
                      : `${selectedLearnerIds.length} learner${
                          selectedLearnerIds.length === 1 ? '' : 's'
                        } selected`}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedLearnerIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedLearnerIds([])}
                      className="min-h-[48px] px-2.5 text-xs font-bold text-[var(--mh-be)]"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLearnerPickerOpen((v) => !v)}
                    className="btn-tonal min-h-[48px] px-3 text-xs"
                  >
                    {learnerPickerOpen ? 'Hide list' : 'Select learners'}
                  </button>
                </div>
              </div>

              {learnerPickerOpen && (
                <div className="space-y-2 pt-1">
                  <div className="relative">
                    <Search
                      className="pointer-events-none h-4 w-4 text-[var(--mh-muted)] absolute left-3.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={learnerQuery}
                      onChange={(e) => setLearnerQuery(e.target.value)}
                      placeholder="Search learner name or admission no..."
                      className="w-full !pl-10 !text-xs"
                    />
                  </div>
                  <div className="max-h-48 overflow-y-auto divide-y divide-[var(--mh-line)] rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)]">
                    {filteredLearnersForPicker.length === 0 ? (
                      <p className="p-3 text-xs text-[var(--mh-muted)]">
                        No matching learners found.
                      </p>
                    ) : (
                      filteredLearnersForPicker.map((lr) => {
                        const checked = selectedLearnerIds.includes(lr.id);
                        return (
                          <button
                            key={lr.id}
                            type="button"
                            onClick={() => toggleLearnerId(lr.id)}
                            className="w-full min-h-[48px] px-3 py-2 flex items-center justify-between gap-2 text-left text-xs active:bg-[var(--mh-bg)]"
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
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
                              <span className="truncate font-semibold text-[var(--mh-text)]">
                                {lr.name}
                              </span>
                            </span>
                            <span className="text-[11px] text-[var(--mh-muted)] shrink-0">
                              {[lr.adm, lr.grade].filter(Boolean).join(' · ')}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* [12] Mode Selection: In-app Meet room, Whiteboard, or Video link */}
            <div className="space-y-1.5">
              <span className="mh-label block">Class mode</span>
              <div className="flex flex-wrap gap-2">
                <Chip
                  selected={mode === 'inapp'}
                  onClick={() => setMode('inapp')}
                  className="flex-1 justify-center"
                >
                  <Radio className="h-4 w-4" aria-hidden="true" />
                  <span>In-app Meet</span>
                </Chip>
                <Chip
                  selected={mode === 'whiteboard'}
                  onClick={() => setMode('whiteboard')}
                  className="flex-1 justify-center"
                >
                  <PenTool className="h-4 w-4" aria-hidden="true" />
                  <span>Whiteboard</span>
                </Chip>
                <Chip
                  selected={mode === 'video'}
                  onClick={() => setMode('video')}
                  className="flex-1 justify-center"
                >
                  <Video className="h-4 w-4" aria-hidden="true" />
                  <span>Video link</span>
                </Chip>
              </div>
            </div>

            {mode === 'inapp' ? (
              <div className="rounded-[14px] border border-[var(--mh-primary)]/20 bg-[var(--mh-me-bg)] px-3.5 py-2.5 text-xs text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-start gap-2">
                <CheckSquare className="h-4 w-4 shrink-0 mt-0.5 text-[var(--mh-primary)]" aria-hidden="true" />
                <span>
                  Launches the in-app WebRTC live classroom with voice audio, optional learner cameras, PPTX/PDF slide sharing, raise-hand queue, and live in-class quizzes.
                </span>
              </div>
            ) : mode === 'video' ? (
              <div className="space-y-1.5">
                <label htmlFor="live-link" className="mh-label block">
                  Video meeting link
                </label>
                <input
                  id="live-link"
                  type="url"
                  required
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className="w-full"
                />
              </div>
            ) : (
              <div className="rounded-[14px] border border-[var(--mh-primary)]/20 bg-[var(--mh-me-bg)] px-3.5 py-2.5 text-xs text-[var(--mh-navy)] dark:text-[var(--mh-text)] flex items-start gap-2">
                <CheckSquare className="h-4 w-4 shrink-0 mt-0.5 text-[var(--mh-primary)]" aria-hidden="true" />
                <span>
                  A live whiteboard will launch right away. Your drawings save every 2
                  seconds so learners see updates in real time.
                </span>
              </div>
            )}
          </form>
        </Sheet>
      </div>
    </M3PullToRefresh>
  );
}
