import { useEffect } from 'react';
import {
  BookOpen,
  Briefcase,
  CheckCircle2,
  Compass,
  GraduationCap,
  Sparkles,
  X,
} from 'lucide-react';
import { GlassCard } from './ui';
import type { CareerDetailProfile } from '../lib/careerCatalog';

export function CareerDetailModal({
  career,
  onClose,
}: {
  career: CareerDetailProfile | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!career) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [career, onClose]);

  if (!career) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#091233]/60 mh-backdrop-blur"
      role="dialog"
      aria-modal="true"
      aria-labelledby="career-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] flex flex-col mh-modal-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <GlassCard
          padding="none"
          className="flex flex-col max-h-[88dvh] overflow-hidden border border-[var(--mh-primary)]/20 shadow-[0_28px_70px_-20px_rgba(9,18,51,0.55)] bg-[var(--mh-surface-solid)]"
        >
          {/* Header */}
          <div className="px-5 py-4 border-b border-[var(--mh-line)] flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <span className="h-11 w-11 rounded-[14px] bg-gradient-to-br from-[#1b5cff] to-[#0029b7] text-white inline-flex items-center justify-center shrink-0">
                <Compass className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--mh-primary)]">
                  {career.pathway} · Career Explorer
                </p>
                <h2
                  id="career-modal-title"
                  className="font-[var(--font-head)] text-lg sm:text-xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug"
                >
                  {career.title}
                </h2>
                <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">
                  {career.tagline}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close career explorer"
              className="h-10 w-10 rounded-[12px] border border-[var(--mh-line)] bg-[var(--mh-bg)] text-[var(--mh-text)] inline-flex items-center justify-center shrink-0 hover:bg-[var(--mh-bg-2)] transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="p-5 overflow-y-auto space-y-5">
            <p className="text-sm text-[var(--mh-text)] leading-relaxed">
              {career.overview}
            </p>

            {/* Day-to-Day Work */}
            <section className="space-y-2">
              <p className="mh-label flex items-center gap-1.5">
                <Briefcase className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                <span>What you actually do day-to-day</span>
              </p>
              <ul className="space-y-1.5 text-xs sm:text-sm text-[var(--mh-text)]">
                {career.dayToDay.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckCircle2
                      className="h-4 w-4 text-[var(--mh-ee)] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Senior School & Key Subjects + Kenyan Institutions */}
            <div className="grid gap-4 sm:grid-cols-2">
              <section className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/70 p-3.5 space-y-2">
                <p className="mh-label flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                  <span>CBC Senior School Focus</span>
                </p>
                <p className="text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  Tracks: {career.seniorTracks.join(' · ')}
                </p>
                <p className="text-xs font-semibold text-[var(--mh-muted)] num">
                  Key subjects: {career.keySubjects.join(' · ')}
                </p>
              </section>

              <section className="rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/70 p-3.5 space-y-2">
                <p className="mh-label flex items-center gap-1.5">
                  <GraduationCap className="h-3.5 w-3.5 text-[var(--mh-ee)]" aria-hidden="true" />
                  <span>Universities &amp; TVET Pathways</span>
                </p>
                <ul className="space-y-1 text-xs font-semibold text-[var(--mh-text)]">
                  {career.kenyanInstitutions.map((inst) => (
                    <li key={inst}>· {inst}</li>
                  ))}
                </ul>
              </section>
            </div>

            {/* Starter Steps with Wafula */}
            <section className="rounded-[16px] bg-[var(--mh-me-bg)] p-4 space-y-2">
              <p className="text-xs font-extrabold text-[var(--mh-primary)] flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>How to prepare starting this term (Wafula Guide)</span>
              </p>
              <ul className="space-y-1.5 text-xs sm:text-sm font-semibold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                {career.starterSteps.map((step) => (
                  <li key={step}>· {step}</li>
                ))}
              </ul>
            </section>
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-[var(--mh-line)] flex items-center justify-end">
            <button
              type="button"
              onClick={onClose}
              className="btn-primary !min-h-[42px] !px-5 text-xs sm:text-sm"
            >
              Close
            </button>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
