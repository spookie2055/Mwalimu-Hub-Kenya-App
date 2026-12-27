import { useEffect, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronUp, RefreshCw, X } from 'lucide-react';
import { GlassCard } from './ui';

interface QueryErrorBannerProps {
  error: string | null | undefined;
  title?: string;
  onRetry?: () => void;
}

const AUTO_MINIMIZE_MS = 6500;

export function QueryErrorBanner({
  error,
  title = 'Could not load data from server',
  onRetry,
}: QueryErrorBannerProps) {
  const [minimized, setMinimized] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setMinimized(false);
    setDismissed(false);
    if (!error) return;
    const timer = window.setTimeout(() => {
      setMinimized(true);
    }, AUTO_MINIMIZE_MS);
    return () => window.clearTimeout(timer);
  }, [error]);

  if (!error || dismissed) return null;

  if (minimized) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200/70 dark:border-rose-300/20 bg-rose-50/75 dark:bg-rose-950/25 px-3 py-1.5 text-xs text-rose-900/90 dark:text-rose-100/90 transition-all duration-200"
      >
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="inline-flex items-center gap-1.5 !min-h-[32px] text-left font-semibold text-rose-900/90 dark:text-rose-100/90 bg-transparent border-0 cursor-pointer px-0"
        >
          <AlertCircle className="h-3.5 w-3.5 text-rose-600/80 dark:text-rose-200/80 shrink-0" aria-hidden="true" />
          <span className="truncate">{title}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-70 shrink-0" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-1">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 !min-h-[30px] px-2.5 rounded-xl bg-rose-900/8 dark:bg-white/10 hover:bg-rose-900/12 dark:hover:bg-white/15 font-semibold text-rose-900 dark:text-rose-100 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss notice"
            className="!min-h-[30px] !min-w-[30px] inline-flex items-center justify-center rounded-xl text-rose-800/70 dark:text-rose-100/70 hover:bg-rose-900/8 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <GlassCard
      padding="none"
      role="status"
      className="!bg-rose-50/80 dark:!bg-rose-950/30 !border-rose-200/80 dark:!border-rose-300/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3 transition-all duration-200"
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <AlertCircle
          className="h-4 w-4 text-rose-600/85 dark:text-rose-200 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-bold text-rose-900 dark:text-rose-100">{title}</p>
          <p className="text-xs font-medium text-rose-900/80 dark:text-rose-100/80 break-words">
            {error}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="btn-tonal !min-h-[38px] !px-3 !bg-rose-900/8 dark:!bg-white/10 !text-rose-900 dark:!text-rose-100 shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="Minimize notice"
          className="!min-h-[36px] !min-w-[36px] inline-flex items-center justify-center rounded-full text-rose-800/70 dark:text-rose-100/70 hover:bg-rose-900/8 dark:hover:bg-white/10 cursor-pointer"
        >
          <ChevronUp className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss notice"
          className="!min-h-[36px] !min-w-[36px] inline-flex items-center justify-center rounded-full text-rose-800/70 dark:text-rose-100/70 hover:bg-rose-900/8 dark:hover:bg-white/10 cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </GlassCard>
  );
}
