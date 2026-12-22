import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import {
  buildOfficialCbcCatalog,
  compareSchoolAgainstDefaults,
  computeCurriculumCoverage,
  matchLearningAreaName,
  neutralizeCsvCell,
  normalizeGradeToCode,
  resolveEffectiveCurriculum,
  type CurriculumAuditLog,
  type CurriculumChangeRequest,
  type CurriculumDefaultCatalog,
  type CurriculumTeachingRecord,
  type OverrideEntityType,
  type SchoolCurriculumOverride,
  type SchoolCurriculumSettings,
} from '../src/lib/cbcCurriculumDefaults.ts';
import { parseCurriculumTableText } from '../src/lib/kicdCurriculum.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const STORE_FILE = path.join(DATA_DIR, 'curriculum_system_store.json');

export interface CurriculumSessionUser {
  userId: string;
  role: string;
  schoolId: string | null;
  isPlatformAdmin?: boolean;
  name?: string | null;
  username?: string | null;
  trole?: string | null;
  token?: string;
  anonKey?: string;
}

export type VerifySessionFn = (req: Request) => Promise<{
  ok: boolean;
  status: number;
  message?: string;
  user?: CurriculumSessionUser;
}>;

export interface CurriculumStoreState {
  officialCatalog: CurriculumDefaultCatalog;
  versionHistory: Array<{
    versionTag: string;
    title: string;
    releaseNotes: string;
    publishedAt: string;
  }>;
  schoolSettings: Record<string, SchoolCurriculumSettings>;
  overrides: SchoolCurriculumOverride[];
  changeRequests: CurriculumChangeRequest[];
  auditLogs: CurriculumAuditLog[];
  teachingRecords: CurriculumTeachingRecord[];
  archivedConfigs: Array<{
    id: string;
    schoolId: string;
    label: string;
    baseVersionTag: string;
    overrides: SchoolCurriculumOverride[];
    createdBy: string;
    createdAt: string;
  }>;
}

function getSupabaseUrl(): string {
  return (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://ljibrxmcxmnlpxvcwoxv.supabase.co'
  ).replace(/\/+$/, '');
}

let supabaseTablesAvailable = false;

