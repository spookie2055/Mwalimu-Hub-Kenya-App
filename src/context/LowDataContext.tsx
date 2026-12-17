import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  formatSessionBytes,
  resetSessionBytesUsed,
  useSessionBytesUsed,
} from '../lib/requestTracker';

// [3] Low data use: persistent Data Saver mode (ON by default) + live session bytes counter
const DATA_SAVER_KEY = 'mh_data_saver';

interface LowDataContextValue {
  dataSaver: boolean;
  setDataSaver: (enabled: boolean) => void;
  toggleDataSaver: () => void;
  sessionBytes: number;
  sessionBytesLabel: string;
  resetSessionCounter: () => void;
  prefersReducedMotion: boolean;
}

const LowDataContext = createContext<LowDataContextValue | undefined>(undefined);

function readInitialDataSaver(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(DATA_SAVER_KEY);
    if (raw === 'false' || raw === '0') return false;
    return true; // Default ON to save users' mobile bundles
  } catch {
    return true;
  }
}

export function LowDataProvider({ children }: { children: ReactNode }) {
  const [dataSaver, setDataSaverState] = useState<boolean>(readInitialDataSaver);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const sessionBytes = useSessionBytesUsed();
  const sessionBytesLabel = useMemo(() => formatSessionBytes(sessionBytes), [sessionBytes]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const setDataSaver = useCallback((enabled: boolean) => {
    setDataSaverState(enabled);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(DATA_SAVER_KEY, enabled ? 'true' : 'false');
      } catch {
        // Ignore storage write errors
      }
    }
  }, []);

  const toggleDataSaver = useCallback(() => {
    setDataSaver(!dataSaver);
  }, [dataSaver, setDataSaver]);

  const resetSessionCounter = useCallback(() => {
    resetSessionBytesUsed();
  }, []);

  const value = useMemo<LowDataContextValue>(
    () => ({
      dataSaver,
      setDataSaver,
      toggleDataSaver,
      sessionBytes,
      sessionBytesLabel,
      resetSessionCounter,
      prefersReducedMotion,
    }),
    [
      dataSaver,
      setDataSaver,
      toggleDataSaver,
      sessionBytes,
      sessionBytesLabel,
      resetSessionCounter,
      prefersReducedMotion,
    ]
  );

  return <LowDataContext.Provider value={value}>{children}</LowDataContext.Provider>;
}

export function useLowData() {
  const ctx = useContext(LowDataContext);
  if (!ctx) {
    throw new Error('useLowData must be used within LowDataProvider');
  }
  return ctx;
}
