import { emitErrorToast } from '../context/ToastContext';
import { notifySaveStatus } from '../context/SaveStatusContext';
import { isForbiddenError, isNetworkError, isSessionExpiredError } from './errors';
import { notifySessionExpired } from './sessionEvents';
import { supabase } from './supabase';
import type { DocRecord } from '../types/app';

let activeSchoolId: string | null = null;

export function setActiveSchoolId(schoolId: string | null): void {
  activeSchoolId = schoolId;
}

export function getActiveSchoolId(): string | null {
  return activeSchoolId;
}

type CollectionListener = () => void;
const collectionListeners = new Map<string, Set<CollectionListener>>();

export function subscribeCollection(coll: string, listener: CollectionListener): () => void {
  let set = collectionListeners.get(coll);
  if (!set) {
    set = new Set();
    collectionListeners.set(coll, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) {
      collectionListeners.delete(coll);
    }
  };
}

function notifyCollection(coll: string): void {
  const listeners = collectionListeners.get(coll);
  if (!listeners) return;
  listeners.forEach((fn) => fn());
}

export function getCollFromPath(path: string): string {
  const clean = path.trim().replace(/^\/+/, '');
  return clean.split('/')[0] ?? '';
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function mergeBodies(
  existing: Record<string, unknown> | null | undefined,
  patch: Record<string, unknown>
): Record<string, unknown> {
  const base: Record<string, unknown> = isPlainObject(existing) ? { ...existing } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (isPlainObject(value) && isPlainObject(base[key])) {
      base[key] = mergeBodies(base[key] as Record<string, unknown>, value);
    } else {
      base[key] = value;
    }
  }
  return base;
}

async function resolveSchoolId(): Promise<string> {
  if (activeSchoolId) return activeSchoolId;

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    throw new Error('You must be signed in to save data.');
  }
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('school_id')
    .eq('id', userData.user.id)
    .single();

  if (error) {
    throw error;
  }
  if (!profile?.school_id) {
    throw new Error('Select a school first before saving.');
  }
  activeSchoolId = profile.school_id;
  return profile.school_id;
}

interface PendingRetry {
  schoolId: string;
  path: string;
  coll: string;
  body: Record<string, unknown>;
  timerId: number | null;
  attempt: number;
}

const pendingRetries = new Map<string, PendingRetry>();

async function flushPendingEntry(key: string, entry: PendingRetry): Promise<void> {
  try {
    await executeReadMergeWrite(entry.schoolId, entry.path, entry.coll, entry.body);
    pendingRetries.delete(key);
    if (pendingRetries.size === 0) {
      notifySaveStatus(navigator.onLine ? 'saved' : 'offline');
    }
    notifyCollection(entry.coll);
  } catch (err) {
    if (isSessionExpiredError(err)) {
      pendingRetries.delete(key);
      notifySessionExpired();
      return;
    }
    if (isForbiddenError(err)) {
      pendingRetries.delete(key);
      if (pendingRetries.size === 0) {
        notifySaveStatus(navigator.onLine ? 'saved' : 'offline');
      }
      emitErrorToast(err);
      return;
    }
    notifySaveStatus(isNetworkError(err) ? 'offline' : 'retrying');
    scheduleRetry(entry.schoolId, entry.path, entry.coll, entry.body, entry.attempt + 1);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (pendingRetries.size === 0) return;
    notifySaveStatus('retrying');
    Array.from(pendingRetries.entries()).forEach(([key, entry]) => {
      if (entry.timerId) {
        window.clearTimeout(entry.timerId);
        entry.timerId = null;
      }
      void flushPendingEntry(key, entry);
    });
  });
}

function scheduleRetry(
  schoolId: string,
  path: string,
  coll: string,
  body: Record<string, unknown>,
  attempt: number
): void {
  const key = `${schoolId}:${path}`;
  const prev = pendingRetries.get(key);
  if (prev?.timerId) {
    window.clearTimeout(prev.timerId);
  }

  const combinedBody = prev ? mergeBodies(prev.body, body) : body;
  const delayMs = Math.min(30_000, 2000 * Math.pow(2, Math.min(attempt, 4)));
  const entry: PendingRetry = { schoolId, path, coll, body: combinedBody, attempt, timerId: null };

  entry.timerId = window.setTimeout(() => {
    void flushPendingEntry(key, entry);
  }, delayMs);

  pendingRetries.set(key, entry);
}

