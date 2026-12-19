import { buildReportPdfBlob } from './pdfGenerator';
import { supabase } from './supabase';
import type { WafulaMascotState } from './wafulaMascot';

export type WafulaMode = 'learner' | 'teacher' | 'admin' | 'research' | 'career';

export interface WafulaCitation {
  title: string;
  authority: string;
  url?: string;
  snippet?: string;
  sourceType: 'live_web' | 'knowledge_base' | 'uploaded_document';
  verifiedDate?: string;
}

export interface WafulaSafeguardingNotice {
  level: 1 | 2 | 3;
  category: string;
  guidanceMessage: string;
  suggestedSupportContacts: string[];
  requiresImmediateCareNotice: boolean;
}

export interface WafulaConversationSummary {
  id: string;
  title: string;
  mode: WafulaMode;
  subject: string;
  grade_level: string;
  last_message_at: string;
  is_pinned?: boolean;
}

export interface WafulaChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mascotState?: WafulaMascotState;
  sourceMode?: string;
  sourceNotice?: string;
  citations?: WafulaCitation[];
  safeguarding?: WafulaSafeguardingNotice | null;
  providerKey?: string;
  model?: string;
  createdAt: string;
}

export interface WafulaSavedItem {
  id: string;
  title: string;
  content: string;
  category: string;
  subject: string;
  grade_level: string;
  citations?: WafulaCitation[];
  created_at: string;
}

export interface WafulaDocumentItem {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  chunk_count: number;
  processing_status: string;
  subject: string;
  grade_level: string;
  visibility: string;
  created_at: string;
}

export interface WafulaAchievement {
  badge_key: string;
  badge_title: string;
  badge_reason: string;
  awarded_at: string;
}

export interface WafulaCareerPathway {
  id: string;
  pathway: string;
  tracks: string[];
  subjects: string[];
  sampleCareers: string[];
  verifiedNote: string;
  lastReviewed: string;
}

export interface WafulaProviderInfo {
  providerKey: 'gemini' | 'anthropic' | 'openai_compatible';
  displayName: string;
  defaultModel: string;
  baseUrl: string;
  secretEnvName: string;
  isEnabled: boolean;
  isActive: boolean;
  isFallback: boolean;
  supportsStreaming: boolean;
  supportsVision: boolean;
  timeoutMs: number;
  priority: number;
  credentialsConfigured: boolean;
}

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

export interface WafulaOverviewResponse {
  ok: boolean;
  user: {
    id: string;
    name: string;
    role: 'student' | 'teacher' | 'admin';
    schoolId: string | null;
    isPlatformAdmin: boolean;
  };
  features: WafulaFeatureFlags;
  providerStatus: {
    activeKey: string;
    activeName: string;
    activeModel: string;
    configured: boolean;
    liveSearchConfigured: boolean;
  };
  voice: {
    sttProvider: string;
    ttsProvider: string;
    sttExternalConfigured: boolean;
    ttsExternalConfigured: boolean;
    supportedLanguages: Array<{ code: string; label: string }>;
  };
  recentConversations: WafulaConversationSummary[];
  savedCount: number;
  achievements: WafulaAchievement[];
  migrationRequired: boolean;
}

const DRAFT_PREFIX = 'mh_wafula_draft_';

