import { buildReportPdfBlob } from './pdfGenerator';
import {
  fallbackApplySellerWallet,
  fallbackGetAdminSellerWalletOverview,
  fallbackGetSellerWalletMe,
  fallbackPublishTeacherPublicLibrary,
  fallbackRequestSellerPayout,
  fallbackReviewSellerApplication,
  fallbackUpdateTaxConfig,
} from './publicLibraryFallback';
import { SUPABASE_ANON_KEY, supabase } from './supabase';
import { stripMarkdownForPlainText } from './wafulaFormat';
import type { WafulaVisualAsset } from '../components/wafula/WafulaImageCard';
import type { WafulaMascotState } from './wafulaMascot';

export type WafulaMode =
  | 'conversation'
  | 'learner'
  | 'teacher'
  | 'admin'
  | 'research'
  | 'creative'
  | 'visual'
  | 'career'
  | 'wellbeing';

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
  inferredMode?: WafulaMode;
  sourceMode?: string;
  sourceNotice?: string;
  citations?: WafulaCitation[];
  images?: WafulaVisualAsset[];
  imageLoading?: boolean;
  imagePrompt?: string;
  imageError?: string | null;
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
  providerKey: 'gemini' | 'openai' | 'groq';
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
  maxOutputTokens?: number;
  priority: number;
  credentialsConfigured: boolean;
}

export interface WafulaAiAnalytics {
  windowDays: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  fallbackSwitches: number;
  totalTokensIn: number;
  totalTokensOut: number;
  totalEstimatedCostUsd: number;
  avgLatencyMs: number;
  byProvider: Array<{
    providerKey: string;
    requests: number;
    failures: number;
    avgLatencyMs: number;
    tokensIn: number;
    tokensOut: number;
    estimatedCostUsd: number;
  }>;
  byModel: Array<{
    model: string;
    providerKey: string;
    requests: number;
    estimatedCostUsd: number;
  }>;
  byFeature: Array<{ feature: string; requests: number; estimatedCostUsd: number }>;
  byUserCategory: Array<{ userCategory: string; requests: number }>;
  byTaskType: Array<{ taskType: string; requests: number }>;
  errorsByCode: Array<{ errorCode: string; count: number }>;
}

export interface SchemeRow {
  id: string;
  week: number;
  lessonNumber: number;
  strand: string;
  subStrand: string;
  specificLearningOutcomes: string;
  learningExperiences: string;
  keyInquiryQuestions: string;
  coreCompetencies: string;
  values: string;
  pcis: string;
  learningResources: string;
  assessmentMethods: string;
  remarks: string;
}

export interface SchemeOfWorkPayload {
  gradeLevel: string;
  learningArea: string;
  term: string;
  weeks: number;
  lessonsPerWeek: number;
  lessonDurationMinutes: number;
  schoolName: string;
  teacherName: string;
  teacherTsc?: string;
  disclaimer: string;
  rows: SchemeRow[];
}

export interface LessonPlanPayload {
  identification: {
    teacherName: string;
    teacherTsc?: string;
    schoolName: string;
    gradeLevel: string;
    learningArea: string;
    strand: string;
    subStrand: string;
    durationMinutes: number;
    date: string;
    teachingApproach: string;
  };
  learningOutcomes: string;
  keyInquiryQuestion: string;
  requiredResources: string;
  previousKnowledge: string;
  introduction: string;
  developmentActivities: string;
  learnerParticipation: string;
  teacherActivities: string;
  differentiation: string;
  assessment: string;
  conclusion: string;
  reflectionFollowUp: string;
  disclaimer: string;
}

export interface SavedTeacherResource {
  id: string;
  schoolId: string | null;
  ownerUserId: string;
  ownerName: string;
  resourceType: 'scheme_of_work' | 'lesson_plan';
  title: string;
  gradeLevel: string;
  learningArea: string;
  term: string;
  status: 'draft' | 'completed';
  payload: SchemeOfWorkPayload | LessonPlanPayload;
  createdAt: string;
  updatedAt: string;
}

