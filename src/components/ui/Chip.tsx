import type { ReactNode } from 'react';
import { MaterialSymbol } from './MaterialSymbol';

interface ChipProps {
  selected?: boolean;
  onClick?: () => void;
  children: ReactNode;
  count?: number | string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Shared filter chip: 38px high pill; selected = filled primary with check, unselected = glass.
 */
export function Chip({
  selected = false,
  onClick,
  children,
  count,
  disabled = false,
  className = '',
  ariaLabel,
}: ChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={ariaLabel}
      className={`mh-chip !min-h-[38px] h-[38px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-extrabold font-[var(--font-head)] whitespace-nowrap shrink-0 active:scale-[0.97] transition-all disabled:opacity-50 ${
        selected
          ? 'bg-gradient-to-b from-[#1b5cff] to-[#0038c7] text-white border-[1.5px] border-transparent shadow-[0_6px_16px_-6px_rgba(0,56,199,0.55)]'
          : 'bg-white dark:bg-[#18223a] border-[1.5px] border-[var(--mh-line)] dark:border-white/15 shadow-[var(--mh-shadow-sm)] text-[var(--mh-text)]'
      } ${className}`.trim()}
    >
      {selected && <MaterialSymbol name="check" size={16} className="-ml-0.5" />}
      <span>{children}</span>
      {count !== undefined && (
        <span
          className={`num text-[11px] ${
            selected ? 'text-white/85' : 'text-[var(--mh-muted)]'
          }`}
        >
          ({count})
        </span>
      )}
    </button>
  );
}
