import type { ReactNode } from 'react';
import { useNetworkPending } from '../../lib/requestTracker';
import { MaterialSymbol } from './MaterialSymbol';

interface AppBarProps {
  title: string;
  showBack?: boolean;
  onBack?: () => void;
  onMenuClick?: () => void;
  rightSlot?: ReactNode;
}

/**
 * Slim 56px glass top app bar for non-Home screens, with animated 2px gold progress bar.
 * // [UX] Offline & Saved status indicators removed cleanly from the top bar.
 */
export function AppBar({
  title,
  showBack = false,
  onBack,
  onMenuClick,
  rightSlot,
}: AppBarProps) {
  const pending = useNetworkPending();

  return (
    <header className="sticky top-0 z-20 pt-safe bg-[var(--mh-bg)]/92 backdrop-blur-md border-b border-[var(--mh-line)] print:hidden">
      <div className="h-[60px] px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 max-w-[1520px] w-full mx-auto min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {showBack && onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="min-h-[44px] min-w-[44px] -ml-1.5 inline-flex items-center justify-center rounded-full bg-white dark:bg-[#18223a] border-[1.5px] border-[var(--mh-line-strong)] shadow-[var(--mh-shadow-sm)] text-[var(--mh-navy)] dark:text-[var(--mh-text)] active:scale-95 transition-transform shrink-0"
            >
              <MaterialSymbol name="arrow_back" size={22} />
            </button>
          )}

          <h1 className="font-[var(--font-head)] text-[clamp(1.05rem,4.5vw,1.5rem)] font-extrabold tracking-tight text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate min-w-0 leading-tight">
            {title}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {rightSlot}
          {onMenuClick && (
            <button
              type="button"
              onClick={onMenuClick}
              aria-label="More options"
              className="min-h-[44px] min-w-[44px] h-10 w-10 inline-flex items-center justify-center rounded-full bg-white dark:bg-[#18223a] border-[1.5px] border-[var(--mh-line-strong)] shadow-[var(--mh-shadow-sm)] text-[var(--mh-navy)] dark:text-[var(--mh-text)] active:scale-95 transition-transform shrink-0"
            >
              <MaterialSymbol name="more_horiz" size={22} />
            </button>
          )}
        </div>
      </div>

      {/* Slim 2px animated gold progress bar while any request runs */}
      <div className="h-[2px] w-full overflow-hidden relative" aria-hidden="true">
        {pending && (
          <div className="mh-progress-gold h-full w-1/2 rounded-full bg-[var(--mh-gold)]" />
        )}
      </div>
    </header>
  );
}