export interface AppReleaseRecord {
  id: string;
  version: string;
  title: string;
  shortDescription: string;
  detailedDescription: string;
  newFeatures: string[];
  improvements: string[];
  bugFixes: string[];
  targetAudience: 'all' | 'teachers' | 'learners' | 'school_admins' | 'platform_admins' | 'custom';
  targetRoles: string[];
  isActive: boolean;
  isPublished: boolean;
  isMandatory: boolean;
  mandatoryReason: string;
  publishedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  acknowledged?: boolean;
  acknowledgedAt?: string | null;
  acknowledgedCount?: number;
}

export type PublicLibraryCategory =
  | 'schemes_of_work'
  | 'lesson_plans'
  | 'teaching_notes'
  | 'records_of_work'
  | 'teaching_aids'
  | 'cbc_curriculum'
  | 'teacher_development'
  | 'teacher_courses'
  | 'online_courses'
  | 'teacher_resources'
  | 'digital_textbooks'
  | 'set_books'
  | 'past_papers'
  | 'examinations'
  | 'learner_revision'
  | 'marking_schemes'
  | 'study_notes'
  | 'ebooks'
  | 'learner_courses'
  | 'interactive_learning'
  | 'general_education';

export type PublicLibraryAudience = 'teaching' | 'learning' | 'both';

export type PublicLibraryVerificationStatus =
  | 'verified'
  | 'pending'
  | 'unverified'
  | 'rejected';

export type PublicLibraryAdType = 'none' | 'sponsored' | 'advertisement';

export type PublicLibraryAccessModel =
  | 'free'
  | 'free_preview_paid'
  | 'paid_download'
  | 'paid_read'
  | 'open_external';

export type PublicLibraryProductType =
  | 'digital_download'
  | 'online_course'
  | 'digital_read';

export interface PublicLibraryItem {
  id: string;
  slug: string;
  previousSlugs?: string[];
  sellerUserId?: string | null;
  sellerName?: string;
  title: string;
  shortDescription: string;
  fullDescription: string;
  category: PublicLibraryCategory;
  audience?: PublicLibraryAudience;
  gradeLevel: string;
  learningArea: string;
  term?: string;
  academicYear?: string;
  contentsSummary?: string;
  learningOutcomes?: string;
  productType?: PublicLibraryProductType;
  format: string;
  authorOrPublisher: string;
  copyrightHolder: string;
  licenseType: string;
  licenseNotes: string;
  accessModel: PublicLibraryAccessModel;
  priceKes: number;
  isDownloadable?: boolean;
  previewText: string;
  hasFile?: boolean;
  hasTextContent?: boolean;
  hasVideoEmbed?: boolean;
  fileStorageName?: string;
  fileName: string;
  fileMimeType?: string;
  externalUrl: string;
  thumbnailUrl: string;
  isPublished?: boolean;
  isFeatured: boolean;
  verificationStatus?: PublicLibraryVerificationStatus;
  verifiedAt?: string | null;
  kicdApproved?: boolean;
  kicdApprovalRef?: string;
  isSponsored?: boolean;
  adType?: PublicLibraryAdType;
  sponsorLabel?: string;
  viewCount: number;
  downloadCount: number;
  previewCount: number;
  publishedAt: string | null;
  createdAt?: string;
  updatedAt: string;
}

export interface SellerWalletRecord {
  userId: string;
  displayName: string;
  schoolId: string | null;
  phoneMasked: string;
  bio: string;
  status: 'pending' | 'approved' | 'rejected';
  balanceKes: number;
  grossEarningsKes: number;
  taxWithheldKes: number;
  netEarningsKes: number;
  totalSalesCount: number;
  appliedAt: string;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string;
}

export interface SellerSalesLedgerEntry {
  id: string;
  purchaseId: string;
  resourceId: string;
  resourceTitle: string;
  sellerUserId: string | null;
  sellerName: string;
  buyerPhoneMasked: string;
  grossAmountKes: number;
  taxPercent: number;
  taxAmountKes: number;
  netSellerAmountKes: number;
  createdAt: string;
}

export interface SellerPayoutRequest {
  id: string;
  sellerUserId: string;
  sellerName: string;
  amountKes: number;
  phoneMasked: string;
  status: 'pending' | 'paid' | 'rejected';
  requestedAt: string;
  processedAt: string | null;
  processedBy: string | null;
}

export interface PlatformProfitPayout {
  id: string;
  adminUserId: string;
  adminName: string;
  amountKes: number;
  phoneMasked: string;
  status: 'pending' | 'paid' | 'rejected';
  mpesaReceipt: string;
  note: string;
  requestedAt: string;
  processedAt: string | null;
  processedBy: string | null;
}

