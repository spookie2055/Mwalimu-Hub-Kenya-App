import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { formatServerError } from '../lib/errors';
import type { ToastItem } from '../types/app';

export interface ShowToastOptions {
  type?: ToastItem['type'];
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ToastContextValue {
  toasts: ToastItem[];
  showToast: (message: string, typeOrOptions?: ToastItem['type'] | ShowToastOptions) => void;
  showSnackbar: (message: string, options?: ShowToastOptions) => void;
  showError: (err: unknown) => void;
  showWarning: (message: string, options?: Omit<ShowToastOptions, 'type'>) => void;
  showSuccess: (message: string, options?: Omit<ShowToastOptions, 'type'>) => void;
  dismissToast: (id: string) => void;
  pauseToast: (id: string) => void;
  resumeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

type ToastListener = (toast: Omit<ToastItem, 'id'> & { durationMs?: number }) => void;
let externalToastListener: ToastListener | null = null;

interface TimerEntry {
  timerId: number | null;
  startedAt: number;
  remainingMs: number;
}

export function emitToast(
  message: string,
  typeOrOptions: ToastItem['type'] | ShowToastOptions = 'info'
): void {
  const opts = typeof typeOrOptions === 'string' ? { type: typeOrOptions } : typeOrOptions;
  externalToastListener?.({
    message,
    type: opts.type ?? 'info',
    actionLabel: opts.actionLabel,
    onAction: opts.onAction,
    durationMs: opts.durationMs,
  });
}

export function emitErrorToast(err: unknown): void {
  externalToastListener?.({ message: formatServerError(err), type: 'error' });
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, TimerEntry>>(new Map());

  const clearToastTimer = useCallback((id: string) => {
    const entry = timersRef.current.get(id);
    if (entry?.timerId !== null && entry?.timerId !== undefined) {
      window.clearTimeout(entry.timerId);
    }
    timersRef.current.delete(id);
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearToastTimer(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearToastTimer]
  );

  const scheduleToastDismiss = useCallback(
    (id: string, durationMs: number) => {
      clearToastTimer(id);
      if (durationMs <= 0) return;
      const timerId = window.setTimeout(() => {
        dismissToast(id);
      }, durationMs);
      timersRef.current.set(id, {
        timerId,
        startedAt: Date.now(),
        remainingMs: durationMs,
      });
    },
    [clearToastTimer, dismissToast]
  );

  const pauseToast = useCallback((id: string) => {
    const entry = timersRef.current.get(id);
    if (!entry || entry.timerId === null) return;
    window.clearTimeout(entry.timerId);
    const elapsed = Date.now() - entry.startedAt;
    entry.timerId = null;
    entry.remainingMs = Math.max(1200, entry.remainingMs - elapsed);
  }, []);

  const resumeToast = useCallback(
    (id: string) => {
      const entry = timersRef.current.get(id);
      if (!entry || entry.timerId !== null) return;
      const remaining = Math.max(1200, entry.remainingMs);
      entry.startedAt = Date.now();
      entry.timerId = window.setTimeout(() => {
        dismissToast(id);
      }, remaining);
    },
    [dismissToast]
  );

  const showToast = useCallback(
    (message: string, typeOrOptions: ToastItem['type'] | ShowToastOptions = 'info') => {
      const opts: ShowToastOptions =
        typeof typeOrOptions === 'string' ? { type: typeOrOptions } : typeOrOptions;
      const type = opts.type ?? 'info';
      const normalized = message.trim();
      if (!normalized) return;

      const defaultDuration =
        type === 'success'
          ? 3800
          : type === 'warning'
          ? 5200
          : type === 'error'
          ? 5500
          : opts.actionLabel
          ? 6000
          : 4200;
      const durationMs = opts.durationMs ?? defaultDuration;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      setToasts((prev) => {
        const duplicate = prev.find((item) => item.type === type && item.message === normalized);
        if (duplicate) {
          clearToastTimer(duplicate.id);
          const rest = prev.filter((item) => item.id !== duplicate.id);
          return [
            ...rest.slice(-2),
            {
              id,
              type,
              message: normalized,
              actionLabel: opts.actionLabel,
              onAction: opts.onAction,
            },
          ];
        }
        return [
          ...prev.slice(-2),
          {
            id,
            type,
            message: normalized,
            actionLabel: opts.actionLabel,
            onAction: opts.onAction,
          },
        ];
      });

      if (durationMs > 0) {
        scheduleToastDismiss(id, durationMs);
      }
    },
    [clearToastTimer, scheduleToastDismiss]
  );

  const showSnackbar = useCallback(
    (message: string, options?: ShowToastOptions) => {
      showToast(message, options);
    },
    [showToast]
  );

  const showError = useCallback(
    (err: unknown) => {
      showToast(formatServerError(err), 'error');
    },
    [showToast]
  );

  const showWarning = useCallback(
    (message: string, options?: Omit<ShowToastOptions, 'type'>) => {
      showToast(message, { ...options, type: 'warning' });
    },
    [showToast]
  );

  const showSuccess = useCallback(
    (message: string, options?: Omit<ShowToastOptions, 'type'>) => {
      showToast(message, { ...options, type: 'success' });
    },
    [showToast]
  );

  useEffect(() => {
    externalToastListener = ({ message, type, actionLabel, onAction, durationMs }) => {
      showToast(message, { type, actionLabel, onAction, durationMs });
    };
    const timers = timersRef.current;
    return () => {
      externalToastListener = null;
      timers.forEach((entry) => {
        if (entry.timerId !== null) window.clearTimeout(entry.timerId);
      });
      timers.clear();
    };
  }, [showToast]);

  return (
    <ToastContext.Provider
      value={{
        toasts,
        showToast,
        showSnackbar,
        showError,
        showWarning,
        showSuccess,
        dismissToast,
        pauseToast,
        resumeToast,
      }}
    >
      {children}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
