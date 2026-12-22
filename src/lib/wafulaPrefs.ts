import { useCallback, useEffect, useState } from 'react';
import { wafulaApi } from './wafulaApi';

const STORAGE_KEY = 'mh_wafula_mascot_minimized';
const CHANGE_EVENT = 'mh:wafula-minimized-changed';

export function readWafulaMinimized(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeWafulaMinimizedLocal(minimized: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, minimized ? '1' : '0');
    }
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { minimized } }));
  }
}

/**
 * Persists the user's Wafula mascot minimize preference locally AND syncs with
 * the backend when authenticated so it survives across sessions & devices.
 */
export function useWafulaMinimized(authenticated = false): {
  minimized: boolean;
  setMinimized: (next: boolean) => void;
  toggleMinimized: () => void;
} {
  const [minimized, setMinimizedState] = useState<boolean>(() => readWafulaMinimized());

  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<{ minimized?: boolean }>).detail;
      if (typeof detail?.minimized === 'boolean') {
        setMinimizedState(detail.minimized);
      } else {
        setMinimizedState(readWafulaMinimized());
      }
    };
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => window.removeEventListener(CHANGE_EVENT, onChange);
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    let active = true;
    wafulaApi
      .getPreferences()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.preferences.updatedAt) {
          setMinimizedState(Boolean(res.preferences.mascotMinimized));
          writeWafulaMinimizedLocal(Boolean(res.preferences.mascotMinimized));
        }
      })
      .catch(() => {
        // Keep local preference if offline
      });
    return () => {
      active = false;
    };
  }, [authenticated]);

  const setMinimized = useCallback(
    (next: boolean) => {
      setMinimizedState(next);
      writeWafulaMinimizedLocal(next);
      if (authenticated) {
        wafulaApi.savePreferences({ mascotMinimized: next }).catch(() => {
          // Persisted locally; will sync next session
        });
      }
    },
    [authenticated]
  );

  const toggleMinimized = useCallback(() => {
    setMinimized(!minimized);
  }, [minimized, setMinimized]);

  return { minimized, setMinimized, toggleMinimized };
}