export interface AdminLibraryPurchaseRecord {
  id: string;
  resourceId: string;
  resourceTitle: string;
  sellerUserId: string | null;
  userId: string | null;
  buyerEmail?: string;
  buyerPhoneMasked: string;
  amountKes: number;
  taxPercent: number;
  taxAmountKes: number;
  netSellerAmountKes: number;
  currency: 'KES';
  paymentMethod: string;
  mpesaReceipt: string;
  smsExcerpt?: string;
  checkoutRequestId: string;
  status: 'pending' | 'pending_verification' | 'verified' | 'failed' | 'rejected';
  reviewNote?: string;
  createdAt: string;
  verifiedAt: string | null;
}

export interface PublicLibraryTaxConfig {
  taxPercent: number;
  updatedAt: string;
  updatedBy: string;
}

export interface PublicLibraryPurchaseSummary {
  id: string;
  resourceId: string;
  resourceTitle: string;
  buyerPhoneMasked: string;
  amountKes: number;
  taxPercent?: number;
  taxAmountKes?: number;
  netSellerAmountKes?: number;
  currency: 'KES';
  mpesaReceipt: string;
  checkoutRequestId: string;
  status: 'pending' | 'pending_verification' | 'verified' | 'failed' | 'rejected';
  createdAt: string;
  verifiedAt: string | null;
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
  if (SUPABASE_ANON_KEY) headers['x-supabase-apikey'] = SUPABASE_ANON_KEY;
  return headers;
}

