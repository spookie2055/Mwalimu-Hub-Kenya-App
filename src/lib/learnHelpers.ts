import { parseGradeNumber } from './cbc';
import type { DocRecord, UserProfile } from '../types/app';

export interface LessonSlot {
  id: string;
  time: string;
  subject: string;
  teacher?: string;
  room?: string;
}

const WEEKDAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

const WEEKDAY_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function getGreeting(name: string): string {
  const hour = new Date().getHours();
  const salutation =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = name.trim().split(/\s+/)[0] || name;
  return `${salutation}, ${firstName}`;
}

export function getTodayWeekdayLabel(): string {
  return new Date().toLocaleDateString('en-KE', { weekday: 'long', month: 'short', day: 'numeric' });
}

function normalizeSlot(raw: unknown, idx: number): LessonSlot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const subject = String(obj.subj ?? obj.subject ?? obj.name ?? obj.area ?? '').trim();
  if (!subject) return null;

  const start = obj.start ?? obj.from ?? '';
  const end = obj.end ?? obj.to ?? '';
  const explicitTime = obj.time ?? obj.slot ?? obj.period ?? '';
  const time =
    String(explicitTime).trim() ||
    (start && end ? `${String(start).trim()} – ${String(end).trim()}` : String(start).trim()) ||
    `Lesson ${idx + 1}`;

  const teacher = obj.teacher ? String(obj.teacher).trim() : undefined;
  const room = obj.room ? String(obj.room).trim() : undefined;

  return {
    id: `${idx}-${subject}-${time}`,
    time,
    subject,
    teacher: teacher || undefined,
    room: room || undefined,
  };
}

function findGradeBucket(
  body: Record<string, unknown>,
  cgrade: string | null | undefined
): unknown {
  if (cgrade === null || cgrade === undefined) return null;
  const trimmed = String(cgrade).trim();
  if (!trimmed) return null;
  const gradeNum = parseGradeNumber(trimmed);

  const candidates = new Set<string>([
    trimmed,
    trimmed.toLowerCase(),
    trimmed.toUpperCase(),
  ]);
  if (gradeNum !== null) {
    candidates.add(String(gradeNum));
    candidates.add(`Grade ${gradeNum}`);
    candidates.add(`grade ${gradeNum}`);
    candidates.add(`G${gradeNum}`);
    candidates.add(`g${gradeNum}`);
  }

  for (const key of Object.keys(body)) {
    if (candidates.has(key) || candidates.has(key.trim().toLowerCase())) {
      return body[key];
    }
  }

  const nestedGrades = body.grades ?? body.classes;
  if (nestedGrades && typeof nestedGrades === 'object' && !Array.isArray(nestedGrades)) {
    return findGradeBucket(nestedGrades as Record<string, unknown>, cgrade);
  }

  return null;
}

function findDayEntries(container: unknown, dayIdx: number): unknown[] {
  if (!container) return [];
  const full = WEEKDAY_NAMES[dayIdx];
  const short = WEEKDAY_SHORT[dayIdx];

  if (Array.isArray(container)) {
    const filtered = container.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      const d = String((item as Record<string, unknown>).day ?? (item as Record<string, unknown>).weekday ?? '')
        .trim()
        .toLowerCase();
      return d === full || d === short || d === String(dayIdx);
    });
    return filtered;
  }

  if (typeof container === 'object') {
    const obj = container as Record<string, unknown>;
    const daysObj =
      obj.days && typeof obj.days === 'object' && !Array.isArray(obj.days)
        ? (obj.days as Record<string, unknown>)
        : obj;

    for (const key of Object.keys(daysObj)) {
      const lower = key.trim().toLowerCase();
      if (lower === full || lower === short || lower === String(dayIdx)) {
        const val = daysObj[key];
        return Array.isArray(val) ? val : [];
      }
    }

    const listCandidate = obj.slots ?? obj.lessons ?? obj.entries ?? obj.items;
    if (Array.isArray(listCandidate)) {
      return findDayEntries(listCandidate, dayIdx);
    }
  }

  return [];
}

/**
 * Extracts today's lessons from docs path 'timetable/main' body.
 */
export function extractTodayLessons(
  body: Record<string, unknown> | null | undefined,
  cgrade: string | null | undefined
): LessonSlot[] {
  if (!body || typeof body !== 'object') return [];
  const dayIdx = new Date().getDay();

  const gradeBucket = findGradeBucket(body, cgrade);
  const rawList = gradeBucket ? findDayEntries(gradeBucket, dayIdx) : findDayEntries(body, dayIdx);

  const slots: LessonSlot[] = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const slot = normalizeSlot(rawList[i], i);
    if (slot) slots.push(slot);
  }
  return slots;
}

export function isNoticeRead(
  noticeDoc: DocRecord<Record<string, unknown>>,
  profile: UserProfile | null,
  optimisticReadPaths?: ReadonlySet<string>
): boolean {
  if (optimisticReadPaths?.has(noticeDoc.path)) return true;

  const body = noticeDoc.body ?? {};
  if (body.read === true || body.is_read === true || body.seen === true) {
    return true;
  }

  const userIdentifiers = [profile?.id, profile?.learner_id, profile?.username].filter(
    (v): v is string => Boolean(v)
  );

  if (Array.isArray(body.readBy)) {
    return userIdentifiers.some((id) => (body.readBy as unknown[]).includes(id));
  }
  if (Array.isArray(body.read_by)) {
    return userIdentifiers.some((id) => (body.read_by as unknown[]).includes(id));
  }
  if (body.reads && typeof body.reads === 'object') {
    const reads = body.reads as Record<string, unknown>;
    return userIdentifiers.some((id) => Boolean(reads[id]));
  }

  return false;
}

export function parseDateMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const ts = Date.parse(raw.trim());
    return Number.isFinite(ts) ? ts : null;
  }
  return null;
}

export function formatShortDate(raw: unknown): string {
  const ms = parseDateMs(raw);
  if (ms === null) return '';
  return new Date(ms).toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getDueLabel(raw: unknown): { text: string; urgent: boolean } {
  const ms = parseDateMs(raw);
  if (ms === null) return { text: 'No due date', urgent: false };

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dueDate = new Date(ms);
  const startOfDue = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();
  const diffDays = Math.round((startOfDue - startOfToday) / 86_400_000);

  const formatted = dueDate.toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
  });

  if (diffDays < 0) return { text: `Past due · ${formatted}`, urgent: true };
  if (diffDays === 0) return { text: `Due today · ${formatted}`, urgent: true };
  if (diffDays === 1) return { text: `Due tomorrow · ${formatted}`, urgent: true };
  if (diffDays <= 3) return { text: `Due in ${diffDays} days · ${formatted}`, urgent: true };
  return { text: `Due ${formatted}`, urgent: false };
}

export function getSafeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function getDocIdFromPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(1).join('/') : path;
}
