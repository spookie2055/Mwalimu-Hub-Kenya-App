import { useSyncExternalStore } from 'react';
import { saveDoc } from './docs';

// [UX] Shared reactive read-receipts store so unread badges update immediately across all screens
const STORAGE_PREFIX = 'mh_read_receipts_';
const listeners = new Set<() => void>();
let snapshotVersion = 0;

function readStorageMap(userId: string): Record<string, number> {
  if (!userId || typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, number>;
  } catch {
    return {};
  }
}

function writeStorageMap(userId: string, map: Record<string, number>) {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function emitChange() {
  snapshotVersion += 1;
  listeners.forEach((fn) => fn());
}

export function isItemRead(
  userId: string | undefined,
  itemKey: string,
  body?: Record<string, unknown> | null
): boolean {
  if (!userId || !itemKey) return false;
  const readBy =
    body?.readBy && typeof body.readBy === 'object' && !Array.isArray(body.readBy)
      ? (body.readBy as Record<string, unknown>)
      : null;
  if (readBy && Boolean(readBy[userId])) return true;
  const localMap = readStorageMap(userId);
  return Boolean(localMap[itemKey]);
}

export function markItemsReadLocal(userId: string | undefined, itemKeys: string[]): void {
  if (!userId || itemKeys.length === 0) return;
  const map = readStorageMap(userId);
  let changed = false;
  const now = Date.now();
  for (const key of itemKeys) {
    if (key && !map[key]) {
      map[key] = now;
      changed = true;
    }
  }
  if (changed) {
    writeStorageMap(userId, map);
    emitChange();
  }
}

/**
 * Marks notices as read both locally (for instant zero-latency badge updates)
 * and persists `body.readBy[userId]` silently on the notice document.
 */
export async function markNoticesAsRead(
  userId: string | undefined,
  notices: Array<{ path: string; body?: Record<string, unknown> | null }>
): Promise<void> {
  if (!userId || notices.length === 0) return;
  const keys = notices.map((n) => n.path);
  markItemsReadLocal(userId, keys);

  const now = Date.now();
  const pendingWrites = notices
    .filter((n) => {
      const rb =
        n.body?.readBy && typeof n.body.readBy === 'object'
          ? (n.body.readBy as Record<string, unknown>)
          : null;
      return !rb?.[userId];
    })
    .slice(0, 12);

  await Promise.allSettled(
    pendingWrites.map((n) =>
      saveDoc(n.path, {
        readBy: {
          [userId]: now,
        },
      })
    )
  );
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useReadReceiptsVersion(): number {
  return useSyncExternalStore(subscribe, () => snapshotVersion, () => 0);
}
