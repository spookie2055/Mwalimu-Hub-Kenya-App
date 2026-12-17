import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  BookOpenCheck,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  ExternalLink,
  PlayCircle,
  Sparkles,
} from 'lucide-react';
import { DocumentScannerModal } from '../../components/learn/DocumentScannerModal';
import { TestRunner } from '../../components/learn/TestRunner';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import {
  EmptyState,
  GlassCard,
  Pill,
  Skeleton,
  StatGrid,
  StatTile,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLowData } from '../../context/LowDataContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { trackAnalyticsEvent } from '../../lib/analyticsTracker';
import { saveDoc } from '../../lib/docs';
import { normalizeFormConfig } from '../../lib/formQuizTypes';
import { getDueLabel, getSafeExternalUrl, parseDateMs } from '../../lib/learnHelpers';
import { gradesMatch } from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';

const PAGE_SIZE = 15;

export function LearnAssignmentsScreen() {
  const { profile } = useAuth();
  const { prefersReducedMotion } = useLowData();
  const { showError, showSuccess } = useToast();
  const { docs: assignmentDocs, loading, refetch } = useDocs('assignments');
  const { docs: submissionDocs, refetch: refetchSubs } = useDocs('submissions');

  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeAssignment, setActiveAssignment] = useState<{
    doc: DocRecord<Record<string, unknown>>;
    testId?: string;
    title: string;
    priorSub?: DocRecord<Record<string, unknown>> | null;
  } | null>(null);

  const [scanTarget, setScanTarget] = useState<{
    doc: DocRecord<Record<string, unknown>>;
    asgId: string;
    title: string;
    subj: string | null;
    priorSub?: DocRecord<Record<string, unknown>> | null;
  } | null>(null);
  const [submittingScan, setSubmittingScan] = useState(false);

  const mySubmissionsMap = useMemo(() => {
    const map = new Map<string, DocRecord<Record<string, unknown>>>();
    const candidateIds = new Set(
      [profile?.id, profile?.learner_id].filter((v): v is string => Boolean(v))
    );
    for (const sub of submissionDocs) {
      const sb = sub.body ?? {};
      const subLearnerId = sb.learnerId ? String(sb.learnerId) : '';
      if (subLearnerId && !candidateIds.has(subLearnerId)) continue;
      const asgId = String(sb.assignmentId ?? '');
      if (asgId) map.set(asgId, sub);
    }
    return map;
  }, [submissionDocs, profile?.id, profile?.learner_id]);

  // [10] [11] Relevant assignments matching learner grade (allowedGrades or grade)
  const relevantAssignments = useMemo(() => {
    const myGrade = profile?.cgrade;
    return [...assignmentDocs]
      .filter((doc) => {
        if (!myGrade) return true;
        const b = doc.body ?? {};
        const allowed = Array.isArray(b.allowedGrades)
          ? (b.allowedGrades as unknown[]).map(String).filter(Boolean)
          : b.grade
          ? [String(b.grade)]
          : [];
        if (allowed.length === 0) return true;
        return allowed.some((g) => gradesMatch(g, myGrade));
      })
      .sort((a, b) => {
        const ma = parseDateMs(a.body?.due) ?? Number.MAX_SAFE_INTEGER;
        const mb = parseDateMs(b.body?.due) ?? Number.MAX_SAFE_INTEGER;
        return ma - mb;
      });
  }, [assignmentDocs, profile?.cgrade]);

  const pagedAssignments = useMemo(
    () => relevantAssignments.slice(0, visibleCount),
    [relevantAssignments, visibleCount]
  );

  const handleScanSubmit = async ({ pages, notes }: { pages: string[]; notes: string }) => {
    if (!scanTarget || !profile) return;
    setSubmittingScan(true);
    try {
      const asgBody = scanTarget.doc.body ?? {};
      const maxScore = Math.max(
        1,
        Number(asgBody.totalMarks ?? asgBody.maxScore ?? 20) || 20
      );
      const learnerKey = profile.id;
      const subPath = `submissions/sub_${scanTarget.asgId}__${learnerKey}`;

      await saveDoc(subPath, {
        assignmentId: scanTarget.asgId,
        title: scanTarget.title,
        subj: scanTarget.subj ?? '',
        mode: 'scan',
        learnerId: profile.id,
        learnerDocId: profile.learner_id ?? null,
        learnerName: profile.name || profile.username || 'Learner',
        grade: profile.cgrade ?? '',
        scannedPages: pages,
        writtenNotes: notes,
        attempts: Number(scanTarget.priorSub?.body?.attempts ?? 0) + 1,
        maxScore,
        totalScore: Number(scanTarget.priorSub?.body?.totalScore ?? 0),
        percentage: Number(scanTarget.priorSub?.body?.percentage ?? 0),
        released: false,
        submittedAt: new Date().toISOString(),
      });

      trackAnalyticsEvent({
        type: 'assessment_submit',
        feature: 'assignment_scan_submit',
        label: scanTarget.title,
        flushImmediately: true,
      });

      showSuccess('Scanned work uploaded and submitted to your teacher.');
      setScanTarget(null);
      await refetchSubs();
    } catch (err) {
      showError(err);
    } finally {
      setSubmittingScan(false);
    }
  };

  if (activeAssignment) {
    return (
      <TestRunner
        testId={activeAssignment.testId}
        assignmentDoc={activeAssignment.doc}
        priorSubmission={activeAssignment.priorSub}
        title={activeAssignment.title}
        onClose={() => setActiveAssignment(null)}
        onSubmitted={() => {
          void Promise.all([refetch(), refetchSubs()]);
        }}
      />
    );
  }

  return (
    <M3PullToRefresh onRefresh={() => Promise.all([refetch(), refetchSubs()])}>
      <div className="space-y-4">
        <p className="mh-label">Sorted by due date</p>

        {!loading && relevantAssignments.length > 0 && (
          <StatGrid>
            <StatTile
              icon={ClipboardList}
              label="Assigned"
              value={relevantAssignments.length}
            />
            <StatTile
              icon={PlayCircle}
              label="Quizzes & forms"
              value={
                relevantAssignments.filter((d) =>
                  Boolean(d.body?.testId || normalizeFormConfig(d.body?.formConfig))
                ).length
              }
              gradientClass="bg-gradient-to-b from-[#0b6e47] to-[#085235]"
            />
          </StatGrid>
        )}

        {loading ? (
          <Skeleton variant="card" count={3} />
        ) : relevantAssignments.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="No assignments yet"
            description="Homework, written tasks, and online quizzes assigned to your grade will appear here."
          />
        ) : (
          <div className="space-y-3">
            {pagedAssignments.map((doc) => {
              const body = doc.body ?? {};
              const asgId = doc.path.replace(/^assignments\//, '');
              const title = String(body.title ?? 'Untitled assignment');
              const rawSubj = body.subj ?? body.subject;
              const subj = rawSubj ? String(rawSubj) : null;
              const rawDesc = body.text ?? body.desc ?? body.description ?? body.instructions;
              const desc = rawDesc ? String(rawDesc) : null;
              const due = getDueLabel(body.due);
              const dueMs = parseDateMs(body.due);
              const testId = body.testId ? String(body.testId) : undefined;
              const formCfg = normalizeFormConfig(body.formConfig);
              const safeUrl = getSafeExternalUrl(body.url);
              const priorSub = mySubmissionsMap.get(asgId) ?? null;
              const hasSubmitted = Boolean(priorSub);
              const released = priorSub?.body?.released === true;
              const scannedPages = Array.isArray(priorSub?.body?.scannedPages)
                ? (priorSub.body.scannedPages as unknown[]).filter(
                    (x): x is string => typeof x === 'string' && x.startsWith('data:image/')
                  )
                : [];

              const nearDeadline =
                !hasSubmitted &&
                ((dueMs !== null && dueMs - Date.now() <= 48 * 3_600_000) || due.urgent);

              const maxAttempts = formCfg?.maxAttempts ?? 1;
              const usedAttempts = Number(priorSub?.body?.attempts ?? 0);
              const canRetake =
                formCfg && (maxAttempts === 0 || usedAttempts < maxAttempts);
              const hasForm = Boolean(formCfg || testId);
              const canUploadScan = !hasForm && !released;

              return (
                <GlassCard
                  key={doc.path}
                  as="article"
                  padding="md"
                  className={`space-y-3 ${
                    nearDeadline
                      ? `border-2 border-[var(--mh-be)] ${
                          !prefersReducedMotion ? 'motion-safe:animate-pulse' : ''
                        }`
                      : ''
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {subj && <Pill tone="me">{subj}</Pill>}
                      {due.urgent ? (
                        <Pill tone="be">{due.text}</Pill>
                      ) : (
                        <span className="font-semibold text-[var(--mh-muted)]">
                          {due.text}
                        </span>
                      )}
                      {hasSubmitted && (
                        <Pill tone="ee" className="inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          <span>Submitted</span>
                        </Pill>
                      )}
                      {scannedPages.length > 0 && (
                        <Pill tone="primary" className="num">
                          {scannedPages.length} scanned page{scannedPages.length === 1 ? '' : 's'}
                        </Pill>
                      )}
                      {nearDeadline && !hasSubmitted && (
                        <Pill tone="be">Due soon</Pill>
                      )}
                    </div>

                    <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] break-words font-[var(--font-head)]">
                      {title}
                    </h3>
                  </div>

                  {desc && (
                    <p className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed whitespace-pre-line break-words">
                      {desc}
                    </p>
                  )}

                  {scannedPages.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                      {scannedPages.map((pUrl, idx) => (
                        <img
                          key={idx}
                          src={pUrl}
                          alt={`Submitted page ${idx + 1}`}
                          className="h-20 w-16 rounded-[10px] border border-[var(--mh-line)] bg-white object-cover shrink-0"
                        />
                      ))}
                    </div>
                  )}

                  {priorSub && (
                    <div className="rounded-[12px] bg-[var(--mh-bg)]/60 px-3 py-2.5 text-xs space-y-1">
                      {released ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold text-[var(--mh-ee)] num">
                              Score released: {Number(priorSub.body?.totalScore ?? 0)} /{' '}
                              {Number(priorSub.body?.maxScore ?? 0)} (
                              {Number(priorSub.body?.percentage ?? 0)}%)
                            </span>
                            <Link
                              to="/learn/library"
                              className="inline-flex items-center gap-1 font-extrabold text-[var(--mh-primary)]"
                            >
                              <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Revision Library</span>
                            </Link>
                          </div>
                          {typeof priorSub.body?.corrections === 'string' &&
                            priorSub.body.corrections.trim() && (
                              <p className="text-[var(--mh-muted)] line-clamp-2">
                                <strong className="text-[var(--mh-text)]">Corrections: </strong>
                                {priorSub.body.corrections}
                              </p>
                            )}
                        </>
                      ) : (
                        <span className="font-semibold text-[var(--mh-muted)]">
                          Response recorded · Waiting for teacher to mark &amp; release results
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {hasForm && (!hasSubmitted || canRetake) && (
                      <button
                        type="button"
                        onClick={() =>
                          setActiveAssignment({
                            doc,
                            testId,
                            title,
                            priorSub,
                          })
                        }
                        className="btn-primary !min-h-[46px] !px-5 inline-flex items-center justify-center gap-2 text-xs sm:text-sm"
                      >
                        <PlayCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {hasSubmitted
                            ? 'Retake'
                            : formCfg?.isQuiz || testId
                            ? 'Start quiz'
                            : 'Open assignment form'}
                        </span>
                      </button>
                    )}

                    {canUploadScan && (
                      <button
                        type="button"
                        onClick={() => {
                          trackAnalyticsEvent({
                            type: 'assessment_start',
                            feature: 'assignment_scan_open',
                            label: title,
                            flushImmediately: true,
                          });
                          setScanTarget({
                            doc,
                            asgId,
                            title,
                            subj,
                            priorSub,
                          });
                        }}
                        className="btn-primary !min-h-[46px] !px-5 inline-flex items-center justify-center gap-2 text-xs sm:text-sm"
                      >
                        {hasSubmitted ? (
                          <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {hasSubmitted ? 'Re-scan / update pages' : 'Scan & upload work'}
                        </span>
                      </button>
                    )}

                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-tonal !min-h-[46px] !px-4 inline-flex items-center gap-1.5 text-xs"
                      >
                        <span>Resource link</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </GlassCard>
              );
            })}

            {relevantAssignments.length > visibleCount && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="btn-tonal !min-h-[44px] !px-5 text-xs"
                >
                  Load more ({relevantAssignments.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </div>
        )}

        {/* CamScanner Modal for Written / Takeaway Assignments */}
        <DocumentScannerModal
          open={Boolean(scanTarget)}
          onClose={() => !submittingScan && setScanTarget(null)}
          title={scanTarget?.title ?? 'Scan work'}
          subtitle={scanTarget?.subj ?? undefined}
          initialPages={
            Array.isArray(scanTarget?.priorSub?.body?.scannedPages)
              ? (scanTarget.priorSub.body.scannedPages as unknown[]).filter(
                  (x): x is string => typeof x === 'string'
                )
              : []
          }
          initialNotes={
            typeof scanTarget?.priorSub?.body?.writtenNotes === 'string'
              ? scanTarget.priorSub.body.writtenNotes
              : ''
          }
          submitting={submittingScan}
          onSubmitScan={handleScanSubmit}
        />
      </div>
    </M3PullToRefresh>
  );
}

