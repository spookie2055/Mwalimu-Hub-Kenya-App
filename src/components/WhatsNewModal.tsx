import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, History, Minimize2, Sparkles, Wrench, X } from 'lucide-react';
import {
  isReleaseAcknowledged,
  recordReleaseAcknowledged,
  useAppUpdate,
} from '../context/AppUpdateContext';
import { useAuth } from '../context/AuthContext';
import { compareSemver } from '../lib/appVersion';
import { CURRENT_RELEASE, RELEASE_ARCHIVE } from '../lib/currentRelease';
import { wafulaApi, type AppReleaseRecord } from '../lib/wafulaApi';

function buildManifestFallbackRelease(version: string, notes: string, releasedAt?: string): AppReleaseRecord {
  const lines = notes
    .split(/\n+|·|\u2022/)
    .map((s) => s.replace(/^[-*]\s*/, '').trim())
    .filter((s) => s.length >= 6);
  const stamp = releasedAt || new Date().toISOString();
  return {
    id: `manifest_v${version}`,
    version,
    title: `What's new in Mwalimu Hub v${version}`,
    shortDescription: lines[0] || `Mwalimu Hub v${version} is now live.`,
    detailedDescription: `The latest platform update (v${version}) has landed with the following changes.`,
    newFeatures: lines.slice(0, 8),
    improvements: [],
    bugFixes: [],
    targetAudience: 'all',
    targetRoles: ['all'],
    isActive: true,
    isPublished: true,
    isMandatory: false,
    mandatoryReason: '',
    publishedAt: stamp,
    expiresAt: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

/**
 * Non-blocking Release Notes popup & history drawer.
 * - Shows immediately when AppUpdateContext detects a new release/version/build
 *   OR when the backend reports an unacknowledged mandatory/newer release.
 * - Always closes INSTANTLY on Got it / X / backdrop / Escape; backend ack
 *   is fired asynchronously with a timeout so it can never freeze on "Saving…".
 */
export function WhatsNewModal() {
  const { user } = useAuth();
  const { whatsNewOpen, dismissWhatsNew, versionManifest, releaseInfo } = useAppUpdate();
  const latestRelease = releaseInfo?.latestRelease ?? null;

  const [serverOpen, setServerOpen] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [pending, setPending] = useState<AppReleaseRecord[]>([]);
  const [mandatory, setMandatory] = useState<AppReleaseRecord[]>([]);
  const [history, setHistory] = useState<AppReleaseRecord[]>([]);
  const [isFirstTimeUser, setIsFirstTimeUser] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const isVisible = serverOpen || whatsNewOpen;

  // Build live manifest release if version.json / GitHub is newer than bundled CURRENT_RELEASE
  const liveRemoteRelease = useMemo<AppReleaseRecord | null>(() => {
    if (
      versionManifest?.version &&
      compareSemver(versionManifest.version, CURRENT_RELEASE.version) > 0 &&
      versionManifest.notes?.trim()
    ) {
      return buildManifestFallbackRelease(
        versionManifest.version,
        versionManifest.notes,
        versionManifest.releasedAt
      );
    }
    if (
      latestRelease?.version &&
      compareSemver(latestRelease.version, CURRENT_RELEASE.version) > 0 &&
      latestRelease.notes?.trim()
    ) {
      return buildManifestFallbackRelease(
        latestRelease.version,
        latestRelease.notes,
        latestRelease.publishedAt
      );
    }
    return null;
  }, [versionManifest, latestRelease]);

  // Check backend for unacknowledged mandatory or newer-than-bundled releases (bounded timeout)
  useEffect(() => {
    if (!user) return;
    let active = true;
    const uid = user.id;
    wafulaApi
      .getPendingReleases()
      .then((res) => {
        if (!active || !res.ok) return;
        const m = Array.isArray(res.mandatory) ? res.mandatory : [];
        const p = Array.isArray(res.pending) ? res.pending : [];
        const currentPubMs = Date.parse(CURRENT_RELEASE.publishedAt || '');

        const isAcked = (r: AppReleaseRecord) =>
          isReleaseAcknowledged(r.id, uid) ||
          (r.version ? isReleaseAcknowledged(`ver:${r.version}`, uid) : false);

        // Only keep server optional releases that are unacknowledged AND CURRENT_RELEASE or strictly newer
        const freshOptional = p.filter((r) => {
          if (isAcked(r)) return false;
          if (r.id === CURRENT_RELEASE.id) return true;
          const rPubMs = Date.parse(r.publishedAt || r.createdAt || '');
          return Number.isFinite(rPubMs) && Number.isFinite(currentPubMs) && rPubMs > currentPubMs;
        });

        const freshMandatory = m.filter((r) => !isAcked(r));
        setMandatory(freshMandatory);
        setPending(freshOptional);
        setIsFirstTimeUser(Boolean(res.isFirstTimeUser));

        if (freshMandatory.length > 0 || freshOptional.length > 0) {
          setServerOpen(true);
        }
      })
      .catch(() => {
        // Static hosting or timeout: AppUpdateContext drives popup cleanly from CURRENT_RELEASE/manifest
      });
    return () => {
      active = false;
    };
  }, [user]);

  const activeNotes = useMemo<AppReleaseRecord[]>(() => {
    const combined: AppReleaseRecord[] = [];
    const seen = new Set<string>();
    const pushUnique = (item: AppReleaseRecord | null | undefined) => {
      if (!item || seen.has(item.id)) return;
      seen.add(item.id);
      combined.push(item);
    };

    mandatory.forEach(pushUnique);
    if (liveRemoteRelease) pushUnique(liveRemoteRelease);
    pending.forEach(pushUnique);
    if (combined.length === 0) {
      pushUnique(CURRENT_RELEASE);
    }
    return combined;
  }, [mandatory, liveRemoteRelease, pending]);

  // Dismiss / Minimize IMMEDIATELY and persistently — never block UI waiting on backend
  const dismissCurrent = useCallback(() => {
    const uid = user?.id;
    const ackIds = activeNotes
      .map((r) => r.id)
      .filter((id) => !id.startsWith('manifest_v'));
    const versionTokens = activeNotes
      .map((r) => (r.version ? `ver:${r.version}` : ''))
      .filter(Boolean);

    recordReleaseAcknowledged(
      [CURRENT_RELEASE.id, `ver:${CURRENT_RELEASE.version}`, ...ackIds, ...versionTokens],
      uid
    );
    setServerOpen(false);
    setShowHistory(false);
    setMandatory([]);
    setPending([]);
    dismissWhatsNew();

    // Sync acknowledgement to server asynchronously in the background (with 4s timeout)
    if (ackIds.length > 0 || CURRENT_RELEASE.id) {
      const uniqueIds = Array.from(new Set([...ackIds, CURRENT_RELEASE.id]));
      void wafulaApi.ackReleases(uniqueIds, true).catch(() => {
        // Local acknowledgement already guarantees the modal stays minimized until the next update
      });
    }
  }, [activeNotes, dismissWhatsNew, user?.id]);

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
      if (e.key === 'Escape' && mandatory.length === 0) {
        dismissCurrent();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [isVisible, mandatory.length, dismissCurrent]);

  if (!isVisible || typeof document === 'undefined') return null;

  const hasMandatory = mandatory.length > 0;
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
          if (!hasMandatory) dismissCurrent();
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
            <div className="flex items-center gap-1 -mr-2 -mt-1 shrink-0">
              <button
                type="button"
                onClick={dismissCurrent}
                aria-label="Minimize until next update"
                title="Minimize until next update"
                className="min-h-[44px] px-2.5 inline-flex items-center gap-1 rounded-full text-xs font-bold text-[var(--mh-muted)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
              >
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Minimize</span>
              </button>
              <button
                type="button"
                onClick={dismissCurrent}
                aria-label="Close"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-full text-[var(--mh-muted)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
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
                    {showHistory
                      ? rel.shortDescription || rel.detailedDescription
                      : rel.detailedDescription || rel.shortDescription}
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
          <div className="flex items-center gap-2 shrink-0">
            {!hasMandatory && (
              <button
                type="button"
                onClick={dismissCurrent}
                className="btn-tonal !min-h-[46px] !px-4 text-xs sm:text-sm whitespace-nowrap shrink-0"
              >
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
                <span>Minimize</span>
              </button>
            )}
            <button
              type="button"
              onClick={dismissCurrent}
              className="btn-primary !min-h-[46px] !px-6 whitespace-nowrap shrink-0"
            >
              {hasMandatory ? 'Acknowledge & Continue' : 'Got it'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
