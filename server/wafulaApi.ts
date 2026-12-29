import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import { registerCurriculumRoutes } from './curriculumApi.ts';
import { registerPublicLibraryRoutes } from './publicLibrary.ts';
import { registerReleaseNotesRoutes } from './releaseNotes.ts';
import { registerWafulaEcosystemRoutes } from './wafulaTeacherResources.ts';
import {
  buildDefaultProviderConfigs,
  generateWithOrchestration,
  isProviderSecretPresent,
  sanitizeProviderList,
  testProviderConnection,
  type WafulaChatTurn,
  type WafulaProviderKey,
  type WafulaProviderMeta,
} from './wafulaProviders.ts';
import { generateEducationalImage, getImageAdapterStatus } from '../worker/wafulaImage.js';
import {
  CURATED_CBC_CAREER_PATHWAYS,
  DEFAULT_SAFEGUARDING_POLICY,
  assessSafeguardingContext,
  buildWafulaSystemPrompt,
  chunkTextForRag,
  evaluateMilestoneAchievements,
  getVoiceAdapterStatus,
  getServerSearchHealth,
  inferWafulaMode,
  mascotStateForMode,
  runResearchEngine,
  shouldGenerateEducationalImage,
  testServerTavilyConnection,
  validateDocumentUpload,
  wrapUntrustedReferenceData,
  type SafeguardingPolicyConfig,
  type SearchableChunk,
  type WafulaRoleMode,
} from './wafulaServices.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const CONFIG_FILE = path.join(DATA_DIR, 'wafula_platform_config.json');

const DEFAULT_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_wPNzyPsy41gHX7gWYylYjQ_KmPXef2I';

function getSupabaseUrl(): string {
  return (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://ljibrxmcxmnlpxvcwoxv.supabase.co'
  ).replace(/\/+$/, '');
}

const SUPABASE_URL = getSupabaseUrl();

export interface WafulaFeatureFlags {
  enabled: boolean;
  learnerModeEnabled: boolean;
  teacherModeEnabled: boolean;
  researchModeEnabled: boolean;
  voiceEnabled: boolean;
  documentUploadEnabled: boolean;
  careerExplorerEnabled: boolean;
  libraryNoLoginEnabled: boolean;
}

const DEFAULT_FEATURE_FLAGS: WafulaFeatureFlags = {
  enabled: true,
  learnerModeEnabled: true,
  teacherModeEnabled: true,
  researchModeEnabled: true,
  voiceEnabled: false,
  documentUploadEnabled: true,
  careerExplorerEnabled: true,
  libraryNoLoginEnabled: true,
};

interface StoredPlatformConfig {
  providers: Array<Omit<WafulaProviderMeta, 'credentialsConfigured'>>;
  features: WafulaFeatureFlags;
  safeguardingPolicies: Record<string, SafeguardingPolicyConfig>;
}

function loadPlatformConfig(): StoredPlatformConfig {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) as Partial<StoredPlatformConfig>;
      const defaults = buildDefaultProviderConfigs();
      const filteredProviders = Array.isArray(parsed.providers)
        ? parsed.providers.filter((p) => {
            const k = (p as { providerKey?: string }).providerKey;
            return k === 'gemini' || k === 'openai' || k === 'groq';
          })
        : [];
      const mergedProviders = defaults.map((def) => {
        const existing = filteredProviders.find((p) => p.providerKey === def.providerKey);
        return existing ? { ...def, ...existing } : def;
      });
      return {
        providers: mergedProviders,
        features: { ...DEFAULT_FEATURE_FLAGS, ...(parsed.features ?? {}) },
        safeguardingPolicies:
          parsed.safeguardingPolicies && typeof parsed.safeguardingPolicies === 'object'
            ? parsed.safeguardingPolicies
            : {},
      };
    }
  } catch {
    // Fall back to safe defaults
  }
  return {
    providers: buildDefaultProviderConfigs(),
    features: { ...DEFAULT_FEATURE_FLAGS },
    safeguardingPolicies: {},
  };
}

function savePlatformConfig(cfg: StoredPlatformConfig): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${CONFIG_FILE}.${Date.now()}.${crypto.randomBytes(2).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
  fs.renameSync(tmp, CONFIG_FILE);
}

interface VerifiedSessionUser {
  userId: string;
  role: 'student' | 'teacher' | 'admin';
  schoolId: string | null;
  isPlatformAdmin: boolean;
  isSafeguardingOfficer: boolean;
  name: string;
  trole: string;
  token: string;
  anonKey: string;
}

function getBearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function resolveAnonKey(req: Request): string {
  const fromEnv =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    '';
  if (fromEnv.trim()) return fromEnv.trim();
  const headerVal = req.headers['x-supabase-apikey'];
  const raw = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (typeof raw === 'string' && raw.trim()) return raw.trim().slice(0, 512);
  return DEFAULT_PUBLIC_SUPABASE_ANON_KEY;
}

async function verifySession(req: Request): Promise<{
  ok: boolean;
  status: number;
  message?: string;
  user?: VerifiedSessionUser;
}> {
  const token = getBearerToken(req);
  if (!token || token.split('.').length !== 3) {
    return { ok: false, status: 401, message: 'Sign in required.' };
  }
  const anonKey = resolveAnonKey(req);
  if (!anonKey) {
    return { ok: false, status: 503, message: 'Supabase key is not configured on the server.' };
  }
  try {
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!userRes.ok) {
      return { ok: false, status: 401, message: 'Session expired. Please sign in again.' };
    }
    const userJson = (await userRes.json()) as { id?: string };
    if (!userJson?.id) {
      return { ok: false, status: 401, message: 'Invalid user session.' };
    }

    const profRes = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userJson.id)}&select=id,role,school_id,name,username,trole`,
      {
        headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8_000),
      }
    );
    if (!profRes.ok) {
      return { ok: false, status: 403, message: 'Could not verify profile permissions.' };
    }
    const rows = (await profRes.json()) as Array<{
      id?: string;
      role?: string;
      school_id?: string | null;
      name?: string | null;
      username?: string | null;
      trole?: string | null;
    }>;
    const prof = rows?.[0];
    if (!prof || (prof.role !== 'student' && prof.role !== 'teacher' && prof.role !== 'admin')) {
      return { ok: false, status: 403, message: 'Account profile not found.' };
    }
    const schoolId = prof.school_id ? String(prof.school_id).trim() || null : null;
    const trole = String(prof.trole ?? '').toLowerCase();
    const isPlatformAdmin = prof.role === 'admin' && !schoolId;
    const isSafeguardingOfficer =
      prof.role === 'admin' ||
      trole.includes('guidance') ||
      trole.includes('counsel') ||
      trole.includes('safeguard') ||
      trole.includes('head');

    return {
      ok: true,
      status: 200,
      user: {
        userId: userJson.id,
        role: prof.role,
        schoolId,
        isPlatformAdmin,
        isSafeguardingOfficer,
        name: prof.name || prof.username || 'User',
        trole,
        token,
        anonKey,
      },
    };
  } catch {
    return { ok: false, status: 503, message: 'Could not verify session with authentication service.' };
  }
}

function cleanStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function isMissingTableError(status: number, bodyText: string): boolean {
  const lower = bodyText.toLowerCase();
  return (
    status === 404 ||
    lower.includes('42p01') ||
    lower.includes('pgrst205') ||
    lower.includes('could not find the table') ||
    lower.includes('does not exist')
  );
}

async function sbRest<T>(params: {
  pathAndQuery: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  token: string;
  anonKey: string;
  useServiceRole?: boolean;
  prefer?: string;
}): Promise<{ ok: boolean; status: number; data?: T; error?: string; migrationRequired?: boolean }> {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const useService = Boolean(params.useServiceRole && serviceKey);
  const apiKey = useService ? serviceKey! : params.anonKey;
  const auth = useService ? serviceKey! : params.token;

  const headers: Record<string, string> = {
    apikey: apiKey,
    Authorization: `Bearer ${auth}`,
    'Content-Type': 'application/json',
  };
  if (params.prefer) headers.Prefer = params.prefer;

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${params.pathAndQuery}`, {
      method: params.method ?? 'GET',
      headers,
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    const text = await res.text();
    if (!res.ok) {
      if (isMissingTableError(res.status, text)) {
        return {
          ok: false,
          status: res.status,
          migrationRequired: true,
          error: 'Apply supabase/migrations/20261219_wafula_ai_platform.sql in Supabase SQL Editor to enable full persistence.',
        };
      }
      return { ok: false, status: res.status, error: text.slice(0, 220) || `HTTP ${res.status}` };
    }
    if (!text.trim()) return { ok: true, status: res.status, data: undefined };
    return { ok: true, status: res.status, data: JSON.parse(text) as T };
  } catch (err) {
    return {
      ok: false,
      status: 503,
      error: err instanceof Error ? err.message : 'Database request failed.',
    };
  }
}

