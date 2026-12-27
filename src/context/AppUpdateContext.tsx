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
  APP_BUILD_ID,
  APP_VERSION,
  buildApkDownloadHref,
  compareSemver,
  computeUpdateMarker,
  fetchAppReleaseInfo,
  fetchVersionManifest,
  getAppDisplayOrigin,
  isSafeApkUrl,
  isValidGithubRepo,
  normalizeGithubRepoInput,
  normalizeVersionString,
  shouldAutoOpenWhatsNew,
  type AppReleaseGovernanceDoc,
  type AppReleaseStatusResponse,
  type VersionJsonManifest,
} from '../lib/appVersion';
import { saveLiveServerOrigin } from '../lib/authHelpers';
import { CURRENT_RELEASE } from '../lib/currentRelease';
import { isSearchCrawler } from '../lib/seo';
import { SUPABASE_ANON_KEY, supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

const VERSION_CHECK_INTERVAL_MS = 3 * 60 * 1000; // Check every 3 minutes
const FOCUS_CHECK_THROTTLE_MS = 30 * 1000; // Max once per 30s on tab/window focus
const BUILD_ID_STORAGE_KEY = 'mh_acknowledged_build_id';
const COMMIT_SHA_STORAGE_KEY = 'mh_acknowledged_commit_sha';
const PREV_UPDATE_MARKER_KEY = 'mh_prev_update_marker';
const WHATS_NEW_ACK_STORAGE_KEY = 'mh_whats_new_ack_key';
export const WHATS_NEW_ACK_RELEASE_KEY = 'mh_whats_new_ack_release_id';
export const WHATS_NEW_ACK_IDS_KEY = 'mh_whats_new_ack_ids';
const AUTO_APPLIED_SESSION_KEY = 'mh_auto_applied_marker';

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = globalThis.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise.then(
      (val) => {
        if (!settled) {
          settled = true;
          globalThis.clearTimeout(timer);
          resolve(val);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          globalThis.clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

export type UpdateSyncStage = 'idle' | 'checking' | 'syncing' | 'applying' | 'synced';

function readStoredValue(key: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(key)?.trim() ?? '';
  } catch {
    return '';
  }
}

function writeStoredValue(key: string, val: string): void {
  if (typeof window === 'undefined' || !val.trim()) return;
  try {
    window.localStorage.setItem(key, val.trim());
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function readStoredBuildId(): string {
  return readStoredValue(BUILD_ID_STORAGE_KEY);
}

function writeStoredBuildId(buildId: string): void {
  writeStoredValue(BUILD_ID_STORAGE_KEY, buildId);
}

function writeAckWhatsNewKey(key: string): void {
  writeStoredValue(WHATS_NEW_ACK_STORAGE_KEY, key);
}

function getScopedAckIdsKey(userId?: string | null): string {
  const clean = (userId || '').trim();
  return clean ? `${WHATS_NEW_ACK_IDS_KEY}::${clean}` : WHATS_NEW_ACK_IDS_KEY;
}

export function readAcknowledgedReleaseIds(userId?: string | null): string[] {
  if (typeof window === 'undefined') return [];
  const ids = new Set<string>();
  const singleGlobal = readStoredValue(WHATS_NEW_ACK_RELEASE_KEY);
  if (singleGlobal) ids.add(singleGlobal);
  for (const key of [WHATS_NEW_ACK_IDS_KEY, getScopedAckIdsKey(userId)]) {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item.trim()) ids.add(item.trim());
        }
      }
    } catch {
      // ignore corrupted storage
    }
  }
  return Array.from(ids);
}

export function isReleaseAcknowledged(releaseId: string, userId?: string | null): boolean {
  const clean = releaseId.trim();
  if (!clean) return false;
  return readAcknowledgedReleaseIds(userId).includes(clean);
}

export function recordReleaseAcknowledged(
  releaseIds: ReadonlyArray<string>,
  userId?: string | null
): void {
  if (typeof window === 'undefined') return;
  const cleaned = releaseIds.map((id) => id.trim()).filter(Boolean);
  if (cleaned.length === 0) return;
  writeStoredValue(WHATS_NEW_ACK_RELEASE_KEY, cleaned[0]);
  for (const key of [WHATS_NEW_ACK_IDS_KEY, getScopedAckIdsKey(userId)]) {
    try {
      const existing = readAcknowledgedReleaseIds(key === WHATS_NEW_ACK_IDS_KEY ? null : userId);
      const merged = Array.from(new Set([...cleaned, ...existing])).slice(0, 60);
      window.localStorage.setItem(key, JSON.stringify(merged));
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }
}

export interface WhatsNewFeatureItem {
  title: string;
  summary: string;
}

const DEFAULT_WHATS_NEW_FEATURES: WhatsNewFeatureItem[] = [
  ...CURRENT_RELEASE.newFeatures.map((summary) => ({
    title: 'New feature',
    summary,
  })),
  ...CURRENT_RELEASE.improvements.slice(0, 2).map((summary) => ({
    title: 'Improvement',
    summary,
  })),
  ...CURRENT_RELEASE.bugFixes.slice(0, 2).map((summary) => ({
    title: 'Fix',
    summary,
  })),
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
  autoUpdating: boolean;
  updateStage: UpdateSyncStage;
  updateProgressText: string;
  approving: boolean;
  apkDownloading: boolean;
  apkReadyPrompt: ApkDownloadPromptState | null;
  swUpdateReady: boolean;
  hasNewBuildId: boolean;
  hasNewGithubCommit: boolean;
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
  applyApprovedUpdate: (options?: { force?: boolean; silent?: boolean }) => Promise<void>;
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

  const isAdmin = isPlatformAdmin;

  const [platformApproval, setPlatformApproval] = useState<AppReleaseGovernanceDoc | null>(null);

  const isNativeBundledHost =
    typeof window !== 'undefined' && window.location?.hostname === 'app.mwalimuhub.hub';

  const platformApprovalInFlightRef = useRef<Promise<void> | null>(null);

  const isSignedIn = Boolean(profile?.id);

  const loadPlatformApproval = useCallback(async () => {
    if (isNativeBundledHost || !isSignedIn || isSearchCrawler()) return;
    if (platformApprovalInFlightRef.current) {
      return platformApprovalInFlightRef.current;
    }
    const task = (async () => {
      try {
        const res = await fetch('/api/app/release-approval', {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!res.ok || !contentType.includes('application/json')) return;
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
          requireAdminApproval: body.requireAdminApproval === true,
        });
      } catch {
        // Fall back to school doc governance if offline
      } finally {
        platformApprovalInFlightRef.current = null;
      }
    })();
    platformApprovalInFlightRef.current = task;
    return task;
  }, [isNativeBundledHost, isSignedIn]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      saveLiveServerOrigin(window.location.origin);
    }
  }, []);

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
      requireAdminApproval: base.requireAdminApproval === true,
    };
  }, [platformApproval, schoolDocs]);

  const [releaseInfo, setReleaseInfo] = useState<AppReleaseStatusResponse | null>(null);
  const [versionManifest, setVersionManifest] = useState<VersionJsonManifest | null>(null);
  const [acknowledgedBuildId, setAcknowledgedBuildId] = useState<string>(() => readStoredBuildId());
  const [acknowledgedCommitSha, setAcknowledgedCommitSha] = useState<string>(() =>
    readStoredValue(COMMIT_SHA_STORAGE_KEY)
  );
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateStage, setUpdateStage] = useState<UpdateSyncStage>('idle');
  const [updateProgressText, setUpdateProgressText] = useState<string>('Synced with GitHub');
  const [approving, setApproving] = useState(false);
  const [apkDownloading, setApkDownloading] = useState(false);
  const [apkReadyPrompt, setApkReadyPrompt] = useState<ApkDownloadPromptState | null>(null);
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [hasUpdParamFlag] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const url = new URL(window.location.href);
      return Boolean(url.searchParams.get('_upd'));
    } catch {
      return false;
    }
  });

  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const lastFocusCheckRef = useRef<number>(0);
  const apkBlobUrlRef = useRef<string | null>(null);
  const lastAutoPromptedMarkerRef = useRef<string>('');

  // Strip _upd query param cleanly on mount so repeated reloads never re-trigger it
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('_upd')) {
        url.searchParams.delete('_upd');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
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

  // Register Service Worker after initial load/idle so SW install never contends with LCP
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      isNativeBundledHost ||
      !('serviceWorker' in navigator) ||
      !import.meta.env.PROD
    ) {
      return;
    }
    let cancelled = false;
    let swIntervalId: number | undefined;
    let idleId: number | undefined;
    let timerId: number | undefined;

    const doRegister = () => {
      if (cancelled) return;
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
          if (registration) {
            swIntervalId = window.setInterval(() => {
              void registration.update().catch(() => {});
            }, VERSION_CHECK_INTERVAL_MS);
          }
        },
      });
      updateSwRef.current = updateSW;
    };

    const scheduleIdle = () => {
      const idleApi = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof idleApi.requestIdleCallback === 'function') {
        idleId = idleApi.requestIdleCallback(doRegister, { timeout: 3500 });
      } else {
        timerId = window.setTimeout(doRegister, 1800);
      }
    };

    if (document.readyState === 'complete') {
      scheduleIdle();
    } else {
      window.addEventListener('load', scheduleIdle, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('load', scheduleIdle);
      const idleApi = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idleId !== undefined && typeof idleApi.cancelIdleCallback === 'function') {
        idleApi.cancelIdleCallback(idleId);
      }
      if (timerId !== undefined) window.clearTimeout(timerId);
      if (swIntervalId !== undefined) window.clearInterval(swIntervalId);
    };
  }, [isNativeBundledHost]);

  const checkGithubUpdates = useCallback(
    async (
      overrideRepo?: string,
      options?: { manual?: boolean }
    ): Promise<AppReleaseStatusResponse | null> => {
      setChecking(true);
      setUpdateStage('checking');
      setUpdateProgressText('Checking GitHub updates...');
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

        const relVer = info?.latestRelease?.version
          ? normalizeVersionString(info.latestRelease.version)
          : '';
        const manVer = manifest?.version ? normalizeVersionString(manifest.version) : '';
        const hasNewVer = Boolean(
          (relVer && compareSemver(relVer, APP_VERSION) > 0) ||
            (manVer && compareSemver(manVer, APP_VERSION) > 0)
        );
        const freshBuildId = (manifest?.buildId || info?.buildId || '').trim();
        const hasBundleBuildId = Boolean(
          import.meta.env.PROD && APP_BUILD_ID && APP_BUILD_ID !== 'dev'
        );
        const hasServerBuildChange = Boolean(
          freshBuildId &&
            (hasBundleBuildId
              ? freshBuildId !== APP_BUILD_ID
              : acknowledgedBuildId && freshBuildId !== acknowledgedBuildId)
        );
        const freshSha = info?.latestCommit?.sha?.trim() || '';
        const hasCommitChange = Boolean(
          freshSha && acknowledgedCommitSha && freshSha !== acknowledgedCommitSha
        );

        if (hasNewVer || waitingSwDetected || hasServerBuildChange || hasCommitChange) {
          setUpdateStage('syncing');
          setUpdateProgressText(
            info?.repo ? `Syncing ${info.repo}...` : 'Applying latest update...'
          );
          if (options?.manual) {
            showSuccess('New update found — syncing automatically now...');
          }
        } else {
          setUpdateStage(info?.repo ? 'synced' : 'idle');
          setUpdateProgressText(
            info?.latestCommit?.shortSha
              ? `Synced · ${info.latestCommit.shortSha}`
              : `Up to date · v${APP_VERSION}`
          );
          if (options?.manual) {
            showSuccess(`Up to date — running the latest version (v${APP_VERSION}).`);
          }
        }

        return info;
      } catch (err) {
        setUpdateStage('idle');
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
      acknowledgedBuildId,
      acknowledgedCommitSha,
      loadPlatformApproval,
      showError,
      showSuccess,
    ]
  );

  // Sync first-boot buildId & commit SHA cleanly into localStorage so first-ever loads establish a baseline
  const liveBuildId =
    (versionManifest?.buildId || releaseInfo?.buildId || '').trim() || null;
  const liveCommitSha = (releaseInfo?.latestCommit?.sha || '').trim() || null;

  useEffect(() => {
    if (!liveBuildId) return;
    const stored = readStoredBuildId();
    const isAlreadyLiveBundle = Boolean(
      import.meta.env.PROD &&
        APP_BUILD_ID &&
        APP_BUILD_ID !== 'dev' &&
        liveBuildId === APP_BUILD_ID
    );
    if (!stored || (isAlreadyLiveBundle && stored !== liveBuildId)) {
      writeStoredBuildId(liveBuildId);
      setAcknowledgedBuildId(liveBuildId);
    }
  }, [liveBuildId]);

  useEffect(() => {
    if (!liveCommitSha) return;
    const storedSha = readStoredValue(COMMIT_SHA_STORAGE_KEY);
    if (!storedSha) {
      writeStoredValue(COMMIT_SHA_STORAGE_KEY, liveCommitSha);
      setAcknowledgedCommitSha(liveCommitSha);
    }
  }, [liveCommitSha]);

  // Background check on launch, focus return (throttled), and every 3 minutes
  useEffect(() => {
    if (isNativeBundledHost || isSearchCrawler()) return;
    let active = true;
    const runChecks = () => {
      lastFocusCheckRef.current = Date.now();
      void fetchVersionManifest().then((m) => {
        if (active && m) setVersionManifest(m);
      });
      if (!isSignedIn) return;
      setUpdateStage((prev) => (prev === 'applying' ? prev : 'checking'));
      setUpdateProgressText('Checking GitHub updates...');
      void loadPlatformApproval();
      void fetchAppReleaseInfo(governance.githubRepo)
        .then((info) => {
          if (!active) return;
          setReleaseInfo(info);
          setUpdateStage((prev) => {
            if (prev === 'applying' || prev === 'syncing') return prev;
            return info.repo ? 'synced' : 'idle';
          });
          setUpdateProgressText(
            info.latestCommit?.shortSha
              ? `Synced · ${info.latestCommit.shortSha}`
              : info.repo
                ? `Synced · ${info.repo}`
                : `Up to date · v${APP_VERSION}`
          );
        })
        .catch(() => {
          if (active) {
            setUpdateStage((prev) => (prev === 'applying' ? prev : 'idle'));
          }
        });
    };

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastFocusCheckRef.current < FOCUS_CHECK_THROTTLE_MS) return;
      runChecks();
    };
    const handleFocus = () => {
      if (Date.now() - lastFocusCheckRef.current < FOCUS_CHECK_THROTTLE_MS) return;
      runChecks();
    };

    const idleApi = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let initialIdleId: number | undefined;
    let initialTimerId: number | undefined;
    if (typeof idleApi.requestIdleCallback === 'function') {
      initialIdleId = idleApi.requestIdleCallback(runChecks, { timeout: 3500 });
    } else {
      initialTimerId = window.setTimeout(runChecks, 2200);
    }

    const timerId = window.setInterval(runChecks, VERSION_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    return () => {
      active = false;
      if (initialIdleId !== undefined && typeof idleApi.cancelIdleCallback === 'function') {
        idleApi.cancelIdleCallback(initialIdleId);
      }
      if (initialTimerId !== undefined) window.clearTimeout(initialTimerId);
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
    };
  }, [governance.githubRepo, loadPlatformApproval, isNativeBundledHost, isSignedIn]);

  const latestRelease = releaseInfo?.latestRelease ?? null;
  const hasNewGithubRelease = Boolean(
    latestRelease && compareSemver(latestRelease.version, APP_VERSION) > 0
  );
  const hasNewManifestVersion = Boolean(
    versionManifest?.version && compareSemver(versionManifest.version, APP_VERSION) > 0
  );
  const hasBundleBuildId = Boolean(
    import.meta.env.PROD && APP_BUILD_ID && APP_BUILD_ID !== 'dev'
  );
  const hasNewBuildId = Boolean(
    liveBuildId &&
      (hasBundleBuildId
        ? liveBuildId !== APP_BUILD_ID
        : acknowledgedBuildId && liveBuildId !== acknowledgedBuildId)
  );
  const hasNewGithubCommit = Boolean(
    liveCommitSha && acknowledgedCommitSha && liveCommitSha !== acknowledgedCommitSha
  );

  const approvedNorm = normalizeVersionString(governance.approvedVersion);
  const latestNorm = normalizeVersionString(
    latestRelease?.version ?? (hasNewManifestVersion ? versionManifest?.version : '')
  );
  const hasApprovedNewerVersion = Boolean(
    approvedNorm && compareSemver(approvedNorm, APP_VERSION) > 0
  );

  const pendingVersion =
    hasApprovedNewerVersion
      ? approvedNorm
      : hasNewGithubRelease || hasNewManifestVersion
      ? latestNorm
      : hasNewBuildId || swUpdateReady || hasNewGithubCommit
      ? versionManifest?.version || APP_VERSION
      : null;

  // Automatic GitHub-synced updates apply without manual approval friction
  const isApprovedForUpdate = Boolean(
    hasApprovedNewerVersion ||
      hasNewBuildId ||
      swUpdateReady ||
      hasNewGithubRelease ||
      hasNewManifestVersion ||
      hasNewGithubCommit
  );

  const needsAdminApproval = false;

  const hasUpdateAvailable = isApprovedForUpdate;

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
    const anonKey = SUPABASE_ANON_KEY;
    const res = await fetch('/api/app/release-approval', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(anonKey ? { 'x-supabase-apikey': anonKey } : {}),
      },
      body: JSON.stringify(payload),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      throw new Error('Release settings endpoint is unavailable on static hosting.');
    }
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

  const applyApprovedUpdate = useCallback(async (options?: { force?: boolean; silent?: boolean }) => {
    if (!isApprovedForUpdate && !options?.force) {
      showError('Update is not available yet.');
      return;
    }

    setUpdating(true);
    setUpdateStage('applying');
    setUpdateProgressText(
      pendingVersion
        ? `Applying update v${pendingVersion}...`
        : 'Applying latest update...'
    );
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
      if (isNativeAndroid && apkTarget && !options?.silent) {
        await triggerApkDownload({
          url: apkTarget,
          version: approvedApkVersion || latestApkVersion,
        });
        setUpdating(false);
        setUpdateStage('synced');
        return;
      }

      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const regs = await withTimeout(
          navigator.serviceWorker.getRegistrations().catch(() => []),
          2500,
          []
        );
        // Always unregister before deleting caches so an active SW never throws ERR_FAILED
        // trying to serve a deleted precached /index.html during the reload navigation.
        await withTimeout(
          Promise.all(regs.map((r) => r.unregister().catch(() => false))),
          2500,
          []
        );
        swRegistrationRef.current = undefined;
      }

      if (typeof caches !== 'undefined') {
        const names = await withTimeout(
          caches.keys().catch(() => [] as string[]),
          2000,
          [] as string[]
        );
        await withTimeout(
          Promise.all(
            names
              .filter(
                (name) =>
                  name.includes('workbox') ||
                  name.includes('precache') ||
                  name.includes('vite') ||
                  name.includes('mwalimu') ||
                  name.includes('mh-') ||
                  name.includes('assets')
              )
              .map((name) => caches.delete(name).catch(() => false))
          ),
          2500,
          []
        );
      }

      if (liveBuildId) {
        writeStoredBuildId(liveBuildId);
        setAcknowledgedBuildId(liveBuildId);
      }
      if (liveCommitSha) {
        writeStoredValue(COMMIT_SHA_STORAGE_KEY, liveCommitSha);
        setAcknowledgedCommitSha(liveCommitSha);
      }
      setSwUpdateReady(false);

      if (!options?.silent) {
        showSuccess('Updating Mwalimu Hub to the latest version...');
      }

      window.setTimeout(() => {
        try {
          const nextUrl = new URL(window.location.href);
          nextUrl.searchParams.set('_upd', String(Date.now()));
          window.location.replace(nextUrl.toString());
        } catch {
          window.location.reload();
        }
      }, 950);
    } catch (err) {
      if (!options?.silent) {
        showError(err);
      }
      setUpdating(false);
      setUpdateStage('idle');
    }
  }, [
    isApprovedForUpdate,
    pendingVersion,
    swUpdateReady,
    liveBuildId,
    liveCommitSha,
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
        latestRelease?.version || governance.approvedVersion || versionManifest?.version || APP_VERSION
      ) || APP_VERSION,
    [latestRelease?.version, governance.approvedVersion, versionManifest?.version]
  );

  const currentUpdateMarker = useMemo(
    () =>
      computeUpdateMarker(
        whatsNewVersion,
        liveBuildId,
        releaseInfo?.latestCommit?.shortSha
      ),
    [whatsNewVersion, liveBuildId, releaseInfo?.latestCommit?.shortSha]
  );

  // Automatic in-app update trigger (never waits for manual approval; loops guarded per session)
  useEffect(() => {
    if (typeof window === 'undefined' || isNativeBundledHost || updating) return;
    if (!hasUpdateAvailable) return;

    const targetKey = `${pendingVersion || APP_VERSION}::${liveBuildId || 'sw'}::${liveCommitSha || 'base'}`;
    try {
      const alreadyApplied = window.sessionStorage.getItem(AUTO_APPLIED_SESSION_KEY);
      if (alreadyApplied === targetKey) return;
      window.sessionStorage.setItem(AUTO_APPLIED_SESSION_KEY, targetKey);
    } catch {
      return;
    }

    setUpdateStage('syncing');
    setUpdateProgressText(
      releaseInfo?.repo
        ? `Syncing ${releaseInfo.repo}...`
        : pendingVersion
          ? `Downloading update v${pendingVersion}...`
          : 'Syncing update...'
    );

    const timer = window.setTimeout(() => {
      void applyApprovedUpdate({ force: true, silent: true });
    }, 1150);

    return () => window.clearTimeout(timer);
  }, [
    isNativeBundledHost,
    updating,
    hasUpdateAvailable,
    pendingVersion,
    liveBuildId,
    liveCommitSha,
    releaseInfo?.repo,
    applyApprovedUpdate,
  ]);

  // Automatic "What's New" popup gating:
  // - Only opens for signed-in users when a genuinely new release ID or higher version
  //   has NOT been dismissed/minimized yet (e.g. they logged in before the update landed).
  // - Once minimized or dismissed, refreshing the page NEVER re-opens it unless a new update arrives.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const userId = profile?.id;
    if (!userId) return;

    const currentVer = normalizeVersionString(CURRENT_RELEASE.version);
    const ackReleaseVersionKey = `ver:${currentVer}`;
    const alreadyAckedThisRelease =
      isReleaseAcknowledged(CURRENT_RELEASE.id, userId) ||
      isReleaseAcknowledged(ackReleaseVersionKey, userId);

    // Check if remote version.json or GitHub advertises a strictly newer semver version
    const remoteVer = normalizeVersionString(
      latestRelease?.version || versionManifest?.version || ''
    );
    const hasUnackedNewerRemote =
      Boolean(remoteVer && compareSemver(remoteVer, currentVer) > 0) &&
      !isReleaseAcknowledged(`ver:${remoteVer}`, userId);

    if (alreadyAckedThisRelease && !hasUnackedNewerRemote) {
      return;
    }

    const promptToken = `${userId}::${CURRENT_RELEASE.id}::${hasUnackedNewerRemote ? remoteVer : currentVer}`;
    if (lastAutoPromptedMarkerRef.current === promptToken) {
      return;
    }

    const prevMarker = readStoredValue(PREV_UPDATE_MARKER_KEY);
    const ackKey = readStoredValue(WHATS_NEW_ACK_STORAGE_KEY);
    const releaseIdChanged = !alreadyAckedThisRelease || hasUnackedNewerRemote;

    const shouldOpen = shouldAutoOpenWhatsNew({
      currentMarker: hasUnackedNewerRemote ? remoteVer : currentVer,
      previousMarker: prevMarker,
      ackKey,
      hasUpdParam: false,
      releaseIdChanged,
    });

    if (shouldOpen) {
      lastAutoPromptedMarkerRef.current = promptToken;
      writeStoredValue(PREV_UPDATE_MARKER_KEY, hasUnackedNewerRemote ? remoteVer : currentVer);
      const timer = window.setTimeout(() => {
        setWhatsNewOpen(true);
      }, 320);
      return () => window.clearTimeout(timer);
    }
  }, [profile?.id, hasUpdParamFlag, latestRelease?.version, versionManifest?.version, currentUpdateMarker]);

  const whatsNewFeatures = useMemo<WhatsNewFeatureItem[]>(() => {
    const rawNotes = (
      latestRelease?.notes ||
      governance.approvedNotes ||
      versionManifest?.notes ||
      ''
    ).trim();
    if (!rawNotes) return DEFAULT_WHATS_NEW_FEATURES;
    const parts = rawNotes
      .split(/\n+|·|\u2022/)
      .map((s) => s.replace(/^[-*]\s*/, '').trim())
      .filter((s) => s.length >= 12);
    if (parts.length >= 2) {
      return parts.slice(0, 6).map((line) => ({
        title: `What's new in v${whatsNewVersion}`,
        summary: line.endsWith('.') ? line : `${line}.`,
      }));
    }
    return DEFAULT_WHATS_NEW_FEATURES;
  }, [latestRelease?.notes, governance.approvedNotes, versionManifest?.notes, whatsNewVersion]);

  const openWhatsNew = useCallback(() => {
    setWhatsNewOpen(true);
  }, []);

  const dismissWhatsNew = useCallback(() => {
    const userId = profile?.id;
    const currentVer = normalizeVersionString(CURRENT_RELEASE.version);
    const remoteVer = normalizeVersionString(
      latestRelease?.version || versionManifest?.version || ''
    );
    const idsToAck = [
      CURRENT_RELEASE.id,
      `ver:${currentVer}`,
      ...(remoteVer ? [`ver:${remoteVer}`] : []),
    ];
    writeAckWhatsNewKey(currentUpdateMarker);
    writeStoredValue(PREV_UPDATE_MARKER_KEY, currentUpdateMarker);
    recordReleaseAcknowledged(idsToAck, userId);
    lastAutoPromptedMarkerRef.current = `${userId || ''}::${CURRENT_RELEASE.id}::${remoteVer || currentVer}`;
    setWhatsNewOpen(false);
  }, [profile?.id, currentUpdateMarker, latestRelease?.version, versionManifest?.version]);

  const autoUpdating = Boolean(
    updating || checking || apkDownloading || updateStage === 'syncing' || updateStage === 'applying'
  );

  const value = useMemo<AppUpdateContextValue>(
    () => ({
      currentVersion: APP_VERSION,
      appUrl: releaseInfo?.appUrl || getAppDisplayOrigin(),
      governance,
      releaseInfo,
      versionManifest,
      checking,
      updating,
      autoUpdating,
      updateStage,
      updateProgressText,
      approving,
      apkDownloading,
      apkReadyPrompt,
      swUpdateReady,
      hasNewBuildId,
      hasNewGithubCommit,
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
      autoUpdating,
      updateStage,
      updateProgressText,
      approving,
      apkDownloading,
      apkReadyPrompt,
      swUpdateReady,
      hasNewBuildId,
      hasNewGithubCommit,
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
