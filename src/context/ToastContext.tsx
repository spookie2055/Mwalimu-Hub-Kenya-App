import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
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
}

const ToastContext = createContext<ToastContextValue | null>(null);

type ToastListener = (toast: Omit<ToastItem, 'id'> & { durationMs?: number }) => void;
let externalToastListener: ToastListener | null = null;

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

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, typeOrOptions: ToastItem['type'] | ShowToastOptions = 'info') => {
      const opts: ShowToastOptions =
        typeof typeOrOptions === 'string' ? { type: typeOrOptions } : typeOrOptions;
      const type = opts.type ?? 'info';
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [
        ...prev.slice(-2),
        { id, type, message, actionLabel: opts.actionLabel, onAction: opts.onAction },
      ]);
      // Errors stay visible until manually dismissed unless caller explicitly passes a finite durationMs.
      if (type === 'error' && opts.durationMs === undefined) {
        return;
      }
      const defaultDuration =
        type === 'success'
          ? 4000
          : type === 'warning'
          ? 6000
          : opts.actionLabel
          ? 6500
          : 4500;
      const durationMs = opts.durationMs ?? defaultDuration;
      if (durationMs > 0) {
        window.setTimeout(() => {
          dismissToast(id);
        }, durationMs);
      }
    },
    [dismissToast]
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
    return () => {
      externalToastListener = null;
    };
  }, [showToast]);

  return (
    <ToastContext.Provider
      value={{ toasts, showToast, showSnackbar, showError, showWarning, showSuccess, dismissToast }}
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