async function logAuditEvent(params: {
  user: VerifiedSessionUser;
  eventType: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
}) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return;
  await sbRest({
    pathAndQuery: 'wafula_audit_logs',
    method: 'POST',
    body: {
      school_id: params.user.schoolId,
      actor_user_id: params.user.userId,
      actor_role: params.user.role,
      event_type: params.eventType,
      target_type: params.targetType ?? '',
      target_id: params.targetId ?? '',
      metadata: params.metadata ?? {},
    },
    token: params.user.token,
    anonKey: params.user.anonKey,
    useServiceRole: true,
  });
}

async function logAiUsage(params: {
  user: VerifiedSessionUser;
  providerKey: string;
  modelName: string;
  feature: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  status: 'ok' | 'error' | 'timeout' | 'rate_limited' | 'unconfigured';
}) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return;
  await sbRest({
    pathAndQuery: 'wafula_ai_usage',
    method: 'POST',
    body: {
      school_id: params.user.schoolId,
      user_id: params.user.userId,
      provider_key: params.providerKey,
      model_name: params.modelName,
      feature: params.feature,
      tokens_in: params.tokensIn,
      tokens_out: params.tokensOut,
      latency_ms: params.latencyMs,
      status: params.status,
    },
    token: params.user.token,
    anonKey: params.user.anonKey,
    useServiceRole: true,
  });
}

