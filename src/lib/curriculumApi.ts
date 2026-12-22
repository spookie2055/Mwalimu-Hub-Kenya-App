import {
  buildOfficialCbcCatalog,
  matchLearningAreaName,
  normalizeGradeToCode,
  resolveEffectiveCurriculum,
  toCurriculumDesignDoc,
  type CoverageSummary,
  type CurriculumAuditLog,
  type CurriculumChangeRequest,
  type CurriculumDefaultCatalog,
  type CurriculumDiffItem,
  type CurriculumSource,
  type CurriculumTeachingRecord,
  type CurriculumVersionMeta,
  type EffectiveCurriculumView,
  type EffectiveLearningArea,
  type OverrideEntityType,
  type SchoolCurriculumOverride,
  type SchoolCurriculumSettings,
} from './cbcCurriculumDefaults';
import type { CurriculumDesignDoc } from './kicdCurriculum';
import { SUPABASE_ANON_KEY, supabase } from './supabase';

export interface CurriculumPermissions {
  canEditSchoolConfig: boolean;
  canApproveChanges: boolean;
  canRestoreDefaults: boolean;
  canSubmitSuggestion: boolean;
  canViewAuditLogs: boolean;
  canRecordTeaching: boolean;
}

export interface CurriculumOverviewResponse {
  storageMode: 'supabase' | 'local_server_fallback' | 'offline_cache';
  role: string;
  permissions: CurriculumPermissions;
  officialVersion: CurriculumVersionMeta;
  versionHistory: Array<{ versionTag: string; title: string; releaseNotes: string; publishedAt: string }>;
  sources: CurriculumSource[];
  effective: EffectiveCurriculumView;
  archivedConfigsCount: number;
}

export interface EffectiveCurriculumResponse {
  country: string;
  curriculum: string;
  officialVersionTag: string;
  activeSchoolVersionTag: string;
  updateAvailable: boolean;
  lastSyncedAt: string;
  learningAreas: EffectiveLearningArea[];
  counts: EffectiveCurriculumView['counts'];
  fromCache?: boolean;
}

export interface QueuedTeachingRecord {
  dedupeKey: string;
  gradeCode: string;
  learningAreaCode: string;
  strandName: string;
  subStrandKey: string;
  subStrandName: string;
  taughtDate?: string;
  schemeId?: string;
  lessonKey?: string;
  notes?: string;
}

const CACHE_PREFIX = 'mh_curriculum_cache_v1_';
const QUEUE_PREFIX = 'mh_curriculum_sync_queue_v1_';

function safeStorageGet<T>(key: string): T | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: unknown) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function readCachedCurriculum(schoolId: string): CurriculumOverviewResponse | null {
  if (!schoolId) return null;
  return safeStorageGet<CurriculumOverviewResponse>(`${CACHE_PREFIX}${schoolId}`);
}

export function writeCachedCurriculum(schoolId: string, data: CurriculumOverviewResponse) {
  if (!schoolId) return;
  safeStorageSet(`${CACHE_PREFIX}${schoolId}`, data);
}

export function enqueueTeachingRecordOffline(schoolId: string, rec: Omit<QueuedTeachingRecord, 'dedupeKey'>) {
  const taughtDate = rec.taughtDate || new Date().toISOString().slice(0, 10);
  const dedupeKey = `${schoolId}|${rec.subStrandKey}|${taughtDate}`;
  const existing = safeStorageGet<QueuedTeachingRecord[]>(`${QUEUE_PREFIX}${schoolId}`) ?? [];
  if (existing.some((x) => x.dedupeKey === dedupeKey)) return false;
  existing.push({ ...rec, taughtDate, dedupeKey });
  safeStorageSet(`${QUEUE_PREFIX}${schoolId}`, existing);
  return true;
}

export function readOfflineTeachingQueue(schoolId: string): QueuedTeachingRecord[] {
  return safeStorageGet<QueuedTeachingRecord[]>(`${QUEUE_PREFIX}${schoolId}`) ?? [];
}

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Please sign in to access curriculum settings.');
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    ...(SUPABASE_ANON_KEY ? { 'x-supabase-apikey': SUPABASE_ANON_KEY } : {}),
    ...extra,
  };
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = await authHeaders(init?.headers as Record<string, string> | undefined);
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new Error(res.ok ? 'Invalid server response.' : text || `Request failed (${res.status})`);
  }
  if (!res.ok) {
    throw new Error(String(json.error || json.message || `Request failed (${res.status})`));
  }
  return json as unknown as T;
}

