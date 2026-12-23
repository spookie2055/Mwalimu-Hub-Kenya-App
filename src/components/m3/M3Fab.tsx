import { useEffect, useState } from 'react';
import type { LucideIcon } from 'lucide-react';

let activeFabCount = 0;
const fabListeners = new Set<(hasFab: boolean) => void>();

function notifyFabListeners() {
  const hasFab = activeFabCount > 0;
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.hasFab = hasFab ? 'true' : 'false';
  }
  fabListeners.forEach((listener) => listener(hasFab));
}

/**
 * Returns true while any screen has an <M3Fab /> (floating + Add button) mounted.
 * Used by secondary floating widgets so they stack cleanly above the primary action.
 */
export function useHasActiveFab(): boolean {
  const [hasFab, setHasFab] = useState<boolean>(() => activeFabCount > 0);

  useEffect(() => {
    setHasFab(activeFabCount > 0);
    fabListeners.add(setHasFab);
    return () => {
      fabListeners.delete(setHasFab);
    };
  }, []);

  return hasFab;
}

interface M3FabProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}

export function M3Fab({ icon: Icon, label, onClick, disabled = false, className = '' }: M3FabProps) {
  useEffect(() => {
    activeFabCount += 1;
    notifyFabListeners();
    return () => {
      activeFabCount = Math.max(0, activeFabCount - 1);
      notifyFabListeners();
    };
  }, []);

  return (
    <div
      data-mh-fab="true"
      className={`fixed bottom-[calc(92px+env(safe-area-inset-bottom,0px))] right-4 min-[600px]:bottom-6 min-[600px]:right-6 z-40 print:hidden ${className}`}
    >
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        title={label}
        className="btn-primary !h-[58px] !w-[58px] !min-h-[58px] !p-0 !rounded-full shadow-[var(--mh-shadow)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--mh-primary)] focus-visible:ring-offset-2"
      >
        <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
      </button>
    </div>
  );
}
