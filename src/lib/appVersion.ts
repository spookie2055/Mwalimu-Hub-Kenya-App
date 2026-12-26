declare const __APP_VERSION__: string | undefined;
declare const __APP_BUILD_ID__: string | undefined;

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '1.0.0';

export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ !== 'undefined' && __APP_BUILD_ID__ ? __APP_BUILD_ID__.trim() : '';

export const APP_DISPLAY_NAME = 'Mwalimu Hub';

export function getAppDisplayOrigin(): string {
  const configuredPublic =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_PUBLIC_APP_URL === 'string' &&
    import.meta.env.VITE_PUBLIC_APP_URL.trim()
      ? import.meta.env.VITE_PUBLIC_APP_URL.trim().replace(/\/+$/, '')
      : '';
  if (configuredPublic) return configuredPublic;
  if (typeof window !== 'undefined' && window.location?.origin) {
    if (window.location.hostname === 'app.mwalimuhub.hub') {
      return '';
    }
    return window.location.origin;
  }
  return '';
}

function isPrivateOrLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  return (
    h === 'localhost' ||
    h === '::1' ||
    h === '[::1]' ||
    h.startsWith('127.') ||
    h.startsWith('10.') ||
    h.startsWith('192.168.') ||
    h.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

export interface GithubApkAsset {
  name: string;
  sizeBytes: number;
  downloadUrl: string;
}

export interface GithubReleaseInfo {
  tag: string;
  version: string;
  name: string;
  notes: string;
  publishedAt: string;
  htmlUrl: string;
  prerelease: boolean;
  apk: GithubApkAsset | null;
}

export interface GithubCommitInfo {
  sha: string;
  shortSha: string;
  message: string;
  date: string;
  htmlUrl: string;
}

export interface AppReleaseStatusResponse {
  currentVersion: string;
  buildId?: string;
  appUrl: string;
  repoConfigured: boolean;
  repo: string | null;
  repoSource?: string | null;
  latestRelease: GithubReleaseInfo | null;
  latestCommit?: GithubCommitInfo | null;
  fallbackApkUrl: string | null;
  localApkAvailable: boolean;
  latestApkUrl?: string | null;
  latestApkVersion?: string | null;
  isNewerAvailable: boolean;
  githubError?: string;
}

export function computeUpdateMarker(
  version: string,
  buildId?: string | null,
  commitSha?: string | null
): string {
  const normVer = normalizeVersionString(version) || '1.0.0';
  const cleanBuild = typeof buildId === 'string' ? buildId.trim() : '';
  const cleanSha = typeof commitSha === 'string' ? commitSha.trim().slice(0, 12) : '';
  if (cleanSha) return `${normVer}::${cleanBuild || 'live'}::${cleanSha}`;
  if (cleanBuild) return `${normVer}::${cleanBuild}`;
  return normVer;
}

export function shouldAutoOpenWhatsNew(params: {
  currentMarker: string;
  previousMarker: string;
  ackKey: string;
  hasUpdParam: boolean;
  releaseIdChanged?: boolean;
}): boolean {
  const cur = params.currentMarker.trim();
  const ack = params.ackKey.trim();
  if (!cur) return false;
  if (ack && ack === cur && !params.releaseIdChanged) return false;
  if (params.releaseIdChanged) return true;
  // Compare base semver (before '::') so build/commit SHA churn on refresh never re-opens the popup
  const curVer = cur.split('::')[0] || '';
  const ackVer = ack ? ack.split('::')[0] || '' : '';
  if (curVer && ackVer && compareSemver(curVer, ackVer) > 0) return true;
  return false;
}

export interface AppReleaseGovernanceDoc {
  githubRepo?: string;
  customApkUrl?: string;
  approvedVersion?: string;
  approvedTag?: string;
  approvedApkUrl?: string;
  approvedNotes?: string;
  approvedBy?: string;
  approvedById?: string;
  approvedAt?: number;
  lastCheckedAt?: number;
  requireAdminApproval?: boolean;
}

export function normalizeVersionString(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/^v/i, '');
}