async function probeSupabaseCurriculumTables(user: CurriculumSessionUser): Promise<boolean> {
  if (supabaseTablesAvailable) return true;
  if (!user.token || !user.anonKey) return false;
  try {
    const res = await fetch(
      `${getSupabaseUrl()}/rest/v1/curriculum_versions?select=version_tag&limit=1`,
      {
        headers: {
          apikey: user.anonKey,
          Authorization: `Bearer ${user.token}`,
        },
        signal: AbortSignal.timeout(4_000),
      }
    );
    if (res.ok) {
      supabaseTablesAvailable = true;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function mirrorCurriculumRowToSupabase(
  user: CurriculumSessionUser,
  table: string,
  row: Record<string, unknown>,
  onConflict?: string
): Promise<void> {
  if (!user.token || !user.anonKey) return;
  try {
    const available = await probeSupabaseCurriculumTables(user);
    if (!available) return;
    const url = `${getSupabaseUrl()}/rest/v1/${table}${onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : ''}`;
    await fetch(url, {
      method: 'POST',
      headers: {
        apikey: user.anonKey,
        Authorization: `Bearer ${user.token}`,
        'Content-Type': 'application/json',
        Prefer: onConflict ? 'resolution=merge-duplicates,return=minimal' : 'return=minimal',
      },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // Non-blocking mirror: local store remains authoritative fallback if RLS/network fails
  }
}

export function createInitialCurriculumStore(): CurriculumStoreState {
  const catalog = buildOfficialCbcCatalog('KE-CBC-2025.1');
  return {
    officialCatalog: catalog,
    versionHistory: [
      {
        versionTag: catalog.version.versionTag,
        title: catalog.version.title,
        releaseNotes: catalog.version.releaseNotes,
        publishedAt: catalog.version.effectiveDate,
      },
    ],
    schoolSettings: {},
    overrides: [],
    changeRequests: [],
    auditLogs: [],
    teachingRecords: [],
    archivedConfigs: [],
  };
}

function ensureStoreDir(filePath: string) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export function loadCurriculumStore(filePath = STORE_FILE): CurriculumStoreState {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<CurriculumStoreState>;
      if (parsed && parsed.officialCatalog && parsed.schoolSettings) {
        return {
          officialCatalog: parsed.officialCatalog,
          versionHistory: Array.isArray(parsed.versionHistory) ? parsed.versionHistory : [],
          schoolSettings: parsed.schoolSettings,
          overrides: Array.isArray(parsed.overrides) ? parsed.overrides : [],
          changeRequests: Array.isArray(parsed.changeRequests) ? parsed.changeRequests : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          teachingRecords: Array.isArray(parsed.teachingRecords) ? parsed.teachingRecords : [],
          archivedConfigs: Array.isArray(parsed.archivedConfigs) ? parsed.archivedConfigs : [],
        };
      }
    }
  } catch {
    // Corrupted store resets cleanly to official national defaults
  }
  const initial = createInitialCurriculumStore();
  saveCurriculumStore(initial, filePath);
  return initial;
}

export function saveCurriculumStore(state: CurriculumStoreState, filePath = STORE_FILE) {
  ensureStoreDir(filePath);
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

// ============================================================================
// STRICT SERVER-SIDE RBAC HELPERS
// ============================================================================

export function isCurriculumHeadteacher(user: CurriculumSessionUser): boolean {
  const r = String(user.role ?? '').trim().toLowerCase();
  return r === 'admin' || r === 'head';
}

export function isCurriculumDos(user: CurriculumSessionUser): boolean {
  return String(user.trole ?? '').trim().toLowerCase() === 'dos';
}

export function isCurriculumLead(user: CurriculumSessionUser): boolean {
  return isCurriculumHeadteacher(user) || isCurriculumDos(user);
}

export function isCurriculumStaff(user: CurriculumSessionUser): boolean {
  const r = String(user.role ?? '').trim().toLowerCase();
  return r === 'teacher' || r === 'admin' || r === 'head';
}

function getActorDisplayName(user: CurriculumSessionUser): string {
  return String(user.name || user.username || user.userId).trim().slice(0, 120);
}

function getActorRoleLabel(user: CurriculumSessionUser): string {
  if (user.isPlatformAdmin) return 'platform_admin';
  if (isCurriculumHeadteacher(user)) return 'headteacher';
  if (isCurriculumDos(user)) return 'dos';
  return String(user.role || 'viewer').toLowerCase();
}

function sanitizeText(input: unknown, maxLen = 400): string {
  return String(input ?? '').trim().slice(0, maxLen);
}

function sanitizeStringArray(input: unknown, maxItems = 25, maxLen = 300): string[] {
  if (Array.isArray(input)) {
    return input
      .map((x) => sanitizeText(x, maxLen))
      .filter(Boolean)
      .slice(0, maxItems);
  }
  if (typeof input === 'string' && input.trim()) {
    return input
      .split(/[;\n]/)
      .map((x) => sanitizeText(x, maxLen))
      .filter(Boolean)
      .slice(0, maxItems);
  }
  return [];
}

function appendAuditLog(
  state: CurriculumStoreState,
  schoolId: string,
  user: CurriculumSessionUser,
  action: string,
  entityType: string,
  targetKey?: string,
  beforeSnapshot?: unknown,
  afterSnapshot?: unknown,
  reason?: string
) {
  state.auditLogs.unshift({
    id: crypto.randomUUID(),
    schoolId,
    actorId: user.userId,
    actorName: getActorDisplayName(user),
    actorRole: getActorRoleLabel(user),
    action,
    entityType,
    targetKey,
    beforeSnapshot,
    afterSnapshot,
    reason,
    createdAt: new Date().toISOString(),
  });
  if (state.auditLogs.length > 2000) {
    state.auditLogs.length = 2000;
  }
}

/**
 * Idempotently activates official national defaults for a school if missing.
 * NEVER overwrites existing customisations or active version selection.
 */
export function ensureSchoolDefaults(
  state: CurriculumStoreState,
  schoolId: string,
  user?: CurriculumSessionUser
): { settings: SchoolCurriculumSettings; created: boolean } {
  const existing = state.schoolSettings[schoolId];
  if (existing) {
    return { settings: existing, created: false };
  }
  const now = new Date().toISOString();
  const created: SchoolCurriculumSettings = {
    schoolId,
    activeVersionTag: state.officialCatalog.version.versionTag,
    enabledGradeCodes: state.officialCatalog.grades
      .filter((g) => g.configured)
      .map((g) => g.code),
    enabledLearningAreaKeys: [],
    autoInheritDefaults: true,
    requireHeadteacherApproval: true,
    lastSyncedAt: now,
    updatedBy: user?.userId,
    updatedAt: now,
  };
  state.schoolSettings[schoolId] = created;
  if (user) {
    appendAuditLog(
      state,
      schoolId,
      user,
      'auto_inherit_official_defaults',
      'school_settings',
      schoolId,
      null,
      created,
      'Automatic activation of official Kenya CBC system defaults'
    );
  }
  return { settings: created, created: true };
}

const VALID_ENTITY_TYPES: ReadonlySet<OverrideEntityType> = new Set([
  'learning_area',
  'strand',
  'sub_strand',
  'outcome',
  'experience',
  'lesson_allocation',
]);

// ============================================================================
// CORE ROUTE REGISTRATION
// ============================================================================

export function registerCurriculumRoutes(
  app: Express,
  verifySession: VerifySessionFn,
  options?: { storeFilePath?: string }
) {
  const storePath = options?.storeFilePath ?? STORE_FILE;

  const getSchoolScope = (req: Request, user: CurriculumSessionUser): string | null => {
    if (user.isPlatformAdmin) {
      const requested = sanitizeText(req.query.schoolId ?? req.body?.schoolId, 120);
      if (requested) return requested;
    }
    return user.schoolId;
  };

  const rejectCrossTenant = (
    user: CurriculumSessionUser,
    requestedSchoolId: string | undefined
  ): boolean => {
    if (user.isPlatformAdmin) return false;
    if (!requestedSchoolId) return false;
    return requestedSchoolId.trim() !== String(user.schoolId ?? '').trim();
  };

  // GET /api/curriculum/defaults — Read-only official national repository
  app.get('/api/curriculum/defaults', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const state = loadCurriculumStore(storePath);
    const storageMode = (await probeSupabaseCurriculumTables(auth.user))
      ? 'supabase'
      : 'local_server_fallback';
    res.json({
      storageMode,
      catalog: state.officialCatalog,
      versionHistory: state.versionHistory,
    });
  });

  // GET /api/curriculum/overview — High-level status for modals, settings & dashboards
  app.get('/api/curriculum/overview', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) {
      return void res.status(400).json({ error: 'Select a school to load curriculum settings.' });
    }
    const state = loadCurriculumStore(storePath);
    const { settings, created } = ensureSchoolDefaults(state, schoolId, auth.user);
    if (created) saveCurriculumStore(state, storePath);

    const schoolOverrides = state.overrides.filter((o) => o.schoolId === schoolId);
    const pendingRequests = state.changeRequests.filter(
      (r) => r.schoolId === schoolId && r.status === 'pending'
    );
    const effective = resolveEffectiveCurriculum(
      state.officialCatalog,
      settings,
      schoolOverrides,
      pendingRequests.length
    );

    const storageMode = (await probeSupabaseCurriculumTables(auth.user))
      ? 'supabase'
      : 'local_server_fallback';

    res.json({
      storageMode,
      role: getActorRoleLabel(auth.user),
      permissions: {
        canEditSchoolConfig: isCurriculumLead(auth.user),
        canApproveChanges: isCurriculumHeadteacher(auth.user),
        canRestoreDefaults: isCurriculumHeadteacher(auth.user),
        canSubmitSuggestion: isCurriculumStaff(auth.user),
        canViewAuditLogs: isCurriculumLead(auth.user),
        canRecordTeaching: isCurriculumStaff(auth.user),
      },
      officialVersion: state.officialCatalog.version,
      versionHistory: state.versionHistory,
      sources: state.officialCatalog.sources,
      effective,
      archivedConfigsCount: state.archivedConfigs.filter((a) => a.schoolId === schoolId).length,
    });
  });

  // GET /api/curriculum/effective?grade=&learningArea=
  app.get('/api/curriculum/effective', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const state = loadCurriculumStore(storePath);
    const { settings, created } = ensureSchoolDefaults(state, schoolId, auth.user);
    if (created) saveCurriculumStore(state, storePath);

    const schoolOverrides = state.overrides.filter((o) => o.schoolId === schoolId);
    const pendingRequestsCount = state.changeRequests.filter(
      (r) => r.schoolId === schoolId && r.status === 'pending'
    ).length;
    const effective = resolveEffectiveCurriculum(
      state.officialCatalog,
      settings,
      schoolOverrides,
      pendingRequestsCount
    );

    const gradeFilter = normalizeGradeToCode(req.query.grade as string | undefined);
    const laFilter = sanitizeText(req.query.learningArea, 120);

    let areas = effective.learningAreas;
    if (gradeFilter) {
      areas = areas.filter((a) => a.gradeCode === gradeFilter);
    }
    if (laFilter) {
      areas = areas.filter(
        (a) =>
          a.code.toLowerCase() === laFilter.toLowerCase() ||
          matchLearningAreaName(a.name, laFilter)
      );
    }

    res.json({
      country: effective.country,
      curriculum: effective.curriculum,
      officialVersionTag: effective.officialVersionTag,
      activeSchoolVersionTag: effective.activeSchoolVersionTag,
      updateAvailable: effective.updateAvailable,
      lastSyncedAt: effective.lastSyncedAt,
      learningAreas: areas,
      counts: effective.counts,
    });
  });

  // GET /api/curriculum/compare — Diff active school overrides against official defaults
  app.get('/api/curriculum/compare', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const state = loadCurriculumStore(storePath);
    ensureSchoolDefaults(state, schoolId, auth.user);
    const schoolOverrides = state.overrides.filter((o) => o.schoolId === schoolId);
    const diffs = compareSchoolAgainstDefaults(state.officialCatalog, schoolOverrides);

    res.json({
      officialVersionTag: state.officialCatalog.version.versionTag,
      activeSchoolVersionTag: state.schoolSettings[schoolId].activeVersionTag,
      diffs,
    });
  });

  // PUT /api/curriculum/school-settings — Headteacher / DOS only
  app.put('/api/curriculum/school-settings', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (rejectCrossTenant(auth.user, req.body?.schoolId)) {
      return void res.status(403).json({ error: 'Cross-school access denied.' });
    }
    if (!isCurriculumLead(auth.user)) {
      return void res.status(403).json({
        error: 'Only the Headteacher or Director of Studies can modify school curriculum settings.',
      });
    }
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const state = loadCurriculumStore(storePath);
    const { settings } = ensureSchoolDefaults(state, schoolId, auth.user);
    const before = { ...settings };
    const patch = (req.body ?? {}) as Partial<SchoolCurriculumSettings> & { adoptLatestVersion?: boolean };

    if (typeof patch.customLabel === 'string') {
      settings.customLabel = sanitizeText(patch.customLabel, 120);
    }
    if (Array.isArray(patch.enabledGradeCodes)) {
      settings.enabledGradeCodes = sanitizeStringArray(patch.enabledGradeCodes, 20, 12);
    }
    if (Array.isArray(patch.enabledLearningAreaKeys)) {
      settings.enabledLearningAreaKeys = sanitizeStringArray(patch.enabledLearningAreaKeys, 300, 32);
    }
    if (typeof patch.requireHeadteacherApproval === 'boolean' && isCurriculumHeadteacher(auth.user)) {
      settings.requireHeadteacherApproval = patch.requireHeadteacherApproval;
    }
    if (patch.adoptLatestVersion === true) {
      if (!isCurriculumHeadteacher(auth.user)) {
        return void res.status(403).json({
          error: 'Only the Headteacher can adopt a new official KICD curriculum version.',
        });
      }
      settings.activeVersionTag = state.officialCatalog.version.versionTag;
    }
    settings.lastSyncedAt = new Date().toISOString();
    settings.updatedBy = auth.user.userId;
    settings.updatedAt = settings.lastSyncedAt;

    appendAuditLog(
      state,
      schoolId,
      auth.user,
      patch.adoptLatestVersion ? 'adopt_official_version' : 'update_school_settings',
      'school_settings',
      schoolId,
      before,
      settings,
      sanitizeText(req.body?.reason, 300)
    );
    saveCurriculumStore(state, storePath);
    void mirrorCurriculumRowToSupabase(
      auth.user,
      'school_curriculum_settings',
      {
        school_id: schoolId,
        active_version_tag: settings.activeVersionTag,
        custom_label: settings.customLabel ?? null,
        enabled_grade_codes: settings.enabledGradeCodes,
        enabled_learning_area_keys: settings.enabledLearningAreaKeys,
        auto_inherit_defaults: settings.autoInheritDefaults,
        require_headteacher_approval: settings.requireHeadteacherApproval,
        last_synced_at: settings.lastSyncedAt,
        updated_by: auth.user.userId,
        updated_at: settings.updatedAt,
      },
      'school_id'
    );
    res.json({ ok: true, settings });
  });

  // POST /api/curriculum/custom — Add/override school curriculum content (NEVER mutates official defaults)
  app.post('/api/curriculum/custom', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (rejectCrossTenant(auth.user, req.body?.schoolId)) {
      return void res.status(403).json({ error: 'Cross-school access denied.' });
    }
    if (!isCurriculumLead(auth.user)) {
      return void res.status(403).json({
        error: 'Teachers cannot modify central curriculum defaults. Submit a change suggestion instead.',
      });
    }
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const body = (req.body ?? {}) as Record<string, unknown>;
    const entityType = sanitizeText(body.entityType, 40) as OverrideEntityType;
    if (!VALID_ENTITY_TYPES.has(entityType)) {
      return void res.status(400).json({ error: 'Invalid curriculum entity type.' });
    }
    const gradeCode = normalizeGradeToCode(body.gradeCode as string);
    const learningAreaCode = sanitizeText(body.learningAreaCode, 20).toUpperCase();
    const operation = sanitizeText(body.operation || 'create', 20) as 'create' | 'update' | 'disable';
    if (!gradeCode || !learningAreaCode) {
      return void res.status(400).json({ error: 'Grade and learning area code are required.' });
    }
    if (!['create', 'update', 'disable'].includes(operation)) {
      return void res.status(400).json({ error: 'Invalid operation.' });
    }

    const state = loadCurriculumStore(storePath);
    const { settings } = ensureSchoolDefaults(state, schoolId, auth.user);
    const isHead = isCurriculumHeadteacher(auth.user);
    const submitForApproval = Boolean(body.submitForApproval) || (!isHead && body.majorChange === true);
    const targetKey =
      sanitizeText(body.targetKey, 120) ||
      `${gradeCode}:${learningAreaCode}:CUSTOM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const reason = sanitizeText(body.reason, 400) || 'School curriculum customisation';
    const payload =
      body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
        ? (body.payload as Record<string, unknown>)
        : {};

    const now = new Date().toISOString();
    const override: SchoolCurriculumOverride = {
      id: crypto.randomUUID(),
      schoolId,
      baseVersionTag: settings.activeVersionTag,
      entityType,
      targetKey,
      parentKey: body.parentKey ? sanitizeText(body.parentKey, 120) : undefined,
      gradeCode,
      learningAreaCode,
      operation,
      payload,
      reason,
      badge: submitForApproval ? 'pending_approval' : 'school_customisation',
      approvalStatus: submitForApproval ? 'pending_approval' : 'approved',
      createdBy: auth.user.userId,
      createdByName: getActorDisplayName(auth.user),
      approvedBy: submitForApproval ? undefined : auth.user.userId,
      approvedByName: submitForApproval ? undefined : getActorDisplayName(auth.user),
      approvedAt: submitForApproval ? undefined : now,
      createdAt: now,
      updatedAt: now,
    };

    const existingIdx = state.overrides.findIndex(
      (o) => o.schoolId === schoolId && o.entityType === entityType && o.targetKey === targetKey
    );
    const before = existingIdx >= 0 ? state.overrides[existingIdx] : null;
    if (existingIdx >= 0) {
      state.overrides[existingIdx] = { ...override, id: state.overrides[existingIdx].id };
    } else {
      state.overrides.push(override);
    }

    let changeRequest: CurriculumChangeRequest | undefined;
    if (submitForApproval) {
      changeRequest = {
        id: crypto.randomUUID(),
        schoolId,
        requestType: 'dos_major_change',
        entityType,
        targetKey,
        gradeCode,
        learningAreaCode,
        title: sanitizeText(body.title, 140) || `${operation} ${entityType} (${gradeCode} ${learningAreaCode})`,
        description: reason,
        proposedPayload: payload,
        status: 'pending',
        submittedBy: auth.user.userId,
        submittedByName: getActorDisplayName(auth.user),
        submittedByRole: getActorRoleLabel(auth.user),
        createdAt: now,
      };
      state.changeRequests.unshift(changeRequest);
    }

    appendAuditLog(
      state,
      schoolId,
      auth.user,
      submitForApproval ? 'submit_major_override' : `${operation}_school_override`,
      entityType,
      targetKey,
      before,
      override,
      reason
    );
    saveCurriculumStore(state, storePath);
    void mirrorCurriculumRowToSupabase(
      auth.user,
      'school_curriculum_overrides',
      {
        id: override.id,
        school_id: override.schoolId,
        base_version_tag: override.baseVersionTag,
        entity_type: override.entityType,
        target_key: override.targetKey,
        parent_key: override.parentKey ?? null,
        grade_code: override.gradeCode,
        learning_area_code: override.learningAreaCode,
        operation: override.operation,
        payload: override.payload,
        reason: override.reason ?? null,
        badge: override.badge,
        approval_status: override.approvalStatus,
        created_by: auth.user.userId,
        created_by_name: override.createdByName ?? null,
        created_at: override.createdAt,
        updated_at: override.updatedAt,
      },
      'school_id,entity_type,target_key'
    );
    if (changeRequest) {
      void mirrorCurriculumRowToSupabase(auth.user, 'curriculum_change_requests', {
        id: changeRequest.id,
        school_id: changeRequest.schoolId,
        request_type: changeRequest.requestType,
        entity_type: changeRequest.entityType,
        target_key: changeRequest.targetKey ?? null,
        grade_code: changeRequest.gradeCode ?? null,
        learning_area_code: changeRequest.learningAreaCode ?? null,
        title: changeRequest.title,
        description: changeRequest.description,
        proposed_payload: changeRequest.proposedPayload,
        status: changeRequest.status,
        submitted_by: auth.user.userId,
        submitted_by_name: changeRequest.submittedByName,
        submitted_by_role: changeRequest.submittedByRole,
        created_at: changeRequest.createdAt,
      });
    }
    res.status(201).json({ ok: true, override, changeRequest });
  });

  // POST /api/curriculum/duplicate — Duplicate current school config as a saved snapshot
  app.post('/api/curriculum/duplicate', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!isCurriculumLead(auth.user)) {
      return void res.status(403).json({ error: 'Headteacher or DOS permission required.' });
    }
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const state = loadCurriculumStore(storePath);
    const { settings } = ensureSchoolDefaults(state, schoolId, auth.user);
    const label = sanitizeText(req.body?.label, 120) || `School Snapshot ${new Date().toISOString().slice(0, 10)}`;
    const snapshot = {
      id: crypto.randomUUID(),
      schoolId,
      label,
      baseVersionTag: settings.activeVersionTag,
      overrides: JSON.parse(JSON.stringify(state.overrides.filter((o) => o.schoolId === schoolId))),
      createdBy: getActorDisplayName(auth.user),
      createdAt: new Date().toISOString(),
    };
    state.archivedConfigs.unshift(snapshot);
    appendAuditLog(state, schoolId, auth.user, 'duplicate_config', 'school_config', snapshot.id, null, { label });
    saveCurriculumStore(state, storePath);
    res.status(201).json({ ok: true, snapshot });
  });

  // POST /api/curriculum/import-csv — Import verified CSV rows as school customisations
  app.post('/api/curriculum/import-csv', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!isCurriculumLead(auth.user)) {
      return void res.status(403).json({
        error: 'Only Headteacher or DOS can import CSV curriculum rows into school configuration.',
      });
    }
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const gradeCode = normalizeGradeToCode(req.body?.grade as string);
    const learningAreaCode = sanitizeText(req.body?.learningAreaCode || req.body?.learningArea, 20)
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 8)
      .toUpperCase();
    const rawText = String(req.body?.rawText ?? '').slice(0, 150_000);
    if (!gradeCode || !learningAreaCode || !rawText.trim()) {
      return void res.status(400).json({ error: 'Grade, learning area, and CSV/table text are required.' });
    }

    const parsed = parseCurriculumTableText(rawText);
    if (parsed.length === 0) {
      return void res.status(400).json({ error: 'No valid curriculum rows found in the uploaded text.' });
    }

    const state = loadCurriculumStore(storePath);
    const { settings } = ensureSchoolDefaults(state, schoolId, auth.user);
    const now = new Date().toISOString();
    const isHead = isCurriculumHeadteacher(auth.user);
    let importedCount = 0;

    for (const row of parsed.slice(0, 120)) {
      const targetKey = `${gradeCode}:${learningAreaCode}:CSV-${crypto
        .createHash('sha1')
        .update(`${row.strand}|${row.subStrand}`)
        .digest('hex')
        .slice(0, 8)
        .toUpperCase()}`;

      const ov: SchoolCurriculumOverride = {
        id: crypto.randomUUID(),
        schoolId,
        baseVersionTag: settings.activeVersionTag,
        entityType: 'sub_strand',
        targetKey,
        gradeCode,
        learningAreaCode,
        operation: 'create',
        payload: {
          strandName: sanitizeText(row.strand, 120),
          name: sanitizeText(row.subStrand, 140),
          suggestedLessons: row.suggestedLessons || 4,
          outcomes: row.outcomes,
          experiences: row.learningExperiences,
          keyInquiryQuestions: row.keyInquiryQuestions,
          learningResources: row.learningResources,
          assessmentMethods: row.assessmentMethods,
          coreCompetencies: row.coreCompetencies,
          values: row.values,
          pcis: row.pcis,
        },
        reason: 'Imported from verified CSV/table',
        badge: isHead ? 'school_customisation' : 'pending_approval',
        approvalStatus: isHead ? 'approved' : 'pending_approval',
        createdBy: auth.user.userId,
        createdByName: getActorDisplayName(auth.user),
        approvedBy: isHead ? auth.user.userId : undefined,
        approvedByName: isHead ? getActorDisplayName(auth.user) : undefined,
        approvedAt: isHead ? now : undefined,
        createdAt: now,
        updatedAt: now,
      };
      const idx = state.overrides.findIndex((o) => o.schoolId === schoolId && o.targetKey === targetKey);
      if (idx >= 0) state.overrides[idx] = ov;
      else state.overrides.push(ov);
      importedCount += 1;
    }

    appendAuditLog(
      state,
      schoolId,
      auth.user,
      'import_csv_curriculum',
      'sub_strand',
      `${gradeCode}:${learningAreaCode}`,
      null,
      { importedCount },
      'CSV curriculum import'
    );
    saveCurriculumStore(state, storePath);
    res.status(201).json({ ok: true, importedCount, approvedImmediately: isHead });
  });

  // GET /api/curriculum/export?format=csv|json
  app.get('/api/curriculum/export', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const state = loadCurriculumStore(storePath);
    const { settings } = ensureSchoolDefaults(state, schoolId, auth.user);
    const schoolOverrides = state.overrides.filter((o) => o.schoolId === schoolId);
    const effective = resolveEffectiveCurriculum(state.officialCatalog, settings, schoolOverrides);

    const format = sanitizeText(req.query.format || 'csv', 10).toLowerCase();
    if (format === 'json') {
      res.setHeader('Content-Disposition', 'attachment; filename="mwalimu-hub-curriculum.json"');
      return void res.json(effective);
    }

    const header = [
      'Grade',
      'Learning Area',
      'Strand',
      'Sub-strand',
      'Suggested Lessons',
      'Lessons/Week',
      'Verification Status',
      'Source Badge',
      'Source Document',
    ].join(',');
    const lines = [header];
    for (const la of effective.learningAreas.filter((a) => a.enabled)) {
      for (const st of la.strands) {
        for (const ss of st.subStrands) {
          if (ss.disabled) continue;
          lines.push(
            [
              neutralizeCsvCell(la.gradeLabel),
              neutralizeCsvCell(la.name),
              neutralizeCsvCell(`${st.strandNumber} ${st.name}`),
              neutralizeCsvCell(`${ss.subStrandNumber} ${ss.name}`),
              neutralizeCsvCell(ss.suggestedLessons),
              neutralizeCsvCell(la.lessonsPerWeek ?? ''),
              neutralizeCsvCell(ss.verificationStatus),
              neutralizeCsvCell(ss.badge),
              neutralizeCsvCell(ss.sourceDocument),
            ].join(',')
          );
        }
      }
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mwalimu-hub-curriculum.csv"');
    res.send(lines.join('\n'));
  });

  // POST /api/curriculum/restore-defaults — Headteacher only (preserves historical schemes & snapshots)
  app.post('/api/curriculum/restore-defaults', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (rejectCrossTenant(auth.user, req.body?.schoolId)) {
      return void res.status(403).json({ error: 'Cross-school access denied.' });
    }
    if (!isCurriculumHeadteacher(auth.user)) {
      return void res.status(403).json({
        error: 'Only the Headteacher can restore the official national curriculum defaults.',
      });
    }
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const state = loadCurriculumStore(storePath);
    const { settings } = ensureSchoolDefaults(state, schoolId, auth.user);
    const existingOverrides = state.overrides.filter((o) => o.schoolId === schoolId);

    // Archive existing customisations before restoring so history is never destroyed
    if (existingOverrides.length > 0) {
      state.archivedConfigs.unshift({
        id: crypto.randomUUID(),
        schoolId,
        label: `Backup before restore (${new Date().toISOString().slice(0, 10)})`,
        baseVersionTag: settings.activeVersionTag,
        overrides: JSON.parse(JSON.stringify(existingOverrides)),
        createdBy: getActorDisplayName(auth.user),
        createdAt: new Date().toISOString(),
      });
    }

    const removedCount = existingOverrides.length;
    state.overrides = state.overrides.filter((o) => o.schoolId !== schoolId);
    settings.activeVersionTag = state.officialCatalog.version.versionTag;
    settings.enabledGradeCodes = state.officialCatalog.grades.filter((g) => g.configured).map((g) => g.code);
    settings.enabledLearningAreaKeys = [];
    settings.lastSyncedAt = new Date().toISOString();
    settings.updatedBy = auth.user.userId;
    settings.updatedAt = settings.lastSyncedAt;

    appendAuditLog(
      state,
      schoolId,
      auth.user,
      'restore_official_defaults',
      'school_settings',
      schoolId,
      { overridesCount: removedCount },
      { activeVersionTag: settings.activeVersionTag, overridesCount: 0 },
      sanitizeText(req.body?.reason, 300) || 'Restored official Kenya CBC defaults (historical schemes preserved)'
    );
    saveCurriculumStore(state, storePath);
    res.json({ ok: true, restoredToVersion: settings.activeVersionTag, archivedOverrides: removedCount });
  });

  // GET /api/curriculum/change-requests
  app.get('/api/curriculum/change-requests', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const state = loadCurriculumStore(storePath);
    const items = state.changeRequests.filter((r) => r.schoolId === schoolId);
    res.json({ requests: items });
  });

  // POST /api/curriculum/change-requests — Teachers can suggest changes / report errors; DOS submits major changes
  app.post('/api/curriculum/change-requests', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (rejectCrossTenant(auth.user, req.body?.schoolId)) {
      return void res.status(403).json({ error: 'Cross-school access denied.' });
    }
    if (!isCurriculumStaff(auth.user)) {
      return void res.status(403).json({ error: 'Only teachers, DOS, or Headteacher can submit requests.' });
    }
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const title = sanitizeText(req.body?.title, 160);
    const description = sanitizeText(req.body?.description, 1000);
    if (!title || !description) {
      return void res.status(400).json({ error: 'Title and description are required.' });
    }

    const reqType = sanitizeText(req.body?.requestType || 'teacher_suggestion', 40) as CurriculumChangeRequest['requestType'];
    const allowedTypes: ReadonlySet<string> = new Set(['dos_major_change', 'teacher_suggestion', 'error_report', 'csv_import']);
    const state = loadCurriculumStore(storePath);
    const item: CurriculumChangeRequest = {
      id: crypto.randomUUID(),
      schoolId,
      requestType: allowedTypes.has(reqType) ? reqType : 'teacher_suggestion',
      entityType: VALID_ENTITY_TYPES.has(req.body?.entityType) ? req.body.entityType : 'general',
      targetKey: req.body?.targetKey ? sanitizeText(req.body.targetKey, 120) : undefined,
      gradeCode: req.body?.gradeCode ? normalizeGradeToCode(req.body.gradeCode) : undefined,
      learningAreaCode: req.body?.learningAreaCode ? sanitizeText(req.body.learningAreaCode, 20).toUpperCase() : undefined,
      title,
      description,
      proposedPayload:
        req.body?.proposedPayload && typeof req.body.proposedPayload === 'object'
          ? (req.body.proposedPayload as Record<string, unknown>)
          : {},
      status: 'pending',
      submittedBy: auth.user.userId,
      submittedByName: getActorDisplayName(auth.user),
      submittedByRole: getActorRoleLabel(auth.user),
      createdAt: new Date().toISOString(),
    };
    state.changeRequests.unshift(item);
    appendAuditLog(
      state,
      schoolId,
      auth.user,
      'submit_change_request',
      item.entityType,
      item.targetKey || item.id,
      null,
      { title: item.title, requestType: item.requestType },
      description
    );
    saveCurriculumStore(state, storePath);
    void mirrorCurriculumRowToSupabase(auth.user, 'curriculum_change_requests', {
      id: item.id,
      school_id: item.schoolId,
      request_type: item.requestType,
      entity_type: item.entityType,
      target_key: item.targetKey ?? null,
      grade_code: item.gradeCode ?? null,
      learning_area_code: item.learningAreaCode ?? null,
      title: item.title,
      description: item.description,
      proposed_payload: item.proposedPayload,
      status: item.status,
      submitted_by: auth.user.userId,
      submitted_by_name: item.submittedByName,
      submitted_by_role: item.submittedByRole,
      created_at: item.createdAt,
    });
    res.status(201).json({ ok: true, request: item });
  });

  // POST /api/curriculum/change-requests/:id/review — Headteacher ONLY
  app.post('/api/curriculum/change-requests/:id/review', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!isCurriculumHeadteacher(auth.user)) {
      return void res.status(403).json({ error: 'Only the Headteacher can approve or reject curriculum changes.' });
    }
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const decision = sanitizeText(req.body?.decision, 20);
    if (decision !== 'approved' && decision !== 'rejected') {
      return void res.status(400).json({ error: 'Decision must be approved or rejected.' });
    }

    const state = loadCurriculumStore(storePath);
    const reqItem = state.changeRequests.find((r) => r.id === req.params.id);
    if (!reqItem) return void res.status(404).json({ error: 'Change request not found.' });
    if (reqItem.schoolId !== schoolId && !auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Cross-school access denied.' });
    }

    const now = new Date().toISOString();
    reqItem.status = decision;
    reqItem.reviewedBy = auth.user.userId;
    reqItem.reviewedByName = getActorDisplayName(auth.user);
    reqItem.reviewNote = sanitizeText(req.body?.reviewNote, 400);
    reqItem.reviewedAt = now;

    // Update matching pending override
    if (reqItem.targetKey) {
      const ov = state.overrides.find(
        (o) => o.schoolId === reqItem.schoolId && o.targetKey === reqItem.targetKey
      );
      if (ov) {
        ov.approvalStatus = decision;
        ov.badge = decision === 'approved' ? 'school_customisation' : 'deprecated';
        ov.approvedBy = auth.user.userId;
        ov.approvedByName = getActorDisplayName(auth.user);
        ov.approvedAt = now;
        ov.updatedAt = now;
      }
    }

    appendAuditLog(
      state,
      reqItem.schoolId,
      auth.user,
      decision === 'approved' ? 'approve_change_request' : 'reject_change_request',
      reqItem.entityType,
      reqItem.targetKey || reqItem.id,
      { status: 'pending' },
      { status: decision, reviewNote: reqItem.reviewNote },
      reqItem.reviewNote
    );
    saveCurriculumStore(state, storePath);
    res.json({ ok: true, request: reqItem });
  });

  // GET /api/curriculum/audit-logs — Headteacher / DOS only
  app.get('/api/curriculum/audit-logs', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!isCurriculumLead(auth.user)) {
      return void res.status(403).json({ error: 'Headteacher or DOS permission required to view audit logs.' });
    }
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const state = loadCurriculumStore(storePath);
    const logs = state.auditLogs.filter((l) => l.schoolId === schoolId).slice(0, 200);
    res.json({ logs });
  });

  // POST /api/curriculum/teaching-records — Log completed lesson for REAL curriculum coverage
  app.post('/api/curriculum/teaching-records', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (rejectCrossTenant(auth.user, req.body?.schoolId)) {
      return void res.status(403).json({ error: 'Cross-school access denied.' });
    }
    if (!isCurriculumStaff(auth.user)) {
      return void res.status(403).json({ error: 'Only teaching staff can log taught lessons.' });
    }
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const gradeCode = normalizeGradeToCode(req.body?.gradeCode || req.body?.grade);
    const learningAreaCode = sanitizeText(req.body?.learningAreaCode, 20).toUpperCase();
    const subStrandKey = sanitizeText(req.body?.subStrandKey, 120);
    const subStrandName = sanitizeText(req.body?.subStrandName, 160);
    const strandName = sanitizeText(req.body?.strandName, 160);
    const taughtDate = sanitizeText(req.body?.taughtDate, 20) || new Date().toISOString().slice(0, 10);

    if (!gradeCode || !subStrandKey || !subStrandName) {
      return void res.status(400).json({ error: 'Grade, sub-strand key, and sub-strand name are required.' });
    }

    const state = loadCurriculumStore(storePath);
    // Deduplicate identical teaching records on same day by same teacher
    const existing = state.teachingRecords.find(
      (r) =>
        r.schoolId === schoolId &&
        r.subStrandKey === subStrandKey &&
        r.taughtDate === taughtDate &&
        r.teacherId === auth.user!.userId
    );
    if (existing) {
      return void res.json({ ok: true, record: existing, deduplicated: true });
    }

    const record: CurriculumTeachingRecord = {
      id: crypto.randomUUID(),
      schoolId,
      gradeCode,
      learningAreaCode,
      strandName,
      subStrandKey,
      subStrandName,
      teacherId: auth.user.userId,
      teacherName: getActorDisplayName(auth.user),
      taughtDate,
      schemeId: req.body?.schemeId ? sanitizeText(req.body.schemeId, 120) : undefined,
      lessonKey: req.body?.lessonKey ? sanitizeText(req.body.lessonKey, 40) : undefined,
      notes: req.body?.notes ? sanitizeText(req.body.notes, 400) : undefined,
      createdAt: new Date().toISOString(),
    };
    state.teachingRecords.unshift(record);
    saveCurriculumStore(state, storePath);
    void mirrorCurriculumRowToSupabase(
      auth.user,
      'curriculum_teaching_records',
      {
        id: record.id,
        school_id: record.schoolId,
        grade_code: record.gradeCode,
        learning_area_code: record.learningAreaCode,
        strand_name: record.strandName,
        sub_strand_key: record.subStrandKey,
        sub_strand_name: record.subStrandName,
        teacher_id: auth.user.userId,
        teacher_name: record.teacherName ?? null,
        taught_date: record.taughtDate,
        scheme_id: record.schemeId ?? null,
        lesson_key: record.lessonKey ?? null,
        notes: record.notes ?? null,
        created_at: record.createdAt,
      },
      'school_id,sub_strand_key,taught_date,teacher_id'
    );
    res.status(201).json({ ok: true, record, deduplicated: false });
  });

  // GET /api/curriculum/coverage — Real teaching record coverage dashboard
  app.get('/api/curriculum/coverage', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const schoolId = getSchoolScope(req, auth.user);
    if (!schoolId) return void res.status(400).json({ error: 'No school associated with account.' });

    const state = loadCurriculumStore(storePath);
    const { settings, created } = ensureSchoolDefaults(state, schoolId, auth.user);
    if (created) saveCurriculumStore(state, storePath);

    const schoolOverrides = state.overrides.filter((o) => o.schoolId === schoolId);
    const effective = resolveEffectiveCurriculum(state.officialCatalog, settings, schoolOverrides);
    const records = state.teachingRecords.filter((r) => r.schoolId === schoolId);
    const coverage = computeCurriculumCoverage(effective, records);

    res.json({
      coverage,
      recordsCount: records.length,
      recentRecords: records.slice(0, 30),
    });
  });

  // POST /api/curriculum/admin/publish-version — Platform Admin ONLY (never overwrites existing schools)
  app.post('/api/curriculum/admin/publish-version', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin) {
      return void res.status(403).json({ error: 'Platform administrator access required.' });
    }
    const versionTag = sanitizeText(req.body?.versionTag, 40);
    const title = sanitizeText(req.body?.title, 140);
    const releaseNotes = sanitizeText(req.body?.releaseNotes, 600);
    if (!versionTag || !title) {
      return void res.status(400).json({ error: 'Version tag and title are required.' });
    }
    const state = loadCurriculumStore(storePath);
    state.officialCatalog.version = {
      ...state.officialCatalog.version,
      versionTag,
      title,
      releaseNotes: releaseNotes || 'Updated official Kenya CBC curriculum version.',
      effectiveDate: new Date().toISOString().slice(0, 10),
    };
    state.versionHistory.unshift({
      versionTag,
      title,
      releaseNotes: state.officialCatalog.version.releaseNotes,
      publishedAt: new Date().toISOString(),
    });
    // NOTE: Existing schools' activeVersionTag and overrides remain untouched!
    saveCurriculumStore(state, storePath);
    res.status(201).json({ ok: true, version: state.officialCatalog.version });
  });
}
