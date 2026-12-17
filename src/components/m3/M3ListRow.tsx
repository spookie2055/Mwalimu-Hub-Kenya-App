import { useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Trash2 } from 'lucide-react';

interface M3ListRowProps {
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  chevron?: boolean;
  onClick?: () => void;
  divider?: boolean;
  className?: string;
}

export function M3ListRow({
  leading,
  title,
  subtitle,
  trailing,
  chevron = false,
  onClick,
  divider = true,
  className = '',
}: M3ListRowProps) {
  const baseClass = `w-full min-h-[64px] px-4 py-2.5 flex items-center gap-3.5 text-left ${
    divider ? 'border-b border-[var(--mh-line)] last:border-b-0' : ''
  } ${onClick ? 'active:opacity-80 cursor-pointer' : ''} ${className}`;

  const content = (
    <>
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
          {title}
        </div>
        {subtitle && (
          <div className="text-xs font-semibold text-[var(--mh-muted)] truncate mt-0.5">
            {subtitle}
          </div>
        )}
      </div>
      {trailing && <div className="shrink-0 flex items-center gap-1.5">{trailing}</div>}
      {chevron && (
        <ChevronRight className="h-4 w-4 text-[var(--mh-muted)] shrink-0" aria-hidden="true" />
      )}
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseClass}>
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
}

interface M3SwipeRowProps {
  children: ReactNode;
  onDelete?: () => void;
  deleteLabel?: string;
  disabled?: boolean;
}

export function M3SwipeRow({
  children,
  onDelete,
  deleteLabel = 'Delete',
  disabled = false,
}: M3SwipeRowProps) {
  const [offsetX, setOffsetX] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const startRef = useRef<{ x: number; y: number; active: boolean; lockedHorizontal: boolean }>({
    x: 0,
    y: 0,
    active: false,
    lockedHorizontal: false,
  });

  if (!onDelete || disabled) {
    return <>{children}</>;
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    startRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      active: true,
      lockedHorizontal: false,
    };
    setSwiping(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!startRef.current.active || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startRef.current.x;
    const dy = e.touches[0].clientY - startRef.current.y;

    if (!startRef.current.lockedHorizontal) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        startRef.current.active = false;
        setSwiping(false);
        setOffsetX(0);
        return;
      }
      if (Math.abs(dx) > 16 && dx < 0) {
        startRef.current.lockedHorizontal = true;
      }
    }

    if (startRef.current.lockedHorizontal) {
      const clamped = Math.max(-116, Math.min(0, dx));
      setOffsetX(clamped);
    }
  };

  const handleTouchEnd = () => {
    setSwiping(false);
    if (!startRef.current.active) return;
    startRef.current.active = false;

    if (offsetX <= -48) {
      setOffsetX(-88);
    } else {
      setOffsetX(0);
    }
  };

  const swipeVisible = offsetX < -2;

  return (
    <div className="relative overflow-hidden border-b border-[var(--mh-line)] last:border-b-0">
      <div
        aria-hidden={!swipeVisible}
        className={`absolute inset-y-0 right-0 w-28 bg-[#a82a22] flex items-center justify-end pr-4 transition-opacity duration-150 ${
          swipeVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          type="button"
          tabIndex={swipeVisible ? 0 : -1}
          onClick={() => {
            setOffsetX(0);
            onDelete();
          }}
          aria-label={deleteLabel}
          className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center gap-1 text-white text-xs font-extrabold font-[var(--font-head)]"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          <span>{deleteLabel}</span>
        </button>
      </div>

      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: swiping ? 'none' : 'transform 180ms cubic-bezier(0.2, 0, 0, 1)',
        }}
        className="relative bg-[var(--mh-surface-solid)]"
      >
        {children}
      </div>
    </div>
  );
}