// Per-user rate limiter for authenticated endpoints (20 req/min)
const userMinuteRate = new Map<string, { count: number; resetAt: number }>();
function checkUserRateLimit(userId: string, limit = 20): boolean {
  const now = Date.now();
  const cur = userMinuteRate.get(userId);
  if (!cur || cur.resetAt <= now) {
    userMinuteRate.set(userId, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (cur.count >= limit) return false;
  cur.count += 1;
  return true;
}

setInterval(() => {
  const now = Date.now();
  for (const [key, rec] of userMinuteRate.entries()) {
    if (rec.resetAt <= now) userMinuteRate.delete(key);
  }
}, 5 * 60_000).unref?.();

async function fetchAccessibleKnowledgeChunks(user: VerifiedSessionUser): Promise<SearchableChunk[]> {
  const filter = user.schoolId
    ? `or=(school_id.is.null,school_id.eq.${encodeURIComponent(user.schoolId)})`
    : 'school_id=is.null';
  const res = await sbRest<Array<{ id: string; content: string; metadata?: { title?: string; authority?: string; url?: string; sourceType?: string } }>>({
    pathAndQuery: `wafula_document_chunks?${filter}&select=id,content,metadata&limit=120`,
    token: user.token,
    anonKey: user.anonKey,
  });
  if (!res.ok || !Array.isArray(res.data)) return [];
  return res.data.map((row) => ({
    id: row.id,
    title: row.metadata?.title || 'School Reference',
    authority: row.metadata?.authority || 'School Library',
    content: row.content,
    sourceType:
      row.metadata?.sourceType === 'knowledge_base' ? 'knowledge_base' : 'uploaded_document',
    url: row.metadata?.url,
  }));
}

export function registerWafulaPlatformRoutes(app: Express): void {
  // ---------------------------------------------------------------------------
  // Workspace Overview (role-aware greeting, providers status, voice, flags)
  // ---------------------------------------------------------------------------
  app.get('/api/wafula/workspace/overview', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message });
      return;
    }
    const cfg = loadPlatformConfig();
    const providers = sanitizeProviderList(cfg.providers);
    const activeProvider = providers.find((p) => p.isActive) ?? providers[0];
    const [convRes, savedRes, achRes] = await Promise.all([
      sbRest<Array<Record<string, unknown>>>({
        pathAndQuery: `wafula_conversations?user_id=eq.${encodeURIComponent(auth.user.userId)}&order=last_message_at.desc&limit=6&select=id,title,mode,subject,grade_level,last_message_at`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<{ id: string }>>({
        pathAndQuery: `wafula_saved_responses?user_id=eq.${encodeURIComponent(auth.user.userId)}&select=id&limit=100`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<Record<string, unknown>>>({
        pathAndQuery: `wafula_achievements?user_id=eq.${encodeURIComponent(auth.user.userId)}&order=awarded_at.desc&limit=10`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
    ]);

    const migrationRequired = Boolean(convRes.migrationRequired || savedRes.migrationRequired || achRes.migrationRequired);

    res.json({
      ok: true,
      user: {
        id: auth.user.userId,
        name: auth.user.name,
        role: auth.user.role,
        schoolId: auth.user.schoolId,
        isPlatformAdmin: auth.user.isPlatformAdmin,
      },
      features: cfg.features,
      providerStatus: {
        activeKey: activeProvider?.providerKey ?? 'gemini',
        activeName: activeProvider?.displayName ?? 'Google Gemini',
        activeModel: activeProvider?.defaultModel ?? 'gemini-helium',
        configured: providers.some((p) => p.isEnabled && p.credentialsConfigured),
        liveSearchConfigured: Boolean(
          (process.env.WAFULA_SEARCH_PROVIDER || 'none').toLowerCase() !== 'none' &&
            process.env.WAFULA_SEARCH_API_KEY?.trim()
        ),
      },
      voice: getVoiceAdapterStatus(),
      recentConversations: convRes.ok ? convRes.data ?? [] : [],
      savedCount: savedRes.ok ? (savedRes.data ?? []).length : 0,
      achievements: achRes.ok ? achRes.data ?? [] : [],
      migrationRequired,
    });
  });

  // ---------------------------------------------------------------------------
  // Authenticated Role-Aware Streaming Chat (SSE)
  // ---------------------------------------------------------------------------
  app.post('/api/wafula/chat/stream', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) {
      res.status(auth.status).json({ error: auth.message });
      return;
    }
    const user = auth.user;
    if (!checkUserRateLimit(user.userId)) {
      res.status(429).json({ error: 'Too many requests in a minute. Please pause briefly.' });
      return;
    }

    const cfg = loadPlatformConfig();
    if (!cfg.features.enabled) {
      res.status(503).json({ error: 'Wafula AI is currently disabled by your administrator.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const message = cleanStr(body.message ?? body.question, 3000);
    if (!message) {
      res.status(400).json({ error: 'Please enter a message for Wafula.' });
      return;
    }

    const requestedMode = cleanStr(body.mode, 24).toLowerCase();
    // Server-side contextual inference + strict RBAC enforcement
    const mode: WafulaRoleMode = inferWafulaMode(message, requestedMode, user.role) as WafulaRoleMode;
    const suggestImage = shouldGenerateEducationalImage(message, mode);

    const subject = cleanStr(body.subject, 80);
    const gradeLevel = cleanStr(body.gradeLevel, 40);
    const language: 'en' | 'sw' = body.language === 'sw' ? 'sw' : 'en';
    const conversationIdRaw = cleanStr(body.conversationId, 60);
    let conversationId = isUuid(conversationIdRaw) ? conversationIdRaw : '';
    const attachmentText = cleanStr(body.attachmentText, 3500);
    const attachmentName = cleanStr(body.attachmentName, 120);

    // Prepare SSE stream headers
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abortController.abort();
    });

    const schoolPolicy = (user.schoolId && cfg.safeguardingPolicies[user.schoolId]) || DEFAULT_SAFEGUARDING_POLICY;
    const safeguarding = schoolPolicy.enabled
      ? assessSafeguardingContext(message, schoolPolicy)
      : {
          level: 1 as const,
          category: 'ordinary',
          triggerSummary: '',
          guidanceMessage: '',
          suggestedSupportContacts: [],
          requiresLogging: false,
          requiresImmediateCareNotice: false,
        };

    // Ensure or create conversation row if migration exists
    let migrationRequired = false;
    if (!conversationId) {
      const created = await sbRest<Array<{ id: string }>>({
        pathAndQuery: 'wafula_conversations',
        method: 'POST',
        prefer: 'return=representation',
        body: {
          user_id: user.userId,
          school_id: user.schoolId,
          title: message.slice(0, 64),
          mode,
          subject,
          grade_level: gradeLevel,
        },
        token: user.token,
        anonKey: user.anonKey,
      });
      if (created.ok && created.data?.[0]?.id) {
        conversationId = created.data[0].id;
      } else if (created.migrationRequired) {
        migrationRequired = true;
      }
    }

    // Log safeguarding Level 2/3 event safely (notifications disabled until configured)
    if (safeguarding.requiresLogging && user.schoolId && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      await sbRest({
        pathAndQuery: 'wafula_safeguarding_events',
        method: 'POST',
        body: {
          school_id: user.schoolId,
          user_id: user.userId,
          conversation_id: conversationId || null,
          risk_level: safeguarding.level,
          category: safeguarding.category,
          trigger_summary: safeguarding.triggerSummary,
          guidance_shown: safeguarding.guidanceMessage,
          escalation_status: schoolPolicy.notificationsEnabled && schoolPolicy.designatedOfficerContact
            ? 'pending_review'
            : 'policy_not_configured',
          notification_sent: false,
        },
        token: user.token,
        anonKey: user.anonKey,
        useServiceRole: true,
      });
    }

    // Skip blocking RAG/research wait on short casual companion turns so replies feel instant
    const isShortCasualTurn =
      mode !== 'research' &&
      !attachmentText &&
      message.trim().length < 40 &&
      !/scheme|lesson|rubric|syllabus|notes|pdf|document|find|search|cite|source|exam|kcse|kpsea|kjsea/i.test(message);

    const research = isShortCasualTurn
      ? {
          sourceMode: 'general_knowledge' as const,
          notice: '',
          referenceContext: '',
          citations: [],
        }
      : await runResearchEngine({
          query: message,
          kbChunks: await fetchAccessibleKnowledgeChunks(user),
        });

    const combinedContextParts: string[] = [];
    if (research.referenceContext) combinedContextParts.push(research.referenceContext);
    if (attachmentText) {
      combinedContextParts.push(wrapUntrustedReferenceData(attachmentName || 'Uploaded attachment', attachmentText));
    }

    const systemInstruction = buildWafulaSystemPrompt({
      mode,
      verifiedRole: user.role,
      subject,
      gradeLevel,
      language,
      socraticHints: body.socraticHints !== false,
      referenceContext: combinedContextParts.join('\n\n'),
      sourceNotice: research.notice,
      safeguarding,
      imageAttached: suggestImage,
    });

    // Save user message if persisted
    if (conversationId) {
      await sbRest({
        pathAndQuery: 'wafula_messages',
        method: 'POST',
        body: {
          conversation_id: conversationId,
          user_id: user.userId,
          school_id: user.schoolId,
          role: 'user',
          content: message,
          mode,
          mascot_state: 'listening',
          safeguarding_level: safeguarding.level,
          attachments: attachmentName ? [{ name: attachmentName }] : [],
        },
        token: user.token,
        anonKey: user.anonKey,
      });
    }

    sendEvent('meta', {
      conversationId: conversationId || null,
      mode,
      inferredMode: mode,
      suggestImage,
      sourceMode: research.sourceMode,
      sourceNotice: research.notice,
      citations: research.citations,
      safeguarding: safeguarding.level >= 2 ? safeguarding : null,
      migrationRequired,
    });

    const rawHistory = Array.isArray(body.history) ? body.history : [];
    const historyTurns: WafulaChatTurn[] = rawHistory
      .slice(-8)
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as Record<string, unknown>;
        const role = obj.role === 'assistant' ? 'assistant' : obj.role === 'user' ? 'user' : null;
        const content = cleanStr(obj.content ?? obj.text, 2000);
        return role && content ? { role, content } : null;
      })
      .filter((t): t is WafulaChatTurn => Boolean(t));

    let streamedAny = false;
    const result = await generateWithOrchestration(
      {
        systemInstruction,
        messages: [...historyTurns, { role: 'user', content: message }],
        signal: abortController.signal,
        onDelta: (chunk) => {
          streamedAny = true;
          sendEvent('delta', { text: chunk });
        },
      },
      cfg.providers
    );

    await logAiUsage({
      user,
      providerKey: result.providerKey,
      modelName: result.model,
      feature: mode,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      latencyMs: result.latencyMs,
      status: result.ok
        ? 'ok'
        : result.errorCode === 'unconfigured'
          ? 'unconfigured'
          : result.errorCode === 'timeout'
            ? 'timeout'
            : result.errorCode === 'rate_limited'
              ? 'rate_limited'
              : 'error',
    });

    if (!result.ok) {
      sendEvent('error', {
        error: result.error || 'Wafula could not reach the AI provider.',
        code: result.errorCode || 'upstream_error',
        mascotState: 'error',
      });
      res.end();
      return;
    }

    // Fallback chunking only when the active provider did not stream live deltas
    if (!streamedAny) {
      const words = result.text.split(/(\s+)/);
      const chunkSize = 6;
      for (let i = 0; i < words.length; i += chunkSize) {
        if (abortController.signal.aborted) break;
        const chunk = words.slice(i, i + chunkSize).join('');
        sendEvent('delta', { text: chunk });
      }
    }

    const finalMascotState =
      safeguarding.level >= 2
        ? 'encouraging'
        : mascotStateForMode(mode);

    if (conversationId) {
      await Promise.all([
        sbRest({
          pathAndQuery: 'wafula_messages',
          method: 'POST',
          body: {
            conversation_id: conversationId,
            user_id: user.userId,
            school_id: user.schoolId,
            role: 'assistant',
            content: result.text,
            mode,
            mascot_state: finalMascotState,
            provider_key: result.providerKey,
            model_name: result.model,
            source_mode: research.sourceMode,
            citations: research.citations,
            safeguarding_level: safeguarding.level,
            token_count_in: result.tokensIn,
            token_count_out: result.tokensOut,
            latency_ms: result.latencyMs,
          },
          token: user.token,
          anonKey: user.anonKey,
        }),
        sbRest({
          pathAndQuery: `wafula_conversations?id=eq.${encodeURIComponent(conversationId)}`,
          method: 'PATCH',
          body: { last_message_at: new Date().toISOString() },
          token: user.token,
          anonKey: user.anonKey,
        }),
      ]);
    }

    sendEvent('done', {
      conversationId: conversationId || null,
      reply: result.text,
      mode,
      inferredMode: mode,
      suggestImage,
      providerKey: result.providerKey,
      model: result.model,
      usedFallback: result.usedFallback,
      latencyMs: result.latencyMs,
      mascotState: finalMascotState,
      sourceMode: research.sourceMode,
      sourceNotice: research.notice,
      citations: research.citations,
      safeguarding: safeguarding.level >= 2 ? safeguarding : null,
      migrationRequired,
    });
    res.end();
  });

  // ---------------------------------------------------------------------------
  // Educational Image Generation & Voice Status
  // ---------------------------------------------------------------------------
  app.get('/api/wafula/image/status', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const status = getImageAdapterStatus(process.env, auth.user.role, auth.user.userId);
    res.json({ ok: true, image: status });
  });

  app.post('/api/wafula/image', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });

    const cfg = loadPlatformConfig();
    if (!cfg.features.enabled) {
      res.status(503).json({ error: 'Wafula AI is currently disabled by your administrator.' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const prompt = cleanStr(body.prompt ?? body.description ?? body.message, 400);
    const aspectRatio = cleanStr(body.aspectRatio, 12) || '4:3';
    const subject = cleanStr(body.subject, 80);
    const gradeLevel = cleanStr(body.gradeLevel, 40);

    const result = await generateEducationalImage({
      prompt,
      aspectRatio,
      subject,
      gradeLevel,
      role: auth.user.role,
      clientKey: auth.user.userId,
      env: process.env,
    });

    if (!result.ok) {
      res.status(result.status || 502).json({
        ok: false,
        code: result.code,
        error: result.error,
        quota: result.quota,
      });
      return;
    }

    res.json({
      ok: true,
      image: result.image,
      quota: result.quota,
    });
  });

  app.get('/api/wafula/voice/status', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    res.json({ ok: true, voice: getVoiceAdapterStatus() });
  });

  // ---------------------------------------------------------------------------
  // Conversations CRUD
  // ---------------------------------------------------------------------------
  app.get('/api/wafula/conversations', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const search = cleanStr(req.query.q, 80).toLowerCase();
    const result = await sbRest<Array<Record<string, unknown>>>({
      pathAndQuery: `wafula_conversations?user_id=eq.${encodeURIComponent(auth.user.userId)}&is_archived=eq.false&order=is_pinned.desc,last_message_at.desc&limit=50`,
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    const list = (result.ok ? result.data ?? [] : []).filter((c) =>
      search ? String(c.title ?? '').toLowerCase().includes(search) || String(c.subject ?? '').toLowerCase().includes(search) : true
    );
    res.json({ ok: result.ok || Boolean(result.migrationRequired), conversations: list, migrationRequired: Boolean(result.migrationRequired) });
  });

  app.post('/api/wafula/conversations', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mode = cleanStr(body.mode, 20) || (auth.user.role === 'student' ? 'learner' : 'teacher');
    const created = await sbRest<Array<Record<string, unknown>>>({
      pathAndQuery: 'wafula_conversations',
      method: 'POST',
      prefer: 'return=representation',
      body: {
        user_id: auth.user.userId,
        school_id: auth.user.schoolId,
        title: cleanStr(body.title, 80) || 'New conversation',
        mode: auth.user.role === 'student' && (mode === 'teacher' || mode === 'admin') ? 'learner' : mode,
        subject: cleanStr(body.subject, 80),
        grade_level: cleanStr(body.gradeLevel, 40),
      },
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    if (!created.ok) return void res.status(created.migrationRequired ? 200 : created.status).json({ ok: false, migrationRequired: Boolean(created.migrationRequired), error: created.error });
    res.json({ ok: true, conversation: created.data?.[0] });
  });

  app.get('/api/wafula/conversations/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const id = req.params.id;
    if (!isUuid(id)) return void res.status(400).json({ error: 'Invalid conversation id.' });
    const [conv, msgs] = await Promise.all([
      sbRest<Array<Record<string, unknown>>>({
        pathAndQuery: `wafula_conversations?id=eq.${id}&user_id=eq.${encodeURIComponent(auth.user.userId)}&limit=1`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<Record<string, unknown>>>({
        pathAndQuery: `wafula_messages?conversation_id=eq.${id}&user_id=eq.${encodeURIComponent(auth.user.userId)}&order=created_at.asc&limit=150`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
    ]);
    if (conv.migrationRequired) return void res.json({ ok: false, migrationRequired: true, messages: [] });
    if (!conv.ok || !conv.data?.[0]) return void res.status(404).json({ error: 'Conversation not found.' });
    res.json({ ok: true, conversation: conv.data[0], messages: msgs.ok ? msgs.data ?? [] : [] });
  });

  app.patch('/api/wafula/conversations/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const id = req.params.id;
    if (!isUuid(id)) return void res.status(400).json({ error: 'Invalid conversation id.' });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (typeof body.title === 'string') patch.title = cleanStr(body.title, 80) || 'Untitled';
    if (typeof body.isPinned === 'boolean') patch.is_pinned = body.isPinned;
    if (typeof body.isArchived === 'boolean') patch.is_archived = body.isArchived;
    const updated = await sbRest<Array<Record<string, unknown>>>({
      pathAndQuery: `wafula_conversations?id=eq.${id}&user_id=eq.${encodeURIComponent(auth.user.userId)}`,
      method: 'PATCH',
      prefer: 'return=representation',
      body: patch,
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    if (!updated.ok) return void res.status(updated.status).json({ ok: false, error: updated.error, migrationRequired: Boolean(updated.migrationRequired) });
    res.json({ ok: true, conversation: updated.data?.[0] });
  });

  app.delete('/api/wafula/conversations/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const id = req.params.id;
    if (!isUuid(id)) return void res.status(400).json({ error: 'Invalid conversation id.' });
    const del = await sbRest({
      pathAndQuery: `wafula_conversations?id=eq.${id}&user_id=eq.${encodeURIComponent(auth.user.userId)}`,
      method: 'DELETE',
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    if (!del.ok) return void res.status(del.status).json({ ok: false, error: del.error, migrationRequired: Boolean(del.migrationRequired) });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Saved Responses
  // ---------------------------------------------------------------------------
  app.get('/api/wafula/saved', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const result = await sbRest<Array<Record<string, unknown>>>({
      pathAndQuery: `wafula_saved_responses?user_id=eq.${encodeURIComponent(auth.user.userId)}&order=created_at.desc&limit=80`,
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    res.json({ ok: result.ok || Boolean(result.migrationRequired), saved: result.ok ? result.data ?? [] : [], migrationRequired: Boolean(result.migrationRequired) });
  });

  app.post('/api/wafula/saved', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const content = cleanStr(body.content, 12_000);
    if (!content) return void res.status(400).json({ error: 'Content is required to save a response.' });
    const created = await sbRest<Array<Record<string, unknown>>>({
      pathAndQuery: 'wafula_saved_responses',
      method: 'POST',
      prefer: 'return=representation',
      body: {
        user_id: auth.user.userId,
        school_id: auth.user.schoolId,
        conversation_id: isUuid(cleanStr(body.conversationId, 60)) ? cleanStr(body.conversationId, 60) : null,
        title: cleanStr(body.title, 120) || 'Saved Wafula note',
        content,
        category: cleanStr(body.category, 40) || 'general',
        subject: cleanStr(body.subject, 80),
        grade_level: cleanStr(body.gradeLevel, 40),
        citations: Array.isArray(body.citations) ? body.citations.slice(0, 10) : [],
      },
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    if (!created.ok) return void res.status(created.migrationRequired ? 200 : created.status).json({ ok: false, migrationRequired: Boolean(created.migrationRequired), error: created.error });
    res.json({ ok: true, item: created.data?.[0] });
  });

  app.delete('/api/wafula/saved/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!isUuid(req.params.id)) return void res.status(400).json({ error: 'Invalid saved item id.' });
    const del = await sbRest({
      pathAndQuery: `wafula_saved_responses?id=eq.${req.params.id}&user_id=eq.${encodeURIComponent(auth.user.userId)}`,
      method: 'DELETE',
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    if (!del.ok) return void res.status(del.status).json({ ok: false, error: del.error });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Research Engine
  // ---------------------------------------------------------------------------
  app.post('/api/wafula/research', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const query = cleanStr((req.body as Record<string, unknown>)?.query, 500);
    if (!query) return void res.status(400).json({ error: 'Enter a research topic or question.' });
    const kbChunks = await fetchAccessibleKnowledgeChunks(auth.user);
    const result = await runResearchEngine({ query, kbChunks });
    await sbRest({
      pathAndQuery: 'wafula_research_sessions',
      method: 'POST',
      body: {
        user_id: auth.user.userId,
        school_id: auth.user.schoolId,
        query,
        source_mode: result.sourceMode,
        findings_summary: result.notice,
        citations: result.citations,
        verified_claims_count: result.citations.filter((c) => c.sourceType !== 'uploaded_document').length,
      },
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    res.json({ ok: true, ...result });
  });

  // ---------------------------------------------------------------------------
  // Documents & RAG Indexing
  // ---------------------------------------------------------------------------
  app.get('/api/wafula/documents', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const result = await sbRest<Array<Record<string, unknown>>>({
      pathAndQuery: `wafula_uploaded_documents?order=created_at.desc&limit=60&select=id,file_name,mime_type,size_bytes,chunk_count,processing_status,subject,grade_level,visibility,created_at,user_id`,
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    res.json({ ok: result.ok || Boolean(result.migrationRequired), documents: result.ok ? result.data ?? [] : [], migrationRequired: Boolean(result.migrationRequired) });
  });

  app.post('/api/wafula/documents', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fileName = cleanStr(body.fileName, 160);
    const mimeType = cleanStr(body.mimeType, 100);
    const sizeBytes = Number(body.sizeBytes ?? 0);
    const validation = validateDocumentUpload({ fileName, mimeType, sizeBytes });
    if (!validation.ok) return void res.status(400).json({ error: validation.error });

    const extractedText = cleanStr(body.extractedText, 30_000);
    const chunks = extractedText ? chunkTextForRag(extractedText) : [];
    const visibility = body.visibility === 'school' && auth.user.role !== 'student' ? 'school' : 'private';

    const created = await sbRest<Array<{ id: string }>>({
      pathAndQuery: 'wafula_uploaded_documents',
      method: 'POST',
      prefer: 'return=representation',
      body: {
        user_id: auth.user.userId,
        school_id: auth.user.schoolId,
        file_name: validation.cleanName,
        mime_type: mimeType,
        size_bytes: Math.round(sizeBytes),
        extracted_text_preview: extractedText.slice(0, 600),
        chunk_count: chunks.length,
        processing_status: chunks.length > 0 ? 'indexed' : 'metadata_only',
        subject: cleanStr(body.subject, 80),
        grade_level: cleanStr(body.gradeLevel, 40),
        visibility,
      },
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });

    if (!created.ok || !created.data?.[0]?.id) {
      return void res.status(created.migrationRequired ? 200 : created.status).json({
        ok: false,
        migrationRequired: Boolean(created.migrationRequired),
        error: created.error || 'Could not save document.',
      });
    }

    const docId = created.data[0].id;
    if (chunks.length > 0) {
      await sbRest({
        pathAndQuery: 'wafula_document_chunks',
        method: 'POST',
        body: chunks.map((chunk) => ({
          document_id: docId,
          school_id: auth.user!.schoolId,
          chunk_index: chunk.index,
          content: chunk.content,
          token_estimate: chunk.tokenEstimate,
          metadata: {
            title: validation.cleanName,
            authority: visibility === 'school' ? 'School Shared Document' : 'Personal Document',
            sourceType: 'uploaded_document',
          },
          embedding_status: 'keyword_only',
        })),
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      });
    }

    res.json({ ok: true, id: docId, chunkCount: chunks.length, processingStatus: chunks.length > 0 ? 'indexed' : 'metadata_only' });
  });

  app.delete('/api/wafula/documents/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!isUuid(req.params.id)) return void res.status(400).json({ error: 'Invalid document id.' });
    const del = await sbRest({
      pathAndQuery: `wafula_uploaded_documents?id=eq.${req.params.id}&user_id=eq.${encodeURIComponent(auth.user.userId)}`,
      method: 'DELETE',
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    if (!del.ok) return void res.status(del.status).json({ ok: false, error: del.error });
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Learning Sessions, Progress, Achievements, Career, Feedback & Preferences
  // ---------------------------------------------------------------------------
  app.post('/api/wafula/learning', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const subject = cleanStr(body.subject, 80) || 'General';
    const topic = cleanStr(body.topic, 120) || 'Study session';
    const sessionMode = cleanStr(body.sessionMode, 30) || 'tutor';
    const created = await sbRest<Array<Record<string, unknown>>>({
      pathAndQuery: 'wafula_learning_sessions',
      method: 'POST',
      prefer: 'return=representation',
      body: {
        user_id: auth.user.userId,
        school_id: auth.user.schoolId,
        subject,
        topic,
        grade_level: cleanStr(body.gradeLevel, 40),
        session_mode: ['tutor', 'revision', 'quiz', 'research', 'reading', 'problem_solving'].includes(sessionMode)
          ? sessionMode
          : 'tutor',
        completed: Boolean(body.completed ?? true),
        reflection_note: cleanStr(body.reflectionNote, 600),
      },
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    if (!created.ok) return void res.status(created.migrationRequired ? 200 : created.status).json({ ok: false, migrationRequired: Boolean(created.migrationRequired), error: created.error });
    res.json({ ok: true, session: created.data?.[0] });
  });

  app.get('/api/wafula/progress', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const [sessionsRes, objectivesRes, savedRes, researchRes] = await Promise.all([
      sbRest<Array<{ subject?: string; session_mode?: string; started_at?: string }>>({
        pathAndQuery: `wafula_learning_sessions?user_id=eq.${encodeURIComponent(auth.user.userId)}&select=subject,session_mode,started_at&limit=200`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<{ status?: string }>>({
        pathAndQuery: `wafula_learning_objectives?user_id=eq.${encodeURIComponent(auth.user.userId)}&select=status&limit=200`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<{ category?: string }>>({
        pathAndQuery: `wafula_saved_responses?user_id=eq.${encodeURIComponent(auth.user.userId)}&select=category&limit=200`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<{ id: string }>>({
        pathAndQuery: `wafula_research_sessions?user_id=eq.${encodeURIComponent(auth.user.userId)}&select=id&limit=200`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
    ]);
    const sessions = sessionsRes.ok ? sessionsRes.data ?? [] : [];
    const activeDays = new Set(sessions.map((s) => String(s.started_at ?? '').slice(0, 10)).filter(Boolean)).size;
    res.json({
      ok: true,
      migrationRequired: Boolean(sessionsRes.migrationRequired || objectivesRes.migrationRequired),
      summary: {
        sessionsCompleted: sessions.length,
        activeDays,
        researchCompleted: researchRes.ok ? (researchRes.data ?? []).length : 0,
        objectivesMastered: (objectivesRes.ok ? objectivesRes.data ?? [] : []).filter((o) => o.status === 'mastered').length,
        readingSessions: sessions.filter((s) => s.session_mode === 'reading').length,
        problemSetsSolved: sessions.filter((s) => s.session_mode === 'problem_solving' || s.session_mode === 'quiz').length,
        mathSessions: sessions.filter((s) => String(s.subject ?? '').toLowerCase().includes('math')).length,
        savedTeacherResources: (savedRes.ok ? savedRes.data ?? [] : []).filter((r) =>
          ['lesson_plan', 'notes', 'scheme', 'assessment', 'marking_scheme', 'rubric'].includes(String(r.category ?? ''))
        ).length,
      },
    });
  });

  app.get('/api/wafula/achievements', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const [achRes, sessionsRes, objectivesRes, savedRes, researchRes] = await Promise.all([
      sbRest<Array<{ badge_key: string; badge_title: string; badge_reason: string; awarded_at: string }>>({
        pathAndQuery: `wafula_achievements?user_id=eq.${encodeURIComponent(auth.user.userId)}&order=awarded_at.desc`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<{ subject?: string; session_mode?: string; started_at?: string }>>({
        pathAndQuery: `wafula_learning_sessions?user_id=eq.${encodeURIComponent(auth.user.userId)}&select=subject,session_mode,started_at&limit=200`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<{ status?: string }>>({
        pathAndQuery: `wafula_learning_objectives?user_id=eq.${encodeURIComponent(auth.user.userId)}&select=status&limit=200`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<{ category?: string }>>({
        pathAndQuery: `wafula_saved_responses?user_id=eq.${encodeURIComponent(auth.user.userId)}&select=category&limit=200`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<{ id: string }>>({
        pathAndQuery: `wafula_research_sessions?user_id=eq.${encodeURIComponent(auth.user.userId)}&select=id&limit=200`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
    ]);

    const existing = achRes.ok ? achRes.data ?? [] : [];
    const alreadyEarned = new Set(existing.map((e) => e.badge_key));
    const sessions = sessionsRes.ok ? sessionsRes.data ?? [] : [];
    const newBadges = evaluateMilestoneAchievements({
      role: auth.user.role,
      researchCompleted: researchRes.ok ? (researchRes.data ?? []).length : 0,
      objectivesMastered: (objectivesRes.ok ? objectivesRes.data ?? [] : []).filter((o) => o.status === 'mastered').length,
      readingSessions: sessions.filter((s) => s.session_mode === 'reading').length,
      problemSetsSolved: sessions.filter((s) => s.session_mode === 'problem_solving' || s.session_mode === 'quiz').length,
      activeDays: new Set(sessions.map((s) => String(s.started_at ?? '').slice(0, 10)).filter(Boolean)).size,
      mathSessions: sessions.filter((s) => String(s.subject ?? '').toLowerCase().includes('math')).length,
      savedTeacherResources: (savedRes.ok ? savedRes.data ?? [] : []).filter((r) =>
        ['lesson_plan', 'notes', 'scheme', 'assessment', 'marking_scheme', 'rubric'].includes(String(r.category ?? ''))
      ).length,
      alreadyEarned,
    });

    if (newBadges.length > 0 && !achRes.migrationRequired) {
      await sbRest({
        pathAndQuery: 'wafula_achievements',
        method: 'POST',
        body: newBadges.map((b) => ({
          user_id: auth.user!.userId,
          school_id: auth.user!.schoolId,
          badge_key: b.badgeKey,
          badge_title: b.badgeTitle,
          badge_reason: b.badgeReason,
        })),
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      });
    }

    res.json({
      ok: true,
      migrationRequired: Boolean(achRes.migrationRequired),
      achievements: [
        ...newBadges.map((b) => ({
          badge_key: b.badgeKey,
          badge_title: b.badgeTitle,
          badge_reason: b.badgeReason,
          awarded_at: new Date().toISOString(),
        })),
        ...existing,
      ],
    });
  });

  app.get('/api/wafula/career', (_req: Request, res: Response) => {
    res.json({ ok: true, pathways: CURATED_CBC_CAREER_PATHWAYS });
  });

  app.post('/api/wafula/feedback', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rating = Number(body.rating) === -1 ? -1 : 1;
    const saved = await sbRest({
      pathAndQuery: 'wafula_feedback',
      method: 'POST',
      body: {
        user_id: auth.user.userId,
        school_id: auth.user.schoolId,
        conversation_id: isUuid(cleanStr(body.conversationId, 60)) ? cleanStr(body.conversationId, 60) : null,
        rating,
        category: cleanStr(body.category, 30) || (rating === 1 ? 'helpful' : 'general'),
        comment: cleanStr(body.comment, 600),
      },
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    res.json({ ok: saved.ok || Boolean(saved.migrationRequired), migrationRequired: Boolean(saved.migrationRequired) });
  });

  // Voice endpoints (graceful browser fallback status)
  app.post('/api/wafula/voice/transcribe', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const status = getVoiceAdapterStatus();
    if (!status.sttExternalConfigured) {
      res.status(200).json({ ok: true, useBrowserFallback: true, provider: 'browser_web_speech', message: 'Using browser speech recognition fallback (no external STT key configured).' });
      return;
    }
    res.status(501).json({ ok: false, useBrowserFallback: true, error: `External STT adapter (${status.sttProvider}) requires provider-specific audio payload wiring.` });
  });

  app.post('/api/wafula/voice/speak', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    const status = getVoiceAdapterStatus();
    if (!status.ttsExternalConfigured) {
      res.status(200).json({ ok: true, useBrowserFallback: true, provider: 'browser_speech_synthesis', message: 'Using browser read-aloud fallback (no external TTS key configured).' });
      return;
    }
    res.status(501).json({ ok: false, useBrowserFallback: true, error: `External TTS adapter (${status.ttsProvider}) requires provider-specific audio streaming setup.` });
  });

  // ---------------------------------------------------------------------------
  // Admin Control Centre Routes (strictly role === 'admin')
  // ---------------------------------------------------------------------------
  app.get('/api/wafula/admin/providers', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    const cfg = loadPlatformConfig();
    res.json({ ok: true, providers: sanitizeProviderList(cfg.providers) });
  });

  app.put('/api/wafula/admin/providers', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isPlatformAdmin && auth.user.role !== 'admin') {
      return void res.status(403).json({ error: 'Administrator access required.' });
    }
    const body = (req.body ?? {}) as { providerKey?: unknown; defaultModel?: unknown; baseUrl?: unknown; isEnabled?: unknown; isActive?: unknown; isFallback?: unknown; timeoutMs?: unknown; maxOutputTokens?: unknown; priority?: unknown };
    const providerKey = cleanStr(body.providerKey, 30) as WafulaProviderKey;
    if (!['gemini', 'openai', 'groq'].includes(providerKey)) {
      return void res.status(400).json({ error: 'Invalid provider key.' });
    }
    const cfg = loadPlatformConfig();
    cfg.providers = cfg.providers.map((p) => {
      if (p.providerKey !== providerKey) {
        return body.isActive === true ? { ...p, isActive: false } : p;
      }
      return {
        ...p,
        defaultModel: typeof body.defaultModel === 'string' && body.defaultModel.trim() ? cleanStr(body.defaultModel, 80) : p.defaultModel,
        baseUrl: typeof body.baseUrl === 'string' ? cleanStr(body.baseUrl, 200) : p.baseUrl,
        isEnabled: typeof body.isEnabled === 'boolean' ? body.isEnabled : p.isEnabled,
        isActive: typeof body.isActive === 'boolean' ? body.isActive : p.isActive,
        isFallback: typeof body.isFallback === 'boolean' ? body.isFallback : p.isFallback,
        timeoutMs: typeof body.timeoutMs === 'number' && Number.isFinite(body.timeoutMs) ? Math.max(5_000, Math.min(90_000, Math.round(body.timeoutMs))) : p.timeoutMs,
        maxOutputTokens: typeof body.maxOutputTokens === 'number' && Number.isFinite(body.maxOutputTokens) ? Math.max(128, Math.min(8192, Math.round(body.maxOutputTokens))) : p.maxOutputTokens,
        priority: typeof body.priority === 'number' && Number.isFinite(body.priority) ? Math.max(1, Math.min(10, Math.round(body.priority))) : p.priority,
      };
    });
    savePlatformConfig(cfg);
    await logAuditEvent({ user: auth.user, eventType: 'provider_config_updated', targetType: 'provider', targetId: providerKey });
    res.json({ ok: true, providers: sanitizeProviderList(cfg.providers) });
  });

  app.post('/api/wafula/admin/providers/test', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    const providerKey = cleanStr((req.body as Record<string, unknown>)?.providerKey, 30) as WafulaProviderKey;
    const cfg = loadPlatformConfig();
    const target = cfg.providers.find((p) => p.providerKey === providerKey);
    if (!target) return void res.status(404).json({ error: 'Provider not found.' });
    const testResult = await testProviderConnection(target);
    res.json({ ok: true, result: testResult });
  });

  app.get('/api/wafula/admin/health', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    const cfg = loadPlatformConfig();
    const probeDb = await sbRest<Array<{ provider_key: string }>>({
      pathAndQuery: 'wafula_provider_config?select=provider_key&limit=1',
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    const searchHealth = getServerSearchHealth();
    res.json({
      ok: true,
      health: {
        databaseMigrationApplied: probeDb.ok,
        databaseMessage: probeDb.ok ? 'All Wafula tables accessible.' : probeDb.error || 'Migration pending.',
        geminiConfigured: isProviderSecretPresent('gemini'),
        openaiConfigured: isProviderSecretPresent('openai'),
        groqConfigured: isProviderSecretPresent('groq'),
        serviceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
        searchConfigured: Boolean(searchHealth.configured),
        search: searchHealth,
        voice: getVoiceAdapterStatus(),
        features: cfg.features,
      },
    });
  });

  app.post('/api/wafula/admin/search/test', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const query = typeof body.query === 'string' ? cleanStr(body.query, 300) : '';
    const result = await testServerTavilyConnection(query);
    res.json({ ok: true, result, search: getServerSearchHealth() });
  });

  app.get('/api/wafula/admin/usage', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    const filter = auth.user.isPlatformAdmin || !auth.user.schoolId
      ? ''
      : `school_id=eq.${encodeURIComponent(auth.user.schoolId)}&`;
    const usageRes = await sbRest<Array<{ provider_key: string; tokens_in: number; tokens_out: number; latency_ms: number; status: string; created_at: string }>>({
      pathAndQuery: `wafula_ai_usage?${filter}order=created_at.desc&limit=200`,
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    const rows = usageRes.ok ? usageRes.data ?? [] : [];
    const totalTokensIn = rows.reduce((sum, r) => sum + Number(r.tokens_in || 0), 0);
    const totalTokensOut = rows.reduce((sum, r) => sum + Number(r.tokens_out || 0), 0);
    const avgLatencyMs = rows.length > 0 ? Math.round(rows.reduce((sum, r) => sum + Number(r.latency_ms || 0), 0) / rows.length) : 0;
    const errorCount = rows.filter((r) => r.status !== 'ok').length;
    res.json({
      ok: true,
      migrationRequired: Boolean(usageRes.migrationRequired),
      totals: { requests: rows.length, totalTokensIn, totalTokensOut, avgLatencyMs, errorCount },
      recent: rows.slice(0, 25),
    });
  });

  app.get('/api/wafula/admin/safeguarding', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (!auth.user.isSafeguardingOfficer) return void res.status(403).json({ error: 'Authorised safeguarding role required.' });
    const cfg = loadPlatformConfig();
    const schoolKey = auth.user.schoolId || 'platform';
    const policy = cfg.safeguardingPolicies[schoolKey] ?? DEFAULT_SAFEGUARDING_POLICY;

    const eventsFilter = auth.user.isPlatformAdmin || !auth.user.schoolId
      ? ''
      : `school_id=eq.${encodeURIComponent(auth.user.schoolId)}&`;
    const [eventsRes, logsRes] = await Promise.all([
      sbRest<Array<Record<string, unknown>>>({
        pathAndQuery: `wafula_safeguarding_events?${eventsFilter}order=created_at.desc&limit=50`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
      sbRest<Array<Record<string, unknown>>>({
        pathAndQuery: `wafula_safeguarding_access_logs?${eventsFilter}order=created_at.desc&limit=50`,
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      }),
    ]);

    if (auth.user.schoolId && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
      await sbRest({
        pathAndQuery: 'wafula_safeguarding_access_logs',
        method: 'POST',
        body: {
          school_id: auth.user.schoolId,
          actor_user_id: auth.user.userId,
          actor_role: auth.user.role,
          action: 'list',
          reason: 'Opened Wafula safeguarding console',
        },
        token: auth.user.token,
        anonKey: auth.user.anonKey,
        useServiceRole: true,
      });
    }

    res.json({
      ok: true,
      policy,
      events: eventsRes.ok ? eventsRes.data ?? [] : [],
      accessLogs: logsRes.ok ? logsRes.data ?? [] : [],
      migrationRequired: Boolean(eventsRes.migrationRequired || logsRes.migrationRequired),
    });
  });

  app.put('/api/wafula/admin/safeguarding', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    const body = (req.body ?? {}) as Partial<SafeguardingPolicyConfig>;
    const cfg = loadPlatformConfig();
    const schoolKey = auth.user.schoolId || 'platform';
    const next: SafeguardingPolicyConfig = {
      enabled: body.enabled !== false,
      notificationsEnabled: Boolean(body.notificationsEnabled && (body.designatedOfficerContact || '').trim()),
      designatedOfficerName: cleanStr(body.designatedOfficerName, 120),
      designatedOfficerContact: cleanStr(body.designatedOfficerContact, 120),
      schoolCounsellorContact: cleanStr(body.schoolCounsellorContact, 120),
      emergencyNote: cleanStr(body.emergencyNote, 400) || DEFAULT_SAFEGUARDING_POLICY.emergencyNote,
    };
    cfg.safeguardingPolicies[schoolKey] = next;
    savePlatformConfig(cfg);
    await logAuditEvent({ user: auth.user, eventType: 'safeguarding_policy_updated', targetType: 'policy', targetId: schoolKey });
    res.json({ ok: true, policy: next });
  });

  app.get('/api/wafula/admin/knowledge', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    const result = await sbRest<Array<Record<string, unknown>>>({
      pathAndQuery: 'wafula_knowledge_sources?order=created_at.desc&limit=80',
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    res.json({ ok: result.ok || Boolean(result.migrationRequired), sources: result.ok ? result.data ?? [] : [], migrationRequired: Boolean(result.migrationRequired) });
  });

  app.post('/api/wafula/admin/knowledge', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = cleanStr(body.title, 160);
    const content = cleanStr(body.content, 20_000);
    if (!title || !content) return void res.status(400).json({ error: 'Provide both a source title and reference content.' });

    const created = await sbRest<Array<{ id: string }>>({
      pathAndQuery: 'wafula_knowledge_sources',
      method: 'POST',
      prefer: 'return=representation',
      body: {
        school_id: auth.user.isPlatformAdmin && body.global === true ? null : auth.user.schoolId,
        title,
        source_type: cleanStr(body.sourceType, 40) || 'school_policy',
        source_url: cleanStr(body.sourceUrl, 300) || null,
        authority: cleanStr(body.authority, 100) || 'School Library',
        subject: cleanStr(body.subject, 80),
        grade_level: cleanStr(body.gradeLevel, 40),
        verified_at: new Date().toISOString(),
        is_active: true,
        created_by: auth.user.userId,
      },
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    if (!created.ok || !created.data?.[0]?.id) {
      return void res.status(created.migrationRequired ? 200 : created.status).json({ ok: false, migrationRequired: Boolean(created.migrationRequired), error: created.error });
    }
    const sourceId = created.data[0].id;
    const chunks = chunkTextForRag(content);
    if (chunks.length > 0) {
      await sbRest({
        pathAndQuery: 'wafula_document_chunks',
        method: 'POST',
        body: chunks.map((c) => ({
          knowledge_source_id: sourceId,
          school_id: auth.user!.isPlatformAdmin && body.global === true ? null : auth.user!.schoolId,
          chunk_index: c.index,
          content: c.content,
          token_estimate: c.tokenEstimate,
          metadata: {
            title,
            authority: cleanStr(body.authority, 100) || 'School Library',
            url: cleanStr(body.sourceUrl, 300) || undefined,
            sourceType: 'knowledge_base',
          },
          embedding_status: 'keyword_only',
        })),
        token: auth.user.token,
        anonKey: auth.user.anonKey,
      });
    }
    res.json({ ok: true, id: sourceId, chunkCount: chunks.length });
  });

  app.delete('/api/wafula/admin/knowledge/:id', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    if (!isUuid(req.params.id)) return void res.status(400).json({ error: 'Invalid knowledge source id.' });
    const del = await sbRest({
      pathAndQuery: `wafula_knowledge_sources?id=eq.${req.params.id}`,
      method: 'DELETE',
      token: auth.user.token,
      anonKey: auth.user.anonKey,
    });
    if (!del.ok) return void res.status(del.status).json({ ok: false, error: del.error });
    res.json({ ok: true });
  });

  app.get('/api/wafula/admin/features', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    res.json({ ok: true, features: loadPlatformConfig().features });
  });

  app.put('/api/wafula/admin/features', async (req: Request, res: Response) => {
    const auth = await verifySession(req);
    if (!auth.ok || !auth.user) return void res.status(auth.status).json({ error: auth.message });
    if (auth.user.role !== 'admin') return void res.status(403).json({ error: 'Administrator access required.' });
    const cfg = loadPlatformConfig();
    const patch = (req.body ?? {}) as Partial<WafulaFeatureFlags>;
    cfg.features = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : cfg.features.enabled,
      learnerModeEnabled: typeof patch.learnerModeEnabled === 'boolean' ? patch.learnerModeEnabled : cfg.features.learnerModeEnabled,
      teacherModeEnabled: typeof patch.teacherModeEnabled === 'boolean' ? patch.teacherModeEnabled : cfg.features.teacherModeEnabled,
      researchModeEnabled: typeof patch.researchModeEnabled === 'boolean' ? patch.researchModeEnabled : cfg.features.researchModeEnabled,
      voiceEnabled: typeof patch.voiceEnabled === 'boolean' ? patch.voiceEnabled : cfg.features.voiceEnabled,
      documentUploadEnabled: typeof patch.documentUploadEnabled === 'boolean' ? patch.documentUploadEnabled : cfg.features.documentUploadEnabled,
      careerExplorerEnabled: typeof patch.careerExplorerEnabled === 'boolean' ? patch.careerExplorerEnabled : cfg.features.careerExplorerEnabled,
      libraryNoLoginEnabled: typeof patch.libraryNoLoginEnabled === 'boolean' ? patch.libraryNoLoginEnabled : cfg.features.libraryNoLoginEnabled,
    };
    savePlatformConfig(cfg);
    await logAuditEvent({ user: auth.user, eventType: 'feature_flags_updated', targetType: 'features', targetId: 'global' });
    res.json({ ok: true, features: cfg.features });
  });

  // Register Release Notes, Public Learning Library, CBC Curriculum System, and Teacher Productivity/Analytics routes
  registerReleaseNotesRoutes(app, verifySession);
  registerPublicLibraryRoutes(app, verifySession);
  registerWafulaEcosystemRoutes(app, verifySession, () => loadPlatformConfig().providers);
  registerCurriculumRoutes(app, verifySession);
}
