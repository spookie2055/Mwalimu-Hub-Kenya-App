import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, History, Sparkles, Wrench, X } from 'lucide-react';
import { useAppUpdate } from '../context/AppUpdateContext';
import { useAuth } from '../context/AuthContext';
import { CURRENT_RELEASE, RELEASE_ARCHIVE } from '../lib/currentRelease';
import { wafulaApi, type AppReleaseRecord } from '../lib/wafulaApi';

const LOCAL_ACK_KEY = 'mh_whats_new_ack_release_id';

function readLocalAckId(): string {
  try {
    return window.localStorage.getItem(LOCAL_ACK_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

function writeLocalAckId(releaseId: string): void {
  if (!releaseId) return;
  try {
    window.localStorage.setItem(LOCAL_ACK_KEY, releaseId);
  } catch {
    // ignore
  }
}

/**
 * Release Notes popup & optional history drawer.
 * - Uses live backend releases from /api/releases/pending when reachable.
 * - Falls back to the shared CURRENT_RELEASE / RELEASE_ARCHIVE source of truth
 *   (never outdated hardcoded copy) when running on static hosting.
 * - Also opens on demand from AppUpdatesSheet ("See what's new").
 */
export function WhatsNewModal() {
  const { user } = useAuth();
  const { whatsNewOpen, dismissWhatsNew } = useAppUpdate();
  const [open, setOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [pending, setPending] = useState<AppReleaseRecord[]>([]);
  const [mandatory, setMandatory] = useState<AppReleaseRecord[]>([]);
  const [history, setHistory] = useState<AppReleaseRecord[]>([]);
  const [isFirstTimeUser, setIsFirstTimeUser] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [busyAck, setBusyAck] = useState(false);

  const isVisible = open || whatsNewOpen;

  useEffect(() => {
    if (!user) return;
    let active = true;
    wafulaApi
      .getPendingReleases()
      .then((res) => {
        if (!active || !res.ok) return;
        const m = Array.isArray(res.mandatory) ? res.mandatory : [];
        const p = Array.isArray(res.pending) ? res.pending : [];
        const localAck = readLocalAckId();
        const currentPubMs = Date.parse(CURRENT_RELEASE.publishedAt || '');
        const hasCurrentOrNewer = [...m, ...p].some((r) => {
          if (r.id === CURRENT_RELEASE.id) return true;
          const rPubMs = Date.parse(r.publishedAt || r.createdAt || '');
          return Number.isFinite(rPubMs) && Number.isFinite(currentPubMs) && rPubMs > currentPubMs;
        });
        const mergedOptional = hasCurrentOrNewer
          ? p
          : [CURRENT_RELEASE, ...p.filter((r) => r.id !== 'rel_2026_12_wafula_ecosystem')];
        const filteredOptional = mergedOptional.filter((r) => r.id !== localAck);
        setMandatory(m);
        setPending(filteredOptional);
        setIsFirstTimeUser(Boolean(res.isFirstTimeUser));
        if (m.length > 0 || filteredOptional.length > 0) {
          setOpen(true);
        }
      })
      .catch(() => {
        // Static hosting fallback: show CURRENT_RELEASE once per release id
        if (!active) return;
        const localAck = readLocalAckId();
        if (localAck !== CURRENT_RELEASE.id) {
          setMandatory([]);
          setPending([CURRENT_RELEASE]);
          setIsFirstTimeUser(!localAck);
          setOpen(true);
        }
      });
    return () => {
      active = false;
    };
  }, [user]);

  const dismissCurrent = useCallback(async () => {
    const ids = [...mandatory, ...pending].map((r) => r.id);
    const newestId = mandatory[0]?.id ?? pending[0]?.id ?? CURRENT_RELEASE.id;
    writeLocalAckId(newestId);
    if (ids.length > 0) {
      setBusyAck(true);
      try {
        await wafulaApi.ackReleases(ids, true);
      } catch {
        // Keep closed for this session even if backend endpoint is unavailable
      } finally {
        setBusyAck(false);
      }
    }
    setOpen(false);
    setShowHistory(false);
    if (whatsNewOpen) {
      dismissWhatsNew();
    }
  }, [mandatory, pending, whatsNewOpen, dismissWhatsNew]);

  const openHistory = useCallback(async () => {
    setShowHistory(true);
    if (history.length > 0) return;
    setLoadingHistory(true);
    try {
      const res = await wafulaApi.getReleaseHistory();
      if (res.ok && Array.isArray(res.releases) && res.releases.length > 0) {
        setHistory(res.releases);
      } else {
        setHistory([...RELEASE_ARCHIVE]);
      }
    } catch {
      setHistory([...RELEASE_ARCHIVE]);
    } finally {
      setLoadingHistory(false);
    }
  }, [history.length]);

  useEffect(() => {
    if (!isVisible) return;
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
  }, [isVisible, mandatory.length, dismissCurrent]);

  if (!isVisible || typeof document === 'undefined') return null;

  const hasMandatory = mandatory.length > 0;
  const activeNotes =
    mandatory.length > 0 || pending.length > 0
      ? [...mandatory, ...pending]
      : [CURRENT_RELEASE];
  const displayed = showHistory ? history : activeNotes;
  const headerRelease = activeNotes[0];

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
