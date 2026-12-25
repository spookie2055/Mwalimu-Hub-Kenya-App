import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Pill, type PillTone } from './Pill';

interface StatTileProps {
  icon: LucideIcon;
  label: string;
  value: string | number;
  delta?: string;
  deltaTone?: PillTone;
  sublabel?: string;
  gradientClass?: string;
  iconBgClass?: string;
  iconTextClass?: string;
  variant?: 'default' | 'centered';
  to?: string;
  onClick?: () => void;
  className?: string;
}

export function StatTile({
  icon: Icon,
  label,
  value,
  delta,
  deltaTone = 'primary',
  sublabel,
  gradientClass = 'bg-gradient-to-b from-[var(--mh-primary-2)] to-[var(--mh-primary)]',
  iconBgClass,
  iconTextClass = 'text-white',
  variant = 'default',
  to,
  onClick,
  className = '',
}: StatTileProps) {
  const navigate = useNavigate();
  const interactive = Boolean(to || onClick);

  const handlePress = () => {
    if (onClick) {
      onClick();
    } else if (to) {
      navigate(to);
    }
  };

  const inner =
    variant === 'centered' ? (
      <>
        <span
          className={`h-11 w-11 rounded-full ${
            iconBgClass ?? 'bg-[rgba(var(--mh-primary-rgb),0.12)] dark:bg-[rgba(var(--mh-primary-rgb),0.22)]'
          } ${
            iconBgClass ? iconTextClass : 'text-[var(--mh-primary)]'
          } inline-flex items-center justify-center shrink-0 shadow-[0_0_14px_-4px_rgba(var(--mh-primary-rgb),0.32)] transition-transform duration-200 group-hover:scale-105`}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>

        <div className="min-w-0 w-full space-y-0.5 text-center">
          <p className="text-[12px] leading-[1.25] font-bold text-[var(--mh-muted)] truncate">
            {label}
          </p>
          <p className="num text-[22px] sm:text-[26px] leading-[1.12] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
            {value}
          </p>
          {sublabel && (
            <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">{sublabel}</p>
          )}
        </div>
      </>
    ) : (
      <>
        <div className="flex items-start justify-between gap-2">
          <span
            className={`h-10 w-10 rounded-[14px] ${iconBgClass ?? gradientClass} ${iconTextClass} inline-flex items-center justify-center shadow-[0_6px_16px_-6px_rgba(var(--mh-primary-rgb),0.45)] shrink-0 transition-transform duration-200 group-hover:scale-105`}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
          </span>
          {delta && <Pill tone={deltaTone}>{delta}</Pill>}
        </div>

        <div className="min-w-0 space-y-1">
          <p className="text-[12.5px] leading-[1.3] font-bold text-[var(--mh-muted)] truncate">
            {label}
          </p>
          <p className="num text-[30px] leading-[1.08] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
            {value}
          </p>
          {sublabel && (
            <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">{sublabel}</p>
          )}
        </div>
      </>
    );

  const layoutClasses =
    variant === 'centered'
      ? 'stat-tile mh-card-smooth glass !rounded-[20px] px-2.5 py-3.5 min-w-0 flex flex-col items-center justify-center gap-2 text-center'
      : 'stat-tile mh-card-smooth glass !rounded-[22px] p-4 min-w-0 flex flex-col justify-between gap-3';

  if (interactive) {
    return (
      <button
        type="button"
        onClick={handlePress}
        className={`group cursor-pointer ${layoutClasses} ${
          variant === 'centered' ? 'text-center' : 'text-left'
        } hover:-translate-y-0.5 hover:shadow-[0_12px_26px_-10px_rgba(var(--mh-primary-rgb),0.32),0_0_16px_-6px_rgba(var(--mh-primary-rgb),0.26)] active:scale-[0.975] active:opacity-90 ${className}`.trim()}
      >
        {inner}
      </button>
    );
  }

  return <div className={`${layoutClasses} ${className}`.trim()}>{inner}</div>;
}

export function StatGrid({
  children,
  columns = 2,
  className = '',
}: {
  children: ReactNode;
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  const colClass =
    columns === 3
      ? 'grid grid-cols-3 gap-2.5 sm:gap-3'
      : columns === 4
      ? 'grid grid-cols-2 min-[760px]:grid-cols-4 gap-3'
      : 'grid grid-cols-2 min-[760px]:grid-cols-4 gap-3';

  return <div className={`${colClass} ${className}`.trim()}>{children}</div>;
}
