import { useState } from 'react';
import { CheckCircle2, Download, Loader2, RefreshCw, Smartphone } from 'lucide-react';
import { useAppUpdate } from '../context/AppUpdateContext';
import { ConfirmSheet, GlassCard, Pill } from './ui';

interface PWAInstallButtonProps {
  variant?: 'tile' | 'row' | 'tonal';
  className?: string;
}

export function PWAInstallButton({ variant = 'row', className = '' }: PWAInstallButtonProps) {
  const {
    currentVersion,
    isApprovedForUpdate,
    pendingVersion,
    latestApkDownloadUrl,
    latestApkVersion,
    apkDownloading,
    apkReadyPrompt,
    triggerApkDownload,
    installDownloadedApk,
    dismissApkReadyPrompt,
  } = useAppUpdate();

  const displayVer = latestApkDownloadUrl ? latestApkVersion : currentVersion;
  const badgeText = apkDownloading
    ? 'Downloading...'
    : isApprovedForUpdate
      ? `Update ${pendingVersion ? `v${pendingVersion}` : 'ready'}`
      : `v${displayVer}`;

  const handleInstallClick = () => {
    if (apkDownloading) return;

    // Always initiate direct APK download regardless of existing app install state
    void triggerApkDownload({
      url: latestApkDownloadUrl ?? undefined,
      version: latestApkVersion || currentVersion,
    });
  };

  return (
    <>
      {variant === 'tile' ? (
        <button
          type="button"
          disabled={apkDownloading}
          onClick={handleInstallClick}
          className={`block min-w-0 text-left disabled:opacity-75 ${className}`}
        >
          <GlassCard
            padding="md"
            className="h-full flex flex-col items-start justify-between gap-2.5 active:scale-[0.98] transition-transform"
          >
            <div className="w-full flex items-start justify-between gap-2">
              <span className="h-10 w-10 rounded-[14px] bg-gradient-to-b from-[#3b5bff] to-[#0029b7] text-white shadow-[var(--mh-shadow-sm)] inline-flex items-center justify-center shrink-0">
                {apkDownloading ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-5 w-5" aria-hidden="true" />
                )}
              </span>
              <Pill tone={isApprovedForUpdate ? 'ee' : 'me'} className="num !text-[10px]">
                {apkDownloading ? 'Saving' : 'APK'}
              </Pill>
            </div>
            <div className="min-w-0 w-full">
              <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-2 leading-tight font-[var(--font-head)]">
                {apkDownloading ? 'Downloading APK...' : 'Install app'}
              </p>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)] line-clamp-2 mt-0.5 num">
                {apkDownloading
                  ? `Downloading v${displayVer}`
                  : `Download APK · v${displayVer}`}
              </p>
            </div>
          </GlassCard>
        </button>
      ) : variant === 'tonal' ? (
        <button
          type="button"
          disabled={apkDownloading}
          onClick={handleInstallClick}
          className={`btn-tonal disabled:opacity-75 ${className}`}
        >
          {apkDownloading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            {apkDownloading
              ? 'Downloading APK...'
              : `Install app (v${displayVer})`}
          </span>
        </button>
      ) : (
        <button
          type="button"
          disabled={apkDownloading}
          onClick={handleInstallClick}
          className={`btn-tonal w-full !min-h-[52px] !px-4 !rounded-[16px] !justify-start gap-3 disabled:opacity-75 ${className}`}
        >
          {apkDownloading ? (
            <Loader2 className="h-5 w-5 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-5 w-5 shrink-0" aria-hidden="true" />
          )}
          <span className="flex-1 text-left">
            {apkDownloading ? 'Downloading APK...' : 'Install app'}
          </span>
          <span className="num text-[11px] font-extrabold text-[var(--mh-primary)]">
            {badgeText}
          </span>
        </button>
      )}

      <ConfirmSheet
        open={Boolean(apkReadyPrompt)}
        onClose={dismissApkReadyPrompt}
        onConfirm={installDownloadedApk}
        title="Download complete — Install now?"
        description={
          apkReadyPrompt
            ? `${apkReadyPrompt.filename} has finished downloading. Tap Install APK (or open the downloaded file in your Downloads bar) to install Mwalimu Hub.`
            : ''
        }
        confirmLabel="Install APK"
        cancelLabel="Later"
      />
    </>
  );
}

/**
 * Single clean Update / Updated tile or row (no complex GitHub settings UI).
 * Allows updating anyway regardless of whether the app is already installed.
 */
