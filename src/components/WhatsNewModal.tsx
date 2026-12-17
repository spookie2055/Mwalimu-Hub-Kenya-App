import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Compass, Download, LineChart, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useAppUpdate } from '../context/AppUpdateContext';

const FEATURE_ICONS = [LineChart, Compass, Download, ShieldCheck] as const;

export function WhatsNewModal() {
  const { whatsNewOpen, whatsNewVersion, whatsNewFeatures, dismissWhatsNew } = useAppUpdate();

  useEffect(() => {
    if (!whatsNewOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissWhatsNew();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [whatsNewOpen, dismissWhatsNew]);

  if (!whatsNewOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-title"
    >
      {/* Full-screen blurred dimmed backdrop */}
      <button
        type="button"
        onClick={dismissWhatsNew}
        aria-label="Close update highlights"
        className="mh-backdrop-blur absolute inset-0 bg-slate-950/65 backdrop-blur-xl"
      />

      {/* Large responsive feature-showcase sheet */}
      <div className="mh-modal-pop relative w-[94vw] max-w-2xl max-h-[88dvh] rounded-[28px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] shadow-2xl overflow-hidden flex flex-col">
        {/* Header band */}
        <div className="px-6 pt-6 pb-5 border-b border-[var(--mh-line)] bg-[var(--mh-bg)]/65 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--mh-muted)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
              <span>Mwalimu Hub</span>
              <span aria-hidden="true">·</span>
              <span className="num">Version {whatsNewVersion}</span>
            </div>
            <h2
              id="whats-new-title"
              className="font-[var(--font-head)] text-2xl sm:text-3xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-tight text-balance"
            >
              What&apos;s new in this update
            </h2>
            <p className="text-sm font-semibold text-[var(--mh-muted)]">
              Here is what is ready for learners, teachers, and school leaders today.
            </p>
          </div>
          <button
            type="button"
            onClick={dismissWhatsNew}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-full text-[var(--mh-muted)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Plain-English feature list */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-3">
          {whatsNewFeatures.map((item, idx) => {
            const Icon = FEATURE_ICONS[idx % FEATURE_ICONS.length];
            return (
              <div
                key={item.title}
                className="flex items-start gap-4 p-4 rounded-[20px] bg-[var(--mh-bg)]/70 border border-[var(--mh-line)]"
              >
                <span className="h-11 w-11 rounded-[14px] bg-[var(--mh-primary)]/12 text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0 mt-0.5">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-snug">
                    {item.title}
                  </h3>
                  <p className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed">
                    {item.summary}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Sticky footer close action */}
        <div className="px-6 py-4 border-t border-[var(--mh-line)] bg-[var(--mh-bg)]/55 flex items-center justify-between gap-3 shrink-0">
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            You can view these updates anytime from More &rsaquo; App updates.
          </p>
          <button
            type="button"
            onClick={dismissWhatsNew}
            className="btn-primary !min-h-[46px] !px-6 whitespace-nowrap shrink-0"
          >
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