function parseVersionParts(version: string): [number, number, number] {
  const cleaned = normalizeVersionString(version).split('-')[0] ?? '';
  const segments = cleaned.split('.');
  const major = Number.parseInt(segments[0] ?? '0', 10);
  const minor = Number.parseInt(segments[1] ?? '0', 10);
  const patch = Number.parseInt(segments[2] ?? '0', 10);
  return [
    Number.isFinite(major) && major >= 0 ? major : 0,
    Number.isFinite(minor) && minor >= 0 ? minor : 0,
    Number.isFinite(patch) && patch >= 0 ? patch : 0,
  ];
}

export function compareSemver(a: string, b: string): number {
  const [ma, mia, pa] = parseVersionParts(a);
  const [mb, mib, pb] = parseVersionParts(b);
  if (ma !== mb) return ma > mb ? 1 : -1;
  if (mia !== mib) return mia > mib ? 1 : -1;
  if (pa !== pb) return pa > pb ? 1 : -1;
  return 0;
}

export function normalizeGithubRepoInput(raw: string): string {
  let trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.hostname.toLowerCase().includes('github.com')) {
        trimmed = parsed.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
      }
    } catch {
      // Keep trimmed input for regex validation below
    }
  }
  const parts = trimmed.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1].replace(/\.git$/i, '')}`;
  }
  return trimmed;
}

export function isValidGithubRepo(raw: string): boolean {
  return /^[A-Za-z0-9_.-]{1,80}\/[A-Za-z0-9_.-]{1,80}$/.test(raw.trim());
}

export function isSafeApkUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrLoopbackHost(host)) return null;
    const currentHost =
      typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname.toLowerCase()
        : '';
    if (
      host === 'mwalimuhubtool.online' ||
      host.endsWith('.mwalimuhubtool.online') ||
      host === 'mwalimuhubkenya.co.ke' ||
      host.endsWith('.mwalimuhubkenya.co.ke') ||
      host === 'github.com' ||
      host.endsWith('.githubusercontent.com') ||
      host.endsWith('.run.app') ||
      host.endsWith('.onrender.com') ||
      host.endsWith('.pages.dev') ||
      host.endsWith('.workers.dev') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.netlify.app') ||
      host.endsWith('.fly.dev') ||
      host.endsWith('.koyeb.app') ||
      (currentHost && host === currentHost)
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function formatBytesLabel(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export async function fetchAppReleaseInfo(repo?: string): Promise<AppReleaseStatusResponse> {
  const qs = repo && isValidGithubRepo(repo) ? `?repo=${encodeURIComponent(repo)}` : '';
  const res = await fetch(`/api/app/release-info${qs}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return {
      currentVersion: APP_VERSION,
      buildId: APP_BUILD_ID || undefined,
      appUrl: getAppDisplayOrigin(),
      repoConfigured: false,
      repo: repo && isValidGithubRepo(repo) ? repo : null,
      latestRelease: null,
      latestCommit: null,
      fallbackApkUrl: '/mwalimu-hub.apk',
      localApkAvailable: true,
      isNewerAvailable: false,
    };
  }
  const data = (await res.json()) as AppReleaseStatusResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Could not check releases (${res.status}).`);
  }
  return data;
}

// [4] App updates: lightweight version.json manifest fetched on launch and periodically
export interface VersionJsonManifest {
  version: string;
  buildId?: string;
  minSupported?: string;
  apkUrl?: string;
  notes?: string;
  releasedAt?: string;
}

export async function fetchVersionManifest(): Promise<VersionJsonManifest | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) return null;
    const data = (await res.json()) as Partial<VersionJsonManifest>;
    if (!data || typeof data.version !== 'string') return null;
    return {
      version: normalizeVersionString(data.version),
      buildId: typeof data.buildId === 'string' ? data.buildId.trim() : undefined,
      minSupported: typeof data.minSupported === 'string' ? data.minSupported : undefined,
      apkUrl: typeof data.apkUrl === 'string' ? data.apkUrl : undefined,
      notes: typeof data.notes === 'string' ? data.notes : undefined,
      releasedAt: typeof data.releasedAt === 'string' ? data.releasedAt : undefined,
    };
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function buildApkDownloadHref(params: {
  url?: string | null;
  version?: string | null;
}): string {
  const query = new URLSearchParams();
  if (params.url) query.set('url', params.url);
  if (params.version) query.set('version', normalizeVersionString(params.version));
  const qs = query.toString();
  return `/api/app/apk/download${qs ? `?${qs}` : ''}`;
}

