import { useEffect, useState } from 'react';
import { CheckCircle2, Download, GitBranch, RefreshCw, Smartphone, Sparkles } from 'lucide-react';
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
    governance,
    releaseInfo,
    checking,
    updating,
    autoUpdating,
    updateProgressText,
    pendingVersion,
    isAdmin,
    approving,
    latestApkDownloadUrl,
    latestApkVersion,
    checkGithubUpdates,
    saveRepoSettings,
    applyApprovedUpdate,
    triggerApkDownload,
    openWhatsNew,
  } = useAppUpdate();

  const [repoInput, setRepoInput] = useState(governance.githubRepo || releaseInfo?.repo || '');
  const [savingRepo, setSavingRepo] = useState(false);

  useEffect(() => {
    const detected = governance.githubRepo || releaseInfo?.repo || '';
    if (detected && !repoInput) {
      setRepoInput(detected);
    }
  }, [governance.githubRepo, releaseInfo?.repo, repoInput]);

  const latestApk = releaseInfo?.latestRelease?.apk ?? null;
  const activeRepo = releaseInfo?.repo || governance.githubRepo || '';
  const latestCommit = releaseInfo?.latestCommit ?? null;

  const handleInstallNow = () => {
    void triggerApkDownload({
      url: latestApkDownloadUrl ?? undefined,
      version: latestApkVersion || currentVersion,
    });
  };

  const handleSaveRepo = async () => {
    setSavingRepo(true);
    try {
      await saveRepoSettings({
        githubRepo: repoInput.trim(),
        customApkUrl: governance.customApkUrl || '',
      });
    } finally {
      setSavingRepo(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={() => {
        if (!updating) onClose();
      }}
      title="Updates & GitHub Sync"
      subtitle={`Mwalimu Hub · v${currentVersion}`}
    >
      <div className="space-y-4">
        <GlassCard padding="md" className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="mh-label">Automatic sync</p>
              <h4 className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] mt-0.5 flex items-center gap-1.5">
                <GitBranch className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span>{activeRepo || 'Auto-sync enabled'}</span>
              </h4>
            </div>
            <Pill tone={autoUpdating ? 'primary' : 'ee'} className="shrink-0">
              {autoUpdating ? 'Syncing' : 'Live'}
            </Pill>
          </div>

          <div className="rounded-[14px] bg-[var(--mh-bg)]/70 border border-[var(--mh-line)] px-3.5 py-2.5 space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {autoUpdating ? (
                <RefreshCw className="h-3.5 w-3.5 text-[var(--mh-primary)] animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--mh-ee)] shrink-0" aria-hidden="true" />
              )}
              <span>{updateProgressText || `Running v${currentVersion}`}</span>
            </div>
            {latestCommit && (
              <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">
                Latest commit <span className="num">{latestCommit.shortSha}</span> · {latestCommit.message}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={checking || updating}
            onClick={() => void checkGithubUpdates(activeRepo || undefined, { manual: true })}
            className="btn-tonal w-full !min-h-[44px] text-xs"
          >
            <RefreshCw className={`h-4 w-4 shrink-0 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{checking ? 'Checking GitHub...' : 'Check & sync now'}</span>
          </button>
        </GlassCard>

        {isAdmin && (
          <GlassCard padding="md" className="space-y-2.5">
            <div>
              <p className="mh-label">GitHub Repository Sync</p>
              <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">
                Link your GitHub repo (`owner/repo`) for live commits and APK releases.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="e.g. hart-tech/mwalimu-hub"
                className="flex-1 min-w-0 !text-sm"
              />
              <SaveButton
                type="button"
                saving={savingRepo || approving}
                onClick={() => void handleSaveRepo()}
                idleLabel="Sync repo"
                savingLabel="Saving..."
                className="!min-h-[50px] !px-4 text-xs shrink-0"
              />
            </div>
          </GlassCard>
        )}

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
              className="btn-primary !min-h-[60px] !px-3.5 !py-2.5 !rounded-[16px] !justify-start text-left gap-3"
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
                  {updating ? 'Updating...' : 'Apply update now'}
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
              <span>Update v{pendingVersion} ready</span>
            </div>
            <SaveButton
              type="button"
              saving={updating}
              onClick={() => void applyApprovedUpdate({ force: true })}
              idleLabel={`Install update (v${pendingVersion})`}
              savingLabel="Updating..."
              className="w-full !min-h-[46px] !text-xs"
            />
          </GlassCard>
        )}
      </div>
    </Sheet>
  );
}
