import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const STORE_FILE = path.join(DATA_DIR, 'release_notes_store.json');

export type ReleaseTargetAudience = 'all' | 'teachers' | 'learners' | 'school_admins' | 'platform_admins' | 'custom';

export interface AppReleaseRecord {
  id: string;
  version: string;
  title: string;
  shortDescription: string;
  detailedDescription: string;
  newFeatures: string[];
  improvements: string[];
  bugFixes: string[];
  targetAudience: ReleaseTargetAudience;
  targetRoles: string[]; // e.g. ['all'] or ['teacher', 'admin']
  isActive: boolean;
  isPublished: boolean;
  isMandatory: boolean;
  mandatoryReason: string;
  publishedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReleaseAcknowledgementRecord {
  userId: string;
  releaseId: string;
  firstDisplayedAt: string;
  acknowledgedAt: string | null;
  dismissed: boolean;
}

interface ReleaseNotesStore {
  releases: AppReleaseRecord[];
  acknowledgements: ReleaseAcknowledgementRecord[];
}

function defaultSeedReleases(): AppReleaseRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'rel_2026_12_wafula_ecosystem',
      version: '2.0.0',
      title: 'Smarter Wafula AI, Teacher Planning & Public Library',
      shortDescription:
        'Multi-provider Wafula AI routing, animated Wafula companion with persistent minimize, dedicated Schemes & Lesson Plans generators, and the separate Public Learning Library.',
      detailedDescription:
        'This release introduces intelligent task routing across OpenAI, Google Gemini, and Groq, upgrades the adaptive tutoring flow, replaces static photo swapping with a continuous animated Wafula bird character, adds structured CBC Schemes of Work and Lesson Plan generators with PDF/Word export, and launches the standalone Mwalimu Hub Public Learning Library.',
      newFeatures: [
        'Three-provider Wafula AI routing across OpenAI, Google Gemini, and Groq with automatic fallback on availability errors.',
        'Dedicated CBC Schemes of Work and 12-section Lesson Plan generators with inline editing, saving, and PDF/Word export.',
        'Standalone Mwalimu Hub Public Learning Library accessible without login at /library.',
        'Continuous animated Wafula bird character with a persistent minimize option.',
      ],
      improvements: [
        'Adaptive 11-step conversational tutoring that guides learners instead of revealing answers immediately.',
        'Real-time release notes targeting so users only see active, relevant updates once.',
        'Aggregated AI usage and cost monitoring for administrators without exposing learner chats.',
      ],
      bugFixes: [
        'Removed outdated hardcoded announcements from the update popup.',
        'Stopped repeated popup prompts after dismissing a release.',
      ],
      targetAudience: 'all',
      targetRoles: ['all'],
      isActive: true,
      isPublished: true,
      isMandatory: false,
      mandatoryReason: '',
      publishedAt: now,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function loadStore(): ReleaseNotesStore {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as Partial<ReleaseNotesStore>;
      return {
        releases: Array.isArray(parsed.releases) ? parsed.releases : defaultSeedReleases(),
        acknowledgements: Array.isArray(parsed.acknowledgements) ? parsed.acknowledgements : [],
      };
    }
  } catch {
    // Fall back to clean seed store
  }
  const initial: ReleaseNotesStore = {
    releases: defaultSeedReleases(),
    acknowledgements: [],
  };
  saveStore(initial);
  return initial;
}

function saveStore(store: ReleaseNotesStore): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${STORE_FILE}.${Date.now()}.${crypto.randomBytes(2).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, STORE_FILE);
}

