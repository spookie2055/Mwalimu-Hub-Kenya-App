import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface DocumentPageViewerProps {
  pages: ReactNode[];
  label?: string;
  initialPage?: number;
  className?: string;
}

/**
 * Displays formal documents (schemes, lesson plans, report forms, statements)
 * one page at a time on screen with Previous / Next page arrows.
 */
export function DocumentPageViewer({
  pages,
  label = 'Page',
  initialPage = 1,
  className = '',
}: DocumentPageViewerProps) {
  const [currentPage, setCurrentPage] = useState(initialPage);
  const totalPages = Math.max(1, pages.length);
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  return (
    <div className={`space-y-3 ${className}`}>
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] px-3 py-2 print:hidden">
          <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {label} {safePage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="btn-tonal !min-h-[36px] !px-3 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="btn-tonal !min-h-[36px] !px-3 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div className="min-w-0">{pages[safePage - 1] ?? null}</div>
    </div>
  );
}
