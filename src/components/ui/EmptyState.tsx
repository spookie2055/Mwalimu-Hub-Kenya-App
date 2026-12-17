import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { GlassCard } from './GlassCard';

interface EmptyStateProps {
  icon: LucideIcon;
  title?: string;
  description: string;
  action?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

/**
 * Shared EmptyState: 96px gradient circle + big icon, 1 sentence description, 1 action button.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  actionLabel,
  onAction,
  className = '',
}: EmptyStateProps) {
  return (
    <GlassCard padding="lg" className={`text-center space-y-4 ${className}`.trim()}>
      <div className="mx-auto h-24 w-24 rounded-full bg-gradient-to-br from-[var(--mh-primary-2)] via-[var(--mh-primary)] to-[var(--mh-navy)] text-white flex items-center justify-center shadow-[var(--mh-shadow)] ring-4 ring-[var(--mh-primary)]/10">
        <Icon className="h-10 w-10" aria-hidden="true" />
      </div>

      <div className="space-y-1 max-w-sm mx-auto">
        {title && (
          <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {title}
          </h3>
        )}
        <p className="text-sm font-semibold text-[var(--mh-muted)] leading-relaxed">
          {description}
        </p>
      </div>

      {(action || (actionLabel && onAction)) && (
        <div className="pt-1 flex justify-center">
          {action ?? (
            <button type="button" onClick={onAction} className="btn-primary">
              {actionLabel}
            </button>
          )}
        </div>
      )}
    </GlassCard>
  );
}
