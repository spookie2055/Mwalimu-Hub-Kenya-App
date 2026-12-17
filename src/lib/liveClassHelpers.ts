import { supabase } from './supabase';
import { formatGradeLabel, gradesMatch } from './teachHelpers';
import type { DocRecord, UserProfile } from '../types/app';

// [12] Added 'inapp' WebRTC Meet-style room mode alongside 'video' link and 'whiteboard'
export type LiveClassMode = 'inapp' | 'video' | 'whiteboard';

export interface StrokePoint {
  x: number;
  y: number;
}

export interface WhiteboardStroke {
  id: string;
  points: StrokePoint[];
  color: string;
  width: number;
  eraser?: boolean;
}

export interface LiveJoinedEntry {
  id: string;
  name: string;
  grade?: string;
  ts: number;
}

export interface LiveClassRecord {
  path: string;
  id: string;
  title: string;
  subject: string;
  grade: string;
  ids: string[];
  active: boolean;
  link: string;
  mode: LiveClassMode;
  strokes: WhiteboardStroke[];
  teacher: string;
  tname: string;
  ts: number;
  endedAt?: number;
  joined: LiveJoinedEntry[];
}

export function getSafeLiveLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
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

export function normalizeStrokes(raw: unknown): WhiteboardStroke[] {
  if (!Array.isArray(raw)) return [];
  const result: WhiteboardStroke[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawPoints = Array.isArray(obj.points) ? obj.points : [];
    const points: StrokePoint[] = [];

    for (const pt of rawPoints) {
      if (Array.isArray(pt) && pt.length >= 2) {
        const x = Number(pt[0]);
        const y = Number(pt[1]);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          points.push({ x, y });
        }
      } else if (pt && typeof pt === 'object') {
        const pObj = pt as Record<string, unknown>;
        const x = Number(pObj.x);
        const y = Number(pObj.y);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          points.push({ x, y });
        }
      }
    }

    if (points.length === 0) continue;

    result.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id : `s_${i}`,
      points,
      color: typeof obj.color === 'string' && obj.color ? obj.color : '#0f172a',
      width: Number.isFinite(Number(obj.width)) ? Math.max(1, Number(obj.width)) : 4,
      eraser: obj.eraser === true,
    });
  }

  return result;
}

export function normalizeJoinedEntries(body: Record<string, unknown>): LiveJoinedEntry[] {
  const rawJoined = body.joined;
  const list: LiveJoinedEntry[] = [];
  const seen = new Set<string>();

  const pushEntry = (rawId: string, item: unknown) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const id = String(obj.id ?? rawId ?? '').trim();
    const name = String(obj.name ?? 'Learner').trim();
    if (!id && !name) return;
    const dedupeKey = (id || name).toLowerCase();
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    list.push({
      id: id || name,
      name: name || id,
      grade: obj.grade ? formatGradeLabel(String(obj.grade)) : undefined,
      ts: Number(obj.ts ?? 0) || 0,
    });
  };

  if (Array.isArray(rawJoined)) {
    rawJoined.forEach((item, idx) => pushEntry(String(idx), item));
  } else if (rawJoined && typeof rawJoined === 'object') {
    Object.entries(rawJoined as Record<string, unknown>).forEach(([key, val]) =>
      pushEntry(key, val)
    );
  }

  return list.sort((a, b) => b.ts - a.ts || a.name.localeCompare(b.name));
}

export function parseLiveClassDoc(
  doc: DocRecord<Record<string, unknown>>
): LiveClassRecord {
  const b = doc.body ?? {};
  const idFromPath = doc.path.replace(/^live\//, '');
  const id = String(b.id ?? idFromPath).trim() || idFromPath;
  const rawMode = String(b.mode ?? '').toLowerCase();
  const safeLink = getSafeLiveLink(b.link ?? b.url) ?? '';
  const mode: LiveClassMode =
    rawMode === 'inapp'
      ? 'inapp'
      : rawMode === 'whiteboard'
      ? 'whiteboard'
      : rawMode === 'video'
      ? 'video'
      : safeLink
      ? 'video'
      : 'whiteboard';

  const ids = Array.isArray(b.ids)
    ? b.ids.map((x) => String(x).trim()).filter(Boolean)
    : [];

  return {
    path: doc.path,
    id,
    title: String(b.title ?? 'Live lesson').trim() || 'Live lesson',
    subject: String(b.subject ?? b.subj ?? 'General').trim() || 'General',
    grade: String(b.grade ?? '').trim(),
    ids,
    active: b.active !== false,
    link: safeLink,
    mode,
    strokes: normalizeStrokes(b.strokes),
    teacher: String(b.teacher ?? b.hostId ?? '').trim(),
    tname: String(b.tname ?? b.hostName ?? 'Teacher').trim(),
    ts: Number(b.ts ?? 0) || 0,
    endedAt: b.endedAt ? Number(b.endedAt) : undefined,
    joined: normalizeJoinedEntries(b),
  };
}

export function isLiveClassForLearner(
  session: LiveClassRecord,
  profile: UserProfile | null
): boolean {
  if (!session.active || !profile) return false;

  const learnerKeys = [profile.learner_id, profile.id, profile.username]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  if (session.ids.length > 0) {
    const allowedIds = new Set(session.ids.map((id) => id.trim().toLowerCase()));
    return learnerKeys.some((k) => allowedIds.has(k));
  }

  if (!session.grade || session.grade.toLowerCase() === 'all') {
    return true;
  }

  return gradesMatch(session.grade, profile.cgrade);
}

/**
 * Records that a learner joined a live class using read-merge-write on `live/<id>`.
 * Runs quietly without triggering error toasts if student writes on `docs` are restricted.
 */
export async function recordLearnerJoin(
  schoolId: string | null | undefined,
  docPath: string,
  profile: UserProfile | null
): Promise<boolean> {
  if (!schoolId || !docPath || !profile) return false;
  const joinId = (profile.learner_id || profile.id).trim();
  const safeKey = joinId.replace(/[^a-zA-Z0-9_-]/g, '_');

  try {
    const { data: existing, error: readErr } = await supabase
      .from('docs')
      .select('body')
      .eq('school', schoolId)
      .eq('path', docPath)
      .maybeSingle();

    if (readErr || !existing) return false;

    const currentBody =
      existing.body && typeof existing.body === 'object'
        ? (existing.body as Record<string, unknown>)
        : {};
    const prevJoined =
      currentBody.joined &&
      typeof currentBody.joined === 'object' &&
      !Array.isArray(currentBody.joined)
        ? (currentBody.joined as Record<string, unknown>)
        : {};

    const nextJoined = {
      ...prevJoined,
      [safeKey]: {
        id: joinId,
        name: profile.name || profile.username,
        grade: profile.cgrade ? formatGradeLabel(profile.cgrade) : undefined,
        ts: Date.now(),
      },
    };

    const { error: writeErr } = await supabase
      .from('docs')
      .update({
        body: {
          ...currentBody,
          joined: nextJoined,
        },
      })
      .eq('school', schoolId)
      .eq('path', docPath);

    return !writeErr;
  } catch {
    return false;
  }
}

export function formatLiveTimestamp(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return '';
  try {
    return new Date(ts).toLocaleString('en-KE', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
