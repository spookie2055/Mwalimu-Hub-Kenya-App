import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { useLowData } from '../context/LowDataContext';
import { extractFirstName, getWafulaTourStepsForRole } from '../lib/wafulaGuideData';
import { WafulaAvatar } from './ui/WafulaAvatar';

// [2] "Wafula" Cartoon Guided Tour — greets user by first name (e.g., "Hey Mark"),
// animated silent mascot with comfortable word-by-word caption pacing and a "Try it now" button.
const WAFULA_SEEN_PREFIX = 'mh_wafula_tour_seen_';
const REPLAY_EVENT = 'mh:replay-wafula-tour';
const WORD_REVEAL_MS = 460;

export function triggerWafulaTourReplay(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(REPLAY_EVENT));
  }
}

export function WafulaTour({ isDos = false }: { isDos?: boolean }) {
  const { profile } = useAuth();
  const { prefersReducedMotion } = useLowData();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [revealedWords, setRevealedWords] = useState(0);

  const wordTimerRef = useRef<number | null>(null);

  const firstName = useMemo(
    () => extractFirstName(profile?.name, profile?.username),
    [profile?.name, profile?.username]
  );

  const steps = useMemo(
    () => getWafulaTourStepsForRole(profile?.role ?? 'teacher', firstName, isDos),
    [profile?.role, firstName, isDos]
  );

  const stopCaptionTimer = useCallback(() => {
    if (wordTimerRef.current !== null) {
      window.clearInterval(wordTimerRef.current);
      wordTimerRef.current = null;
    }
  }, []);

  const markSeen = useCallback(() => {
    if (!profile?.id || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(`${WAFULA_SEEN_PREFIX}${profile.id}`, '1');
    } catch {
      // Ignore storage failures
    }
  }, [profile?.id]);

  // Show on first visit only
  useEffect(() => {
    if (!profile?.id || typeof window === 'undefined') return;
    try {
      const seen = window.localStorage.getItem(`${WAFULA_SEEN_PREFIX}${profile.id}`);
      if (!seen) {
        const t = window.setTimeout(() => {
          setStepIdx(0);
          setOpen(true);
        }, 450);
        return () => window.clearTimeout(t);
      }
    } catch {
      // Ignore
    }
  }, [profile?.id]);

  // Listen for manual replay from More > Wafula Guide
  useEffect(() => {
    const handler = () => {
      setStepIdx(0);
      setOpen(true);
    };
    window.addEventListener(REPLAY_EVENT, handler);
    return () => window.removeEventListener(REPLAY_EVENT, handler);
  }, []);

  const current = steps[Math.min(stepIdx, Math.max(0, steps.length - 1))];
  const words = useMemo(
    () => (current?.message ? current.message.split(/\s+/).filter(Boolean) : []),
    [current?.message]
  );

  const startCaptionAnimation = useCallback(
    (totalWords: number) => {
      stopCaptionTimer();
      if (totalWords <= 0) return;

      if (prefersReducedMotion) {
        setRevealedWords(totalWords);
        return;
      }

      setRevealedWords(1);
      wordTimerRef.current = window.setInterval(() => {
        setRevealedWords((prev) => {
          if (prev >= totalWords) {
            if (wordTimerRef.current !== null) {
              window.clearInterval(wordTimerRef.current);
              wordTimerRef.current = null;
            }
            return totalWords;
          }
          return prev + 1;
        });
      }, WORD_REVEAL_MS);
    },
    [prefersReducedMotion, stopCaptionTimer]
  );

  useEffect(() => {
    if (!open || !current) {
      stopCaptionTimer();
      return;
    }
    startCaptionAnimation(words.length);
    return () => {
      stopCaptionTimer();
    };
  }, [open, stepIdx, current, words.length, startCaptionAnimation, stopCaptionTimer]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open || !profile || !current || steps.length === 0 || typeof document === 'undefined') {
    return null;
  }

  const isFirst = stepIdx === 0;
  const isLast = stepIdx >= steps.length - 1;
  const visibleCaption = words.slice(0, Math.max(1, revealedWords)).join(' ');
  const isTypingWords = revealedWords < words.length;

  const handleClose = () => {
    stopCaptionTimer();
    markSeen();
    setOpen(false);
  };

  const handleTryItNow = () => {
    const dest = current.to;
    handleClose();
    if (dest) {
      navigate(dest);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Wafula guided tour"
      className="fixed inset-0 z-[105] bg-slate-950/60 backdrop-blur-md m3-backdrop-enter flex items-end sm:items-center justify-center p-4"
    >
      <div className="w-full max-w-md space-y-3 m3-dialog-enter">
        {/* Cartoon Guide Speech Bubble Card */}
        <div className="relative rounded-[26px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] shadow-2xl p-5 space-y-3.5 max-h-[88dvh] overflow-y-auto">
          {/* Top-right Close Control */}
          <div className="absolute top-3.5 right-3.5">
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close Wafula tour"
              className="min-h-[40px] min-w-[40px] rounded-full inline-flex items-center justify-center text-[var(--mh-muted)] hover:bg-black/5 dark:hover:bg-white/5"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-start gap-3.5 pr-12">
            {/* Wafula the Bird — Animated Guided Tour Companion */}
            <WafulaAvatar
              size={64}
              pose="wave"
              animated={isTypingWords && !prefersReducedMotion}
            />

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-wider text-[var(--mh-primary)]">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>
                    Wafula · Step {stepIdx + 1} of {steps.length}
                  </span>
                </span>
              </div>
              <h2 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug">
                {current.title}
              </h2>
            </div>
          </div>

          {/* Comfortable Word-by-Word Cartoon Caption Box */}
          <div
            onClick={() => {
              stopCaptionTimer();
              setRevealedWords(words.length);
            }}
            className="relative rounded-[18px] bg-[#0d1b5e] text-white p-4 border border-white/10 shadow-inner space-y-2 cursor-pointer"
            title="Tap to show full text"
          >
            <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold uppercase tracking-wider text-[#f6c445]">
              <span>Wafula guide</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  startCaptionAnimation(words.length);
                }}
                className="inline-flex items-center gap-1 text-white/85 hover:text-white !min-h-[30px] px-2 rounded-full"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Replay</span>
              </button>
            </div>
            <p className="text-sm font-semibold leading-relaxed min-h-[60px]">
              {visibleCaption}
              {isTypingWords && (
                <span
                  aria-hidden="true"
                  className="inline-block w-1.5 h-4 ml-1 align-middle bg-[#f6c445] animate-pulse rounded-xs"
                />
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {current.actionHint ? (
              <p className="text-xs font-bold text-[var(--mh-muted)] px-1 flex-1 min-w-[140px]">
                {current.actionHint}
              </p>
            ) : (
              <span />
            )}

            {current.to && (
              <button
                type="button"
                onClick={handleTryItNow}
                className="btn-tonal !min-h-[42px] !px-3.5 !text-xs !bg-[var(--mh-gold-bg,rgba(224,169,37,0.16))] !text-[#8d6400] dark:!text-[#f6c445] font-extrabold inline-flex items-center gap-1.5 shrink-0"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>{current.tryLabel || 'Try it now'}</span>
              </button>
            )}
          </div>

          {/* Progress Dots */}
          <div className="flex items-center justify-center gap-1.5 pt-1" aria-hidden="true">
            {steps.map((s, idx) => (
              <span
                key={s.title + idx}
                className={`h-1.5 rounded-full transition-all ${
                  idx === stepIdx
                    ? 'w-5 bg-[var(--mh-primary)]'
                    : 'w-1.5 bg-[var(--mh-line)]'
                }`}
              />
            ))}
          </div>

          {/* Controls: Skip, Back, Next */}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--mh-line)]">
            <button
              type="button"
              onClick={handleClose}
              className="btn-tonal !min-h-[44px] !px-3.5 text-xs"
            >
              Skip
            </button>

            <div className="flex items-center gap-2">
              {!isFirst && (
                <button
                  type="button"
                  onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                  className="btn-tonal !min-h-[44px] !px-3.5 text-xs inline-flex items-center gap-1"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Back</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (isLast) handleClose();
                  else setStepIdx((i) => Math.min(steps.length - 1, i + 1));
                }}
                className="btn-primary !min-h-[44px] !px-4 text-xs inline-flex items-center gap-1"
              >
                <span>{isLast ? 'Done' : 'Next'}</span>
                {!isLast && <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