export function saveWafulaDraft(scope: string, text: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!text.trim()) {
      localStorage.removeItem(`${DRAFT_PREFIX}${scope}`);
    } else {
      localStorage.setItem(`${DRAFT_PREFIX}${scope}`, text.slice(0, 3000));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadWafulaDraft(scope: string): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(`${DRAFT_PREFIX}${scope}`) ?? '';
  } catch {
    return '';
  }
}

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token ?? '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extra ?? {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = await authHeaders(init?.headers as Record<string, string> | undefined);
  const res = await fetch(url, { ...init, headers });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const wafulaApi = {
  getOverview: () => apiJson<WafulaOverviewResponse>('/api/wafula/workspace/overview'),
  listConversations: (q = '') =>
    apiJson<{ ok: boolean; conversations: WafulaConversationSummary[]; migrationRequired: boolean }>(
      `/api/wafula/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`
    ),
  getConversation: (id: string) =>
    apiJson<{
      ok: boolean;
      conversation?: WafulaConversationSummary;
      messages: Array<Record<string, unknown>>;
      migrationRequired?: boolean;
    }>(`/api/wafula/conversations/${encodeURIComponent(id)}`),
  renameConversation: (id: string, title: string) =>
    apiJson<{ ok: boolean }>(`/api/wafula/conversations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),
  deleteConversation: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/wafula/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  listSaved: () =>
    apiJson<{ ok: boolean; saved: WafulaSavedItem[]; migrationRequired: boolean }>('/api/wafula/saved'),
  saveResponse: (payload: {
    conversationId?: string | null;
    title: string;
    content: string;
    category: string;
    subject?: string;
    gradeLevel?: string;
    citations?: WafulaCitation[];
  }) =>
    apiJson<{ ok: boolean; item?: WafulaSavedItem; migrationRequired?: boolean }>('/api/wafula/saved', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteSaved: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/wafula/saved/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listDocuments: () =>
    apiJson<{ ok: boolean; documents: WafulaDocumentItem[]; migrationRequired: boolean }>('/api/wafula/documents'),
  uploadDocument: (payload: {
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    extractedText?: string;
    subject?: string;
    gradeLevel?: string;
    visibility?: 'private' | 'school';
  }) =>
    apiJson<{ ok: boolean; id?: string; chunkCount?: number; processingStatus?: string; migrationRequired?: boolean; error?: string }>(
      '/api/wafula/documents',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  deleteDocument: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/wafula/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getProgress: () =>
    apiJson<{
      ok: boolean;
      migrationRequired: boolean;
      summary: {
        sessionsCompleted: number;
        activeDays: number;
        researchCompleted: number;
        objectivesMastered: number;
        readingSessions: number;
        problemSetsSolved: number;
        mathSessions: number;
        savedTeacherResources: number;
      };
    }>('/api/wafula/progress'),
  getAchievements: () =>
    apiJson<{ ok: boolean; migrationRequired: boolean; achievements: WafulaAchievement[] }>('/api/wafula/achievements'),
  logLearningSession: (payload: {
    subject: string;
    topic: string;
    gradeLevel?: string;
    sessionMode: string;
    reflectionNote?: string;
  }) => apiJson<{ ok: boolean }>('/api/wafula/learning', { method: 'POST', body: JSON.stringify(payload) }),
  getCareerPathways: () =>
    apiJson<{ ok: boolean; pathways: WafulaCareerPathway[] }>('/api/wafula/career'),
  submitFeedback: (payload: { conversationId?: string | null; rating: 1 | -1; category?: string; comment?: string }) =>
    apiJson<{ ok: boolean }>('/api/wafula/feedback', { method: 'POST', body: JSON.stringify(payload) }),

  // Admin Control Centre
  getProviders: () => apiJson<{ ok: boolean; providers: WafulaProviderInfo[] }>('/api/wafula/admin/providers'),
  updateProvider: (patch: {
    providerKey: WafulaProviderInfo['providerKey'];
    defaultModel?: string;
    baseUrl?: string;
    isEnabled?: boolean;
    isActive?: boolean;
    isFallback?: boolean;
  }) => apiJson<{ ok: boolean; providers: WafulaProviderInfo[] }>('/api/wafula/admin/providers', { method: 'PUT', body: JSON.stringify(patch) }),
  testProvider: (providerKey: WafulaProviderInfo['providerKey']) =>
    apiJson<{ ok: boolean; result: { ok: boolean; configured: boolean; latencyMs: number; message: string; model: string } }>(
      '/api/wafula/admin/providers/test',
      { method: 'POST', body: JSON.stringify({ providerKey }) }
    ),
  getHealth: () =>
    apiJson<{
      ok: boolean;
      health: {
        databaseMigrationApplied: boolean;
        databaseMessage: string;
        geminiConfigured: boolean;
        anthropicConfigured: boolean;
        openaiConfigured: boolean;
        serviceRoleConfigured: boolean;
        searchConfigured: boolean;
        voice: WafulaOverviewResponse['voice'];
        features: WafulaFeatureFlags;
      };
    }>('/api/wafula/admin/health'),
  getUsage: () =>
    apiJson<{
      ok: boolean;
      migrationRequired: boolean;
      totals: { requests: number; totalTokensIn: number; totalTokensOut: number; avgLatencyMs: number; errorCount: number };
      recent: Array<{ provider_key: string; tokens_in: number; tokens_out: number; latency_ms: number; status: string; created_at: string }>;
    }>('/api/wafula/admin/usage'),
  getSafeguarding: () =>
    apiJson<{
      ok: boolean;
      policy: {
        enabled: boolean;
        notificationsEnabled: boolean;
        designatedOfficerName: string;
        designatedOfficerContact: string;
        schoolCounsellorContact: string;
        emergencyNote: string;
      };
      events: Array<Record<string, unknown>>;
      accessLogs: Array<Record<string, unknown>>;
      migrationRequired: boolean;
    }>('/api/wafula/admin/safeguarding'),
  updateSafeguarding: (policy: Record<string, unknown>) =>
    apiJson<{ ok: boolean; policy: Record<string, unknown> }>('/api/wafula/admin/safeguarding', {
      method: 'PUT',
      body: JSON.stringify(policy),
    }),
  listKnowledge: () =>
    apiJson<{ ok: boolean; sources: Array<Record<string, unknown>>; migrationRequired: boolean }>('/api/wafula/admin/knowledge'),
  addKnowledge: (payload: {
    title: string;
    sourceType: string;
    authority: string;
    sourceUrl?: string;
    subject?: string;
    gradeLevel?: string;
    content: string;
    global?: boolean;
  }) =>
    apiJson<{ ok: boolean; id?: string; chunkCount?: number; migrationRequired?: boolean; error?: string }>(
      '/api/wafula/admin/knowledge',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  deleteKnowledge: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/wafula/admin/knowledge/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getFeatures: () => apiJson<{ ok: boolean; features: WafulaFeatureFlags }>('/api/wafula/admin/features'),
  updateFeatures: (patch: Partial<WafulaFeatureFlags>) =>
    apiJson<{ ok: boolean; features: WafulaFeatureFlags }>('/api/wafula/admin/features', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
};

export interface StreamCallbacks {
  onMeta?: (meta: {
    conversationId: string | null;
    sourceMode?: string;
    sourceNotice?: string;
    citations?: WafulaCitation[];
    safeguarding?: WafulaSafeguardingNotice | null;
    migrationRequired?: boolean;
  }) => void;
  onDelta?: (chunk: string) => void;
  onDone?: (payload: {
    conversationId: string | null;
    reply: string;
    providerKey?: string;
    model?: string;
    mascotState?: WafulaMascotState;
    sourceMode?: string;
    sourceNotice?: string;
    citations?: WafulaCitation[];
    safeguarding?: WafulaSafeguardingNotice | null;
    migrationRequired?: boolean;
  }) => void;
  onError?: (err: { error: string; code?: string }) => void;
}

export async function streamWafulaChat(
  payload: {
    message: string;
    mode: WafulaMode;
    subject?: string;
    gradeLevel?: string;
    language?: 'en' | 'sw';
    conversationId?: string | null;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    socraticHints?: boolean;
    attachmentText?: string;
    attachmentName?: string;
  },
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const headers = await authHeaders();
  const res = await fetch('/api/wafula/chat/stream', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    const errJson = (await res.json().catch(() => ({}))) as { error?: string };
    callbacks.onError?.({ error: errJson.error || `Could not reach Wafula (${res.status}).` });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let idx = buffer.indexOf('\n\n');
    while (idx >= 0) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      idx = buffer.indexOf('\n\n');

      let eventName = 'message';
      let dataLine = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      try {
        const parsed = JSON.parse(dataLine) as Record<string, unknown>;
        if (eventName === 'meta') callbacks.onMeta?.(parsed as never);
        else if (eventName === 'delta') callbacks.onDelta?.(String(parsed.text ?? ''));
        else if (eventName === 'done') callbacks.onDone?.(parsed as never);
        else if (eventName === 'error') callbacks.onError?.(parsed as never);
      } catch {
        // Ignore malformed SSE chunk
      }
    }
  }
}

export function exportWafulaNotePdf(params: {
  schoolName: string;
  title: string;
  subtitle?: string;
  content: string;
}): void {
  const lines = params.content
    .split('\n')
    .map((line) => line.replace(/[*#`]/g, '').trim())
    .filter((line) => line.length > 0);

  const blob = buildReportPdfBlob({
    brand: { schoolName: params.schoolName || 'Mwalimu Hub' },
    reportTitle: params.title,
    subtitle: params.subtitle || 'Drafted with Wafula AI — review before classroom use',
    footerNote: 'Wafula AI · Mwalimu Hub (Teacher-reviewable educational resource)',
    orientation: 'portrait',
    sections: [
      {
        kind: 'note',
        title: 'Content',
        lines: lines.slice(0, 120),
      },
    ],
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${params.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'wafula-note'}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
