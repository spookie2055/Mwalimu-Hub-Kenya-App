import type { LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { MASCOT_ASSETS } from '../../lib/mascotAssets';
import { GlassCard } from './GlassCard';

interface EmptyStateProps {
  icon: LucideIcon;
  title?: string;
  description: string;
  action?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
  /** Hide mascot illustration when a plain icon is preferred */
  plainIcon?: boolean;
}

/**
 * Shared EmptyState: friendly reading mascot illustration (or gradient icon fallback),
 * 1 sentence description, and optional action button.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  actionLabel,
  onAction,
  className = '',
  plainIcon = false,
}: EmptyStateProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <GlassCard padding="lg" className={`text-center space-y-4 mh-pop-in ${className}`.trim()}>
      {!plainIcon && !imgFailed ? (
        <div className="mx-auto h-28 w-28 rounded-[28px] overflow-hidden bg-[#f4f8ff] border-2 border-white shadow-[0_12px_28px_-12px_rgba(30,64,145,0.20)] mh-float-slow">
          <img
            src={MASCOT_ASSETS.emptyNest}
            alt="Mwalimu Hub mascot reading books"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover select-none"
          />
        </div>
      ) : (
        <div className="mx-auto h-24 w-24 rounded-full bg-gradient-to-br from-[var(--mh-primary-2)] via-[var(--mh-primary)] to-[var(--mh-navy)] text-white flex items-center justify-center shadow-[var(--mh-shadow)] ring-4 ring-[var(--mh-primary)]/10">
          <Icon className="h-10 w-10" aria-hidden="true" />
        </div>
      )}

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