function cleanStr(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

function cleanStringArray(v: unknown, maxItems = 12, maxLen = 280): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((item) => cleanStr(item, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function isReleaseRelevantToUser(
  release: AppReleaseRecord,
  user: { role: 'student' | 'teacher' | 'admin'; schoolId: string | null; isPlatformAdmin: boolean },
  nowMs = Date.now()
): boolean {
  if (!release.isPublished || !release.isActive) return false;
  if (release.publishedAt) {
    const pubMs = Date.parse(release.publishedAt);
    if (Number.isFinite(pubMs) && pubMs > nowMs) return false;
  }
  if (release.expiresAt) {
    const expMs = Date.parse(release.expiresAt);
    if (Number.isFinite(expMs) && expMs <= nowMs) return false;
  }

  const roles = release.targetRoles.map((r) => r.toLowerCase());
  if (release.targetAudience === 'all' || roles.includes('all')) return true;
  if (release.targetAudience === 'teachers' && (user.role === 'teacher' || user.role === 'admin')) return true;
  if (release.targetAudience === 'learners' && user.role === 'student') return true;
  if (release.targetAudience === 'school_admins' && user.role === 'admin') return true;
  if (release.targetAudience === 'platform_admins' && user.isPlatformAdmin) return true;
  if (roles.includes(user.role)) return true;
  if (user.isPlatformAdmin && roles.includes('platform_admin')) return true;
  return false;
}

export function getPendingReleasesForUser(
  user: { userId: string; role: 'student' | 'teacher' | 'admin'; schoolId: string | null; isPlatformAdmin: boolean }
): {
  pending: AppReleaseRecord[];
  mandatory: AppReleaseRecord[];
  isFirstTimeUser: boolean;
} {
  const store = loadStore();
  const userAcks = store.acknowledgements.filter((a) => a.userId === user.userId);
  const ackedIds = new Set(userAcks.filter((a) => a.dismissed || Boolean(a.acknowledgedAt)).map((a) => a.releaseId));
  const isFirstTimeUser = userAcks.length === 0;

  const relevant = store.releases
    .filter((r) => isReleaseRelevantToUser(r, user))
    .sort((a, b) => Date.parse(b.publishedAt || b.createdAt) - Date.parse(a.publishedAt || a.createdAt));

  const unacked = relevant.filter((r) => !ackedIds.has(r.id));
  const mandatory = unacked.filter((r) => r.isMandatory);

  // Important distinction: do NOT dump every old release on a user.
  // First-time users get the latest active relevant release welcome;
  // returning users get unacknowledged releases since their last acknowledgement (capped to latest 3 optional).
  let lastAckedAtMs = 0;
  for (const ack of userAcks) {
    const rel = store.releases.find((r) => r.id === ack.releaseId);
    const ts = Date.parse(rel?.publishedAt || ack.acknowledgedAt || ack.firstDisplayedAt);
    if (Number.isFinite(ts) && ts > lastAckedAtMs) lastAckedAtMs = ts;
  }

  const optional = isFirstTimeUser
    ? unacked.filter((r) => !r.isMandatory).slice(0, 1)
    : unacked
        .filter((r) => !r.isMandatory)
        .filter((r) => {
          const pubMs = Date.parse(r.publishedAt || r.createdAt);
          return !Number.isFinite(lastAckedAtMs) || lastAckedAtMs === 0 || pubMs >= lastAckedAtMs;
        })
        .slice(0, 3);

  return {
    pending: optional,
    mandatory,
    isFirstTimeUser,
  };
}

export function acknowledgeReleaseForUser(params: {
  userId: string;
  releaseId: string;
  dismiss?: boolean;
}): ReleaseAcknowledgementRecord {
  const store = loadStore();
  const now = new Date().toISOString();
  const existing = store.acknowledgements.find(
    (a) => a.userId === params.userId && a.releaseId === params.releaseId
  );
  if (existing) {
    if (params.dismiss !== false) {
      existing.dismissed = true;
      existing.acknowledgedAt = existing.acknowledgedAt || now;
    }
    saveStore(store);
    return existing;
  }
  const created: ReleaseAcknowledgementRecord = {
    userId: params.userId,
    releaseId: params.releaseId,
    firstDisplayedAt: now,
    acknowledgedAt: params.dismiss === false ? null : now,
    dismissed: params.dismiss !== false,
  };
  store.acknowledgements.push(created);
  saveStore(store);
  return created;
}

export interface ReleaseNotesAuthVerifier {
  (req: Request): Promise<{
    ok: boolean;
    status: number;
    message?: string;
    user?: {
      userId: string;
      role: 'student' | 'teacher' | 'admin';
      schoolId: string | null;
      isPlatformAdmin: boolean;
    };
  }>;
}

export function registerReleaseNotesRoutes(
  app: Express,
  verifySession: ReleaseNotesAuthVerifier
): void {
  // Pending releases for authenticated user (first-access welcome vs new-since-last-ack vs mandatory)
  app.get('/api/releases/pending', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const result = getPendingReleasesForUser(auth.user);
    res.json({ ok: true, ...result });
  });

  // Archive / What's New history relevant to the authenticated user (never forces popups)
  app.get('/api/releases/history', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const store = loadStore();
    const acks = new Map(
      store.acknowledgements
        .filter((a) => a.userId === auth.user!.userId)
        .map((a) => [a.releaseId, a])
    );
    const items = store.releases
      .filter((r) => isReleaseRelevantToUser(r, auth.user!))
      .sort((a, b) => Date.parse(b.publishedAt || b.createdAt) - Date.parse(a.publishedAt || a.createdAt))
      .map((r) => ({
        ...r,
        acknowledged: Boolean(acks.get(r.id)?.dismissed || acks.get(r.id)?.acknowledgedAt),
        acknowledgedAt: acks.get(r.id)?.acknowledgedAt ?? null,
      }));
    res.json({ ok: true, releases: items });
  });

  // Record first displayed or dismissal/acknowledgement persistently
  app.post('/api/releases/ack', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const body = (req.body ?? {}) as { releaseIds?: unknown; releaseId?: unknown; dismiss?: unknown };
    const ids = Array.isArray(body.releaseIds)
      ? body.releaseIds.map((id) => cleanStr(id, 100)).filter(Boolean)
      : [cleanStr(body.releaseId, 100)].filter(Boolean);
    if (ids.length === 0) {
      return void res.status(400).json({ error: 'releaseId or releaseIds required.' });
    }
    const dismiss = body.dismiss !== false;
    const saved = ids.slice(0, 20).map((releaseId) =>
      acknowledgeReleaseForUser({ userId: auth.user!.userId, releaseId, dismiss })
    );
    res.json({ ok: true, acknowledgements: saved });
  });

  // Admin: list all releases (including drafts & expired)
  app.get('/api/admin/releases', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }
    const store = loadStore();
    const ackCounts = new Map<string, number>();
    for (const a of store.acknowledgements) {
      if (a.dismissed || a.acknowledgedAt) {
        ackCounts.set(a.releaseId, (ackCounts.get(a.releaseId) ?? 0) + 1);
      }
    }
    const releases = store.releases
      .slice()
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((r) => ({ ...r, acknowledgedCount: ackCounts.get(r.id) ?? 0 }));
    res.json({ ok: true, releases });
  });

  // Admin: create release
  app.post('/api/admin/releases', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const version = cleanStr(body.version, 40);
    const title = cleanStr(body.title, 160);
    if (!version || !title) {
      return void res.status(400).json({ error: 'Version and title are required.' });
    }
    const allowedAudiences: ReleaseTargetAudience[] = [
      'all',
      'teachers',
      'learners',
      'school_admins',
      'platform_admins',
      'custom',
    ];
    const targetAudience = allowedAudiences.includes(body.targetAudience as ReleaseTargetAudience)
      ? (body.targetAudience as ReleaseTargetAudience)
      : 'all';
    const isPublished = Boolean(body.isPublished);
    const now = new Date().toISOString();
    const record: AppReleaseRecord = {
      id: `rel_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      version,
      title,
      shortDescription: cleanStr(body.shortDescription, 400),
      detailedDescription: cleanStr(body.detailedDescription, 3000),
      newFeatures: cleanStringArray(body.newFeatures),
      improvements: cleanStringArray(body.improvements),
      bugFixes: cleanStringArray(body.bugFixes),
      targetAudience,
      targetRoles: cleanStringArray(body.targetRoles, 10, 40).length > 0
        ? cleanStringArray(body.targetRoles, 10, 40)
        : [targetAudience === 'all' ? 'all' : targetAudience],
      isActive: body.isActive !== false,
      isPublished,
      isMandatory: Boolean(body.isMandatory),
      mandatoryReason: cleanStr(body.mandatoryReason, 400),
      publishedAt: isPublished ? (cleanStr(body.publishedAt, 64) || now) : null,
      expiresAt: cleanStr(body.expiresAt, 64) || null,
      createdAt: now,
      updatedAt: now,
    };
    const store = loadStore();
    store.releases.unshift(record);
    saveStore(store);
    res.status(201).json({ ok: true, release: record });
  });

  // Admin: update release (publish/unpublish, edit, expire, target)
  app.put('/api/admin/releases/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }
    const id = cleanStr(req.params.id, 100);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const store = loadStore();
    const target = store.releases.find((r) => r.id === id);
    if (!target) return void res.status(404).json({ error: 'Release not found.' });

    const now = new Date().toISOString();
    if (typeof body.version === 'string' && body.version.trim()) target.version = cleanStr(body.version, 40);
    if (typeof body.title === 'string' && body.title.trim()) target.title = cleanStr(body.title, 160);
    if (typeof body.shortDescription === 'string') target.shortDescription = cleanStr(body.shortDescription, 400);
    if (typeof body.detailedDescription === 'string') target.detailedDescription = cleanStr(body.detailedDescription, 3000);
    if (Array.isArray(body.newFeatures)) target.newFeatures = cleanStringArray(body.newFeatures);
    if (Array.isArray(body.improvements)) target.improvements = cleanStringArray(body.improvements);
    if (Array.isArray(body.bugFixes)) target.bugFixes = cleanStringArray(body.bugFixes);
    if (typeof body.targetAudience === 'string') {
      const allowed: ReleaseTargetAudience[] = ['all', 'teachers', 'learners', 'school_admins', 'platform_admins', 'custom'];
      if (allowed.includes(body.targetAudience as ReleaseTargetAudience)) {
        target.targetAudience = body.targetAudience as ReleaseTargetAudience;
      }
    }
    if (Array.isArray(body.targetRoles)) target.targetRoles = cleanStringArray(body.targetRoles, 10, 40);
    if (typeof body.isActive === 'boolean') target.isActive = body.isActive;
    if (typeof body.isMandatory === 'boolean') target.isMandatory = body.isMandatory;
    if (typeof body.mandatoryReason === 'string') target.mandatoryReason = cleanStr(body.mandatoryReason, 400);
    if (typeof body.expiresAt === 'string') target.expiresAt = cleanStr(body.expiresAt, 64) || null;
    if (typeof body.isPublished === 'boolean') {
      target.isPublished = body.isPublished;
      if (body.isPublished && !target.publishedAt) target.publishedAt = now;
    }
    target.updatedAt = now;
    saveStore(store);
    res.json({ ok: true, release: target });
  });

  // Admin: delete release
  app.delete('/api/admin/releases/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }
    const id = cleanStr(req.params.id, 100);
    const store = loadStore();
    const before = store.releases.length;
    store.releases = store.releases.filter((r) => r.id !== id);
    if (store.releases.length === before) return void res.status(404).json({ error: 'Release not found.' });
    store.acknowledgements = store.acknowledgements.filter((a) => a.releaseId !== id);
    saveStore(store);
    res.json({ ok: true });
  });
}
