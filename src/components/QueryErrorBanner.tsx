import { AlertCircle, RefreshCw } from 'lucide-react';
import { GlassCard } from './ui';

interface QueryErrorBannerProps {
  error: string | null | undefined;
  title?: string;
  onRetry?: () => void;
}

export function QueryErrorBanner({
  error,
  title = 'Could not load data from server',
  onRetry,
}: QueryErrorBannerProps) {
  if (!error) return null;

  return (
    <GlassCard
      padding="none"
      role="alert"
      className="!bg-[var(--mh-be-bg)] !border-[var(--mh-be)]/25 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertCircle
          className="h-4 w-4 text-[var(--mh-be)] shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-extrabold text-[var(--mh-be)]">{title}</p>
          <p className="text-xs font-semibold text-[var(--mh-be)]/90 break-words">{error}</p>
        </div>
      </div>

      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="btn-tonal !min-h-[44px] !bg-[var(--mh-be)]/12 !text-[var(--mh-be)] shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Retry</span>
        </button>
      )}
    </GlassCard>
  );
}
