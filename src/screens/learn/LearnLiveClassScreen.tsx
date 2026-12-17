import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  PenTool,
  Radio,
  RefreshCw,
  Video,
} from 'lucide-react';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { LiveMeetRoom } from '../../components/live/LiveMeetRoom';
import { LiveWhiteboard } from '../../components/live/LiveWhiteboard';
import { EmptyState, GlassCard, Pill, Skeleton } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import {
  formatLiveTimestamp,
  isLiveClassForLearner,
  parseLiveClassDoc,
  recordLearnerJoin,
  type LiveClassRecord,
} from '../../lib/liveClassHelpers';
import { supabase } from '../../lib/supabase';
import { formatGradeLabel } from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

export function LearnLiveClassScreen() {
  const { profile, activeSchoolId } = useAuth();
  const {
    docs: liveDocs,
    loading,
    error: liveError,
    refetch,
  } = useDocs('live');

  const [joinedBoardPath, setJoinedBoardPath] = useState<string | null>(null);
  // [12] Active Google Meet-style WebRTC classroom joined by learner
  const [activeMeetSession, setActiveMeetSession] = useState<LiveClassRecord | null>(
    null
  );
  const [boardDoc, setBoardDoc] = useState<DocRecord<Record<string, unknown>> | null>(
    null
  );
  const [boardRefreshing, setBoardRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const activeLessons = useMemo<LiveClassRecord[]>(() => {
    return liveDocs
      .map((doc) => parseLiveClassDoc(doc))
      .filter((session) => isLiveClassForLearner(session, profile))
      .sort((a, b) => b.ts - a.ts);
  }, [liveDocs, profile]);

  // Refresh active lessons list periodically while browsing
  useEffect(() => {
    if (joinedBoardPath || activeMeetSession) return;
    const timer = window.setInterval(() => {
      void refetch();
    }, 6000);
    return () => window.clearInterval(timer);
  }, [joinedBoardPath, activeMeetSession, refetch]);

  const fetchBoardSnapshot = useCallback(
    async (docPath: string, showSpinner = false) => {
      if (!activeSchoolId || !docPath) return;
      if (showSpinner) setBoardRefreshing(true);
      try {
        const { data, error } = await supabase
          .from('docs')
          .select('school, path, coll, body, updated_at')
          .eq('school', activeSchoolId)
          .eq('path', docPath)
          .maybeSingle();

        if (!error && data) {
          setBoardDoc(data as DocRecord<Record<string, unknown>>);
          setLastSyncedAt(Date.now());
        }
      } finally {
        if (showSpinner) setBoardRefreshing(false);
      }
    },
    [activeSchoolId]
  );

  // Poll the active whiteboard every 3 seconds while open
  useEffect(() => {
    if (!joinedBoardPath) return;
    void fetchBoardSnapshot(joinedBoardPath, true);
    const timer = window.setInterval(() => {
      void fetchBoardSnapshot(joinedBoardPath, false);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [joinedBoardPath, fetchBoardSnapshot]);

  const handleJoinWhiteboard = (session: LiveClassRecord) => {
    const rawDoc = liveDocs.find((d) => d.path === session.path) ?? null;
    setBoardDoc(rawDoc);
    setJoinedBoardPath(session.path);
    setLastSyncedAt(Date.now());
    void recordLearnerJoin(activeSchoolId, session.path, profile);
  };

  // [12] Join in-app Google Meet-style WebRTC classroom
  const handleJoinInApp = (session: LiveClassRecord) => {
    setActiveMeetSession(session);
    void recordLearnerJoin(activeSchoolId, session.path, profile);
  };

  const handleJoinVideo = (session: LiveClassRecord) => {
    void recordLearnerJoin(activeSchoolId, session.path, profile);
  };

  // [12] In-App Meet View (WebRTC audio/camera, synced slides, chat, raise hand, live quiz)
  if (activeMeetSession && profile) {
    return (
      <LiveMeetRoom
        roomId={activeMeetSession.id}
        roomTitle={activeMeetSession.title}
        subjectLabel={activeMeetSession.subject}
        userName={profile.name || profile.username || 'Learner'}
        userId={profile.id}
        role="learner"
        onLeave={() => {
          setActiveMeetSession(null);
          void refetch();
        }}
      />
    );
  }

  // Read-only Whiteboard View
  if (joinedBoardPath) {
    const activeRecord = boardDoc
      ? parseLiveClassDoc(boardDoc)
      : activeLessons.find((s) => s.path === joinedBoardPath) ?? null;

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                setJoinedBoardPath(null);
                setBoardDoc(null);
                void refetch();
              }}
              className="btn-tonal !min-h-[48px] !px-3.5 !text-xs inline-flex items-center gap-1.5 shrink-0"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Classes</span>
            </button>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                {activeRecord?.title ?? 'Live whiteboard'}
              </h2>
              {activeRecord && (
                <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">
                  {[
                    activeRecord.subject,
                    activeRecord.grade ? formatGradeLabel(activeRecord.grade) : null,
                    activeRecord.tname,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          </div>

          {activeRecord && (
            <Pill tone={activeRecord.active ? 'ee' : 'ae'}>
              <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{activeRecord.active ? 'LIVE' : 'Lesson ended'}</span>
            </Pill>
          )}
        </div>

        {activeRecord && !activeRecord.active && (
          <GlassCard
            padding="sm"
            role="status"
            className="!bg-[var(--mh-ae-bg)] px-4 py-3 text-xs font-semibold text-[var(--mh-ae)]"
          >
            This live lesson has been ended by {activeRecord.tname}. You can review the
            final board below or go back to your classes list.
          </GlassCard>
        )}

        <LiveWhiteboard
          strokes={activeRecord?.strokes ?? []}
          readOnly
          refreshing={boardRefreshing}
          lastSyncedAt={lastSyncedAt}
          onManualRefresh={() => void fetchBoardSnapshot(joinedBoardPath, true)}
        />
      </div>
    );
  }

  // Active Lessons List View
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="mh-label">
          Active lessons for{' '}
          {profile?.cgrade ? formatGradeLabel(profile.cgrade) : 'your class'}
        </p>

        <button
          type="button"
          onClick={() => void refetch()}
          className="btn-tonal !min-h-[48px] !px-4 !text-xs inline-flex items-center gap-1.5"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {liveError && (
        <QueryErrorBanner
          error={liveError}
          title="Could not load live classes"
          onRetry={() => void refetch()}
        />
      )}

      {loading ? (
        <Skeleton variant="card" count={2} />
      ) : activeLessons.length === 0 ? (
        <EmptyState
          icon={Video}
          title="No active live classes right now"
          description="When your teacher starts an in-app Meet class, video lesson, or live whiteboard for your grade, it will appear here."
        />
      ) : (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]">
          {activeLessons.map((session) => (
            <GlassCard
              key={session.path}
              as="article"
              padding="md"
              className="flex flex-col justify-between gap-4 border-[#0b6e47]/30"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Pill tone="ee">
                    <Radio className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>LIVE</span>
                  </Pill>
                  <span className="font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {session.mode === 'inapp'
                      ? 'In-app Meet'
                      : session.mode === 'whiteboard'
                        ? 'Whiteboard'
                        : 'Video link'}
                  </span>
                  <span className="text-[var(--mh-muted)]">·</span>
                  <span className="font-semibold text-[var(--mh-muted)]">
                    {session.subject}
                  </span>
                  {session.grade && (
                    <>
                      <span className="text-[var(--mh-muted)]">·</span>
                      <span className="font-semibold text-[var(--mh-muted)]">
                        {session.grade === 'All'
                          ? 'All grades'
                          : formatGradeLabel(session.grade)}
                      </span>
                    </>
                  )}
                </div>

                <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words font-[var(--font-head)]">
                  {session.title}
                </h3>

                <p className="text-xs font-semibold text-[var(--mh-muted)] num">
                  {[
                    `Teacher: ${session.tname}`,
                    session.ts ? `Started ${formatLiveTimestamp(session.ts)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>

              <div className="pt-2 border-t border-[var(--mh-line)]">
                {session.mode === 'inapp' ? (
                  <button
                    type="button"
                    onClick={() => handleJoinInApp(session)}
                    className="btn-primary w-full !min-h-[48px] !px-4 inline-flex items-center justify-center gap-2"
                  >
                    <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Join live class</span>
                  </button>
                ) : session.mode === 'video' && session.link ? (
                  <a
                    href={session.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => handleJoinVideo(session)}
                    className="btn-primary w-full !min-h-[48px] !px-4 inline-flex items-center justify-center gap-2"
                  >
                    <span>Join</span>
                    <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleJoinWhiteboard(session)}
                    className="btn-primary w-full !min-h-[48px] !px-4 inline-flex items-center justify-center gap-2"
                  >
                    <PenTool className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Join whiteboard</span>
                  </button>
                )}
              </div>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