export function AppUpdateButton({
  variant = 'tile',
  className = '',
}: {
  variant?: 'tile' | 'row';
  className?: string;
}) {
  const {
    currentVersion,
    hasUpdateAvailable,
    isApprovedForUpdate,
    needsAdminApproval,
    isAdmin,
    pendingVersion,
    latestApkDownloadUrl,
    latestApkVersion,
    checking,
    updating,
    approving,
    checkGithubUpdates,
    approvePendingRelease,
    applyApprovedUpdate,
    triggerApkDownload,
  } = useAppUpdate();
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);

  const showUpdate = Boolean(hasUpdateAvailable);
  const label = showUpdate ? 'Update now' : 'Updated';
  const busy = checking || updating || approving;

  const handlePress = async () => {
    if (busy) return;
    if (isApprovedForUpdate) {
      await applyApprovedUpdate();
      return;
    }
    if (isAdmin && needsAdminApproval) {
      setConfirmApproveOpen(true);
      return;
    }
    const info = await checkGithubUpdates(undefined, { manual: false });
    if (info?.latestApkUrl) {
      await triggerApkDownload({
        url: info.latestApkUrl,
        version: info.latestApkVersion || latestApkVersion || currentVersion,
      });
      return;
    }
    if (latestApkDownloadUrl) {
      await triggerApkDownload({
        url: latestApkDownloadUrl,
        version: latestApkVersion || currentVersion,
      });
      return;
    }
    // Even if already installed or on same version, refresh caches & apply latest build anyway
    await applyApprovedUpdate({ force: true });
  };

  const subtitle = updating
    ? 'Updating...'
    : checking
    ? 'Checking...'
    : showUpdate && pendingVersion
    ? `v${pendingVersion} ready · Tap to update`
    : `v${currentVersion} · Tap to update`;

  return (
    <>
      {variant === 'tile' ? (
        <button
          type="button"
          disabled={busy}
          onClick={handlePress}
          className={`block min-w-0 text-left disabled:opacity-75 ${className}`}
        >
          <GlassCard
            padding="md"
            className="h-full flex flex-col items-start justify-between gap-2.5 active:scale-[0.98] transition-transform"
          >
            <div className="w-full flex items-start justify-between gap-2">
              <span
                className={`h-10 w-10 rounded-[14px] inline-flex items-center justify-center shrink-0 ${
                  showUpdate
                    ? 'bg-[var(--mh-primary)] text-white'
                    : 'bg-[var(--mh-ee-bg)] text-[var(--mh-ee)]'
                }`}
              >
                {showUpdate || busy ? (
                  <RefreshCw className={`h-5 w-5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                )}
              </span>
              <Pill tone={showUpdate ? 'primary' : 'ee'} className="num !text-[10px]">
                {label}
              </Pill>
            </div>
            <div className="min-w-0 w-full">
              <p className="text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-2 leading-tight font-[var(--font-head)]">
                {label}
              </p>
              <p className="text-[11px] font-semibold text-[var(--mh-muted)] line-clamp-2 mt-0.5 num">
                {subtitle}
              </p>
            </div>
          </GlassCard>
        </button>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={handlePress}
          className={`btn-tonal w-full !min-h-[52px] !px-4 !rounded-[16px] !justify-start gap-3 text-[var(--mh-navy)] dark:text-[var(--mh-text)] disabled:opacity-75 ${className}`}
        >
          {showUpdate || busy ? (
            <RefreshCw
              className={`h-5 w-5 text-[var(--mh-primary)] shrink-0 ${busy ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2 className="h-5 w-5 text-[var(--mh-ee)] shrink-0" aria-hidden="true" />
          )}
          <span className="flex-1 text-left">
            {label}{' '}
            <span className="text-xs font-semibold text-[var(--mh-muted)] num">
              ({showUpdate && pendingVersion ? `v${pendingVersion}` : `v${currentVersion}`})
            </span>
          </span>
          <Pill tone={showUpdate ? 'primary' : 'ee'} className="num !text-[11px]">
            {label}
          </Pill>
        </button>
      )}

      <ConfirmSheet
        open={confirmApproveOpen}
        onClose={() => {
          if (!approving) setConfirmApproveOpen(false);
        }}
        onConfirm={() => {
          void approvePendingRelease().then((ok) => {
            if (ok) {
              setConfirmApproveOpen(false);
              void applyApprovedUpdate();
            }
          });
        }}
        title={`Update to v${pendingVersion || currentVersion}?`}
        description="Approve this new version for all users and apply the update now."
        confirmLabel="Approve & update"
        busy={approving}
      />
    </>
  );
}
