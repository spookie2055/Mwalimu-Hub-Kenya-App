import type { ReactNode } from 'react';
import { Link } from 'react-router';

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  actionTo?: string;
  onAction?: () => void;
  rightNode?: ReactNode;
  className?: string;
}

export function SectionHeader({
  title,
  subtitle,
  actionLabel,
  actionTo,
  onAction,
  rightNode,
  className = '',
}: SectionHeaderProps) {
  return (
    <div className={`mt-5 flex items-center justify-between gap-3 ${className}`.trim()}>
      <div className="min-w-0 flex-1">
        <h2 className="font-[var(--font-head)] text-[18px] leading-snug font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
          {title}
        </h2>
        {subtitle && (
          <p className="text-xs font-semibold text-[var(--mh-muted)] truncate mt-0.5">{subtitle}</p>
        )}
      </div>

      {rightNode ? (
        <div className="shrink-0">{rightNode}</div>
      ) : actionTo && actionLabel ? (
        <Link
          to={actionTo}
          className="btn-tonal !min-h-[38px] !px-3.5 !rounded-[12px] !text-xs whitespace-nowrap shrink-0"
        >
          {actionLabel}
        </Link>
      ) : onAction && actionLabel ? (
        <button
          type="button"
          onClick={onAction}
          className="btn-tonal !min-h-[38px] !px-3.5 !rounded-[12px] !text-xs whitespace-nowrap shrink-0"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}
