import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { trackAnalyticsEvent } from '../../lib/analyticsTracker';
import { saveDoc } from '../../lib/docs';
import { formatServerError } from '../../lib/errors';
import {
  autoGradeSubmission,
  normalizeFormConfig,
  type FormAssignmentConfig,
  type FormQuestion,
  type SubmissionAnswerValue,
} from '../../lib/formQuizTypes';
import { resizeImageUnderLimit } from '../../lib/imageResize';
import { parseDateMs } from '../../lib/learnHelpers';
import { supabase } from '../../lib/supabase';
import type { DocRecord } from '../../types/app';
import { GlassCard, Pill, SaveButton, Skeleton } from '../ui';

interface NormalizedOption {
  value: string;
  label: string;
}

interface NormalizedQuestion {
  key: string;
  prompt: string;
  options: NormalizedOption[] | null;
  marks?: number;
}

interface TestSubmitResult {
  show?: boolean;
  score?: number;
  total?: number;
  max?: number;
  points?: number;
  percentage?: number;
  hasManualQuestions?: boolean;
}

interface TestRunnerProps {
  testId?: string;
  assignmentDoc?: DocRecord<Record<string, unknown>> | null;
  priorSubmission?: DocRecord<Record<string, unknown>> | null;
  title: string;
  onClose: () => void;
  onSubmitted?: () => void;
}

function normalizeQuestion(raw: unknown, idx: number): NormalizedQuestion {
  const q = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const key = q.id !== undefined && q.id !== null ? String(q.id) : String(idx);
  const prompt = String(q.q ?? q.question ?? q.text ?? q.prompt ?? `Question ${idx + 1}`);
  const rawOptions = Array.isArray(q.options)
    ? q.options
    : Array.isArray(q.choices)
    ? q.choices
    : null;

  const options = rawOptions
    ? rawOptions.map((opt, optIdx) => {
        if (typeof opt === 'string' || typeof opt === 'number') {
          return { value: String(opt), label: String(opt) };
        }
        if (opt && typeof opt === 'object') {
          const o = opt as Record<string, unknown>;
          const val = String(o.id ?? o.value ?? o.key ?? optIdx);
          const lbl = String(o.text ?? o.label ?? o.name ?? val);
          return { value: val, label: lbl };
        }
        return { value: String(optIdx), label: String(opt) };
      })
    : null;

  const marks =
    typeof q.marks === 'number'
      ? q.marks
      : typeof q.points === 'number'
      ? q.points
      : undefined;

  return { key, prompt, options, marks };
}

function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

// [6] [10] Unified Runner supporting Google Forms multi-type quizzes + legacy RPC tests
export function TestRunner({
  testId,
  assignmentDoc,
  priorSubmission,
  title,
  onClose,
  onSubmitted,
}: TestRunnerProps) {
  const { profile } = useAuth();

  const formConfig: FormAssignmentConfig | null = useMemo(
    () => normalizeFormConfig(assignmentDoc?.body?.formConfig),
    [assignmentDoc]
  );

  // If this is a new Google Forms assignment/quiz, render the dedicated client runner
  if (formConfig && assignmentDoc) {
    return (
      <FormQuizRunner
        assignmentDoc={assignmentDoc}
        priorSubmission={priorSubmission}
        formConfig={formConfig}
        title={title}
        learnerId={profile?.id ?? 'anon'}
        learnerName={profile?.name || profile?.username || 'Learner'}
        learnerGrade={profile?.cgrade ?? ''}
        onClose={onClose}
        onSubmitted={onSubmitted}
      />
    );
  }

  return (
    <LegacyRpcTestRunner
      testId={testId}
      title={title}
      onClose={onClose}
      onSubmitted={onSubmitted}
    />
  );
}