/** Build an instant local default fallback when offline without cache */
export function buildOfflineFallbackOverview(schoolId: string): CurriculumOverviewResponse {
  const defaults = buildOfficialCbcCatalog('KE-CBC-2025.1');
  const now = new Date().toISOString();
  const settings: SchoolCurriculumSettings = {
    schoolId,
    activeVersionTag: defaults.version.versionTag,
    enabledGradeCodes: defaults.grades.filter((g) => g.configured).map((g) => g.code),
    enabledLearningAreaKeys: [],
    autoInheritDefaults: true,
    requireHeadteacherApproval: true,
    lastSyncedAt: now,
    updatedAt: now,
  };
  return {
    storageMode: 'offline_cache',
    role: 'viewer',
    permissions: {
      canEditSchoolConfig: false,
      canApproveChanges: false,
      canRestoreDefaults: false,
      canSubmitSuggestion: false,
      canViewAuditLogs: false,
      canRecordTeaching: false,
    },
    officialVersion: defaults.version,
    versionHistory: [
      {
        versionTag: defaults.version.versionTag,
        title: defaults.version.title,
        releaseNotes: defaults.version.releaseNotes,
        publishedAt: defaults.version.effectiveDate,
      },
    ],
    sources: defaults.sources,
    effective: resolveEffectiveCurriculum(defaults, settings, []),
    archivedConfigsCount: 0,
  };
}

export async function fetchCurriculumOverview(schoolId?: string | null): Promise<CurriculumOverviewResponse> {
  const query = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
  try {
    const data = await apiJson<CurriculumOverviewResponse>(`/api/curriculum/overview${query}`);
    if (schoolId) writeCachedCurriculum(schoolId, data);
    return data;
  } catch (err) {
    if (schoolId) {
      const cached = readCachedCurriculum(schoolId);
      if (cached) return { ...cached, storageMode: 'offline_cache' };
    }
    throw err;
  }
}

export async function fetchCurriculumDefaults(): Promise<{
  storageMode: string;
  catalog: CurriculumDefaultCatalog;
  versionHistory: Array<{ versionTag: string; title: string; releaseNotes: string; publishedAt: string }>;
}> {
  return apiJson('/api/curriculum/defaults');
}

export async function fetchEffectiveCurriculum(
  grade?: string,
  learningArea?: string,
  schoolId?: string | null
): Promise<EffectiveCurriculumResponse> {
  const params = new URLSearchParams();
  if (grade) params.set('grade', grade);
  if (learningArea) params.set('learningArea', learningArea);
  if (schoolId) params.set('schoolId', schoolId);

  try {
    return await apiJson<EffectiveCurriculumResponse>(`/api/curriculum/effective?${params.toString()}`);
  } catch {
    const cached = schoolId ? readCachedCurriculum(schoolId) : null;
    const base = cached?.effective ?? buildOfflineFallbackOverview(schoolId || 'local').effective;
    const gCode = normalizeGradeToCode(grade);
    let areas = base.learningAreas;
    if (gCode) areas = areas.filter((a) => a.gradeCode === gCode);
    if (learningArea) {
      areas = areas.filter(
        (a) =>
          a.code.toLowerCase() === learningArea.toLowerCase() ||
          matchLearningAreaName(a.name, learningArea)
      );
    }
    return {
      country: base.country,
      curriculum: base.curriculum,
      officialVersionTag: base.officialVersionTag,
      activeSchoolVersionTag: base.activeSchoolVersionTag,
      updateAvailable: base.updateAvailable,
      lastSyncedAt: base.lastSyncedAt,
      learningAreas: areas,
      counts: base.counts,
      fromCache: true,
    };
  }
}

/**
 * Resolves a CurriculumDesignDoc ready for generateKicdSchemeRows().
 * Priority:
 *   1. School's active effective curriculum from backend / offline cache (includes overrides!)
 *   2. Bundled Kenya CBC official default catalog (guaranteed zero-CSV fallback)
 */
export async function resolveSchemeDesignForGeneration(
  grade: string,
  learningAreaLabel: string,
  schoolId?: string | null
): Promise<{ design: CurriculumDesignDoc | null; effectiveArea: EffectiveLearningArea | null; fromCache: boolean }> {
  const res = await fetchEffectiveCurriculum(grade, learningAreaLabel, schoolId);
  const match = res.learningAreas.find((a) => a.strands.some((s) => s.subStrands.some((ss) => !ss.disabled)));
  if (match) {
    return {
      design: toCurriculumDesignDoc(match),
      effectiveArea: match,
      fromCache: Boolean(res.fromCache),
    };
  }
  return { design: null, effectiveArea: null, fromCache: Boolean(res.fromCache) };
}

export async function fetchCurriculumCompare(schoolId?: string | null): Promise<{
  officialVersionTag: string;
  activeSchoolVersionTag: string;
  diffs: CurriculumDiffItem[];
}> {
  const q = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
  return apiJson(`/api/curriculum/compare${q}`);
}

