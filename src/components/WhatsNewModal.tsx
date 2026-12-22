import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, History, Sparkles, Wrench, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { wafulaApi, type AppReleaseRecord } from '../lib/wafulaApi';

/**
 * Backend-driven Release Notes popup & optional history drawer.
 * - First-time users see a single welcome release (never flooded with old updates).
 * - Returning users see only unacknowledged releases published after their last ack.
 * - Mandatory notices are separated visually from optional feature highlights.
 * - Dismissals persist via POST /api/releases/ack so updates never nag repeatedly.
 */
export function WhatsNewModal() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [pending, setPending] = useState<AppReleaseRecord[]>([]);
  const [mandatory, setMandatory] = useState<AppReleaseRecord[]>([]);
  const [history, setHistory] = useState<AppReleaseRecord[]>([]);
  const [isFirstTimeUser, setIsFirstTimeUser] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [busyAck, setBusyAck] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    wafulaApi
      .getPendingReleases()
      .then((res) => {
        if (!active || !res.ok) return;
        const m = Array.isArray(res.mandatory) ? res.mandatory : [];
        const p = Array.isArray(res.pending) ? res.pending : [];
        setMandatory(m);
        setPending(p);
        setIsFirstTimeUser(Boolean(res.isFirstTimeUser));
        if (m.length > 0 || p.length > 0) {
          setOpen(true);
        }
      })
      .catch(() => {
        // Silent failure: never block the app with an error popup
      });
    return () => {
      active = false;
    };
  }, [user]);

  const dismissCurrent = useCallback(async () => {
    const ids = [...mandatory, ...pending].map((r) => r.id);
    if (ids.length > 0) {
      setBusyAck(true);
      try {
        await wafulaApi.ackReleases(ids, true);
      } catch {
        // Keep closed for this session even if transient network error
      } finally {
        setBusyAck(false);
      }
    }
    setOpen(false);
    setShowHistory(false);
  }, [mandatory, pending]);

  const openHistory = useCallback(async () => {
    setShowHistory(true);
    if (history.length > 0) return;
    setLoadingHistory(true);
    try {
      const res = await wafulaApi.getReleaseHistory();
      if (res.ok) setHistory(res.releases ?? []);
    } catch {
      // ignore
    } finally {
      setLoadingHistory(false);
    }
  }, [history.length]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mandatory.length === 0) void dismissCurrent();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, mandatory.length, dismissCurrent]);

  if (!open || typeof document === 'undefined') return null;

  const hasMandatory = mandatory.length > 0;
  const displayed = showHistory ? history : [...mandatory, ...pending];
  const headerRelease = mandatory[0] ?? pending[0];

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-title"
    >
      <button
        type="button"
        onClick={() => {
          if (!hasMandatory) void dismissCurrent();
        }}
        aria-label="Close update highlights"
        className="mh-backdrop-blur absolute inset-0 bg-slate-950/65 backdrop-blur-xl"
      />

      <div className="mh-modal-pop relative w-[94vw] max-w-2xl max-h-[88dvh] rounded-[28px] bg-[var(--mh-surface-solid)] border border-[var(--mh-line)] shadow-2xl overflow-hidden flex flex-col">
        <div className="px-6 pt-6 pb-5 border-b border-[var(--mh-line)] bg-[var(--mh-bg)]/65 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--mh-muted)]">
              {hasMandatory ? (
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
              )}
              <span>Mwalimu Hub</span>
              {headerRelease && !showHistory && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="num">Version {headerRelease.version}</span>
                </>
              )}
            </div>
            <h2
              id="whats-new-title"
              className="font-[var(--font-head)] text-2xl sm:text-3xl font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] leading-tight text-balance"
            >
              {showHistory
                ? 'Release history'
                : hasMandatory
                  ? 'Important platform notice'
                  : isFirstTimeUser
                    ? 'Welcome to Mwalimu Hub'
                    : "What's new in this update"}
            </h2>
            <p className="text-sm font-semibold text-[var(--mh-muted)]">
              {showHistory
                ? 'Previously published updates relevant to your role.'
                : hasMandatory
                  ? 'Please review and acknowledge this notice before continuing.'
                  : 'Relevant improvements ready for your account today.'}
            </p>
          </div>
          {!hasMandatory && (
            <button
              type="button"
              onClick={() => void dismissCurrent()}
              aria-label="Close"
              className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 inline-flex items-center justify-center rounded-full text-[var(--mh-muted)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {loadingHistory ? (
            <p className="text-sm font-semibold text-[var(--mh-muted)] py-6 text-center">Loading release history…</p>
          ) : displayed.length === 0 ? (
            <p className="text-sm font-semibold text-[var(--mh-muted)] py-6 text-center">No release notes found.</p>
          ) : (
            displayed.map((rel) => (
              <article
                key={rel.id}
                className={`p-4 rounded-[20px] border space-y-3 ${
                  rel.isMandatory
                    ? 'bg-amber-50/75 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800'
                    : 'bg-[var(--mh-bg)]/70 border-[var(--mh-line)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--mh-primary)]">
                      v{rel.version}
                      {rel.isMandatory ? ' · Required notice' : ''}
                    </div>
                    <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      {rel.title}
                    </h3>
                  </div>
                  {rel.publishedAt && (
                    <span className="text-[11px] font-semibold text-[var(--mh-muted)]">
                      {new Date(rel.publishedAt).toLocaleDateString('en-KE', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  )}
                </div>

                {(rel.shortDescription || rel.detailedDescription) && (
                  <p className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed">
                    {showHistory ? rel.shortDescription || rel.detailedDescription : rel.detailedDescription || rel.shortDescription}
                  </p>
                )}

                {rel.newFeatures.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--mh-primary)]" aria-hidden="true" />
                      New features
                    </div>
                    <ul className="space-y-1 pl-5 list-disc text-xs font-semibold text-[var(--mh-muted)]">
                      {rel.newFeatures.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {rel.improvements.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Improvements
                    </div>
                    <ul className="space-y-1 pl-5 list-disc text-xs font-semibold text-[var(--mh-muted)]">
                      {rel.improvements.map((imp) => (
                        <li key={imp}>{imp}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {rel.bugFixes.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-700 dark:text-slate-300">
                      <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                      Fixes
                    </div>
                    <ul className="space-y-1 pl-5 list-disc text-xs font-semibold text-[var(--mh-muted)]">
                      {rel.bugFixes.map((fix) => (
                        <li key={fix}>{fix}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            ))
          )}
        </div>

        <div className="px-6 py-4 border-t border-[var(--mh-line)] bg-[var(--mh-bg)]/55 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => (showHistory ? setShowHistory(false) : void openHistory())}
            className="text-xs font-bold text-[var(--mh-primary)] hover:underline inline-flex items-center gap-1.5"
          >
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            {showHistory ? 'Back to current update' : 'View release history'}
          </button>
          <button
            type="button"
            disabled={busyAck}
            onClick={() => void dismissCurrent()}
            className="btn-primary !min-h-[46px] !px-6 whitespace-nowrap shrink-0"
          >
            {busyAck ? 'Saving…' : hasMandatory ? 'Acknowledge & Continue' : 'Got it'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
