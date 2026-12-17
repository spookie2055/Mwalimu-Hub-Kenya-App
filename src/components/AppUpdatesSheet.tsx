import { Download, Smartphone, Sparkles } from 'lucide-react';
import { useAppUpdate } from '../context/AppUpdateContext';
import { formatBytesLabel } from '../lib/appVersion';
import { GlassCard, Pill, SaveButton, Sheet } from './ui';

interface AppUpdatesSheetProps {
  open: boolean;
  onClose: () => void;
}

export function AppUpdatesSheet({ open, onClose }: AppUpdatesSheetProps) {
  const {
    currentVersion,
    releaseInfo,
    updating,
    pendingVersion,
    latestApkDownloadUrl,
    latestApkVersion,
    applyApprovedUpdate,
    triggerApkDownload,
    openWhatsNew,
  } = useAppUpdate();

  const latestApk = releaseInfo?.latestRelease?.apk ?? null;

  const handleInstallNow = () => {
    void triggerApkDownload({
      url: latestApkDownloadUrl ?? undefined,
      version: latestApkVersion || currentVersion,
    });
  };

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (!updating) onClose();
      }}
      title="Install Mwalimu Hub"
      subtitle={`Mwalimu Hub · v${currentVersion}`}
    >
      <div className="space-y-4">
        <GlassCard padding="md" className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="mh-label">Install on your device</p>
              <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] mt-0.5">
                Download latest app version
              </h4>
            </div>
            <Pill tone="primary" className="num shrink-0">
              v{latestApkDownloadUrl ? latestApkVersion : currentVersion}
            </Pill>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleInstallNow}
              className="min-h-[60px] px-3.5 py-2.5 rounded-[16px] text-left flex items-center gap-3 transition bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white shadow-[var(--mh-shadow-sm)] active:scale-[0.98]"
            >
              <span className="h-10 w-10 rounded-[12px] inline-flex items-center justify-center shrink-0 bg-white/20 text-white">
                <Download className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold font-[var(--font-head)] leading-tight">
                  Download Android (.apk)
                </p>
                <p className="text-[11px] font-semibold truncate mt-0.5 num text-white/85">
                  {`Latest v${latestApkDownloadUrl ? latestApkVersion : currentVersion}${
                    latestApk?.sizeBytes ? ` · ${formatBytesLabel(latestApk.sizeBytes)}` : ''
                  }`}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => void applyApprovedUpdate({ force: true })}
              disabled={updating}
              className="btn-tonal !min-h-[60px] !px-3.5 !py-2.5 !rounded-[16px] !justify-start gap-3 text-left disabled:opacity-75"
            >
              <span className="h-10 w-10 rounded-[12px] bg-[var(--mh-primary)]/10 text-[var(--mh-primary)] inline-flex items-center justify-center shrink-0">
                <Smartphone className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)] leading-tight">
                  {updating ? 'Updating...' : 'Update app now'}
                </p>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate mt-0.5">
                  Refresh &amp; apply latest build
                </p>
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              openWhatsNew();
            }}
            className="btn-tonal w-full !min-h-[44px] text-xs"
          >
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>See what&apos;s new in v{currentVersion}</span>
          </button>
        </GlassCard>

        {pendingVersion && (
          <GlassCard padding="md" className="!bg-[var(--mh-ee-bg)] border border-[var(--mh-ee)]/20 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[var(--mh-ee)]">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Update v{pendingVersion} available</span>
            </div>
            <SaveButton
              type="button"
              saving={updating}
              onClick={() => void applyApprovedUpdate({ force: true })}
              idleLabel={`Update now (v${pendingVersion})`}
              savingLabel="Updating..."
              className="w-full !min-h-[46px] !text-xs"
            />
          </GlassCard>
        )}
      </div>
    </Sheet>
  );
}
