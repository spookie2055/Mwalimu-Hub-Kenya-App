import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Returns 10 rows per page on phones (< 768px) and 20 rows per page on desktop.
 */
export function useResponsivePageSize(mobileSize = 10, desktopSize = 20): number {
  const [size, setSize] = useState<number>(() => {
    if (typeof window === 'undefined') return mobileSize;
    return window.innerWidth >= 768 ? desktopSize : mobileSize;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const sync = () => setSize(mq.matches ? desktopSize : mobileSize);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, [mobileSize, desktopSize]);

  return size;
}

interface PaginationBarProps {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
  className?: string;
}

export function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  itemLabel = 'items',
  className = '',
}: PaginationBarProps) {
  const safeTotalPages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, page), safeTotalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  return (
    <nav
      aria-label="Pagination"
      className={`flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--mh-line)] print:hidden ${className}`}
    >
      <span className="text-xs font-semibold text-[var(--mh-muted)]">
        Page <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{safePage}</strong> of{' '}
        <strong className="text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{safeTotalPages}</strong>
        {totalItems > 0 ? ` · ${start}-${end} of ${totalItems} ${itemLabel}` : ''}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          disabled={safePage <= 1}
          className="btn-tonal !min-h-[38px] !px-3 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Previous
        </button>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(safeTotalPages, safePage + 1))}
          disabled={safePage >= safeTotalPages}
          className="btn-tonal !min-h-[38px] !px-3 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40"
        >
          Next
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
