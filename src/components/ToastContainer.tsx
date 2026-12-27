import { createPortal } from 'react-dom';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useToast } from '../context/ToastContext';

export function ToastContainer() {
  const { toasts, dismissToast, pauseToast, resumeToast } = useToast();

  if (toasts.length === 0 || typeof document === 'undefined') return null;

  // Anchored cleanly at top-safe area so alerts never block bottom navigation, FABs, or modal buttons
  return createPortal(
    <div
      aria-live="polite"
      className="fixed top-[calc(12px+env(safe-area-inset-top,0px))] left-3 right-3 min-[600px]:left-auto min-[600px]:right-5 min-[600px]:w-[380px] z-[120] flex flex-col gap-2 pointer-events-none print:hidden"
    >
      {toasts.map((toast) => {
        const isError = toast.type === 'error';
        const isWarning = toast.type === 'warning';
        const isSuccess = toast.type === 'success';

        return (
          <div
            key={toast.id}
            role="status"
            onMouseEnter={() => pauseToast(toast.id)}
            onMouseLeave={() => resumeToast(toast.id)}
            onFocus={() => pauseToast(toast.id)}
            onBlur={() => resumeToast(toast.id)}
            className={`pointer-events-auto m3-toast-enter flex items-center gap-2.5 rounded-[16px] px-3.5 py-2.5 shadow-lg border backdrop-blur-md text-white transition-opacity duration-200 ${
              isError
                ? 'bg-[#2c2226]/92 border-rose-200/25'
                : isWarning
                ? 'bg-[#2f2a20]/92 border-amber-200/25'
                : isSuccess
                ? 'bg-[#12332a]/92 border-emerald-200/25'
                : 'bg-[#162344]/92 border-white/15'
            }`}
          >
            <span className="shrink-0">
              {isError ? (
                <AlertCircle className="h-4 w-4 text-rose-200" aria-hidden="true" />
              ) : isWarning ? (
                <AlertTriangle className="h-4 w-4 text-amber-200" aria-hidden="true" />
              ) : isSuccess ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-200" aria-hidden="true" />
              ) : (
                <Info className="h-4 w-4 text-sky-200" aria-hidden="true" />
              )}
            </span>

            <p className="flex-1 text-xs sm:text-[13px] leading-snug font-medium text-white/95 break-words">
              {toast.message}
            </p>

            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.();
                  dismissToast(toast.id);
                }}
                className="min-h-[34px] px-2.5 rounded-[10px] text-xs font-bold uppercase tracking-wide text-amber-200 hover:bg-white/10 active:bg-white/15 shrink-0"
              >
                {toast.actionLabel}
              </button>
            )}

            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="min-h-[34px] min-w-[34px] -mr-1 flex items-center justify-center rounded-full text-white/70 hover:text-white hover:bg-white/10 active:bg-white/15 shrink-0"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>,
    document.body
  );
}
