import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { registerSW } from 'virtual:pwa-register';
import { useDocs } from '../hooks/useDocs';
import { saveDoc } from '../lib/docs';
import {
  APP_VERSION,
  buildApkDownloadHref,
  compareSemver,
  fetchAppReleaseInfo,
  fetchVersionManifest,
  getAppDisplayOrigin,
  isSafeApkUrl,
  isValidGithubRepo,
  normalizeGithubRepoInput,
  normalizeVersionString,
  type AppReleaseGovernanceDoc,
  type AppReleaseStatusResponse,
  type VersionJsonManifest,
} from '../lib/appVersion';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

const VERSION_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // Every 4 hours
const FOCUS_CHECK_THROTTLE_MS = 10 * 60 * 1000; // Max once per 10 min on tab return
const BUILD_ID_STORAGE_KEY = 'mh_acknowledged_build_id';
const WHATS_NEW_ACK_STORAGE_KEY = 'mh_whats_new_ack_key';

function readStoredBuildId(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(BUILD_ID_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

function writeStoredBuildId(buildId: string): void {
  if (typeof window === 'undefined' || !buildId.trim()) return;
  try {
    window.localStorage.setItem(BUILD_ID_STORAGE_KEY, buildId.trim());
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function writeAckWhatsNewKey(key: string): void {
  if (typeof window === 'undefined' || !key.trim()) return;
  try {
    window.localStorage.setItem(WHATS_NEW_ACK_STORAGE_KEY, key.trim());
  } catch {
    // Ignore storage quota errors
  }
}

export interface WhatsNewFeatureItem {
  title: string;
  summary: string;
}

const DEFAULT_WHATS_NEW_FEATURES: WhatsNewFeatureItem[] = [
  {
    title: 'Learner dashboards & KNEC Pathway scores',
    summary:
      'Learners can now view STEM, Social Science, and Arts & Sports pathway percentages alongside full-year subject progress.',
  },
  {
    title: 'Smarter coaching from Wafula & Career Explorer',
    summary:
      'Wafula spots dropping subjects across exams early, and learners can tap any suggested career to explore study paths and universities.',
  },
  {
    title: 'Direct app download & smoother transitions',
    summary:
      'Installing Mwalimu Hub on Android now starts the download right away, and menus and tiles open with smooth animations.',
  },
  {
    title: 'School Wallet & Admin Session Monitor',
    summary:
      'School leaders can top up via M-Pesa cleanly, and admins can inspect full sign-in, quiz, and connectivity timelines.',
  },
];

export interface ApkDownloadPromptState {
  version: string;
  filename: string;
  blobUrl: string;
  serverUrl: string;
}

interface AppUpdateContextValue {
  currentVersion: string;
  appUrl: string;
  governance: AppReleaseGovernanceDoc;
  releaseInfo: AppReleaseStatusResponse | null;
  versionManifest: VersionJsonManifest | null;
  checking: boolean;
  updating: boolean;
  approving: boolean;
  apkDownloading: boolean;
  apkReadyPrompt: ApkDownloadPromptState | null;
  swUpdateReady: boolean;
  hasNewBuildId: boolean;
  liveBuildId: string | null;
  hasNewGithubRelease: boolean;
  hasNewManifestVersion: boolean;
  hasUpdateAvailable: boolean;
  pendingVersion: string | null;
  isAdmin: boolean;
  isApprovedForUpdate: boolean;
  needsAdminApproval: boolean;
  approvedApkDownloadUrl: string | null;
  approvedApkVersion: string;
  candidateApkDownloadUrl: string | null;
  latestApkDownloadUrl: string | null;
  latestApkVersion: string;
  whatsNewOpen: boolean;
  whatsNewVersion: string;
  whatsNewFeatures: WhatsNewFeatureItem[];
  openWhatsNew: () => void;
  dismissWhatsNew: () => void;
  checkGithubUpdates: (
    overrideRepo?: string,
    options?: { manual?: boolean }
  ) => Promise<AppReleaseStatusResponse | null>;
  saveRepoSettings: (params: { githubRepo: string; customApkUrl: string }) => Promise<boolean>;
  approvePendingRelease: () => Promise<boolean>;
  revokeReleaseApproval: () => Promise<boolean>;
  applyApprovedUpdate: (options?: { force?: boolean }) => Promise<void>;
  triggerApkDownload: (params?: {
    url?: string | null;
    version?: string | null;
    onMissingApk?: () => Promise<void> | void;
  }) => Promise<boolean>;
  installDownloadedApk: () => void;
  dismissApkReadyPrompt: () => void;
}

const AppUpdateContext = createContext<AppUpdateContextValue | undefined>(undefined);

const RELEASE_DOC_PATH = 'school/app_release';

export function AppUpdateProvider({ children }: { children: ReactNode }) {
  const { profile, isPlatformAdmin, activeSchoolId } = useAuth();
  const { showError, showSuccess } = useToast();
  const { docs: schoolDocs, refetch: refetchSchoolDocs } = useDocs('school');

  // [4] Only the Platform Admin approves app version updates (not school Head Teachers)
  const isAdmin = isPlatformAdmin;

  const [platformApproval, setPlatformApproval] = useState<AppReleaseGovernanceDoc | null>(null);

  const isNativeBundledHost =
    typeof window !== 'undefined' && window.location?.hostname === 'app.mwalimuhub.hub';

  const loadPlatformApproval = useCallback(async () => {
    if (isNativeBundledHost) return;
    try {
      const res = await fetch('/api/app/release-approval');
      if (!res.ok) return;
      const body = (await res.json()) as AppReleaseGovernanceDoc;
      setPlatformApproval({
        githubRepo: typeof body.githubRepo === 'string' ? body.githubRepo : '',
        customApkUrl: typeof body.customApkUrl === 'string' ? body.customApkUrl : '',
        approvedVersion: typeof body.approvedVersion === 'string' ? body.approvedVersion : '',
        approvedTag: typeof body.approvedTag === 'string' ? body.approvedTag : '',
        approvedApkUrl: typeof body.approvedApkUrl === 'string' ? body.approvedApkUrl : '',
        approvedNotes: typeof body.approvedNotes === 'string' ? body.approvedNotes : '',
        approvedBy: typeof body.approvedBy === 'string' ? body.approvedBy : '',
        approvedById: typeof body.approvedById === 'string' ? body.approvedById : '',
        approvedAt: typeof body.approvedAt === 'number' ? body.approvedAt : undefined,
        requireAdminApproval: body.requireAdminApproval !== false,
      });
    } catch {
      // Fall back to school doc governance if offline
    }
  }, []);

  useEffect(() => {
    void loadPlatformApproval();
  }, [loadPlatformApproval]);

  const governance = useMemo<AppReleaseGovernanceDoc>(() => {
    const doc = schoolDocs.find((d) => d.path === RELEASE_DOC_PATH);
    const schoolBody = (doc?.body ?? {}) as AppReleaseGovernanceDoc;
    const base = platformApproval ?? schoolBody;
    return {
      githubRepo:
        typeof base.githubRepo === 'string' && base.githubRepo
          ? base.githubRepo
          : typeof schoolBody.githubRepo === 'string'
            ? schoolBody.githubRepo
            : '',
      customApkUrl:
        typeof base.customApkUrl === 'string' && base.customApkUrl
          ? base.customApkUrl
          : typeof schoolBody.customApkUrl === 'string'
            ? schoolBody.customApkUrl
            : '',
      approvedVersion: typeof base.approvedVersion === 'string' ? base.approvedVersion : '',
      approvedTag: typeof base.approvedTag === 'string' ? base.approvedTag : '',
      approvedApkUrl: typeof base.approvedApkUrl === 'string' ? base.approvedApkUrl : '',
      approvedNotes: typeof base.approvedNotes === 'string' ? base.approvedNotes : '',
      approvedBy: typeof base.approvedBy === 'string' ? base.approvedBy : '',
      approvedById: typeof base.approvedById === 'string' ? base.approvedById : '',
      approvedAt: typeof base.approvedAt === 'number' ? base.approvedAt : undefined,
      lastCheckedAt:
        typeof schoolBody.lastCheckedAt === 'number' ? schoolBody.lastCheckedAt : undefined,
      requireAdminApproval: base.requireAdminApproval !== false,
    };
  }, [platformApproval, schoolDocs]);

  const [releaseInfo, setReleaseInfo] = useState<AppReleaseStatusResponse | null>(null);
  const [versionManifest, setVersionManifest] = useState<VersionJsonManifest | null>(null);
  const [acknowledgedBuildId, setAcknowledgedBuildId] = useState<string>(() => readStoredBuildId());
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [approving, setApproving] = useState(false);
  const [apkDownloading, setApkDownloading] = useState(false);
  const [apkReadyPrompt, setApkReadyPrompt] = useState<ApkDownloadPromptState | null>(null);
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);

  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const lastFocusCheckRef = useRef<number>(0);
  const apkBlobUrlRef = useRef<string | null>(null);

  // Detect post-update reload (_upd query param) and open blurred What's New dialog cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      const updParam = url.searchParams.get('_upd');
      if (updParam) {
        url.searchParams.delete('_upd');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
        const timer = window.setTimeout(() => {
          setWhatsNewOpen(true);
        }, 380);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // Ignore URL parse errors
    }
  }, []);

  useEffect(() => {
    return () => {
      if (apkBlobUrlRef.current) {
        URL.revokeObjectURL(apkBlobUrlRef.current);
        apkBlobUrlRef.current = null;
      }
    };
  }, []);

  // Register Service Worker in manual prompt mode — skip inside bundled native Android APK
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      isNativeBundledHost ||
      !('serviceWorker' in navigator) ||
      !import.meta.env.PROD
    ) {
      return;
    }
    const updateSW = registerSW({
      immediate: false,
      onNeedRefresh() {
        setSwUpdateReady(true);
      },
      onRegisteredSW(_swUrl, registration) {
        swRegistrationRef.current = registration;
        if (registration?.waiting) {
          setSwUpdateReady(true);
        }
      },
    });
    updateSwRef.current = updateSW;
  }, []);

  const checkGithubUpdates = useCallback(
    async (
      overrideRepo?: string,
      options?: { manual?: boolean }
    ): Promise<AppReleaseStatusResponse | null> => {
      setChecking(true);
      try {
        const repoToUse = overrideRepo ?? governance.githubRepo;
        const [info, manifest] = await Promise.all([
          fetchAppReleaseInfo(repoToUse),
          fetchVersionManifest(),
          loadPlatformApproval(),
        ]);
        setReleaseInfo(info);
        if (manifest) setVersionManifest(manifest);

        let waitingSwDetected = false;
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
          await Promise.all(regs.map((r) => r.update().catch(() => {})));
          waitingSwDetected = regs.some((r) => Boolean(r.waiting));
          if (waitingSwDetected) {
            setSwUpdateReady(true);
          }
        } else if (swRegistrationRef.current) {
          await swRegistrationRef.current.update().catch(() => {});
          if (swRegistrationRef.current.waiting) {
            waitingSwDetected = true;
            setSwUpdateReady(true);
          }
        }

        if (options?.manual) {
          const relVer = info?.latestRelease?.version
            ? normalizeVersionString(info.latestRelease.version)
            : '';
          const manVer = manifest?.version ? normalizeVersionString(manifest.version) : '';
          const candidateVer =
            relVer && compareSemver(relVer, APP_VERSION) > 0
              ? relVer
              : manVer && compareSemver(manVer, APP_VERSION) > 0
              ? manVer
              : '';
          const approvedVer = normalizeVersionString(governance.approvedVersion);
          const hasApprovedNewer = Boolean(
            approvedVer && compareSemver(approvedVer, APP_VERSION) > 0
          );
          const freshBuildId = (manifest?.buildId || info?.buildId || '').trim();
          const hasServerBuildChange = Boolean(
            freshBuildId && acknowledgedBuildId && freshBuildId !== acknowledgedBuildId
          );

          if (hasApprovedNewer || waitingSwDetected || hasServerBuildChange) {
            showSuccess(
              `Update ${approvedVer ? `v${approvedVer} ` : ''}is ready — tap Update now.`
            );
          } else if (candidateVer && approvedVer !== candidateVer) {
            showSuccess(
              `v${candidateVer} found and awaiting Platform Admin approval before install.`
            );
          } else {
            showSuccess(`Updated — running the latest version (v${APP_VERSION}).`);
          }
        }

        return info;
      } catch (err) {
        if (options?.manual) {
          showError(err);
        }
        return null;
      } finally {
        setChecking(false);
      }
    },
    [
      governance.githubRepo,
      governance.approvedVersion,
      acknowledgedBuildId,
      loadPlatformApproval,
      showError,
      showSuccess,
    ]
  );

  // Sync first-boot buildId cleanly into localStorage so fresh loads show "Updated"
  const liveBuildId =
    (versionManifest?.buildId || releaseInfo?.buildId || '').trim() || null;

  useEffect(() => {
    if (!liveBuildId) return;
    const stored = readStoredBuildId();
    if (!stored) {
      writeStoredBuildId(liveBuildId);
      setAcknowledgedBuildId(liveBuildId);
    }
  }, [liveBuildId]);

  // [4] Check version.json + release info on launch, focus return (throttled), and every 4 hours
  useEffect(() => {
    if (isNativeBundledHost) return;
    let active = true;
    const runChecks = () => {
      lastFocusCheckRef.current = Date.now();
      void loadPlatformApproval();
      void fetchVersionManifest().then((m) => {
        if (active && m) setVersionManifest(m);
      });
      void fetchAppReleaseInfo(governance.githubRepo)
        .then((info) => {
          if (active) setReleaseInfo(info);
        })
        .catch(() => {
          // Silent background check; explicit button shows errors
        });
    };

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastFocusCheckRef.current < FOCUS_CHECK_THROTTLE_MS) return;
      runChecks();
    };

    runChecks();
    const timerId = window.setInterval(runChecks, VERSION_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [governance.githubRepo, loadPlatformApproval]);

  const latestRelease = releaseInfo?.latestRelease ?? null;
  const hasNewGithubRelease = Boolean(
    latestRelease && compareSemver(latestRelease.version, APP_VERSION) > 0
  );
  const hasNewManifestVersion = Boolean(
    versionManifest?.version && compareSemver(versionManifest.version, APP_VERSION) > 0
  );

  const approvedNorm = normalizeVersionString(governance.approvedVersion);
  const latestNorm = normalizeVersionString(
    latestRelease?.version ?? (hasNewManifestVersion ? versionManifest?.version : '')
  );
  const hasApprovedNewerVersion = Boolean(
    approvedNorm && compareSemver(approvedNorm, APP_VERSION) > 0
  );

  const hasNewBuildId = Boolean(
    liveBuildId && acknowledgedBuildId && liveBuildId !== acknowledgedBuildId
  );

  const pendingVersion =
    hasApprovedNewerVersion
      ? approvedNorm
      : hasNewGithubRelease || hasNewManifestVersion
      ? latestNorm
      : hasNewBuildId || swUpdateReady
      ? versionManifest?.version || APP_VERSION
      : null;

  // Live server buildId updates & waiting service workers apply seamlessly; explicit GitHub semver bumps still respect Platform Admin approval
  const isApprovedForUpdate = useMemo(() => {
    if (hasApprovedNewerVersion || hasNewBuildId || swUpdateReady) {
      return true;
    }
    if (hasNewGithubRelease || hasNewManifestVersion) {
      return Boolean(approvedNorm && latestNorm && approvedNorm === latestNorm);
    }
    return false;
  }, [
    hasApprovedNewerVersion,
    hasNewBuildId,
    swUpdateReady,
    hasNewGithubRelease,
    hasNewManifestVersion,
    approvedNorm,
    latestNorm,
  ]);

  const needsAdminApproval = useMemo(() => {
    if (hasNewGithubRelease || hasNewManifestVersion) {
      return Boolean(latestNorm && approvedNorm !== latestNorm);
    }
    return false;
  }, [
    hasNewGithubRelease,
    hasNewManifestVersion,
    latestNorm,
    approvedNorm,
  ]);

  const hasUpdateAvailable = Boolean(
    isApprovedForUpdate ||
      (isAdmin && (needsAdminApproval || hasNewGithubRelease || hasNewManifestVersion))
  );

  // Approved APK URL (only points to Platform Admin-approved version)
  const approvedApkDownloadUrl = useMemo(() => {
    const safeCustom = isSafeApkUrl(governance.customApkUrl);
    if (safeCustom) return safeCustom;

    const safeApproved = isSafeApkUrl(governance.approvedApkUrl);
    if (safeApproved) return safeApproved;

    if (latestRelease?.apk?.downloadUrl && approvedNorm && approvedNorm === latestNorm) {
      return isSafeApkUrl(latestRelease.apk.downloadUrl);
    }

    if (releaseInfo?.fallbackApkUrl) {
      return isSafeApkUrl(releaseInfo.fallbackApkUrl);
    }
    if (releaseInfo?.localApkAvailable) {
      return '/mwalimu-hub.apk';
    }
    if (versionManifest?.apkUrl && hasApprovedNewerVersion) {
      return isSafeApkUrl(versionManifest.apkUrl);
    }
    return null;
  }, [
    governance.customApkUrl,
    governance.approvedApkUrl,
    latestRelease,
    approvedNorm,
    latestNorm,
    releaseInfo,
    versionManifest?.apkUrl,
    hasApprovedNewerVersion,
  ]);

  const approvedApkVersion = useMemo(() => {
    if (approvedNorm) return approvedNorm;
    return APP_VERSION;
  }, [approvedNorm]);

  const candidateApkDownloadUrl = useMemo(() => {
    if (latestRelease?.apk?.downloadUrl) {
      return isSafeApkUrl(latestRelease.apk.downloadUrl);
    }
    return approvedApkDownloadUrl;
  }, [latestRelease, approvedApkDownloadUrl]);

  const latestApkDownloadUrl = useMemo(() => {
    if (latestRelease?.apk?.downloadUrl) {
      const safe = isSafeApkUrl(latestRelease.apk.downloadUrl);
      if (safe) return safe;
    }
    if (releaseInfo?.latestApkUrl) {
      const safe = isSafeApkUrl(releaseInfo.latestApkUrl);
      if (safe) return safe;
    }
    if (approvedApkDownloadUrl) {
      return approvedApkDownloadUrl;
    }
    if (versionManifest?.apkUrl && releaseInfo?.localApkAvailable) {
      return isSafeApkUrl(versionManifest.apkUrl);
    }
    return null;
  }, [
    latestRelease,
    releaseInfo?.latestApkUrl,
    releaseInfo?.localApkAvailable,
    approvedApkDownloadUrl,
    versionManifest?.apkUrl,
  ]);

  const latestApkVersion = useMemo(() => {
    const raw =
      latestRelease?.version ||
      releaseInfo?.latestApkVersion ||
      approvedApkVersion ||
      versionManifest?.version ||
      APP_VERSION;
    return normalizeVersionString(raw) || APP_VERSION;
  }, [latestRelease?.version, releaseInfo?.latestApkVersion, approvedApkVersion, versionManifest?.version]);

  const postPlatformApproval = useCallback(async (payload: Record<string, unknown>) => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Sign in required.');
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
    const res = await fetch('/api/app/release-approval', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(anonKey ? { 'x-supabase-apikey': anonKey } : {}),
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as AppReleaseGovernanceDoc & { error?: string };
    if (!res.ok) {
      throw new Error(json.error || 'Could not update release approval.');
    }
    setPlatformApproval(json);
    return json;
  }, []);

  const saveRepoSettings = useCallback(
    async ({ githubRepo, customApkUrl }: { githubRepo: string; customApkUrl: string }) => {
      if (!isAdmin) {
        showError('Only the Platform Admin can update release settings.');
        return false;
      }
      const normRepo = normalizeGithubRepoInput(githubRepo);
      if (normRepo && !isValidGithubRepo(normRepo)) {
        showError('Enter a valid GitHub repository like owner/mwalimu-hub.');
        return false;
      }
      const trimmedApk = customApkUrl.trim();
      if (trimmedApk && !isSafeApkUrl(trimmedApk)) {
        showError('APK URL must be HTTPS on github.com or your app domain.');
        return false;
      }

      setApproving(true);
      try {
        await postPlatformApproval({
          action: 'settings',
          githubRepo: normRepo,
          customApkUrl: trimmedApk,
        });
        if (activeSchoolId) {
          await saveDoc(RELEASE_DOC_PATH, {
            githubRepo: normRepo,
            customApkUrl: trimmedApk,
            requireAdminApproval: true,
          }).catch(() => {});
          await refetchSchoolDocs();
        }
        if (normRepo) {
          await checkGithubUpdates(normRepo);
        }
        showSuccess('GitHub & APK release settings saved.');
        return true;
      } catch (err) {
        showError(err);
        return false;
      } finally {
        setApproving(false);
      }
    },
    [
      isAdmin,
      activeSchoolId,
      postPlatformApproval,
      refetchSchoolDocs,
      checkGithubUpdates,
      showError,
      showSuccess,
    ]
  );

  const approvePendingRelease = useCallback(async () => {
    if (!isAdmin) {
      showError('Only the Platform Admin can approve app updates.');
      return false;
    }
    const targetVersion =
      latestRelease?.version || versionManifest?.version || APP_VERSION;
    const targetTag = latestRelease?.tag || `v${targetVersion}`;
    const targetApk =
      latestRelease?.apk?.downloadUrl ||
      governance.customApkUrl ||
      versionManifest?.apkUrl ||
      '';
    const notes =
      latestRelease?.notes?.slice(0, 1500) ||
      versionManifest?.notes?.slice(0, 1500) ||
      '';

    setApproving(true);
    try {
      await postPlatformApproval({
        action: 'approve',
        githubRepo: releaseInfo?.repo || governance.githubRepo || '',
        approvedVersion: targetVersion,
        approvedTag: targetTag,
        approvedApkUrl: targetApk,
        approvedNotes: notes,
      });
      if (activeSchoolId) {
        await saveDoc(RELEASE_DOC_PATH, {
          githubRepo: releaseInfo?.repo || governance.githubRepo || '',
          approvedVersion: targetVersion,
          approvedTag: targetTag,
          approvedApkUrl: targetApk,
          approvedNotes: notes,
          approvedBy: profile?.name || profile?.username || 'Platform Admin',
          approvedById: profile?.id || '',
          approvedAt: Date.now(),
          lastCheckedAt: Date.now(),
          requireAdminApproval: true,
        }).catch(() => {});
        await refetchSchoolDocs();
      }
      showSuccess(`Platform Admin approved Mwalimu Hub v${targetVersion} for rollout.`);
      return true;
    } catch (err) {
      showError(err);
      return false;
    } finally {
      setApproving(false);
    }
  }, [
    isAdmin,
    activeSchoolId,
    latestRelease,
    versionManifest,
    releaseInfo?.repo,
    governance.githubRepo,
    governance.customApkUrl,
    profile,
    postPlatformApproval,
    refetchSchoolDocs,
    showError,
    showSuccess,
  ]);

  const revokeReleaseApproval = useCallback(async () => {
    if (!isAdmin) return false;
    setApproving(true);
    try {
      await postPlatformApproval({ action: 'revoke' });
      if (activeSchoolId) {
        await saveDoc(RELEASE_DOC_PATH, {
          approvedVersion: '',
          approvedTag: '',
          approvedApkUrl: '',
          approvedNotes: '',
          approvedBy: '',
          approvedById: '',
          approvedAt: null,
        }).catch(() => {});
        await refetchSchoolDocs();
      }
      showSuccess('Update approval revoked. Devices remain on the current version.');
      return true;
    } catch (err) {
      showError(err);
      return false;
    } finally {
      setApproving(false);
    }
  }, [isAdmin, activeSchoolId, postPlatformApproval, refetchSchoolDocs, showError, showSuccess]);

  const dismissApkReadyPrompt = useCallback(() => {
    setApkReadyPrompt(null);
  }, []);

  const installDownloadedApk = useCallback(() => {
    const promptState = apkReadyPrompt;
    if (!promptState) return;
    const anchor = document.createElement('a');
    anchor.href = promptState.blobUrl || promptState.serverUrl;
    anchor.download = promptState.filename;
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    showSuccess(
      `Open "${promptState.filename}" in your Downloads bar and tap Install.`
    );
    setApkReadyPrompt(null);
  }, [apkReadyPrompt, showSuccess]);

  const triggerApkDownload = useCallback(
    async (params?: {
      url?: string | null;
      version?: string | null;
      onMissingApk?: () => Promise<void> | void;
    }): Promise<boolean> => {
      const targetUrl = params?.url ?? latestApkDownloadUrl ?? approvedApkDownloadUrl ?? undefined;
      const targetVersion =
        normalizeVersionString(params?.version ?? latestApkVersion ?? approvedApkVersion) ||
        APP_VERSION;
      const href = buildApkDownloadHref({
        url: targetUrl,
        version: targetVersion,
      });
      const filename = `Mwalimu-Hub-v${targetVersion}.apk`;

      setApkDownloading(true);
      let serverStatusError: string | null = null;
      try {
        showSuccess(`Starting download (${filename})...`);
        const res = await fetch(href, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          serverStatusError = errBody.error || `Could not download APK (${res.status}).`;
          if (res.status === 404 && params?.onMissingApk) {
            await params.onMissingApk();
            return false;
          }
          showError(serverStatusError);
          return false;
        }

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('application/json') || contentType.includes('text/html')) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          serverStatusError =
            errBody.error ||
            'Please sign in cleanly and try Install app again to download the APK.';
          showError(serverStatusError);
          return false;
        }

        const buf = await res.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const isZipApk = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
        if (!isZipApk) {
          serverStatusError =
            'Download was interrupted by a browser session check. Refresh once and tap Install app again.';
          showError(serverStatusError);
          return false;
        }

        const apkBlob = new Blob([bytes], {
          type: 'application/vnd.android.package-archive',
        });
        if (apkBlobUrlRef.current) {
          URL.revokeObjectURL(apkBlobUrlRef.current);
        }
        const blobUrl = URL.createObjectURL(apkBlob);
        apkBlobUrlRef.current = blobUrl;

        const anchor = document.createElement('a');
        anchor.href = blobUrl;
        anchor.download = filename;
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();

        setApkReadyPrompt({
          version: targetVersion,
          filename,
          blobUrl,
          serverUrl: href,
        });
        showSuccess(`Download complete (${filename}). Tap Install APK to continue.`);
        return true;
      } catch (err) {
        const msg =
          serverStatusError ||
          (err instanceof Error && err.message
            ? err.message
            : 'Could not download the Android APK. Check your connection and try again.');
        showError(msg);
        return false;
      } finally {
        setApkDownloading(false);
      }
    },
    [
      latestApkDownloadUrl,
      latestApkVersion,
      approvedApkDownloadUrl,
      approvedApkVersion,
      showError,
      showSuccess,
    ]
  );

  const applyApprovedUpdate = useCallback(async (options?: { force?: boolean }) => {
    if (!isApprovedForUpdate && !options?.force) {
      showError('This update requires Platform Admin approval before installing.');
      return;
    }

    setUpdating(true);
    try {
      const cap =
        typeof window !== 'undefined'
          ? (window as unknown as {
              Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
            }).Capacitor
          : undefined;
      const isNativeAndroid = Boolean(
        cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android'
      );

      const apkTarget = approvedApkDownloadUrl || latestApkDownloadUrl;
      if (isNativeAndroid && apkTarget) {
        await triggerApkDownload({
          url: apkTarget,
          version: approvedApkVersion || latestApkVersion,
        });
        setUpdating(false);
        return;
      }

      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
        const waitingReg = regs.find((r) => Boolean(r.waiting)) ?? swRegistrationRef.current;

        if (waitingReg?.waiting) {
          await new Promise<void>((resolve) => {
            let settled = false;
            const finish = () => {
              if (!settled) {
                settled = true;
                navigator.serviceWorker.removeEventListener('controllerchange', finish);
                resolve();
              }
            };
            navigator.serviceWorker.addEventListener('controllerchange', finish);
            try {
              waitingReg.waiting?.postMessage({ type: 'SKIP_WAITING' });
            } catch {
              // Fall back to updateSwRef or timed reload
            }
            if (updateSwRef.current) {
              void updateSwRef.current(false).catch(() => {});
            }
            window.setTimeout(finish, 1200);
          });
        } else if (updateSwRef.current && swUpdateReady) {
          await updateSwRef.current(false).catch(() => {});
        }
      }

      if (typeof caches !== 'undefined') {
        const names = await caches.keys();
        await Promise.all(
          names
            .filter(
              (name) =>
                name.includes('workbox') ||
                name.includes('precache') ||
                name.includes('vite') ||
                name.includes('mwalimu') ||
                name.includes('assets')
            )
            .map((name) => caches.delete(name))
        );
      }

      if (liveBuildId) {
        writeStoredBuildId(liveBuildId);
        setAcknowledgedBuildId(liveBuildId);
      }
      setSwUpdateReady(false);

      showSuccess('Updating Mwalimu Hub to the latest version...');
      window.setTimeout(() => {
        try {
          const nextUrl = new URL(window.location.href);
          nextUrl.searchParams.set('_upd', String(Date.now()));
          window.location.replace(nextUrl.toString());
        } catch {
          window.location.reload();
        }
      }, 350);
    } catch (err) {
      showError(err);
      setUpdating(false);
    }
  }, [
    isApprovedForUpdate,
    swUpdateReady,
    liveBuildId,
    approvedApkDownloadUrl,
    approvedApkVersion,
    latestApkDownloadUrl,
    latestApkVersion,
    triggerApkDownload,
    showError,
    showSuccess,
  ]);

  const whatsNewVersion = useMemo(
    () =>
      normalizeVersionString(
        governance.approvedVersion || versionManifest?.version || APP_VERSION
      ) || APP_VERSION,
    [governance.approvedVersion, versionManifest?.version]
  );

  const whatsNewFeatures = useMemo<WhatsNewFeatureItem[]>(() => {
    const rawNotes = (governance.approvedNotes || versionManifest?.notes || '').trim();
    if (!rawNotes) return DEFAULT_WHATS_NEW_FEATURES;
    const parts = rawNotes
      .split(/\n+|·|\u2022/)
      .map((s) => s.replace(/^[-*]\s*/, '').trim())
      .filter((s) => s.length >= 12);
    if (parts.length >= 2) {
      return parts.slice(0, 5).map((line, i) => ({
        title: DEFAULT_WHATS_NEW_FEATURES[i]?.title || 'New improvement',
        summary: line.endsWith('.') ? line : `${line}.`,
      }));
    }
    return DEFAULT_WHATS_NEW_FEATURES;
  }, [governance.approvedNotes, versionManifest?.notes]);

  const openWhatsNew = useCallback(() => {
    setWhatsNewOpen(true);
  }, []);

  const dismissWhatsNew = useCallback(() => {
    const key = liveBuildId || whatsNewVersion;
    if (key) {
      writeAckWhatsNewKey(key);
    }
    setWhatsNewOpen(false);
  }, [liveBuildId, whatsNewVersion]);

  const value = useMemo<AppUpdateContextValue>(
    () => ({
      currentVersion: APP_VERSION,
      appUrl: releaseInfo?.appUrl || getAppDisplayOrigin(),
      governance,
      releaseInfo,
      versionManifest,
      checking,
      updating,
      approving,
      apkDownloading,
      apkReadyPrompt,
      swUpdateReady,
      hasNewBuildId,
      liveBuildId,
      hasNewGithubRelease,
      hasNewManifestVersion,
      hasUpdateAvailable,
      pendingVersion,
      isAdmin,
      isApprovedForUpdate,
      needsAdminApproval,
      approvedApkDownloadUrl,
      approvedApkVersion,
      candidateApkDownloadUrl,
      latestApkDownloadUrl,
      latestApkVersion,
      whatsNewOpen,
      whatsNewVersion,
      whatsNewFeatures,
      openWhatsNew,
      dismissWhatsNew,
      checkGithubUpdates,
      saveRepoSettings,
      approvePendingRelease,
      revokeReleaseApproval,
      applyApprovedUpdate,
      triggerApkDownload,
      installDownloadedApk,
      dismissApkReadyPrompt,
    }),
    [
      releaseInfo,
      versionManifest,
      governance,
      checking,
      updating,
      approving,
      apkDownloading,
      apkReadyPrompt,
      swUpdateReady,
      hasNewBuildId,
      liveBuildId,
      hasNewGithubRelease,
      hasNewManifestVersion,
      hasUpdateAvailable,
      pendingVersion,
      isAdmin,
      isApprovedForUpdate,
      needsAdminApproval,
      approvedApkDownloadUrl,
      approvedApkVersion,
      candidateApkDownloadUrl,
      latestApkDownloadUrl,
      latestApkVersion,
      whatsNewOpen,
      whatsNewVersion,
      whatsNewFeatures,
      openWhatsNew,
      dismissWhatsNew,
      checkGithubUpdates,
      saveRepoSettings,
      approvePendingRelease,
      revokeReleaseApproval,
      applyApprovedUpdate,
      triggerApkDownload,
      installDownloadedApk,
      dismissApkReadyPrompt,
    ]
  );

  return <AppUpdateContext.Provider value={value}>{children}</AppUpdateContext.Provider>;
}

export function useAppUpdate() {
  const ctx = useContext(AppUpdateContext);
  if (!ctx) {
    throw new Error('useAppUpdate must be used within AppUpdateProvider');
  }
  return ctx;
}
