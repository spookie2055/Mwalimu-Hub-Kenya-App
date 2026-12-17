import { LOWER_PRIMARY_SUBJECTS, UPPER_PRIMARY_SUBJECTS } from './cbc';
import { getSafeExternalUrl } from './learnHelpers';
import { getSubjectDisplayName } from './schemes';
import type { DocRecord } from '../types/app';

export const MAX_LAB_PDF_BYTES = 900 * 1024; // 900 KB

export const LAB_FILTER_CHIPS = [
  'All',
  'Past paper',
  'Teaching notes',
  'Learner notes',
  'KJSEA revision',
  'Revision questions',
  'Literature',
  'Links',
] as const;

export type LabFilterChip = (typeof LAB_FILTER_CHIPS)[number];

export const LAB_RESOURCE_TYPES = [
  'Past paper',
  'Teaching notes',
  'Learner notes',
  'KJSEA revision',
  'Revision questions',
  'Literature',
  'Links',
] as const;

export type LabAddTab = 'upload' | 'teaching' | 'learner' | 'literature';

export const LAB_SUBJECT_OPTIONS: ReadonlyArray<{ code: string; label: string }> = (() => {
  const orderedCodes = [
    ...LOWER_PRIMARY_SUBJECTS,
    ...UPPER_PRIMARY_SUBJECTS,
    'INT',
    'PRE',
    'CAS',
    'SOC',
    'IRE',
    'HRE',
    'BUS',
    'HEC',
    'CMP',
  ];
  const seen = new Set<string>();
  const list: Array<{ code: string; label: string }> = [];
  for (const code of orderedCodes) {
    if (seen.has(code)) continue;
    seen.add(code);
    list.push({ code, label: `${getSubjectDisplayName(code)} (${code})` });
  }
  return list.sort((a, b) => a.label.localeCompare(b.label));
})();

export const LITERATURE_SUGGESTIONS = [
  'Fathers of Nations (Paul B. Vitta)',
  'The Samaritan (John Lara)',
  'A Silent Song and Other Stories',
  'Parliament of Owls (Adipo Sidang)',
  'Artist of the Floating World (Kazuo Ishiguro)',
  'Bembea ya Maisha (Timothy Arege)',
  'Nguu za Jadi (Clara Momanyi)',
  'Mapambazuko ya Machweo na Hadithi Nyingine',
  'Fasihi Simulizi — Maigizo, Ushairi na Hadithi',
] as const;

export function normalizeLabKind(
  rawKind: unknown,
  body?: Record<string, unknown> | null
): string {
  const raw = typeof rawKind === 'string' ? rawKind.trim() : '';
  const lower = raw.toLowerCase();

  if (lower === 'past paper' || lower === 'past papers') return 'Past paper';
  if (lower === 'teaching notes' || lower === 'notes' || lower === 'lesson plan') {
    return 'Teaching notes';
  }
  if (lower === 'learner notes' || lower === 'student notes') return 'Learner notes';
  if (lower === 'kjsea revision' || lower === 'kjsea') return 'KJSEA revision';
  if (lower === 'revision questions' || lower === 'worksheet' || lower === 'questions') {
    return 'Revision questions';
  }
  if (lower === 'literature' || lower === 'literature and fasihi' || lower === 'fasihi') {
    return 'Literature';
  }
  if (lower === 'links' || lower === 'link' || lower === 'video') return 'Links';

  if (!raw && body) {
    if (getSafeExternalUrl(body.url) && !body.file) return 'Links';
  }
  return raw || 'Teaching notes';
}

export interface SubjectCoverTheme {
  stripClass: string;
  tintClass: string;
  accentTextClass: string;
}

