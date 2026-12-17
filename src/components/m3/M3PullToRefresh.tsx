import { useRef, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface M3PullToRefreshProps {
  onRefresh: () => Promise<unknown> | void;
  children: ReactNode;
  disabled?: boolean;
}

export function M3PullToRefresh({
  onRefresh,
  children,
  disabled = false,
}: M3PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startYRef = useRef<number | null>(null);
  const threshold = 64;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (disabled || refreshing || window.scrollY > 4) {
      startYRef.current = null;
      return;
    }
    if (e.touches.length === 1) {
      startYRef.current = e.touches[0].clientY;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startYRef.current === null || disabled || refreshing) return;
    if (window.scrollY > 4) {
      startYRef.current = null;
      setPullDistance(0);
      return;
    }
    const delta = e.touches[0].clientY - startYRef.current;
    if (delta > 0) {
      setPullDistance(Math.min(84, delta * 0.45));
    } else {
      setPullDistance(0);
    }
  };

  const finishPull = async () => {
    if (startYRef.current === null) return;
    startYRef.current = null;
    if (pullDistance >= threshold && !refreshing) {
      setRefreshing(true);
      setPullDistance(48);
      try {
        await onRefresh();
      } finally {
        setRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  };

  const showIndicator = pullDistance > 8 || refreshing;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => void finishPull()}
      onTouchCancel={() => {
        startYRef.current = null;
        setPullDistance(0);
      }}
      className="relative"
    >
      {showIndicator && (
        <div
          style={{ height: `${Math.max(40, pullDistance)}px` }}
          className="flex items-center justify-center gap-2 text-xs font-bold text-[var(--mh-primary)] overflow-hidden transition-[height] duration-150 print:hidden"
        >
          <RefreshCw
            className="h-4 w-4 transition-transform"
            style={
              !refreshing
                ? { transform: `rotate(${Math.min(270, pullDistance * 4)}deg)` }
                : { transform: 'rotate(180deg)' }
            }
            aria-hidden="true"
          />
          <span>
            {refreshing
              ? 'Refreshing records...'
              : pullDistance >= threshold
              ? 'Release to refresh'
              : 'Pull to refresh'}
          </span>
        </div>
      )}
      {children}
    </div>
  );
}
