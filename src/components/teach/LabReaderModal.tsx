import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  HelpCircle,
  ListChecks,
  Lock,
  PlayCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { triggerFileDownload } from '../../lib/download';
import { formatShortDate, getSafeExternalUrl } from '../../lib/learnHelpers';
import { formatSubjectRoleLabel } from '../../lib/teacherRoleLabel';
import {
  downloadLabResource,
  extractBooksList,
  extractCourseCheckpoints,
  extractNavigationMode,
  extractNotesText,
  extractObjectivesList,
  extractPdfDataUrl,
  extractRevisionQuiz,
  extractTotalPages,
  formatLabSubjectLabel,
  getSubjectCoverTheme,
  getYouTubeEmbedUrl,
  isPdfExternalUrl,
  loadLabProgress,
  normalizeLabKind,
  saveLabProgress,
  type LabCourseCheckpoint,
  type LabProgressState,
  type LabQuizQuestion,
} from '../../lib/libraryHelpers';
import { formatGradeLabel } from '../../lib/teachHelpers';
import type { DocRecord } from '../../types/app';
import { GlassCard, Pill } from '../ui';
import { PdfCanvasViewer } from './PdfCanvasViewer';

interface LabReaderModalProps {
  doc: DocRecord<Record<string, unknown>>;
  learnerMode?: boolean;
  canApproveAsDos?: boolean;
  approvalBusy?: boolean;
  onToggleApproval?: () => Promise<void> | void;
  onPublishToLearners?: () => Promise<void> | void;
  onUnpublishFromLearners?: () => Promise<void> | void;
  onClose: () => void;
  onProgressChange?: () => void;
}

type ReaderTab = 'pdf' | 'video' | 'link' | 'notes';

