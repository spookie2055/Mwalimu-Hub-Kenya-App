import type { LucideIcon } from 'lucide-react';

interface M3FabProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}

export function M3Fab({ icon: Icon, label, onClick, disabled = false, className = '' }: M3FabProps) {
  return (
    <div
      className={`fixed bottom-[calc(92px+env(safe-area-inset-bottom,0px))] right-4 min-[600px]:bottom-6 min-[600px]:right-6 z-30 print:hidden ${className}`}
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
