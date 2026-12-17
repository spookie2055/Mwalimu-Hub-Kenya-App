import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { SaveStatus } from '../types/app';

interface SaveStatusContextValue {
  status: SaveStatus;
  setSaveStatus: (next: SaveStatus) => void;
}

const SaveStatusContext = createContext<SaveStatusContextValue | null>(null);

type StatusListener = (status: SaveStatus) => void;
let externalStatusListener: StatusListener | null = null;

export function notifySaveStatus(status: SaveStatus): void {
  externalStatusListener?.(status);
}

export function SaveStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SaveStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'saved'
  );

  const setSaveStatus = useCallback((next: SaveStatus) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setStatus('offline');
      return;
    }
    setStatus(next);
  }, []);

  useEffect(() => {
    externalStatusListener = setSaveStatus;
    return () => {
      externalStatusListener = null;
    };
  }, [setSaveStatus]);

  useEffect(() => {
    const handleOffline = () => setStatus('offline');
    const handleOnline = () => {
      setStatus((prev) => (prev === 'offline' ? 'saved' : prev));
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  return (
    <SaveStatusContext.Provider value={{ status, setSaveStatus }}>
      {children}
    </SaveStatusContext.Provider>
  );
}

export function useSaveStatus(): SaveStatusContextValue {
  const ctx = useContext(SaveStatusContext);
  if (!ctx) {
    throw new Error('useSaveStatus must be used within SaveStatusProvider');
  }
  return ctx;
}