const SUBJECT_THEMES: Record<string, SubjectCoverTheme> = {
  MAT: {
    stripClass: 'bg-gradient-to-r from-indigo-600 to-blue-600',
    tintClass: 'bg-indigo-50/70 dark:bg-indigo-950/30',
    accentTextClass: 'text-indigo-700 dark:text-indigo-300',
  },
  ENG: {
    stripClass: 'bg-gradient-to-r from-sky-600 to-cyan-600',
    tintClass: 'bg-sky-50/70 dark:bg-sky-950/30',
    accentTextClass: 'text-sky-700 dark:text-sky-300',
  },
  KIS: {
    stripClass: 'bg-gradient-to-r from-emerald-600 to-teal-600',
    tintClass: 'bg-emerald-50/70 dark:bg-emerald-950/30',
    accentTextClass: 'text-emerald-700 dark:text-emerald-300',
  },
  IND: {
    stripClass: 'bg-gradient-to-r from-teal-600 to-emerald-500',
    tintClass: 'bg-teal-50/70 dark:bg-teal-950/30',
    accentTextClass: 'text-teal-700 dark:text-teal-300',
  },
  INT: {
    stripClass: 'bg-gradient-to-r from-cyan-600 to-teal-600',
    tintClass: 'bg-cyan-50/70 dark:bg-cyan-950/30',
    accentTextClass: 'text-cyan-700 dark:text-cyan-300',
  },
  SCT: {
    stripClass: 'bg-gradient-to-r from-cyan-600 to-blue-600',
    tintClass: 'bg-cyan-50/70 dark:bg-cyan-950/30',
    accentTextClass: 'text-cyan-700 dark:text-cyan-300',
  },
  ENV: {
    stripClass: 'bg-gradient-to-r from-green-600 to-emerald-600',
    tintClass: 'bg-green-50/70 dark:bg-green-950/30',
    accentTextClass: 'text-green-700 dark:text-green-300',
  },
  AGR: {
    stripClass: 'bg-gradient-to-r from-lime-600 to-green-600',
    tintClass: 'bg-lime-50/70 dark:bg-lime-950/30',
    accentTextClass: 'text-lime-700 dark:text-lime-300',
  },
  SST: {
    stripClass: 'bg-gradient-to-r from-amber-600 to-orange-500',
    tintClass: 'bg-amber-50/70 dark:bg-amber-950/30',
    accentTextClass: 'text-amber-700 dark:text-amber-300',
  },
  SOC: {
    stripClass: 'bg-gradient-to-r from-amber-600 to-orange-500',
    tintClass: 'bg-amber-50/70 dark:bg-amber-950/30',
    accentTextClass: 'text-amber-700 dark:text-amber-300',
  },
  CRE: {
    stripClass: 'bg-gradient-to-r from-violet-600 to-indigo-600',
    tintClass: 'bg-violet-50/70 dark:bg-violet-950/30',
    accentTextClass: 'text-violet-700 dark:text-violet-300',
  },
  IRE: {
    stripClass: 'bg-gradient-to-r from-teal-700 to-green-600',
    tintClass: 'bg-teal-50/70 dark:bg-teal-950/30',
    accentTextClass: 'text-teal-700 dark:text-teal-300',
  },
  HRE: {
    stripClass: 'bg-gradient-to-r from-orange-600 to-amber-500',
    tintClass: 'bg-orange-50/70 dark:bg-orange-950/30',
    accentTextClass: 'text-orange-700 dark:text-orange-300',
  },
  CAS: {
    stripClass: 'bg-gradient-to-r from-rose-600 to-pink-600',
    tintClass: 'bg-rose-50/70 dark:bg-rose-950/30',
    accentTextClass: 'text-rose-700 dark:text-rose-300',
  },
  CAR: {
    stripClass: 'bg-gradient-to-r from-rose-600 to-orange-500',
    tintClass: 'bg-rose-50/70 dark:bg-rose-950/30',
    accentTextClass: 'text-rose-700 dark:text-rose-300',
  },
  CRA: {
    stripClass: 'bg-gradient-to-r from-pink-600 to-rose-500',
    tintClass: 'bg-pink-50/70 dark:bg-pink-950/30',
    accentTextClass: 'text-pink-700 dark:text-pink-300',
  },
  PRE: {
    stripClass: 'bg-gradient-to-r from-[var(--mh-navy)] to-[var(--mh-primary)]',
    tintClass: 'bg-[var(--mh-me-bg)]',
    accentTextClass: 'text-[var(--mh-navy)] dark:text-[var(--mh-text)]',
  },
  CMP: {
    stripClass: 'bg-gradient-to-r from-blue-700 to-cyan-600',
    tintClass: 'bg-blue-50/70 dark:bg-blue-950/30',
    accentTextClass: 'text-blue-700 dark:text-blue-300',
  },
};

const FALLBACK_THEMES: SubjectCoverTheme[] = [
  SUBJECT_THEMES.MAT,
  SUBJECT_THEMES.ENG,
  SUBJECT_THEMES.KIS,
  SUBJECT_THEMES.SST,
  SUBJECT_THEMES.CAS,
  SUBJECT_THEMES.PRE,
];