class ApiEndpointUnavailableError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiEndpointUnavailableError';
    this.status = status;
  }
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = await authHeaders(init?.headers as Record<string, string> | undefined);
  const res = await fetch(url, { ...init, headers });
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const data = (isJson ? await res.json().catch(() => ({})) : {}) as T & { error?: string };
  if (res.status === 405 || (!isJson && (res.status === 404 || res.status >= 400))) {
    throw new ApiEndpointUnavailableError(
      res.status,
      res.status === 405
        ? 'This action could not reach the backend API route on this deployment (HTTP 405).'
        : `Backend route unavailable (${res.status}).`
    );
  }
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function apiJsonWithTimeout<T>(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number
): Promise<T> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await apiJson<T>(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

async function apiJsonWithFallback<T>(
  url: string,
  init: RequestInit | undefined,
  fallback: () => Promise<T>
): Promise<T> {
  try {
    return await apiJson<T>(url, init);
  } catch (err) {
    if (err instanceof ApiEndpointUnavailableError) {
      return fallback();
    }
    throw err;
  }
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

  // User preferences (persistent minimize)
  getPreferences: () =>
    apiJson<{ ok: boolean; preferences: { mascotMinimized: boolean; updatedAt: string } }>('/api/wafula/preferences'),
  savePreferences: (patch: { mascotMinimized: boolean }) =>
    apiJson<{ ok: boolean; preferences: { mascotMinimized: boolean; updatedAt: string } }>('/api/wafula/preferences', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  // Teacher Productivity: Schemes & Lesson Plans
  generateScheme: (payload: Record<string, unknown>) =>
    apiJson<{ ok: boolean; scheme: SchemeOfWorkPayload; providerKey?: string; model?: string; usedFallback?: boolean }>(
      '/api/wafula/generate/scheme',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  regenerateSchemeRow: (payload: Record<string, unknown>) =>
    apiJson<{ ok: boolean; row: SchemeRow }>('/api/wafula/generate/scheme-row', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  generateLessonPlan: (payload: Record<string, unknown>) =>
    apiJson<{ ok: boolean; lessonPlan: LessonPlanPayload; providerKey?: string; model?: string; usedFallback?: boolean }>(
      '/api/wafula/generate/lesson-plan',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  listTeacherResources: (params?: { resourceType?: string; grade?: string; learningArea?: string }) => {
    const qs = new URLSearchParams();
    if (params?.resourceType) qs.set('resourceType', params.resourceType);
    if (params?.grade) qs.set('grade', params.grade);
    if (params?.learningArea) qs.set('learningArea', params.learningArea);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiJson<{ ok: boolean; resources: SavedTeacherResource[] }>(`/api/wafula/resources${suffix}`);
  },
  saveTeacherResource: (payload: {
    resourceType: 'scheme_of_work' | 'lesson_plan';
    title: string;
    gradeLevel: string;
    learningArea: string;
    term?: string;
    status?: 'draft' | 'completed';
    payload: SchemeOfWorkPayload | LessonPlanPayload;
  }) =>
    apiJson<{ ok: boolean; resource: SavedTeacherResource }>('/api/wafula/resources', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTeacherResource: (id: string, patch: Partial<SavedTeacherResource>) =>
    apiJson<{ ok: boolean; resource: SavedTeacherResource }>(`/api/wafula/resources/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteTeacherResource: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/wafula/resources/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Educational Image Generation
  getImageStatus: () =>
    apiJsonWithTimeout<{
      ok: boolean;
      image: {
        configured: boolean;
        provider: string;
        model: string;
        requiresPaidTier: boolean;
        quota: {
          usedToday: number;
          limitPerDay: number;
          remainingToday: number;
          burstPerMinute: number;
        };
      };
    }>('/api/wafula/image/status', undefined, 5000),
  generateImage: async (payload: {
    prompt: string;
    aspectRatio?: '1:1' | '4:3' | '3:4' | '16:9' | '3:2' | '2:3';
    subject?: string;
    gradeLevel?: string;
  }): Promise<{
    ok: boolean;
    image?: WafulaVisualAsset;
    quota?: { usedToday: number; limitPerDay: number; remainingToday: number };
    code?: string;
    error?: string;
  }> => {
    const headers = await authHeaders();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetch('/api/wafula/image', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        return {
          ok: false,
          code: 'image_unavailable',
          error: 'Visual generation service is currently unavailable on this address.',
        };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        image?: WafulaVisualAsset;
        quota?: { usedToday: number; limitPerDay: number; remainingToday: number };
        code?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        return {
          ok: false,
          code: data.code || `http_${res.status}`,
          error: data.error || 'Wafula could not generate that image right now.',
          quota: data.quota,
        };
      }
      return { ok: true, image: data.image, quota: data.quota };
    } catch (err) {
      return {
        ok: false,
        code: err instanceof Error && err.name === 'AbortError' ? 'image_timeout' : 'image_network_error',
        error:
          err instanceof Error && err.name === 'AbortError'
            ? 'Generating that visual took too long. Try a shorter description.'
            : 'Could not reach the visual generator. Check your connection and retry.',
      };
    } finally {
      clearTimeout(timer);
    }
  },

  // Release Notes (in-app updates for all authenticated users — always bounded by timeout)
  getPendingReleases: () =>
    apiJsonWithTimeout<{ ok: boolean; pending: AppReleaseRecord[]; mandatory: AppReleaseRecord[]; isFirstTimeUser: boolean }>(
      '/api/releases/pending',
      undefined,
      4500
    ),
  getReleaseHistory: () =>
    apiJsonWithTimeout<{ ok: boolean; releases: AppReleaseRecord[] }>('/api/releases/history', undefined, 4500),
  ackReleases: (releaseIds: string[], dismiss = true) =>
    apiJsonWithTimeout<{ ok: boolean }>(
      '/api/releases/ack',
      {
        method: 'POST',
        body: JSON.stringify({ releaseIds, dismiss }),
      },
      4000
    ),
  listAdminReleases: () => apiJson<{ ok: boolean; releases: AppReleaseRecord[] }>('/api/admin/releases'),
  createAdminRelease: (payload: Partial<AppReleaseRecord>) =>
    apiJson<{ ok: boolean; release: AppReleaseRecord }>('/api/admin/releases', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAdminRelease: (id: string, patch: Partial<AppReleaseRecord>) =>
    apiJson<{ ok: boolean; release: AppReleaseRecord }>(`/api/admin/releases/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  deleteAdminRelease: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/admin/releases/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Public Library Admin (authenticated admin only)
  listAdminPublicLibrary: () =>
    apiJson<{
      ok: boolean;
      resources: PublicLibraryItem[];
      purchases: PublicLibraryPurchaseSummary[];
      stats: {
        totalResources: number;
        publishedResources: number;
        verifiedResources?: number;
        pendingVerification?: number;
        sponsoredResources?: number;
        featuredResources: number;
        totalViews: number;
        totalDownloads: number;
        verifiedSalesKes: number;
        verifiedSalesCount: number;
      };
    }>('/api/admin/public-library/resources'),
  createAdminPublicLibraryResource: (payload: Record<string, unknown>) =>
    apiJson<{ ok: boolean; resource: PublicLibraryItem }>('/api/admin/public-library/resources', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateAdminPublicLibraryResource: (id: string, patch: Record<string, unknown>) =>
    apiJson<{ ok: boolean; resource: PublicLibraryItem }>(
      `/api/admin/public-library/resources/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(patch) }
    ),
  deleteAdminPublicLibraryResource: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/admin/public-library/resources/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Teacher Seller Wallet & Direct Public Library Publishing (falls back to Supabase on static hosts)
  getSellerWalletMe: () =>
    apiJsonWithFallback<{
      ok: boolean;
      wallet: SellerWalletRecord | null;
      taxPercent: number;
      resources: PublicLibraryItem[];
      sales: SellerSalesLedgerEntry[];
      payouts: SellerPayoutRequest[];
    }>('/api/seller-wallet/me', undefined, fallbackGetSellerWalletMe),
  applySellerWallet: (payload: { displayName: string; phone: string; bio?: string }) =>
    apiJsonWithFallback<{ ok: boolean; wallet: SellerWalletRecord }>(
      '/api/seller-wallet/apply',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      () => fallbackApplySellerWallet(payload)
    ),
  requestSellerPayout: (payload: { amountKes: number; phone: string }) =>
    apiJsonWithFallback<{ ok: boolean; payout: SellerPayoutRequest; wallet: SellerWalletRecord }>(
      '/api/seller-wallet/withdraw',
      { method: 'POST', body: JSON.stringify(payload) },
      () => fallbackRequestSellerPayout(payload)
    ),
  publishTeacherPublicLibrary: (payload: Record<string, unknown>) =>
    apiJsonWithFallback<{ ok: boolean; resource: PublicLibraryItem; taxPercent: number }>(
      '/api/public-library/teacher/publish',
      { method: 'POST', body: JSON.stringify(payload) },
      () => fallbackPublishTeacherPublicLibrary(payload)
    ),
  getAdminSellerWalletOverview: () =>
    apiJsonWithFallback<{
      ok: boolean;
      isPlatformAdmin?: boolean;
      platformPayoutsMigrationRequired?: boolean;
      taxConfig: PublicLibraryTaxConfig;
      totals: {
        totalSellers: number;
        approvedSellers: number;
        pendingApplications: number;
        totalSellerBalanceKes: number;
        grossSalesKes: number;
        totalTaxWithheldKes: number;
        netCreditedSellersKes: number;
        totalSalesCount: number;
        pendingPayoutsKes: number;
        platformWithdrawnKes?: number;
        platformAvailableProfitKes?: number;
      };
      wallets: SellerWalletRecord[];
      salesLedger: SellerSalesLedgerEntry[];
      payoutRequests: SellerPayoutRequest[];
      platformPayouts?: PlatformProfitPayout[];
    }>('/api/seller-wallet/admin/overview', undefined, fallbackGetAdminSellerWalletOverview),
  withdrawPlatformProfit: (payload: { amountKes: number; phone: string; note?: string }) =>
    apiJson<{
      ok: boolean;
      payout: PlatformProfitPayout;
      b2cDispatched: boolean;
      totals: { earnedKes: number; withdrawnKes: number; availableProfitKes: number };
      message: string;
    }>('/api/seller-wallet/admin/platform-withdraw', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  searchAdminLibraryPurchases: (query: string) =>
    apiJson<{ ok: boolean; purchases: AdminLibraryPurchaseRecord[] }>(
      `/api/admin/public-library/purchases/search?q=${encodeURIComponent(query)}`
    ),
  reviewLibraryPurchaseVerification: (
    purchaseId: string,
    decision: 'approve' | 'reject',
    note?: string
  ) =>
    apiJson<{ ok: boolean; purchase: AdminLibraryPurchaseRecord }>(
      `/api/admin/public-library/sms-verifications/${encodeURIComponent(purchaseId)}/review`,
      { method: 'POST', body: JSON.stringify({ decision, note }) }
    ),
  reviewSellerApplication: (userId: string, status: 'approved' | 'rejected', note?: string) =>
    apiJsonWithFallback<{ ok: boolean; wallet: SellerWalletRecord }>(
      `/api/seller-wallet/admin/applications/${encodeURIComponent(userId)}/review`,
      { method: 'POST', body: JSON.stringify({ status, note }) },
      () => fallbackReviewSellerApplication(userId, status, note)
    ),
  updatePublicLibraryTaxConfig: (taxPercent: number) =>
    apiJsonWithFallback<{ ok: boolean; taxConfig: PublicLibraryTaxConfig }>(
      '/api/seller-wallet/admin/tax-config',
      { method: 'PUT', body: JSON.stringify({ taxPercent }) },
      () => fallbackUpdateTaxConfig(taxPercent)
    ),

  // Admin Control Centre
  getProviders: () => apiJson<{ ok: boolean; providers: WafulaProviderInfo[] }>('/api/wafula/admin/providers'),
  updateProvider: (patch: {
    providerKey: WafulaProviderInfo['providerKey'];
    defaultModel?: string;
    baseUrl?: string;
    isEnabled?: boolean;
    isActive?: boolean;
    isFallback?: boolean;
    timeoutMs?: number;
    maxOutputTokens?: number;
    priority?: number;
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
        openaiConfigured: boolean;
        groqConfigured: boolean;
        serviceRoleConfigured: boolean;
        searchConfigured: boolean;
        search?: {
          configured: boolean;
          provider: string;
          providerDisplayName: string;
          credentialsConfigured: boolean;
          credentialsStatus: 'configured' | 'missing';
          keySource: string;
          bindingDiscrepancy?: boolean;
          providerInferred?: boolean;
          endpointHost: string;
          serviceStatus: 'unconfigured' | 'disabled' | 'untested' | 'operational' | 'failed';
          lastVerifiedAt: string | null;
          lastSuccessfulSearchAt: string | null;
          lastErrorCode: string | null;
          lastErrorMessage: string | null;
          lastLatencyMs: number | null;
          lastResultCount: number;
        };
        voice: WafulaOverviewResponse['voice'];
        features: WafulaFeatureFlags;
      };
    }>('/api/wafula/admin/health'),
  testSearch: (query?: string) =>
    apiJson<{
      ok: boolean;
      result: {
        ok: boolean;
        provider: string;
        providerDisplayName: string;
        credentialsStatus: 'configured' | 'missing';
        serviceStatus: string;
        statusCode: number | null;
        latencyMs: number;
        resultCount: number;
        sampleSources: Array<{ title: string; authority: string; url?: string }>;
        errorCode: string | null;
        message: string;
        testedAt: string;
      };
      search?: {
        configured: boolean;
        provider: string;
        providerDisplayName: string;
        credentialsConfigured: boolean;
        credentialsStatus: 'configured' | 'missing';
        keySource: string;
        bindingDiscrepancy?: boolean;
        providerInferred?: boolean;
        endpointHost: string;
        serviceStatus: 'unconfigured' | 'disabled' | 'untested' | 'operational' | 'failed';
        lastVerifiedAt: string | null;
        lastSuccessfulSearchAt: string | null;
        lastErrorCode: string | null;
        lastErrorMessage: string | null;
        lastLatencyMs: number | null;
        lastResultCount: number;
      };
    }>('/api/wafula/admin/search/test', {
      method: 'POST',
      body: JSON.stringify(query ? { query } : {}),
    }),
  getAnalytics: (days = 30) =>
    apiJson<{ ok: boolean; analytics: WafulaAiAnalytics }>(`/api/wafula/admin/analytics?days=${encodeURIComponent(String(days))}`),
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
    mode?: WafulaMode;
    inferredMode?: WafulaMode;
    suggestImage?: boolean;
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
    mode?: WafulaMode;
    inferredMode?: WafulaMode;
    suggestImage?: boolean;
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

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok || !res.body || contentType.includes('text/html')) {
    const errJson = contentType.includes('application/json')
      ? ((await res.json().catch(() => ({}))) as { error?: string })
      : {};
    callbacks.onError?.({
      error:
        errJson.error ||
        (contentType.includes('text/html')
          ? 'Wafula backend API is not reachable on this deployment.'
          : `Could not reach Wafula (${res.status}).`),
    });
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
  const lines = stripMarkdownForPlainText(params.content)
    .split('\n')
    .map((line) => line.trim())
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