function LegacyRpcTestRunner({
  testId,
  title,
  onClose,
  onSubmitted,
}: {
  testId?: string;
  title: string;
  onClose: () => void;
  onSubmitted?: () => void;
}) {
  const { showError, showSuccess } = useToast();

  // Legacy RPC Quiz runner preserved cleanly
  const effectiveTestId = testId ?? '';
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<NormalizedQuestion[]>([]);
  const [endsAtMs, setEndsAtMs] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<TestSubmitResult | null>(null);

  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const lastSaveEventTsRef = useRef(0);

  const emitAnswerProgress = useCallback(
    (answeredTotal: number) => {
      const now = Date.now();
      if (now - lastSaveEventTsRef.current < 8000) return;
      lastSaveEventTsRef.current = now;
      trackAnalyticsEvent({
        type: 'assessment_save',
        feature: 'online_test',
        label: `${title} (${answeredTotal} answered)`,
      });
    },
    [title]
  );

  useEffect(() => {
    let active = true;
    const startTest = async () => {
      if (!effectiveTestId) {
        setLoadError('Test reference missing.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError(null);
      try {
        const { data, error } = await supabase.rpc('test_start', {
          p_test: effectiveTestId,
        });
        if (error) throw error;
        if (!active) return;

        const payload = (data && typeof data === 'object' ? data : {}) as Record<
          string,
          unknown
        >;

        if (payload.submitted === true) {
          submittedRef.current = true;
          const resObj =
            payload.result && typeof payload.result === 'object'
              ? (payload.result as TestSubmitResult)
              : (payload as unknown as TestSubmitResult);
          setResult(resObj);
          setLoading(false);
          return;
        }

        const rawList = Array.isArray(payload.questions)
          ? payload.questions
          : payload.test &&
            typeof payload.test === 'object' &&
            Array.isArray((payload.test as Record<string, unknown>).questions)
          ? ((payload.test as Record<string, unknown>).questions as unknown[])
          : [];

        setQuestions(rawList.map(normalizeQuestion));

        if (
          payload.answers &&
          typeof payload.answers === 'object' &&
          !Array.isArray(payload.answers)
        ) {
          const initialAnswers: Record<string, string> = {};
          for (const [k, v] of Object.entries(
            payload.answers as Record<string, unknown>
          )) {
            if (v !== null && v !== undefined) initialAnswers[k] = String(v);
          }
          setAnswers(initialAnswers);
        }

        const endsMs = parseDateMs(payload.endsAt ?? payload.ends_at);
        setEndsAtMs(endsMs);
        setNowMs(Date.now());
        trackAnalyticsEvent({
          type: 'assessment_start',
          feature: 'online_test',
          label: title,
          flushImmediately: true,
        });
      } catch (err) {
        if (!active) return;
        setLoadError(formatServerError(err));
        showError(err);
      } finally {
        if (active) setLoading(false);
      }
    };

    void startTest();
    return () => {
      active = false;
    };
  }, [effectiveTestId, showError, title]);

  const handleSubmit = useCallback(async () => {
    if (submittedRef.current || submitting || !effectiveTestId) return;
    submittedRef.current = true;
    setSubmitting(true);

    try {
      const { data, error } = await supabase.rpc('test_submit', {
        p_test: effectiveTestId,
        p_answers: answersRef.current,
      });
      if (error) throw error;

      const payload = (data && typeof data === 'object' ? data : {}) as Record<
        string,
        unknown
      >;
      const resObj =
        payload.result && typeof payload.result === 'object'
          ? (payload.result as TestSubmitResult)
          : (payload as unknown as TestSubmitResult);

      setResult(resObj);
      trackAnalyticsEvent({
        type: 'assessment_submit',
        feature: 'online_test',
        label: title,
        flushImmediately: true,
      });
      showSuccess('Test submitted.');
      onSubmitted?.();
    } catch (err) {
      submittedRef.current = false;
      showError(err);
    } finally {
      setSubmitting(false);
    }
  }, [effectiveTestId, submitting, showError, showSuccess, onSubmitted, title]);

  useEffect(() => {
    if (!endsAtMs || result) return;
    const tick = () => {
      const current = Date.now();
      setNowMs(current);
      if (current >= endsAtMs && !submittedRef.current) {
        trackAnalyticsEvent({
          type: 'assessment_timeout',
          feature: 'online_test',
          label: `${title} · timer ended`,
          flushImmediately: true,
        });
        void handleSubmit();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [endsAtMs, result, handleSubmit, title]);

  const msRemaining = endsAtMs ? Math.max(0, endsAtMs - nowMs) : null;
  const currentQuestion = questions[currentIdx];
  const answeredCount = questions.filter((q) => {
    const val = answers[q.key];
    return val !== undefined && val.trim() !== '';
  }).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--mh-line)] pb-2">
        <button
          type="button"
          onClick={onClose}
          className="btn-tonal !min-h-[44px] !px-3.5 inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Back</span>
        </button>

        {msRemaining !== null && !result && (
          <div
            aria-live="off"
            className={`inline-flex items-center gap-1.5 text-sm font-bold num ${
              msRemaining <= 60_000
                ? 'text-[var(--mh-be)]'
                : 'text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
            }`}
          >
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{formatCountdown(msRemaining)}</span>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <h2 className="text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
          {title}
        </h2>
        {!loading && !loadError && !result && questions.length > 0 && (
          <p className="text-xs font-semibold text-[var(--mh-muted)] num">
            Question {currentIdx + 1} of {questions.length} · {answeredCount} answered
          </p>
        )}
      </div>

      {loading && <Skeleton variant="listRow" count={3} />}

      {!loading && loadError && (
        <GlassCard padding="md" className="space-y-3 bg-[var(--mh-be-bg)]">
          <p className="text-sm font-semibold text-[var(--mh-be)]">{loadError}</p>
          <button type="button" onClick={onClose} className="btn-tonal !min-h-[48px] !px-4">
            Return to assignments
          </button>
        </GlassCard>
      )}

      {!loading && !loadError && result && (
        <GlassCard padding="lg" className="space-y-4">
          <div className="h-11 w-11 rounded-[14px] bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] flex items-center justify-center">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
              Test submitted
            </h3>
            {result.show === true ? (
              <div className="space-y-1">
                <p className="text-3xl font-extrabold num text-[var(--mh-primary)]">
                  {result.score ?? 0}
                  {(result.total ?? result.max) !== undefined
                    ? ` / ${result.total ?? result.max}`
                    : ''}
                </p>
                {typeof result.percentage === 'number' && (
                  <p className="text-xs font-semibold text-[var(--mh-muted)] num">
                    Score: {Math.round(result.percentage)}%
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-[var(--mh-muted)]">
                Your answers have been recorded. Your teacher will release scores when marking is complete.
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="btn-primary w-full !min-h-[48px]">
            Back to assignments
          </button>
        </GlassCard>
      )}

      {!loading && !loadError && !result && currentQuestion && (
        <GlassCard padding="md" className="space-y-5">
          <div className="h-2 w-full rounded-full bg-[var(--mh-line)] overflow-hidden">
            <div
              className="h-full bg-[var(--mh-primary)] transition-all duration-200 rounded-full"
              style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
            />
          </div>

          <div className="space-y-1.5">
            {currentQuestion.marks !== undefined && (
              <p className="mh-label num">
                {currentQuestion.marks} {currentQuestion.marks === 1 ? 'mark' : 'marks'}
              </p>
            )}
            <p className="text-base font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-relaxed break-words">
              {currentQuestion.prompt}
            </p>
          </div>

          {currentQuestion.options ? (
            <div className="space-y-2.5" role="radiogroup" aria-label="Answer choices">
              {currentQuestion.options.map((opt) => {
                const selected = answers[currentQuestion.key] === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      const next = { ...answers, [currentQuestion.key]: opt.value };
                      setAnswers(next);
                      emitAnswerProgress(Object.keys(next).length);
                    }}
                    className={`w-full min-h-[48px] px-4 py-3 rounded-[16px] border text-left text-sm flex items-center gap-3 transition-colors ${
                      selected
                        ? 'border-[var(--mh-primary)] bg-[rgba(0,41,183,.10)] dark:bg-[rgba(141,162,255,.16)] text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-bold'
                        : 'border-[var(--mh-line)] bg-[var(--mh-bg)]/45 text-[var(--mh-text)] font-semibold'
                    }`}
                  >
                    <span
                      className={`h-4 w-4 rounded-full border shrink-0 flex items-center justify-center ${
                        selected
                          ? 'border-[var(--mh-primary)] bg-[var(--mh-primary)]'
                          : 'border-[var(--mh-muted)]'
                      }`}
                    >
                      {selected && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                    </span>
                    <span className="break-words flex-1">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <textarea
              rows={4}
              value={answers[currentQuestion.key] ?? ''}
              onChange={(e) => {
                const next = { ...answers, [currentQuestion.key]: e.target.value };
                setAnswers(next);
                emitAnswerProgress(Object.keys(next).length);
              }}
              placeholder="Write your answer here..."
              className="w-full"
            />
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--mh-line)]">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="btn-tonal !min-h-[48px] !px-4 disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Previous</span>
            </button>

            {currentIdx < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                className="btn-primary !min-h-[48px] !px-5 inline-flex items-center gap-1.5"
              >
                <span>Next</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <SaveButton
                saving={submitting}
                idleLabel="Submit test"
                savingLabel="Saving..."
                onClick={() => void handleSubmit()}
                className="!min-h-[48px] !px-5"
              />
            )}
          </div>
        </GlassCard>
      )}
    </div>
  );
}

// [6] [10] Client Runner for Google Forms-style Assignments & Quizzes
function FormQuizRunner({
  assignmentDoc,
  priorSubmission,
  formConfig,
  title,
  learnerId,
  learnerName,
  learnerGrade,
  onClose,
  onSubmitted,
}: {
  assignmentDoc: DocRecord<Record<string, unknown>>;
  priorSubmission?: DocRecord<Record<string, unknown>> | null;
  formConfig: FormAssignmentConfig;
  title: string;
  learnerId: string;
  learnerName: string;
  learnerGrade: string;
  onClose: () => void;
  onSubmitted?: () => void;
}) {
  const { showError, showSuccess } = useToast();
  const assignmentId = assignmentDoc.path.replace(/^assignments\//, '');
  const priorBody = priorSubmission?.body ?? {};
  const priorAttempts = Number(priorBody.attempts ?? 0);
  const attemptsExhausted =
    formConfig.maxAttempts > 0 && priorAttempts >= formConfig.maxAttempts;

  const now = Date.now();
  const openMs = parseDateMs(formConfig.openAt);
  const closeMs = parseDateMs(formConfig.closeAt);
  const notYetOpen = openMs !== null && now < openMs;
  const alreadyClosed = closeMs !== null && now > closeMs;

  const [answers, setAnswers] = useState<Record<string, SubmissionAnswerValue>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<TestSubmitResult | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(
    formConfig.timerMinutes > 0 ? formConfig.timerMinutes * 60 : null
  );
  const autoSubmittedRef = useRef(false);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const startedLoggedRef = useRef(false);
  const lastFormSaveTsRef = useRef(0);

  useEffect(() => {
    if (startedLoggedRef.current) return;
    if (notYetOpen || alreadyClosed || attemptsExhausted) return;
    startedLoggedRef.current = true;
    trackAnalyticsEvent({
      type: 'assessment_start',
      feature: formConfig.isQuiz ? 'quiz_form' : 'assignment_form',
      label: title,
      flushImmediately: true,
    });
  }, [notYetOpen, alreadyClosed, attemptsExhausted, formConfig.isQuiz, title]);

  useEffect(() => {
    const count = Object.keys(answers).length;
    if (count === 0) return;
    const nowTs = Date.now();
    if (nowTs - lastFormSaveTsRef.current < 8000) return;
    lastFormSaveTsRef.current = nowTs;
    trackAnalyticsEvent({
      type: 'assessment_save',
      feature: formConfig.isQuiz ? 'quiz_form' : 'assignment_form',
      label: `${title} (${count} answered)`,
    });
  }, [answers, formConfig.isQuiz, title]);

  const handleSubmitForm = useCallback(
    async (bypassRequired = false) => {
      if (submitting || submittedResult) return;

      if (!bypassRequired) {
        const missing = formConfig.questions.find((q) => {
          if (!q.required) return false;
          const a = answersRef.current[q.id];
          if (q.type === 'checkboxes') return !a?.values || a.values.length === 0;
          if (q.type === 'file_upload') return !a?.fileDataUrl && !a?.fileName;
          return !a?.value || !a.value.trim();
        });
        if (missing) {
          showError(`Please answer required question: "${missing.prompt}"`);
          return;
        }
      }

      setSubmitting(true);
      try {
        const graded = autoGradeSubmission(formConfig, answersRef.current);
        const immediateAllowed =
          formConfig.releaseMode === 'immediate' && !graded.hasManualQuestions;
        const nextAttempts = priorAttempts + 1;
        const pct =
          graded.maxTotalScore > 0
            ? Math.round((graded.autoScore / graded.maxTotalScore) * 100)
            : 0;

        await saveDoc(`submissions/sub_${assignmentId}_${learnerId}`, {
          assignmentId,
          title,
          learnerId,
          learnerName,
          grade: learnerGrade,
          attempts: nextAttempts,
          answers: answersRef.current,
          autoScore: graded.autoScore,
          maxAutoScore: graded.maxAutoScore,
          maxScore: graded.maxTotalScore,
          totalScore: graded.autoScore,
          perQuestionAuto: graded.perQuestionAuto,
          hasManualQuestions: graded.hasManualQuestions,
          percentage: pct,
          released: immediateAllowed,
          submittedAt: new Date().toISOString(),
        });

        setSubmittedResult({
          show: immediateAllowed,
          score: graded.autoScore,
          total: graded.maxTotalScore,
          percentage: pct,
          hasManualQuestions: graded.hasManualQuestions,
        });
        trackAnalyticsEvent({
          type: 'assessment_submit',
          feature: formConfig.isQuiz ? 'quiz_form' : 'assignment_form',
          label: title,
          flushImmediately: true,
        });
        showSuccess('Response submitted.');
        onSubmitted?.();
      } catch (err) {
        showError(err);
      } finally {
        setSubmitting(false);
      }
    },
    [
      submitting,
      submittedResult,
      formConfig,
      priorAttempts,
      assignmentId,
      learnerId,
      title,
      learnerName,
      learnerGrade,
      showError,
      showSuccess,
      onSubmitted,
    ]
  );

  // Countdown timer if configured
  useEffect(() => {
    if (
      secondsLeft === null ||
      submittedResult ||
      notYetOpen ||
      alreadyClosed ||
      attemptsExhausted
    ) {
      return;
    }
    if (secondsLeft <= 0 && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      trackAnalyticsEvent({
        type: 'assessment_timeout',
        feature: formConfig.isQuiz ? 'quiz_form' : 'assignment_form',
        label: `${title} · timer ended`,
        flushImmediately: true,
      });
      void handleSubmitForm(true);
      return;
    }
    const id = window.setInterval(() => {
      setSecondsLeft((s) => (s !== null ? Math.max(0, s - 1) : null));
    }, 1000);
    return () => window.clearInterval(id);
  }, [
    secondsLeft,
    submittedResult,
    notYetOpen,
    alreadyClosed,
    attemptsExhausted,
    handleSubmitForm,
    formConfig.isQuiz,
    title,
  ]);

  const handleFileAttach = async (q: FormQuestion, file: File | null) => {
    if (!file) return;
    try {
      if (file.type.startsWith('image/')) {
        // [3] Compress uploaded image to WebP under 150 KB
        const webpUrl = await resizeImageUnderLimit(file, 640, 140 * 1024, true);
        setAnswers((prev) => ({
          ...prev,
          [q.id]: { fileName: file.name, fileDataUrl: webpUrl, value: file.name },
        }));
        showSuccess(`${file.name} compressed and attached.`);
      } else {
        setAnswers((prev) => ({
          ...prev,
          [q.id]: { fileName: file.name, value: file.name },
        }));
        showSuccess(`${file.name} attached.`);
      }
    } catch (err) {
      showError(err);
    }
  };

  return (
    <div className="space-y-4 pb-8">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--mh-line)] pb-2">
        <button
          type="button"
          onClick={onClose}
          className="btn-tonal !min-h-[44px] !px-3.5 inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Back</span>
        </button>

        {secondsLeft !== null && !submittedResult && !notYetOpen && !alreadyClosed && !attemptsExhausted && (
          <div
            className={`inline-flex items-center gap-1.5 text-sm font-bold num ${
              secondsLeft <= 60 ? 'text-[var(--mh-be)]' : 'text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
            }`}
          >
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{formatCountdown(secondsLeft * 1000)}</span>
          </div>
        )}
      </div>

      {/* Header Card */}
      <GlassCard padding="md" className="border-t-[6px] border-t-[var(--mh-primary)] space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="me">{formConfig.isQuiz ? 'Graded quiz' : 'Assignment form'}</Pill>
          {formConfig.maxAttempts > 0 && (
            <Pill tone="ae" className="num">
              Attempt {Math.min(priorAttempts + 1, formConfig.maxAttempts)} of{' '}
              {formConfig.maxAttempts}
            </Pill>
          )}
        </div>
        <h2 className="text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
          {title}
        </h2>
        {typeof assignmentDoc.body?.text === 'string' && assignmentDoc.body.text && (
          <p className="text-xs text-[var(--mh-muted)] whitespace-pre-line">
            {assignmentDoc.body.text}
          </p>
        )}
      </GlassCard>

      {/* Blocked states: not yet open, closed, or attempts reached */}
      {(notYetOpen || alreadyClosed || attemptsExhausted) && !submittedResult && (
        <GlassCard padding="lg" className="space-y-3 text-center">
          <Lock className="h-8 w-8 mx-auto text-[var(--mh-ae)]" aria-hidden="true" />
          <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {notYetOpen
              ? `This quiz opens on ${new Date(formConfig.openAt!).toLocaleString('en-KE')}.`
              : alreadyClosed
              ? `This quiz closed on ${new Date(formConfig.closeAt!).toLocaleString('en-KE')}.`
              : `You have used all ${formConfig.maxAttempts} allowed attempt(s).`}
          </p>
          {priorSubmission && priorBody.released === true && (
            <p className="text-lg font-extrabold text-[var(--mh-primary)] num">
              Your score: {Number(priorBody.totalScore ?? 0)} / {Number(priorBody.maxScore ?? 0)} (
              {Number(priorBody.percentage ?? 0)}%)
            </p>
          )}
          <button type="button" onClick={onClose} className="btn-tonal !min-h-[44px] !px-5">
            Return to assignments
          </button>
        </GlassCard>
      )}

      {/* Result Card */}
      {submittedResult && (
        <GlassCard padding="lg" className="space-y-4">
          <div className="h-11 w-11 rounded-[14px] bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] flex items-center justify-center">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
              Response recorded
            </h3>
            {submittedResult.show ? (
              <div>
                <p className="text-3xl font-extrabold num text-[var(--mh-primary)]">
                  {submittedResult.score ?? 0} / {submittedResult.total ?? 0}
                </p>
                <p className="text-xs font-semibold text-[var(--mh-muted)] num">
                  Score: {submittedResult.percentage ?? 0}%
                </p>
              </div>
            ) : (
              <p className="text-sm text-[var(--mh-muted)]">
                {submittedResult.hasManualQuestions
                  ? 'Your responses have been submitted. Your teacher will mark the open questions and release your score.'
                  : 'Your responses have been submitted. Results will be visible once released by your teacher.'}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="btn-primary w-full !min-h-[48px]">
            Back to assignments
          </button>
        </GlassCard>
      )}

      {/* Question Cards by Section */}
      {!submittedResult && !notYetOpen && !alreadyClosed && !attemptsExhausted && (
        <div className="space-y-4">
          {formConfig.sections.map((section) => {
            const secQuestions = formConfig.questions.filter(
              (q) => q.sectionId === section.id
            );
            if (secQuestions.length === 0) return null;

            return (
              <div key={section.id} className="space-y-3">
                {formConfig.sections.length > 1 && (
                  <GlassCard padding="sm" className="border-l-4 border-l-[#178b5c]">
                    <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {section.title}
                    </p>
                    {section.description && (
                      <p className="text-xs text-[var(--mh-muted)] mt-0.5">
                        {section.description}
                      </p>
                    )}
                  </GlassCard>
                )}

                {secQuestions.map((q) => {
                  const ans = answers[q.id] ?? {};
                  const opts = q.options ?? [];

                  return (
                    <GlassCard key={q.id} padding="md" className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm sm:text-base font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-relaxed">
                          {q.prompt}
                          {q.required && (
                            <span className="text-[var(--mh-be)] ml-1" aria-hidden="true">
                              *
                            </span>
                          )}
                        </p>
                        {formConfig.isQuiz && (
                          <span className="mh-label num shrink-0">
                            {q.marks} {q.marks === 1 ? 'mk' : 'mks'}
                          </span>
                        )}
                      </div>

                      {q.type === 'short_answer' && (
                        <input
                          type="text"
                          value={ans.value ?? ''}
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [q.id]: { value: e.target.value },
                            }))
                          }
                          placeholder="Short answer..."
                          className="w-full !text-sm"
                        />
                      )}

                      {q.type === 'paragraph' && (
                        <textarea
                          rows={4}
                          value={ans.value ?? ''}
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [q.id]: { value: e.target.value },
                            }))
                          }
                          placeholder="Write your detailed response..."
                          className="w-full !text-sm"
                        />
                      )}

                      {q.type === 'mcq' && (
                        <div className="space-y-2">
                          {opts.map((opt) => {
                            const checked = ans.value === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() =>
                                  setAnswers((prev) => ({
                                    ...prev,
                                    [q.id]: { value: opt },
                                  }))
                                }
                                className={`w-full min-h-[46px] px-4 py-2.5 rounded-[14px] border text-left text-sm flex items-center gap-3 ${
                                  checked
                                    ? 'border-[var(--mh-primary)] bg-[rgba(0,41,183,.10)] font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
                                    : 'border-[var(--mh-line)] text-[var(--mh-text)]'
                                }`}
                              >
                                <span
                                  className={`h-4 w-4 rounded-full border shrink-0 flex items-center justify-center ${
                                    checked
                                      ? 'border-[var(--mh-primary)] bg-[var(--mh-primary)]'
                                      : 'border-[var(--mh-muted)]'
                                  }`}
                                >
                                  {checked && (
                                    <span className="h-1.5 w-1.5 rounded-full bg-white" />
                                  )}
                                </span>
                                <span>{opt}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {q.type === 'checkboxes' && (
                        <div className="space-y-2">
                          {opts.map((opt) => {
                            const currentVals = ans.values ?? [];
                            const checked = currentVals.includes(opt);
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => {
                                  const nextVals = checked
                                    ? currentVals.filter((v) => v !== opt)
                                    : [...currentVals, opt];
                                  setAnswers((prev) => ({
                                    ...prev,
                                    [q.id]: { values: nextVals },
                                  }));
                                }}
                                className={`w-full min-h-[46px] px-4 py-2.5 rounded-[14px] border text-left text-sm flex items-center gap-3 ${
                                  checked
                                    ? 'border-[var(--mh-primary)] bg-[rgba(0,41,183,.10)] font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
                                    : 'border-[var(--mh-line)] text-[var(--mh-text)]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  readOnly
                                  checked={checked}
                                  className="h-4 w-4 accent-[#0029b7]"
                                />
                                <span>{opt}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {q.type === 'dropdown' && (
                        <select
                          value={ans.value ?? ''}
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [q.id]: { value: e.target.value },
                            }))
                          }
                          className="w-full !text-sm"
                        >
                          <option value="">Choose an option...</option>
                          {opts.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      )}

                      {q.type === 'date' && (
                        <input
                          type="date"
                          value={ans.value ?? ''}
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [q.id]: { value: e.target.value },
                            }))
                          }
                          className="w-full sm:w-60 !text-sm"
                        />
                      )}

                      {q.type === 'linear_scale' && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            {Array.from(
                              {
                                length:
                                  Math.max(2, q.scaleMax ?? 5) - (q.scaleMin ?? 1) + 1,
                              },
                              (_, i) => String((q.scaleMin ?? 1) + i)
                            ).map((numStr) => {
                              const selected = ans.value === numStr;
                              return (
                                <button
                                  key={numStr}
                                  type="button"
                                  onClick={() =>
                                    setAnswers((prev) => ({
                                      ...prev,
                                      [q.id]: { value: numStr },
                                    }))
                                  }
                                  className={`min-h-[44px] min-w-[44px] rounded-full border font-bold num text-sm ${
                                    selected
                                      ? 'bg-[var(--mh-primary)] border-[var(--mh-primary)] text-white'
                                      : 'border-[var(--mh-line)] text-[var(--mh-text)]'
                                  }`}
                                >
                                  {numStr}
                                </button>
                              );
                            })}
                          </div>
                          {(q.scaleMinLabel || q.scaleMaxLabel) && (
                            <div className="flex justify-between text-[11px] text-[var(--mh-muted)]">
                              <span>{q.scaleMinLabel ?? ''}</span>
                              <span>{q.scaleMaxLabel ?? ''}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {q.type === 'file_upload' && (
                        <div className="space-y-2">
                          <label className="btn-tonal !min-h-[48px] !px-4 inline-flex items-center gap-2 cursor-pointer text-xs">
                            <Upload className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {ans.fileName ? `Attached: ${ans.fileName}` : 'Upload photo / file'}
                            </span>
                            <input
                              type="file"
                              accept="image/*,.pdf,.doc,.docx"
                              className="sr-only"
                              onChange={(e) =>
                                void handleFileAttach(q, e.target.files?.[0] ?? null)
                              }
                            />
                          </label>
                          {ans.fileDataUrl && (
                            <img
                              src={ans.fileDataUrl}
                              alt="Uploaded preview"
                              className="max-h-36 rounded-[12px] border border-[var(--mh-line)] object-contain"
                            />
                          )}
                        </div>
                      )}
                    </GlassCard>
                  );
                })}
              </div>
            );
          })}

          <div className="flex justify-end pt-2">
            <SaveButton
              saving={submitting}
              idleLabel="Submit responses"
              savingLabel="Submitting..."
              onClick={() => void handleSubmitForm(false)}
              className="!min-h-[50px] !px-6 w-full sm:w-auto"
            />
          </div>
        </div>
      )}
    </div>
  );
}