async function executeReadMergeWrite<T extends Record<string, unknown>>(
  schoolId: string,
  path: string,
  coll: string,
  body: Partial<T> | Record<string, unknown>
): Promise<DocRecord<T>> {
  const { data: existing, error: readError } = await supabase
    .from('docs')
    .select('body')
    .eq('school', schoolId)
    .eq('path', path)
    .maybeSingle();

  if (readError) {
    throw readError;
  }

  const mergedBody = mergeBodies(
    (existing?.body as Record<string, unknown> | undefined) ?? {},
    body as Record<string, unknown>
  );

  const { data: saved, error: writeError } = await supabase
    .from('docs')
    .upsert(
      {
        school: schoolId,
        path,
        coll,
        body: mergedBody,
      },
      { onConflict: 'school,path' }
    )
    .select('school, path, coll, body')
    .single();

  if (writeError) {
    throw writeError;
  }

  return saved as DocRecord<T>;
}

export interface SaveDocOptions {
  silent?: boolean;
}

/**
 * Saves a document to `docs` using read-merge-write so unknown fields are preserved.
 * Filters strictly by `profile.school_id` and derives `coll` from the first segment of `path`.
 */
export async function saveDoc<T extends Record<string, unknown> = Record<string, unknown>>(
  path: string,
  body: Partial<T> | Record<string, unknown>,
  options?: SaveDocOptions
): Promise<DocRecord<T> | null> {
  const normalizedPath = path.trim().replace(/^\/+/, '');
  const coll = getCollFromPath(normalizedPath);
  if (!normalizedPath || !coll) {
    throw new Error('Document path must include a collection segment.');
  }

  const schoolId = await resolveSchoolId();

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    notifySaveStatus('offline');
    scheduleRetry(schoolId, normalizedPath, coll, body as Record<string, unknown>, 0);
    return null;
  }

  try {
    const result = await executeReadMergeWrite<T>(schoolId, normalizedPath, coll, body);
    const key = `${schoolId}:${normalizedPath}`;
    const pending = pendingRetries.get(key);
    if (pending?.timerId) {
      window.clearTimeout(pending.timerId);
      pendingRetries.delete(key);
    }
    if (pendingRetries.size === 0) {
      notifySaveStatus('saved');
    }
    notifyCollection(coll);
    return result;
  } catch (err) {
    if (isSessionExpiredError(err)) {
      notifySessionExpired();
      throw err;
    }
    if (isForbiddenError(err)) {
      if (pendingRetries.size === 0) {
        notifySaveStatus(navigator.onLine ? 'saved' : 'offline');
      }
      if (!options?.silent) {
        emitErrorToast(err);
      }
      throw err;
    }

    const offline = isNetworkError(err);
    notifySaveStatus(offline ? 'offline' : 'retrying');
    scheduleRetry(schoolId, normalizedPath, coll, body as Record<string, unknown>, 0);
    return null;
  }
}

/**
 * Deletes a single document from `docs` scoped strictly to the active school.
 */
export async function deleteDoc(path: string): Promise<void> {
  const normalizedPath = path.trim().replace(/^\/+/, '');
  const coll = getCollFromPath(normalizedPath);
  if (!normalizedPath || !coll) {
    throw new Error('Document path must include a collection segment.');
  }

  const schoolId = await resolveSchoolId();
  const { error } = await supabase
    .from('docs')
    .delete()
    .eq('school', schoolId)
    .eq('path', normalizedPath);

  if (error) {
    if (isSessionExpiredError(error)) {
      notifySessionExpired();
    } else if (isForbiddenError(error)) {
      emitErrorToast(error);
    }
    throw error;
  }

  notifyCollection(coll);
}