export async function updateSchoolCurriculumSettings(
  payload: Partial<SchoolCurriculumSettings> & { adoptLatestVersion?: boolean; reason?: string; schoolId?: string }
): Promise<{ ok: boolean; settings: SchoolCurriculumSettings }> {
  return apiJson('/api/curriculum/school-settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function saveCustomCurriculumItem(payload: {
  entityType: OverrideEntityType;
  gradeCode: string;
  learningAreaCode: string;
  operation: 'create' | 'update' | 'disable';
  targetKey?: string;
  parentKey?: string;
  payload: Record<string, unknown>;
  reason?: string;
  title?: string;
  submitForApproval?: boolean;
  majorChange?: boolean;
  schoolId?: string;
}): Promise<{ ok: boolean; override: SchoolCurriculumOverride; changeRequest?: CurriculumChangeRequest }> {
  return apiJson('/api/curriculum/custom', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function duplicateCurriculumConfig(label: string, schoolId?: string) {
  return apiJson<{ ok: boolean; snapshot: { id: string; label: string; createdAt: string } }>(
    '/api/curriculum/duplicate',
    {
      method: 'POST',
      body: JSON.stringify({ label, schoolId }),
    }
  );
}

export async function importCurriculumCsvToSchool(payload: {
  grade: string;
  learningArea: string;
  learningAreaCode?: string;
  rawText: string;
  schoolId?: string;
}): Promise<{ ok: boolean; importedCount: number; approvedImmediately: boolean }> {
  return apiJson('/api/curriculum/import-csv', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function downloadCurriculumExport(format: 'csv' | 'json', schoolId?: string | null) {
  const headers = await authHeaders();
  const q = new URLSearchParams({ format });
  if (schoolId) q.set('schoolId', schoolId);
  const res = await fetch(`/api/curriculum/export?${q.toString()}`, { headers });
  if (!res.ok) throw new Error('Could not export curriculum configuration.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = format === 'json' ? 'mwalimu-hub-curriculum.json' : 'mwalimu-hub-curriculum.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function restoreOfficialCurriculumDefaults(reason?: string, schoolId?: string) {
  return apiJson<{ ok: boolean; restoredToVersion: string; archivedOverrides: number }>(
    '/api/curriculum/restore-defaults',
    {
      method: 'POST',
      body: JSON.stringify({ reason, schoolId }),
    }
  );
}

export async function fetchCurriculumChangeRequests(schoolId?: string | null) {
  const q = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
  return apiJson<{ requests: CurriculumChangeRequest[] }>(`/api/curriculum/change-requests${q}`);
}

export async function submitCurriculumChangeRequest(payload: {
  requestType: 'dos_major_change' | 'teacher_suggestion' | 'error_report' | 'csv_import';
  entityType: OverrideEntityType | 'general';
  targetKey?: string;
  gradeCode?: string;
  learningAreaCode?: string;
  title: string;
  description: string;
  proposedPayload?: Record<string, unknown>;
  schoolId?: string;
}) {
  return apiJson<{ ok: boolean; request: CurriculumChangeRequest }>('/api/curriculum/change-requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function reviewCurriculumChangeRequest(
  id: string,
  decision: 'approved' | 'rejected',
  reviewNote?: string
) {
  return apiJson<{ ok: boolean; request: CurriculumChangeRequest }>(
    `/api/curriculum/change-requests/${encodeURIComponent(id)}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ decision, reviewNote }),
    }
  );
}

export async function fetchCurriculumAuditLogs(schoolId?: string | null) {
  const q = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
  return apiJson<{ logs: CurriculumAuditLog[] }>(`/api/curriculum/audit-logs${q}`);
}

export async function logTeachingRecord(
  payload: Omit<QueuedTeachingRecord, 'dedupeKey'> & { schoolId?: string }
): Promise<{ ok: boolean; queuedOffline?: boolean; deduplicated?: boolean }> {
  try {
    const res = await apiJson<{ ok: boolean; record: CurriculumTeachingRecord; deduplicated: boolean }>(
      '/api/curriculum/teaching-records',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return { ok: true, deduplicated: res.deduplicated };
  } catch (err) {
    if (typeof navigator !== 'undefined' && !navigator.onLine && payload.schoolId) {
      enqueueTeachingRecordOffline(payload.schoolId, payload);
      return { ok: true, queuedOffline: true };
    }
    throw err;
  }
}

export async function syncOfflineTeachingQueue(schoolId: string): Promise<number> {
  const queue = readOfflineTeachingQueue(schoolId);
  if (queue.length === 0) return 0;
  const remaining: QueuedTeachingRecord[] = [];
  let synced = 0;
  for (const item of queue) {
    try {
      await apiJson('/api/curriculum/teaching-records', {
        method: 'POST',
        body: JSON.stringify(item),
      });
      synced += 1;
    } catch {
      remaining.push(item);
    }
  }
  safeStorageSet(`${QUEUE_PREFIX}${schoolId}`, remaining);
  return synced;
}

export async function fetchCurriculumCoverage(schoolId?: string | null) {
  const q = schoolId ? `?schoolId=${encodeURIComponent(schoolId)}` : '';
  return apiJson<{
    coverage: CoverageSummary;
    recordsCount: number;
    recentRecords: CurriculumTeachingRecord[];
  }>(`/api/curriculum/coverage${q}`);
}

/** Register global listener to auto-sync queued teaching records when connectivity returns */
export function attachCurriculumOnlineSync(schoolId: string, onSynced?: (count: number) => void) {
  if (typeof window === 'undefined') return () => {};
  const handler = () => {
    void syncOfflineTeachingQueue(schoolId).then((n) => {
      if (n > 0 && onSynced) onSynced(n);
    });
  };
  window.addEventListener('online', handler);
  return () => window.removeEventListener('online', handler);
}
