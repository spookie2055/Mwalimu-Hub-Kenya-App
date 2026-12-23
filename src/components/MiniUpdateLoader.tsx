import { useState } from 'react';
import { CheckCircle2, GitBranch, RefreshCw } from 'lucide-react';
import { useAppUpdate } from '../context/AppUpdateContext';
import { useAuth } from '../context/AuthContext';
import { AppUpdatesSheet } from './AppUpdatesSheet';
import { useHasActiveFab } from './m3/M3Fab';

export function MiniUpdateLoader() {
  const hasFab = useHasActiveFab();
  const { isPlatformAdmin } = useAuth();
  const {
    currentVersion,
    releaseInfo,
    autoUpdating,
    updateStage,
    updateProgressText,
  } = useAppUpdate();
  const [sheetOpen, setSheetOpen] = useState(false);

  const isNativeBundledHost =
    typeof window !== 'undefined' && window.location?.hostname === 'app.mwalimuhub.hub';

  if (isNativeBundledHost || !isPlatformAdmin) return null;

  const isBusy = autoUpdating || updateStage === 'checking' || updateStage === 'syncing' || updateStage === 'applying';
  const repoSlug = releaseInfo?.repo || '';
  const commitShort = releaseInfo?.latestCommit?.shortSha || '';

  const label = isBusy
    ? updateProgressText || 'Updating...'
    : repoSlug
      ? `GitHub Sync · ${commitShort || `v${currentVersion}`}`
      : `Live · v${currentVersion}`;

  const loaderBottomClass = hasFab
    ? 'bottom-[calc(226px+env(safe-area-inset-bottom,0px))] min-[600px]:bottom-[166px]'
    : 'bottom-[calc(154px+env(safe-area-inset-bottom,0px))] min-[600px]:bottom-[84px]';

  return (
    <>
      <div
        className={`fixed right-3.5 min-[600px]:right-5 z-20 print:hidden pointer-events-auto transition-[bottom] duration-200 ${loaderBottomClass}`}
      >
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-label={`App sync status: ${label}. Tap for update details.`}
          className={`mh-mini-loader glass group !min-h-[34px] !h-[34px] !rounded-full px-3 flex items-center gap-2 text-[11px] font-extrabold font-[var(--font-head)] shadow-[var(--mh-shadow-sm)] border ${
            isBusy
              ? 'border-[var(--mh-primary)]/45 text-[var(--mh-primary)] mh-mini-loader-active'
              : 'border-[var(--mh-line)] text-[var(--mh-navy)] dark:text-[var(--mh-text)]'
          }`}
        >
          {isBusy ? (
            <span className="relative h-4 w-4 inline-flex items-center justify-center shrink-0" aria-hidden="true">
              <span className="mh-mini-orbit absolute inset-0 rounded-full border-2 border-[var(--mh-primary)]/25 border-t-[var(--mh-primary)]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--mh-primary)] animate-pulse" />
            </span>
          ) : repoSlug ? (
            <span className="relative h-3.5 w-3.5 inline-flex items-center justify-center shrink-0 text-[var(--mh-ee)]" aria-hidden="true">
              <GitBranch className="h-3.5 w-3.5" />
            </span>
          ) : (
            <span className="relative h-3.5 w-3.5 inline-flex items-center justify-center shrink-0 text-[var(--mh-ee)]" aria-hidden="true">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </span>
          )}

          <span className="max-w-[175px] truncate">{label}</span>

          {isBusy && (
            <RefreshCw className="h-3 w-3 animate-spin opacity-80 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>

      <AppUpdatesSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />
    </>
  );
}