export function getSubjectCoverTheme(subj: string | null | undefined): SubjectCoverTheme {
  const raw = String(subj ?? '').trim();
  if (!raw) {
    return {
      stripClass: 'bg-gradient-to-r from-[var(--mh-navy)] to-[var(--mh-primary)]',
      tintClass: 'bg-[var(--mh-bg)] dark:bg-[var(--mh-surface-solid)]',
      accentTextClass: 'text-[var(--mh-navy)] dark:text-[var(--mh-text)]',
    };
  }
  const upper = raw.toUpperCase();
  if (SUBJECT_THEMES[upper]) return SUBJECT_THEMES[upper];

  let hash = 0;
  for (let i = 0; i < upper.length; i += 1) {
    hash = (hash * 31 + upper.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_THEMES[hash % FALLBACK_THEMES.length];
}

export function formatLabSubjectLabel(subj: string | null | undefined): string {
  const clean = String(subj ?? '').trim();
  if (!clean) return 'General';
  const name = getSubjectDisplayName(clean);
  if (name.toUpperCase() === clean.toUpperCase()) return name;
  return `${name} (${clean.toUpperCase()})`;
}

export function extractPdfDataUrl(fileField: unknown): string | null {
  let raw = '';
  if (typeof fileField === 'string') {
    raw = fileField.trim();
  } else if (fileField && typeof fileField === 'object') {
    const obj = fileField as Record<string, unknown>;
    const candidate = obj.data ?? obj.url ?? obj.base64;
    if (typeof candidate === 'string') {
      raw = candidate.trim();
    }
  }
  if (!raw) return null;

  if (/^data:application\/pdf(;[^,]*)?,/i.test(raw)) {
    return raw;
  }
  if (/^data:application\/octet-stream;base64,/i.test(raw)) {
    return raw.replace(
      /^data:application\/octet-stream;base64,/i,
      'data:application/pdf;base64,'
    );
  }
  if (/^JVBERi/i.test(raw)) {
    return `data:application/pdf;base64,${raw}`;
  }
  return null;
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const meta = dataUrl.slice(0, commaIdx);
    const payload = dataUrl.slice(commaIdx + 1);
    if (/;base64/i.test(meta)) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }
    const decoded = decodeURIComponent(payload);
    return new TextEncoder().encode(decoded);
  } catch {
    return null;
  }
}

export function dataUrlToPdfBlob(dataUrl: string): Blob | null {
  try {
    const bytes = dataUrlToUint8Array(dataUrl);
    if (!bytes) return null;
    return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  } catch {
    return null;
  }
}

