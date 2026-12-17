import { useSyncExternalStore } from 'react';

// [3] Low data use: track pending network requests + cumulative bytes transferred this session
let pendingCount = 0;
let sessionBytesUsed = 0;
const listeners = new Set<() => void>();
const bytesListeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

function notifyBytes() {
  bytesListeners.forEach((fn) => fn());
}

export function beginRequest(): void {
  pendingCount += 1;
  if (pendingCount === 1) {
    notify();
  }
}

export function endRequest(): void {
  pendingCount = Math.max(0, pendingCount - 1);
  if (pendingCount === 0) {
    notify();
  }
}

export function recordSessionBytes(bytes: number): void {
  if (!Number.isFinite(bytes) || bytes <= 0) return;
  sessionBytesUsed += Math.round(bytes);
  notifyBytes();
}

export function getSessionBytesUsed(): number {
  return sessionBytesUsed;
}

export function resetSessionBytesUsed(): void {
  sessionBytesUsed = 0;
  notifyBytes();
}

export function formatSessionBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export async function trackRequest<T>(promise: Promise<T>): Promise<T> {
  beginRequest();
  try {
    return await promise;
  } finally {
    endRequest();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function subscribeBytes(listener: () => void): () => void {
  bytesListeners.add(listener);
  return () => {
    bytesListeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  return pendingCount > 0;
}

function getBytesSnapshot(): number {
  return sessionBytesUsed;
}

export function useNetworkPending(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}

export function useSessionBytesUsed(): number {
  return useSyncExternalStore(subscribeBytes, getBytesSnapshot, () => 0);
}