type ActiveQuizState =
  | {
      kind: 'checkpoint';
      checkpoint: LabCourseCheckpoint;
    }
  | {
      kind: 'revision';
      title: string;
      questions: LabQuizQuestion[];
    };

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function LabReaderModal({
  doc,
  learnerMode = false,
  canApproveAsDos = false,
  approvalBusy = false,
  onToggleApproval,
  onPublishToLearners,
  onUnpublishFromLearners,
  onClose,
  onProgressChange,
}: LabReaderModalProps) {
  const { profile, activeSchoolId } = useAuth();
  const body = doc.body ?? {};
  const title = String(body.title ?? 'Untitled resource');
  const kind = normalizeLabKind(body.kind, body);
  const subj = body.subj ? String(body.subj) : '';
  const grade = body.grade ? formatGradeLabel(String(body.grade)) : '';
  const desc = typeof body.desc === 'string' ? body.desc.trim() : '';
  const notes = extractNotesText(body);
  const books = useMemo(() => extractBooksList(body.books), [body.books]);
  const objectives = useMemo(() => extractObjectivesList(body.objectives), [body.objectives]);
  const mode = useMemo(() => extractNavigationMode(body), [body]);
  const checkpoints = useMemo(
    () => extractCourseCheckpoints(body.checkpoints),
    [body.checkpoints]
  );
  const revisionQuiz = useMemo(() => extractRevisionQuiz(body.revisionQuiz), [body.revisionQuiz]);

  const rawByName = body.byName ? String(body.byName) : '';
  const byName =
    profile?.role === 'student'
      ? formatSubjectRoleLabel(subj, body.byRoleLabel)
      : rawByName;
  const dateStr = body.ts ? formatShortDate(body.ts) : '';
  const isApproved = body.approved === true;
  const isSharedLearners = body.learners === true;
  const safeUrl = getSafeExternalUrl(body.url);
  const youTubeEmbedUrl = useMemo(() => getYouTubeEmbedUrl(safeUrl), [safeUrl]);
  const externalPdfUrl = useMemo(
    () => (safeUrl && !youTubeEmbedUrl && isPdfExternalUrl(safeUrl) ? safeUrl : null),
    [safeUrl, youTubeEmbedUrl]
  );
  const webLinkUrl = useMemo(
    () => (safeUrl && !youTubeEmbedUrl && !externalPdfUrl ? safeUrl : null),
    [safeUrl, youTubeEmbedUrl, externalPdfUrl]
  );
  const pdfDataUrl = useMemo(() => extractPdfDataUrl(body.file), [body.file]);
  const initialTotalPages = useMemo(
    () => extractTotalPages(body, pdfDataUrl),
    [body, pdfDataUrl]
  );
  const [detectedPdfPages, setDetectedPdfPages] = useState<number | null>(null);
  const totalPages = Math.max(initialTotalPages, detectedPdfPages ?? 1);
  const theme = useMemo(() => getSubjectCoverTheme(subj), [subj]);

  const hasPdf = Boolean(pdfDataUrl || externalPdfUrl);

  // Learner checkpoint & page progress
  const userId = profile?.learner_id || profile?.id || profile?.username || 'anon';
  const [progress, setProgress] = useState<LabProgressState>(() =>
    loadLabProgress(activeSchoolId, userId, doc.path)
  );
  const [currentPage, setCurrentPage] = useState<number>(() => {
    const loaded = loadLabProgress(activeSchoolId, userId, doc.path);
    return Math.min(Math.max(1, loaded.lastPage), Math.max(1, initialTotalPages));
  });
  const [zoom, setZoom] = useState<number>(1);
  const [previewCourseLocks, setPreviewCourseLocks] = useState<boolean>(learnerMode);

  // Available view tabs
  const availableTabs = useMemo<ReaderTab[]>(() => {
    const tabs: ReaderTab[] = [];
    if (hasPdf) tabs.push('pdf');
    if (youTubeEmbedUrl) tabs.push('video');
    if (webLinkUrl) tabs.push('link');
    if (notes || desc || books.length > 0 || objectives.length > 0 || tabs.length === 0) {
      tabs.push('notes');
    }
    return tabs;
  }, [hasPdf, youTubeEmbedUrl, webLinkUrl, notes, desc, books.length, objectives.length]);

  const [activeTab, setActiveTab] = useState<ReaderTab>(() => {
    if (pdfDataUrl || externalPdfUrl) return 'pdf';
    if (youTubeEmbedUrl) return 'video';
    if (webLinkUrl) return 'link';
    return 'notes';
  });

  const [showTileDetails, setShowTileDetails] = useState<boolean>(false);
  const [dismissedFloatingPage, setDismissedFloatingPage] = useState<number | null>(null);
  const [blockedAttemptPage, setBlockedAttemptPage] = useState<number | null>(null);
  const [pdfScrollTop, setPdfScrollTop] = useState<number>(0);
  const [scrollTriggerKey, setScrollTriggerKey] = useState<number>(0);

  // DOS reading verification state: DOS reads content first, then Publish to learners unlocks
  const [dosMaxPageRead, setDosMaxPageRead] = useState<number>(1);
  const [dosNotesReadEnd, setDosNotesReadEnd] = useState<boolean>(false);
  const [dosManualReviewed, setDosManualReviewed] = useState<boolean>(false);
  const notesScrollRef = useRef<HTMLDivElement | null>(null);

  // Quiz modal state
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuizState | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  useEffect(() => {
    const loaded = loadLabProgress(activeSchoolId, userId, doc.path);
    setProgress(loaded);
    setCurrentPage(Math.min(Math.max(1, loaded.lastPage), Math.max(1, initialTotalPages)));
    setDetectedPdfPages(null);
    setBlockedAttemptPage(null);
    setDismissedFloatingPage(null);
    setPdfScrollTop(0);
    setScrollTriggerKey(0);
    setZoom(1);
    setDosMaxPageRead(1);
    setDosNotesReadEnd(false);
    setDosManualReviewed(false);
  }, [activeSchoolId, userId, doc.path, initialTotalPages]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeQuiz) {
          setActiveQuiz(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, activeQuiz]);

  const isCourseGated =
    mode === 'course' && checkpoints.length > 0 && (learnerMode || previewCourseLocks);

  const firstUnpassedCheckpoint = useMemo(() => {
    if (!isCourseGated) return null;
    return (
      checkpoints.find((cp) => !progress.passedCheckpoints.includes(cp.id)) ?? null
    );
  }, [isCourseGated, checkpoints, progress.passedCheckpoints]);

  const maxUnlockedPage = useMemo(() => {
    if (!firstUnpassedCheckpoint) return totalPages;
    return Math.min(totalPages, firstUnpassedCheckpoint.afterPage);
  }, [firstUnpassedCheckpoint, totalPages]);

  useEffect(() => {
    if (isCourseGated && currentPage > maxUnlockedPage) {
      setCurrentPage(maxUnlockedPage);
    }
  }, [isCourseGated, currentPage, maxUnlockedPage]);

  const persistProgress = (next: LabProgressState) => {
    setProgress(next);
    saveLabProgress(activeSchoolId, userId, doc.path, next);
    onProgressChange?.();
  };

  const navigateToPage = (targetPage: number, triggerScroll = true) => {
    const clamped = Math.max(1, Math.min(totalPages, targetPage));
    if (isCourseGated && firstUnpassedCheckpoint && clamped > maxUnlockedPage) {
      setBlockedAttemptPage(clamped);
      return;
    }
    setBlockedAttemptPage(null);
    setCurrentPage(clamped);
    setDosMaxPageRead((prev) => Math.max(prev, clamped));
    if (triggerScroll) {
      setScrollTriggerKey((k) => k + 1);
    }
    setDismissedFloatingPage(null);
    persistProgress({
      ...progress,
      lastPage: clamped,
    });
  };

  const handleVisiblePageChange = (visiblePage: number) => {
    const clamped = Math.max(1, Math.min(maxUnlockedPage, visiblePage));
    setDosMaxPageRead((prev) => Math.max(prev, clamped));
    if (clamped !== currentPage) {
      setCurrentPage(clamped);
      setDismissedFloatingPage(null);
      persistProgress({
        ...progress,
        lastPage: clamped,
      });
    }
  };

  const checkNotesScrollComplete = useCallback(() => {
    const el = notesScrollRef.current;
    if (!el) return;
    if (el.scrollHeight <= el.clientHeight + 32 || el.scrollTop + el.clientHeight >= el.scrollHeight - 24) {
      setDosNotesReadEnd(true);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'notes') {
      const t = window.setTimeout(checkNotesScrollComplete, 180);
      return () => window.clearTimeout(t);
    }
  }, [activeTab, doc.path, checkNotesScrollComplete]);

  const showDosBar = Boolean(
    !learnerMode && canApproveAsDos && (onPublishToLearners || onUnpublishFromLearners || onToggleApproval)
  );
  const dosHasReadContent = useMemo(() => {
    if (dosManualReviewed) return true;
    if (activeTab === 'pdf' && hasPdf) {
      return dosMaxPageRead >= totalPages;
    }
    if (activeTab === 'notes') {
      return dosNotesReadEnd;
    }
    return false;
  }, [dosManualReviewed, activeTab, hasPdf, dosMaxPageRead, totalPages, dosNotesReadEnd]);

  const openCheckpointQuiz = (cp: LabCourseCheckpoint) => {
    setSelectedAnswers({});
    setQuizSubmitted(false);
    setActiveQuiz({ kind: 'checkpoint', checkpoint: cp });
  };

  const openRevisionQuiz = () => {
    if (!revisionQuiz) return;
    setSelectedAnswers({});
    setQuizSubmitted(false);
    setActiveQuiz({
      kind: 'revision',
      title: revisionQuiz.title,
      questions: revisionQuiz.questions,
    });
  };

  const activeQuizQuestions = useMemo(() => {
    if (!activeQuiz) return [];
    return activeQuiz.kind === 'checkpoint'
      ? activeQuiz.checkpoint.questions
      : activeQuiz.questions;
  }, [activeQuiz]);

  const allQuizAnswered =
    activeQuizQuestions.length > 0 &&
    activeQuizQuestions.every((q) => typeof selectedAnswers[q.id] === 'number');

  const quizCorrectCount = useMemo(() => {
    if (!quizSubmitted) return 0;
    return activeQuizQuestions.reduce((sum, q) => {
      return sum + (selectedAnswers[q.id] === q.correctIndex ? 1 : 0);
    }, 0);
  }, [quizSubmitted, activeQuizQuestions, selectedAnswers]);

  const checkpointPassThreshold = Math.max(
    1,
    Math.ceil(activeQuizQuestions.length * 0.6)
  );
  const quizPassed =
    quizSubmitted &&
    (activeQuiz?.kind === 'revision' || quizCorrectCount >= checkpointPassThreshold);

  const handleSubmitQuiz = () => {
    if (!activeQuiz || !allQuizAnswered) return;
    const correct = activeQuizQuestions.reduce((sum, q) => {
      return sum + (selectedAnswers[q.id] === q.correctIndex ? 1 : 0);
    }, 0);
    setQuizSubmitted(true);

    if (activeQuiz.kind === 'checkpoint') {
      const passMark = Math.max(1, Math.ceil(activeQuiz.checkpoint.questions.length * 0.6));
      if (correct >= passMark && !progress.passedCheckpoints.includes(activeQuiz.checkpoint.id)) {
        const nextPassed = [...progress.passedCheckpoints, activeQuiz.checkpoint.id];
        persistProgress({
          ...progress,
          passedCheckpoints: nextPassed,
        });
        setBlockedAttemptPage(null);
      }
    } else {
      persistProgress({
        ...progress,
        revisionScore: {
          correct,
          total: activeQuiz.questions.length,
          updatedAt: Date.now(),
        },
      });
    }
  };

  const handleContinueAfterCheckpoint = () => {
    if (!activeQuiz || activeQuiz.kind !== 'checkpoint') {
      setActiveQuiz(null);
      return;
    }
    const nextPage = Math.min(totalPages, activeQuiz.checkpoint.afterPage + 1);
    setActiveQuiz(null);
    setBlockedAttemptPage(null);
    setDismissedFloatingPage(null);
    setCurrentPage(nextPage);
    persistProgress({
      ...progress,
      lastPage: nextPage,
    });
  };

  const showCheckpointFloatingNotice = Boolean(
    activeTab === 'pdf' &&
      isCourseGated &&
      firstUnpassedCheckpoint &&
      (blockedAttemptPage !== null ||
        (currentPage === firstUnpassedCheckpoint.afterPage &&
          dismissedFloatingPage !== currentPage))
  );

  const isDownloadLockedForLearner = Boolean(
    learnerMode && isCourseGated && firstUnpassedCheckpoint !== null
  );

  if (typeof document === 'undefined') return null;

  // Smoothly fade the Title Tile out as user scrolls down through the PDF
  const tileFadeOpacity =
    activeTab === 'pdf' ? Math.max(0, Math.min(1, 1 - pdfScrollTop / 96)) : 1;
  const tileFadeTranslate =
    activeTab === 'pdf' ? Math.min(24, pdfScrollTop * 0.25) : 0;

  const organizedTitleTile = (
    <div
      style={
        activeTab === 'pdf'
          ? {
              opacity: tileFadeOpacity,
              transform: `translateY(-${tileFadeTranslate.toFixed(1)}px)`,
              pointerEvents: tileFadeOpacity < 0.08 ? 'none' : 'auto',
            }
          : undefined
      }
      className={`px-3 sm:px-4 pt-2.5 pb-2 will-change-[opacity,transform] ${
        activeTab === 'pdf' ? 'sticky left-0 w-full max-w-screen' : ''
      }`}
    >
      <div className="max-w-[1520px] mx-auto">
        <div className="rounded-[18px] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] overflow-hidden">
          <div className={`h-1.5 w-full ${theme.stripClass}`} />

          <div className="p-3 sm:p-3.5 space-y-2">
            {/* Row 1: Organized Badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              <Pill tone="primary">{formatLabSubjectLabel(subj)}</Pill>
              {grade && <Pill tone="neutral">{grade}</Pill>}
              <Pill tone="neutral">{kind}</Pill>
              {mode === 'course' && checkpoints.length > 0 && (
                <Pill tone="me">
                  Course · {checkpoints.length}{' '}
                  {checkpoints.length === 1 ? 'checkpoint' : 'checkpoints'}
                </Pill>
              )}
              {!learnerMode && (
                <Pill tone={isApproved ? (isSharedLearners ? 'ee' : 'me') : 'ae'}>
                  {isApproved
                    ? isSharedLearners
                      ? 'DOS Approved · Live'
                      : 'DOS Approved · Staff'
                    : 'Pending DOS approval'}
                </Pill>
              )}
            </div>

            {/* Row 2: Title + Meta + Expandable Details Button */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <h2
                  id="lab-reader-title"
                  className="text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug line-clamp-2 break-words font-[var(--font-head)]"
                >
                  {title}
                </h2>
                {(byName || dateStr) && (
                  <p className="text-[11px] font-bold text-[var(--mh-muted)] mt-0.5 num truncate">
                    {[byName ? `By ${byName}` : null, dateStr || null]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>

              {(desc || objectives.length > 0) && (
                <button
                  type="button"
                  onClick={() => setShowTileDetails((prev) => !prev)}
                  className="min-h-[40px] px-3 rounded-[12px] bg-[var(--mh-bg)] dark:bg-[#1b2540] border border-[var(--mh-line)] text-[11px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] inline-flex items-center gap-1 shrink-0"
                >
                  <ListChecks className="h-3.5 w-3.5 text-[var(--mh-ee)]" aria-hidden="true" />
                  <span>
                    {objectives.length > 0 ? `Objectives (${objectives.length})` : 'Details'}
                  </span>
                  {showTileDetails ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>

            {/* Collapsible Description & Learning Objectives inside Title Tile */}
            {showTileDetails && (desc || objectives.length > 0) && (
              <div className="pt-2 border-t border-[var(--mh-line)] space-y-2 max-h-40 overflow-y-auto">
                {desc && (
                  <p className="text-xs sm:text-sm text-[var(--mh-text)] leading-relaxed">
                    {desc}
                  </p>
                )}
                {objectives.length > 0 && (
                  <ul className="space-y-1">
                    {objectives.map((obj, idx) => (
                      <li
                        key={`tile-obj-${idx}`}
                        className="flex items-start gap-2 text-xs text-[var(--mh-text)]"
                      >
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-[var(--mh-ee)] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{obj}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Row 3: Media Switcher + Teacher Lock Preview Toggle */}
            {(availableTabs.length > 1 || (!learnerMode && mode === 'course' && checkpoints.length > 0)) && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--mh-line)]">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {availableTabs.includes('pdf') && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('pdf')}
                      className={`min-h-[38px] px-3 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        activeTab === 'pdf'
                          ? 'bg-[var(--mh-primary)] text-white'
                          : 'bg-[var(--mh-bg)] dark:bg-[#1b2540] text-[var(--mh-text)]'
                      }`}
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="num">PDF ({totalPages}p)</span>
                    </button>
                  )}
                  {availableTabs.includes('video') && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('video')}
                      className={`min-h-[38px] px-3 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        activeTab === 'video'
                          ? 'bg-[var(--mh-primary)] text-white'
                          : 'bg-[var(--mh-bg)] dark:bg-[#1b2540] text-[var(--mh-text)]'
                      }`}
                    >
                      <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>YouTube Video</span>
                    </button>
                  )}
                  {availableTabs.includes('link') && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('link')}
                      className={`min-h-[38px] px-3 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        activeTab === 'link'
                          ? 'bg-[var(--mh-primary)] text-white'
                          : 'bg-[var(--mh-bg)] dark:bg-[#1b2540] text-[var(--mh-text)]'
                      }`}
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Resource Link</span>
                    </button>
                  )}
                  {availableTabs.includes('notes') && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('notes')}
                      className={`min-h-[38px] px-3 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        activeTab === 'notes'
                          ? 'bg-[var(--mh-primary)] text-white'
                          : 'bg-[var(--mh-bg)] dark:bg-[#1b2540] text-[var(--mh-text)]'
                      }`}
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Overview & Notes</span>
                    </button>
                  )}
                </div>

                {!learnerMode && mode === 'course' && checkpoints.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPreviewCourseLocks((prev) => !prev)}
                    className="min-h-[38px] px-3 rounded-full bg-[var(--mh-bg)] dark:bg-[#1b2540] border border-[var(--mh-line)] text-[11px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{previewCourseLocks ? 'Lock test: ON' : 'Preview all pages'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lab-reader-title"
      className="fixed inset-0 z-[90] h-dvh w-screen bg-[var(--mh-bg)] dark:bg-[#0a1020] flex flex-col overflow-hidden"
    >
      {/* Ultra-slim Fullscreen App Bar */}
      <header className="shrink-0 pt-safe bg-[var(--mh-surface-solid)]/95 dark:bg-[#141c2f]/95 backdrop-blur-md border-b border-[var(--mh-line)] px-2.5 sm:px-4 z-30">
        <div className="h-14 max-w-[1520px] mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to library"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-full bg-[var(--mh-bg)] dark:bg-[#1b2540] border border-[var(--mh-line)] text-[var(--mh-navy)] dark:text-[var(--mh-text)] shrink-0 active:scale-95 transition-transform"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <span
              style={{
                opacity: activeTab === 'pdf' ? Math.max(0, Math.min(1, 1 - tileFadeOpacity)) : 1,
              }}
              className="font-[var(--font-head)] text-xs sm:text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate will-change-[opacity]"
            >
              {title}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeTab === 'pdf' && hasPdf && (
              <div className="hidden min-[420px]:inline-flex items-center rounded-full border border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#1b2540] p-0.5 shrink-0">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => navigateToPage(currentPage - 1)}
                  aria-label="Previous page"
                  className="min-h-[34px] min-w-[34px] rounded-full inline-flex items-center justify-center text-[var(--mh-navy)] dark:text-[var(--mh-text)] disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="num px-1.5 text-[11px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] whitespace-nowrap">
                  {currentPage}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages && !firstUnpassedCheckpoint}
                  onClick={() => navigateToPage(currentPage + 1)}
                  aria-label="Next page"
                  className="min-h-[34px] min-w-[34px] rounded-full inline-flex items-center justify-center text-[var(--mh-navy)] dark:text-[var(--mh-text)] disabled:opacity-35"
                >
                  {isCourseGated && firstUnpassedCheckpoint && currentPage >= maxUnlockedPage ? (
                    <Lock className="h-3.5 w-3.5 text-[var(--mh-ae)]" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            )}

            {!learnerMode && canApproveAsDos && (
              <Pill tone={isApproved && isSharedLearners ? 'ee' : 'ae'} className="hidden sm:inline-flex">
                {isApproved && isSharedLearners ? 'Published to learners' : 'DOS review'}
              </Pill>
            )}

            {mode === 'free' && revisionQuiz && (
              <button
                type="button"
                onClick={openRevisionQuiz}
                className="btn-primary !min-h-[40px] !px-3 !rounded-full !text-xs whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Revision Quiz</span>
              </button>
            )}

            {!isDownloadLockedForLearner && (
              <button
                type="button"
                onClick={() =>
                  triggerFileDownload('resource', () => {
                    downloadLabResource(doc);
                  })
                }
                aria-label="Download resource"
                className="btn-tonal !min-h-[40px] !min-w-[40px] !px-2.5 !rounded-full !text-xs whitespace-nowrap"
              >
                <Download className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                <span className="hidden md:inline">Download</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Non-PDF views keep Title Tile cleanly above body */}
      {activeTab !== 'pdf' && organizedTitleTile}

      {/* Main Reader Stage */}
      <div className="flex-1 min-h-0 flex flex-col relative pb-safe">
        {activeTab === 'pdf' && hasPdf ? (
          <div className="flex-1 min-h-0 flex flex-col relative">
            {/* Dual-axis Full-screen PDF Canvas Stack (Title Tile scrolls & fades cleanly) */}
            <div className="flex-1 min-h-0 relative flex flex-col">
              <PdfCanvasViewer
                pdfDataUrl={pdfDataUrl}
                externalPdfUrl={externalPdfUrl}
                page={currentPage}
                maxUnlockedPage={isCourseGated ? maxUnlockedPage : undefined}
                zoom={zoom}
                blurred={blockedAttemptPage !== null}
                topOverlay={organizedTitleTile}
                scrollTriggerKey={scrollTriggerKey}
                onScrollTopChange={setPdfScrollTop}
                onVisiblePageChange={handleVisiblePageChange}
                onTotalPagesDetected={(numPages) => {
                  setDetectedPdfPages(numPages);
                  if (currentPage > numPages) {
                    setCurrentPage(numPages);
                  }
                }}
              />

              {/* Compact Floating Zoom & Checkpoint Bar at Bottom */}
              <div
                className={`pointer-events-none fixed inset-x-3 flex items-center justify-center z-20 ${
                  showDosBar
                    ? 'bottom-[calc(76px+env(safe-area-inset-bottom,0px))]'
                    : 'bottom-[max(12px,env(safe-area-inset-bottom))]'
                }`}
              >
                <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-[var(--mh-surface-solid)]/92 dark:bg-[#141c2f]/92 backdrop-blur-md border border-[var(--mh-line)] shadow-lg px-2.5 py-1 max-w-full overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => navigateToPage(currentPage - 1)}
                    aria-label="Previous page"
                    className="min-h-[36px] min-w-[36px] rounded-full inline-flex items-center justify-center text-[var(--mh-navy)] dark:text-[var(--mh-text)] disabled:opacity-35"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="num text-[11px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] whitespace-nowrap px-0.5">
                    Pg {currentPage}/{totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages && !firstUnpassedCheckpoint}
                    onClick={() => navigateToPage(currentPage + 1)}
                    aria-label="Next page"
                    className="min-h-[36px] min-w-[36px] rounded-full inline-flex items-center justify-center text-[var(--mh-navy)] dark:text-[var(--mh-text)] disabled:opacity-35"
                  >
                    {isCourseGated && firstUnpassedCheckpoint && currentPage >= maxUnlockedPage ? (
                      <Lock className="h-3.5 w-3.5 text-[var(--mh-ae)]" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>

                  <span className="h-4 w-px bg-[var(--mh-line)] mx-0.5 shrink-0" />

                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
                    aria-label="Zoom out"
                    className="min-h-[36px] min-w-[36px] rounded-full inline-flex items-center justify-center text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                  >
                    <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="num px-1 text-[11px] font-extrabold text-[var(--mh-muted)] whitespace-nowrap">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                    aria-label="Zoom in"
                    className="min-h-[36px] min-w-[36px] rounded-full inline-flex items-center justify-center text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                  >
                    <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  {mode === 'course' &&
                    checkpoints.map((cp, idx) => {
                      const passed = progress.passedCheckpoints.includes(cp.id);
                      const isNext = firstUnpassedCheckpoint?.id === cp.id;
                      const isLockedFuture =
                        isCourseGated &&
                        firstUnpassedCheckpoint !== null &&
                        cp.afterPage > firstUnpassedCheckpoint.afterPage;

                      return (
                        <button
                          key={cp.id}
                          type="button"
                          disabled={isLockedFuture}
                          onClick={() => openCheckpointQuiz(cp)}
                          className={`min-h-[34px] px-2.5 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-45 ${
                            passed
                              ? 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
                              : isNext
                              ? 'bg-[var(--mh-primary)] text-white'
                              : 'bg-[var(--mh-bg)] dark:bg-[#1b2540] text-[var(--mh-muted)]'
                          }`}
                        >
                          {passed ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          ) : isLockedFuture ? (
                            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <Bookmark className="h-3 w-3 shrink-0" aria-hidden="true" />
                          )}
                          <span className="num">Q{idx + 1} · p{cp.afterPage}</span>
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* Locked Overlay Backdrop when user clicked Next past a bookmarked checkpoint */}
              {blockedAttemptPage !== null && firstUnpassedCheckpoint && (
                <div className="absolute inset-0 bg-[var(--mh-bg)]/65 dark:bg-[#0a1020]/75 backdrop-blur-sm flex items-center justify-center p-4 z-10">
                  <GlassCard
                    padding="lg"
                    className="max-w-md w-full space-y-4 border-2 border-[var(--mh-primary)]/35 shadow-2xl"
                  >
                    <div className="flex items-start gap-3">
                      <span className="h-11 w-11 rounded-[14px] bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white inline-flex items-center justify-center shrink-0">
                        <Bookmark className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="space-y-1">
                        <Pill tone="primary">
                          Bookmarked Checkpoint · Page {firstUnpassedCheckpoint.afterPage}
                        </Pill>
                        <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
                          Complete 5-Question Quiz to Continue
                        </h3>
                      </div>
                    </div>

                    <p className="text-sm text-[var(--mh-text)] leading-relaxed">
                      To continue reading this resource past page{' '}
                      <span className="num font-extrabold">
                        {firstUnpassedCheckpoint.afterPage}
                      </span>
                      , you must complete a{' '}
                      <span className="num font-extrabold">
                        {firstUnpassedCheckpoint.questions.length}-question
                      </span>{' '}
                      quiz covering the content above this bookmarked checkpoint.
                    </p>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        onClick={() => openCheckpointQuiz(firstUnpassedCheckpoint)}
                        className="btn-primary flex-1 !min-h-[48px] !text-sm"
                      >
                        <HelpCircle className="h-4 w-4" aria-hidden="true" />
                        <span>
                          Start {firstUnpassedCheckpoint.questions.length}-Question Quiz
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setBlockedAttemptPage(null)}
                        className="btn-tonal !min-h-[48px] !text-xs"
                      >
                        Review Page {firstUnpassedCheckpoint.afterPage}
                      </button>
                    </div>
                  </GlassCard>
                </div>
              )}

              {/* Floating Notice anchored at bottom when learner reaches the bookmarked checkpoint page */}
              {showCheckpointFloatingNotice &&
                blockedAttemptPage === null &&
                firstUnpassedCheckpoint && (
                  <div className="absolute bottom-16 inset-x-3 sm:left-auto sm:right-5 sm:max-w-md z-20">
                    <GlassCard
                      padding="md"
                      className="border-2 border-[var(--mh-primary)]/40 bg-[var(--mh-surface-solid)]/95 dark:bg-[#141c2f]/95 backdrop-blur-md shadow-2xl space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5">
                          <span className="h-9 w-9 rounded-[12px] bg-[var(--mh-primary)] text-white inline-flex items-center justify-center shrink-0">
                            <Bookmark className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="space-y-0.5">
                            <p className="text-xs font-extrabold uppercase tracking-[0.04em] text-[var(--mh-primary)]">
                              Bookmarked Checkpoint · Page {firstUnpassedCheckpoint.afterPage}
                            </p>
                            <p className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug">
                              To continue reading this resource, complete the{' '}
                              {firstUnpassedCheckpoint.questions.length}-question quiz for
                              content above this checkpoint.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDismissedFloatingPage(currentPage)}
                          aria-label="Dismiss floating checkpoint notice"
                          className="min-h-[36px] min-w-[36px] rounded-full text-[var(--mh-muted)] inline-flex items-center justify-center shrink-0"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openCheckpointQuiz(firstUnpassedCheckpoint)}
                          className="btn-primary flex-1 !min-h-[44px] !text-xs"
                        >
                          <HelpCircle className="h-4 w-4" aria-hidden="true" />
                          <span>
                            Take {firstUnpassedCheckpoint.questions.length}-Question Quiz
                          </span>
                        </button>
                      </div>
                    </GlassCard>
                  </div>
                )}
            </div>
          </div>
        ) : activeTab === 'video' && youTubeEmbedUrl ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="max-w-4xl mx-auto space-y-4">
              <div className="rounded-[22px] overflow-hidden bg-black shadow-xl aspect-video w-full border border-[var(--mh-line)]">
                <iframe
                  src={youTubeEmbedUrl}
                  title={title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              </div>

              {(desc || objectives.length > 0 || (mode === 'free' && revisionQuiz)) && (
                <GlassCard padding="md" className="space-y-3">
                  {desc && (
                    <div className="space-y-1">
                      <p className="mh-label">About this video lesson</p>
                      <p className="text-sm text-[var(--mh-text)] leading-relaxed whitespace-pre-wrap">
                        {desc}
                      </p>
                    </div>
                  )}

                  {objectives.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <p className="mh-label">Learning Objectives</p>
                      <ul className="space-y-1">
                        {objectives.map((obj, idx) => (
                          <li
                            key={`vid-obj-${idx}`}
                            className="flex items-start gap-2 text-sm text-[var(--mh-text)]"
                          >
                            <CheckCircle2
                              className="h-4 w-4 text-[var(--mh-ee)] shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>{obj}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {mode === 'free' && revisionQuiz && (
                    <div className="pt-2 border-t border-[var(--mh-line)] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                          {revisionQuiz.title}
                        </p>
                        <p className="text-xs text-[var(--mh-muted)]">
                          Optional personal revision · {revisionQuiz.questions.length} questions
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={openRevisionQuiz}
                        className="btn-primary !min-h-[46px] !px-4 !text-xs"
                      >
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        <span>Practice Quiz</span>
                      </button>
                    </div>
                  )}
                </GlassCard>
              )}
            </div>
          </div>
        ) : activeTab === 'link' && webLinkUrl ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="shrink-0 px-4 py-2.5 bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] border-b border-[var(--mh-line)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mh-muted)]">
              <span className="truncate">{webLinkUrl}</span>
              <a
                href={webLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-extrabold text-[#0029b7] dark:text-[#8da2ff] whitespace-nowrap"
              >
                If the site blocks embedding, open directly →
              </a>
            </div>
            <iframe
              src={webLinkUrl}
              title={title}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
              className="w-full flex-1 border-0 bg-white dark:bg-[#0a1020]"
            />
          </div>
        ) : (
          <div
            ref={notesScrollRef}
            onScroll={checkNotesScrollComplete}
            className="flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <article className="max-w-3xl mx-auto space-y-4">
              {desc && (
                <GlassCard padding="md">
                  <p className="mh-label mb-1">Description</p>
                  <p className="text-sm sm:text-base text-[var(--mh-text)] leading-relaxed whitespace-pre-wrap">
                    {desc}
                  </p>
                </GlassCard>
              )}

              {objectives.length > 0 && (
                <GlassCard padding="md" className="space-y-2">
                  <p className="inline-flex items-center gap-1.5 mh-label">
                    <ListChecks className="h-4 w-4 text-[var(--mh-ee)]" aria-hidden="true" />
                    <span>Learning Objectives</span>
                  </p>
                  <ul className="space-y-1.5">
                    {objectives.map((obj, idx) => (
                      <li
                        key={`note-obj-${idx}`}
                        className="flex items-start gap-2 text-sm text-[var(--mh-text)]"
                      >
                        <CheckCircle2
                          className="h-4 w-4 text-[var(--mh-ee)] shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{obj}</span>
                      </li>
                    ))}
                  </ul>
                </GlassCard>
              )}

              {mode === 'free' && revisionQuiz && (
                <GlassCard padding="md" className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <Pill tone="gold">Optional Revision</Pill>
                    <p className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)] pt-1">
                      {revisionQuiz.title}
                    </p>
                    <p className="text-xs text-[var(--mh-muted)] num">
                      {revisionQuiz.questions.length} questions for personal self-testing
                      {progress.revisionScore
                        ? ` · Last score ${progress.revisionScore.correct}/${progress.revisionScore.total}`
                        : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openRevisionQuiz}
                    className="btn-primary !min-h-[46px] !px-4 !text-xs"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Start Revision Quiz</span>
                  </button>
                </GlassCard>
              )}

              {mode === 'course' && checkpoints.length > 0 && (
                <GlassCard padding="md" className="space-y-2.5">
                  <p className="inline-flex items-center gap-1.5 mh-label">
                    <Bookmark className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
                    <span>Course Bookmarked Checkpoints</span>
                  </p>
                  <div className="space-y-2">
                    {checkpoints.map((cp, idx) => {
                      const passed = progress.passedCheckpoints.includes(cp.id);
                      const isLockedFuture =
                        isCourseGated &&
                        firstUnpassedCheckpoint !== null &&
                        cp.afterPage > firstUnpassedCheckpoint.afterPage;
                      return (
                        <div
                          key={cp.id}
                          className="rounded-[14px] border border-[var(--mh-line)] px-3 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                              {cp.title || `Checkpoint ${idx + 1}`}
                            </p>
                            <p className="text-xs text-[var(--mh-muted)] num">
                              Page {cp.afterPage} · {cp.questions.length} questions
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isLockedFuture}
                            onClick={() => openCheckpointQuiz(cp)}
                            className={`min-h-[42px] px-3.5 rounded-[12px] text-xs font-extrabold whitespace-nowrap disabled:opacity-50 ${
                              passed
                                ? 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
                                : 'btn-primary'
                            }`}
                          >
                            {passed ? 'Passed · Review' : isLockedFuture ? 'Locked' : 'Take Quiz'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </GlassCard>
              )}

              {books.length > 0 && (
                <GlassCard padding="md" className="space-y-2">
                  <p className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    <BookOpen className="h-4 w-4 text-[#0029b7] dark:text-[#8da2ff]" aria-hidden="true" />
                    <span>Reference books & Setbooks</span>
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-sm text-[var(--mh-text)]">
                    {books.map((book, idx) => (
                      <li key={`${book}-${idx}`}>{book}</li>
                    ))}
                  </ul>
                </GlassCard>
              )}

              {notes ? (
                <GlassCard padding="md">
                  <div className="text-sm sm:text-base text-[var(--mh-text)] leading-relaxed whitespace-pre-wrap">
                    {notes}
                  </div>
                </GlassCard>
              ) : !desc && books.length === 0 && objectives.length === 0 ? (
                <p className="text-sm text-[var(--mh-muted)]">
                  No readable text, PDF, or video link attached to this resource.
                </p>
              ) : null}
            </article>
          </div>
        )}
      </div>

      {/* DOS Academic Read-then-Publish Footer Bar */}
      {showDosBar && (
        <footer className="shrink-0 border-t border-[var(--mh-line)] bg-[var(--mh-surface-solid)]/95 dark:bg-[#141c2f]/95 backdrop-blur-md px-3 sm:px-5 py-2.5 pb-safe z-30">
          <div className="max-w-[1520px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0 flex items-center gap-2">
              <ShieldCheck
                className={`h-4 w-4 shrink-0 ${
                  isApproved && isSharedLearners
                    ? 'text-[var(--mh-ee)]'
                    : dosHasReadContent
                    ? 'text-[var(--mh-primary)]'
                    : 'text-[var(--mh-ae)]'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                {isApproved && isSharedLearners ? (
                  <p className="text-xs font-extrabold text-[var(--mh-ee)] truncate">
                    Live in Learners Library · DOS approved
                  </p>
                ) : dosHasReadContent ? (
                  <p className="text-xs font-extrabold text-[var(--mh-primary)] truncate">
                    Content read — ready to publish to learners
                  </p>
                ) : (
                  <p className="text-xs font-bold text-[var(--mh-ae)] break-words">
                    {activeTab === 'pdf' && hasPdf
                      ? `Reading progress: Pg ${dosMaxPageRead} of ${totalPages}. Read to last page to unlock Publish.`
                      : activeTab === 'notes'
                      ? 'Scroll through the notes to unlock Publish to learners.'
                      : 'Review the video or web link, then confirm below to publish.'}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!(isApproved && isSharedLearners) && !dosHasReadContent && (
                <button
                  type="button"
                  onClick={() => setDosManualReviewed(true)}
                  className="btn-tonal !min-h-[42px] !px-3 !text-xs"
                >
                  Mark read
                </button>
              )}

              {isApproved && isSharedLearners ? (
                <button
                  type="button"
                  disabled={approvalBusy}
                  onClick={() =>
                    void (onUnpublishFromLearners
                      ? onUnpublishFromLearners()
                      : onToggleApproval?.())
                  }
                  className="btn-tonal !min-h-[44px] !px-4 !text-xs !bg-[var(--mh-ae-bg)] !text-[var(--mh-ae)] disabled:opacity-60"
                >
                  <span>{approvalBusy ? 'Updating...' : 'Unpublish from learners'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={approvalBusy || !dosHasReadContent}
                  onClick={() =>
                    void (onPublishToLearners
                      ? onPublishToLearners()
                      : onToggleApproval?.())
                  }
                  className="btn-primary !min-h-[44px] !px-4 !text-xs disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{approvalBusy ? 'Publishing...' : 'Publish to learners'}</span>
                </button>
              )}
            </div>
          </div>
        </footer>
      )}

      {/* Interactive Checkpoint / Personal Revision Quiz Modal */}
      {activeQuiz && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Resource quiz"
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-[26px] sm:rounded-[26px] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] border border-[var(--mh-line)] shadow-2xl overflow-hidden">
            {/* Quiz Header */}
            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-[var(--mh-line)] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.04em] text-[var(--mh-primary)]">
                  {activeQuiz.kind === 'checkpoint'
                    ? `Course Checkpoint · Content up to Page ${activeQuiz.checkpoint.afterPage}`
                    : 'Optional Personal Revision'}
                </p>
                <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate font-[var(--font-head)]">
                  {activeQuiz.kind === 'checkpoint'
                    ? activeQuiz.checkpoint.title
                    : activeQuiz.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveQuiz(null)}
                aria-label="Close quiz"
                className="min-h-[44px] min-w-[44px] rounded-full text-[var(--mh-muted)] inline-flex items-center justify-center shrink-0"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Quiz Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {objectives.length > 0 && (
                <div className="rounded-[14px] border border-[var(--mh-ee)]/25 bg-[var(--mh-ee-bg)]/45 p-3 space-y-1">
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.04em] text-[var(--mh-ee)]">
                    Learning Objectives Assessed
                  </p>
                  <ul className="space-y-0.5 text-xs text-[var(--mh-text)]">
                    {objectives.map((obj, idx) => (
                      <li key={`quiz-obj-${idx}`} className="flex items-start gap-1.5">
                        <span>•</span>
                        <span>{obj}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {quizSubmitted && (
                <div
                  className={`rounded-[16px] border p-4 space-y-1.5 ${
                    quizPassed
                      ? 'border-[var(--mh-ee)]/35 bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
                      : 'border-[var(--mh-be)]/35 bg-[var(--mh-be-bg)] text-[var(--mh-be)]'
                  }`}
                >
                  <p className="text-sm font-extrabold num">
                    Score: {quizCorrectCount} / {activeQuizQuestions.length} (
                    {Math.round(
                      (quizCorrectCount / Math.max(1, activeQuizQuestions.length)) * 100
                    )}
                    %)
                  </p>
                  <p className="text-xs font-semibold">
                    {activeQuiz.kind === 'checkpoint'
                      ? quizPassed
                        ? `Checkpoint passed! Pages beyond Page ${activeQuiz.checkpoint.afterPage} are now unlocked.`
                        : `Score at least ${checkpointPassThreshold}/${activeQuizQuestions.length} to unlock the next pages.`
                      : 'Revision complete! Review the answers below or retake anytime.'}
                  </p>
                </div>
              )}

              {activeQuizQuestions.map((q, qIdx) => {
                const chosen = selectedAnswers[q.id];
                const isCorrect = quizSubmitted && chosen === q.correctIndex;

                return (
                  <div
                    key={q.id}
                    className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)] dark:bg-[#10182e]/85 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                        <span className="num text-[var(--mh-primary)] mr-1.5">
                          Q{qIdx + 1}.
                        </span>
                        {q.prompt}
                      </p>
                      {quizSubmitted &&
                        (isCorrect ? (
                          <CheckCircle2 className="h-5 w-5 text-[var(--mh-ee)] shrink-0" />
                        ) : (
                          <XCircle className="h-5 w-5 text-[var(--mh-be)] shrink-0" />
                        ))}
                    </div>

                    <div className="grid grid-cols-1 gap-2">
                      {q.options.map((opt, optIdx) => {
                        const isSelected = chosen === optIdx;
                        const isAnswer = q.correctIndex === optIdx;

                        let styleClass =
                          'border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] text-[var(--mh-text)]';
                        if (quizSubmitted) {
                          if (isAnswer) {
                            styleClass =
                              'border-[var(--mh-ee)] bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]';
                          } else if (isSelected && !isAnswer) {
                            styleClass =
                              'border-[var(--mh-be)] bg-[var(--mh-be-bg)] text-[var(--mh-be)]';
                          }
                        } else if (isSelected) {
                          styleClass =
                            'border-[var(--mh-primary)] bg-[var(--mh-me-bg)] text-[var(--mh-navy)] dark:text-white';
                        }

                        return (
                          <button
                            key={`${q.id}-${optIdx}`}
                            type="button"
                            disabled={quizSubmitted}
                            onClick={() =>
                              setSelectedAnswers((prev) => ({
                                ...prev,
                                [q.id]: optIdx,
                              }))
                            }
                            className={`min-h-[48px] px-3.5 py-2.5 rounded-[14px] border text-left text-xs sm:text-sm font-bold flex items-center gap-2.5 transition-colors ${styleClass}`}
                          >
                            <span className="h-7 w-7 rounded-[9px] bg-black/5 dark:bg-white/10 inline-flex items-center justify-center text-xs font-extrabold shrink-0">
                              {OPTION_LETTERS[optIdx]}
                            </span>
                            <span className="flex-1">{opt}</span>
                          </button>
                        );
                      })}
                    </div>

                    {quizSubmitted && q.explanation && (
                      <p className="text-xs font-semibold text-[var(--mh-muted)] pt-1">
                        Explanation: {q.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Quiz Footer */}
            <div className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-[var(--mh-line)] bg-[var(--mh-surface-solid)] dark:bg-[#141c2f] flex flex-wrap items-center justify-between gap-2 pb-safe">
              {!quizSubmitted ? (
                <>
                  <span className="text-xs font-bold text-[var(--mh-muted)] num">
                    {Object.keys(selectedAnswers).length} / {activeQuizQuestions.length} answered
                  </span>
                  <button
                    type="button"
                    disabled={!allQuizAnswered}
                    onClick={handleSubmitQuiz}
                    className="btn-primary !min-h-[48px] !px-5 !text-sm disabled:opacity-50"
                  >
                    Submit Answers
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAnswers({});
                      setQuizSubmitted(false);
                    }}
                    className="btn-tonal !min-h-[48px] !px-4 !text-xs inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    <span>Retry Quiz</span>
                  </button>

                  {activeQuiz.kind === 'checkpoint' && quizPassed ? (
                    <button
                      type="button"
                      onClick={handleContinueAfterCheckpoint}
                      className="btn-primary !min-h-[48px] !px-5 !text-sm"
                    >
                      <span>Continue Reading</span>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveQuiz(null)}
                      className="btn-primary !min-h-[48px] !px-5 !text-sm"
                    >
                      Done
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
