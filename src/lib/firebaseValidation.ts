export const FIRESTORE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const FIRESTORE_OPT_ID_PATTERN = /^[a-zA-Z0-9_-]*$/;
export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const FIREBASE_LIMITS = {
  UID_MAX: 128,
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 120,
  PHOTO_URL_MAX: 500,
  LINKED_SCHOOL_ID_MAX: 128,
  LINKED_USERNAME_MAX: 80,
  EMAIL_MAX: 254,
  THEME_MODE_MAX: 16,
  BRAND_PRESET_ID_MAX: 40,
  APP_ICON_MODE_MAX: 16,
  NOTE_ID_MAX: 128,
  NOTE_TITLE_MIN: 1,
  NOTE_TITLE_MAX: 120,
  NOTE_BODY_MIN: 1,
  NOTE_BODY_MAX: 2000,
  NOTE_CATEGORY_MAX: 24,
  NOTE_TAGS_MAX: 5,
  NOTE_TAG_MAX: 24,
} as const;

export const NOTE_CATEGORIES = ['lesson', 'study', 'reminder', 'meeting'] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];

export const THEME_MODES = ['system', 'light', 'dark'] as const;
export const APP_ICON_MODES = ['default', 'school', 'custom'] as const;

export function isValidFirestoreId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= FIREBASE_LIMITS.UID_MAX &&
    FIRESTORE_ID_PATTERN.test(value)
  );
}

export function clampText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function sanitizeNoteTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) return [];
  const clean: string[] = [];
  for (const item of rawTags) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, FIREBASE_LIMITS.NOTE_TAG_MAX);
    if (!trimmed) continue;
    if (!clean.includes(trimmed)) {
      clean.push(trimmed);
    }
    if (clean.length >= FIREBASE_LIMITS.NOTE_TAGS_MAX) break;
  }
  return clean;
}

export interface SanitizedPersonalNoteInput {
  title: string;
  body: string;
  category: NoteCategory;
  pinned: boolean;
  tags: string[];
}

export function validatePersonalNoteInput(input: {
  title: unknown;
  body: unknown;
  category: unknown;
  pinned?: unknown;
  tags?: unknown;
}): { ok: true; data: SanitizedPersonalNoteInput } | { ok: false; error: string } {
  const title = clampText(input.title, FIREBASE_LIMITS.NOTE_TITLE_MAX);
  const body = clampText(input.body, FIREBASE_LIMITS.NOTE_BODY_MAX);

  if (title.length < FIREBASE_LIMITS.NOTE_TITLE_MIN) {
    return { ok: false, error: 'Note title is required.' };
  }
  if (body.length < FIREBASE_LIMITS.NOTE_BODY_MIN) {
    return { ok: false, error: 'Note details are required.' };
  }

  const rawCategory = typeof input.category === 'string' ? input.category.trim() : 'lesson';
  const category: NoteCategory = (NOTE_CATEGORIES as readonly string[]).includes(rawCategory)
    ? (rawCategory as NoteCategory)
    : 'lesson';

  return {
    ok: true,
    data: {
      title,
      body,
      category,
      pinned: Boolean(input.pinned),
      tags: sanitizeNoteTags(input.tags),
    },
  };
}