export function extractBooksList(booksField: unknown): string[] {
  if (Array.isArray(booksField)) {
    return booksField
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          return [obj.title, obj.author].filter(Boolean).map(String).join(' — ').trim();
        }
        return '';
      })
      .filter(Boolean);
  }
  if (typeof booksField === 'string' && booksField.trim()) {
    return booksField
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function extractNotesText(body: Record<string, unknown>): string {
  const candidate = body.notes ?? body.content ?? body.text ?? '';
  return typeof candidate === 'string' ? candidate.trim() : '';
}

function sanitizeDownloadName(title: string, ext: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${base || 'teachers-lab-resource'}.${ext}`;
}

export function downloadLabResource(doc: DocRecord<Record<string, unknown>>): boolean {
  const body = doc.body ?? {};
  const title = String(body.title ?? 'Teachers Lab Resource');
  const pdfDataUrl = extractPdfDataUrl(body.file);

  if (pdfDataUrl) {
    const blob = dataUrlToPdfBlob(pdfDataUrl);
    if (!blob) return false;
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    const rawName = typeof body.fileName === 'string' && body.fileName.trim()
      ? body.fileName.trim().replace(/\.pdf$/i, '')
      : title;
    a.download = sanitizeDownloadName(rawName, 'pdf');
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return true;
  }

  const notes = extractNotesText(body);
  const desc = typeof body.desc === 'string' ? body.desc.trim() : '';
  const books = extractBooksList(body.books);
  const safeUrl = getSafeExternalUrl(body.url);

  if (notes || desc || books.length > 0) {
    const lines = [
      title,
      '='.repeat(Math.min(60, Math.max(12, title.length))),
      `Type: ${normalizeLabKind(body.kind, body)}`,
      body.grade ? `Grade: ${String(body.grade)}` : null,
      body.subj ? `Subject: ${formatLabSubjectLabel(String(body.subj))}` : null,
      body.byName ? `Author: ${String(body.byName)}` : null,
      '',
      desc ? `Summary:\n${desc}\n` : null,
      books.length > 0 ? `Reference Books / Setbooks:\n- ${books.join('\n- ')}\n` : null,
      notes ? `Notes:\n${notes}\n` : null,
      safeUrl ? `Link: ${safeUrl}\n` : null,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');

    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = sanitizeDownloadName(title, 'txt');
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return true;
  }

  if (safeUrl) {
    const a = document.createElement('a');
    a.href = safeUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.download = sanitizeDownloadName(title, 'pdf');
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  }

  return false;
}

export type LabNavigationMode = 'free' | 'course';
export type LabApprovalStatus = 'approved' | 'pending';

export interface LabQuizQuestion {
  id: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation?: string;
}

export interface LabCourseCheckpoint {
  id: string;
  afterPage: number;
  title: string;
  questions: LabQuizQuestion[];
}

export interface LabRevisionQuiz {
  enabled: boolean;
  title: string;
  questions: LabQuizQuestion[];
}

export interface LabProgressState {
  passedCheckpoints: string[];
  lastPage: number;
  revisionScore?: {
    correct: number;
    total: number;
    updatedAt: number;
  };
  updatedAt: number;
}

export const COURSE_CHECKPOINT_QUESTION_COUNT = 5;

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createEmptyQuizQuestion(): LabQuizQuestion {
  return {
    id: makeId('q'),
    prompt: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    explanation: '',
  };
}

export function createEmptyCourseCheckpoint(afterPage = 1): LabCourseCheckpoint {
  return {
    id: makeId('cp'),
    afterPage: Math.max(1, Math.floor(afterPage) || 1),
    title: `Checkpoint after Page ${Math.max(1, Math.floor(afterPage) || 1)}`,
    questions: Array.from({ length: COURSE_CHECKPOINT_QUESTION_COUNT }, () =>
      createEmptyQuizQuestion()
    ),
  };
}

export function getResourceApprovalStatus(
  body: Record<string, unknown> | null | undefined
): LabApprovalStatus {
  return body?.approved === true ? 'approved' : 'pending';
}

export function isResourceApprovedForLearners(
  body: Record<string, unknown> | null | undefined
): boolean {
  return Boolean(body && body.approved === true && body.learners === true);
}

export function getYouTubeVideoId(rawUrl: unknown): string | null {
  const safe = getSafeExternalUrl(rawUrl);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    let candidate = '';

    if (host === 'youtu.be') {
      candidate = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname === '/watch') {
        candidate = parsed.searchParams.get('v') ?? '';
      } else {
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (
          parts.length >= 2 &&
          (parts[0] === 'embed' ||
            parts[0] === 'shorts' ||
            parts[0] === 'live' ||
            parts[0] === 'v')
        ) {
          candidate = parts[1];
        }
      }
    }

    return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

export function getYouTubeEmbedUrl(rawUrl: unknown): string | null {
  const id = getYouTubeVideoId(rawUrl);
  if (!id) return null;
  return `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`;
}

export function isPdfExternalUrl(rawUrl: unknown): boolean {
  const safe = getSafeExternalUrl(rawUrl);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    return /\.pdf$/i.test(parsed.pathname);
  } catch {
    return /\.pdf($|[?#])/i.test(safe);
  }
}

export function extractObjectivesList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item ?? '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean);
  }
  return [];
}

export function extractNavigationMode(
  body: Record<string, unknown> | null | undefined
): LabNavigationMode {
  const raw = body?.mode ?? body?.navigationMode;
  return String(raw ?? '').trim().toLowerCase() === 'course' ? 'course' : 'free';
}

function normalizeQuizQuestion(raw: unknown): LabQuizQuestion | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const prompt = typeof obj.prompt === 'string' ? obj.prompt.trim() : '';
  const rawOptions = Array.isArray(obj.options) ? obj.options : [];
  const options: [string, string, string, string] = [
    String(rawOptions[0] ?? '').trim(),
    String(rawOptions[1] ?? '').trim(),
    String(rawOptions[2] ?? '').trim(),
    String(rawOptions[3] ?? '').trim(),
  ];
  if (!prompt || options.some((opt) => !opt)) return null;
  const rawIdx = Number(obj.correctIndex);
  const correctIndex =
    Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0;
  const explanation =
    typeof obj.explanation === 'string' && obj.explanation.trim()
      ? obj.explanation.trim()
      : undefined;
  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : makeId('q'),
    prompt,
    options,
    correctIndex,
    explanation,
  };
}

export function extractCourseCheckpoints(raw: unknown): LabCourseCheckpoint[] {
  if (!Array.isArray(raw)) return [];
  const parsed: LabCourseCheckpoint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const afterPageNum = Math.max(1, Math.floor(Number(obj.afterPage) || 1));
    const title =
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : `Checkpoint after Page ${afterPageNum}`;
    const questions = Array.isArray(obj.questions)
      ? obj.questions
          .map(normalizeQuizQuestion)
          .filter((q): q is LabQuizQuestion => q !== null)
      : [];
    if (questions.length === 0) continue;
    parsed.push({
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : makeId('cp'),
      afterPage: afterPageNum,
      title,
      questions,
    });
  }
  return parsed.sort((a, b) => a.afterPage - b.afterPage);
}

export function extractRevisionQuiz(raw: unknown): LabRevisionQuiz | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled !== false;
  const questions = Array.isArray(obj.questions)
    ? obj.questions
        .map(normalizeQuizQuestion)
        .filter((q): q is LabQuizQuestion => q !== null)
    : [];
  if (!enabled || questions.length === 0) return null;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim()
      : 'Personal Revision Quiz';
  return {
    enabled: true,
    title,
    questions,
  };
}

export function countPdfPagesFromDataUrl(dataUrl: string | null | undefined): number {
  if (!dataUrl) return 1;
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return 1;
    const meta = dataUrl.slice(0, commaIdx);
    const payload = dataUrl.slice(commaIdx + 1);
    const rawText = /;base64/i.test(meta)
      ? atob(payload)
      : decodeURIComponent(payload);

    // Count individual /Type /Page dictionaries (excluding /Type /Pages)
    const pageMatches = rawText.match(/\/Type\s*\/Page(?![sA-Za-z0-9])/g);
    if (pageMatches && pageMatches.length > 0) {
      return Math.min(500, Math.max(1, pageMatches.length));
    }

    // Fallback: scan /Count N entries in page tree dictionaries
    const countMatches = rawText.match(/\/Count\s+(\d+)/g);
    if (countMatches && countMatches.length > 0) {
      let maxCount = 1;
      for (const m of countMatches) {
        const val = Number(m.replace(/\/Count\s+/, ''));
        if (Number.isFinite(val) && val > maxCount && val <= 500) {
          maxCount = val;
        }
      }
      return maxCount;
    }
    return 1;
  } catch {
    return 1;
  }
}

export function extractTotalPages(
  body: Record<string, unknown> | null | undefined,
  pdfDataUrl?: string | null
): number {
  const explicit = Number(body?.totalPages);
  if (Number.isFinite(explicit) && explicit >= 1) {
    return Math.min(500, Math.floor(explicit));
  }
  if (pdfDataUrl) {
    return countPdfPagesFromDataUrl(pdfDataUrl);
  }
  const checkpoints = extractCourseCheckpoints(body?.checkpoints);
  if (checkpoints.length > 0) {
    return checkpoints[checkpoints.length - 1].afterPage + 1;
  }
  return 1;
}

function getProgressStorageKey(
  schoolId: string | null | undefined,
  userId: string | null | undefined,
  docPath: string
): string {
  return `mh:lib-progress:${schoolId || 'default'}:${userId || 'anon'}:${docPath}`;
}

export function loadLabProgress(
  schoolId: string | null | undefined,
  userId: string | null | undefined,
  docPath: string
): LabProgressState {
  const fallback: LabProgressState = {
    passedCheckpoints: [],
    lastPage: 1,
    updatedAt: 0,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(
      getProgressStorageKey(schoolId, userId, docPath)
    );
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LabProgressState>;
    return {
      passedCheckpoints: Array.isArray(parsed.passedCheckpoints)
        ? parsed.passedCheckpoints.map(String)
        : [],
      lastPage:
        typeof parsed.lastPage === 'number' && parsed.lastPage >= 1
          ? Math.floor(parsed.lastPage)
          : 1,
      revisionScore:
        parsed.revisionScore && typeof parsed.revisionScore.correct === 'number'
          ? parsed.revisionScore
          : undefined,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return fallback;
  }
}

export function saveLabProgress(
  schoolId: string | null | undefined,
  userId: string | null | undefined,
  docPath: string,
  state: LabProgressState
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getProgressStorageKey(schoolId, userId, docPath),
      JSON.stringify({
        ...state,
        updatedAt: Date.now(),
      })
    );
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

