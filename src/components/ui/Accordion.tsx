import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

export interface AccordionItem {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  content: ReactNode;
}

interface AccordionProps {
  items: AccordionItem[];
  defaultOpenId?: string | null;
  className?: string;
}

/**
 * Single-open accordion so long screens stay compact (~one phone screen tall).
 */
export function Accordion({ items, defaultOpenId = null, className = '' }: AccordionProps) {
  const [openId, setOpenId] = useState<string | null>(defaultOpenId ?? items[0]?.id ?? null);

  return (
    <div className={`space-y-2.5 ${className}`}>
      {items.map((item) => {
        const isOpen = openId === item.id;
        return (
          <div
            key={item.id}
            className="rounded-[18px] border border-[var(--mh-line)] bg-[var(--mh-surface-solid)] overflow-hidden"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenId((prev) => (prev === item.id ? null : item.id))}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--mh-bg)]/50 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    {item.title}
                  </span>
                  {item.badge && (
                    <span className="rounded-full bg-[var(--mh-primary)]/12 px-2 py-0.5 text-[10px] font-bold text-[var(--mh-primary)]">
                      {item.badge}
                    </span>
                  )}
                </div>
                {item.subtitle && (
                  <p className="text-xs font-semibold text-[var(--mh-muted)] mt-0.5">{item.subtitle}</p>
                )}
              </div>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[var(--mh-muted)] transition-transform ${isOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {isOpen && (
              <div className="px-4 pb-4 pt-2 border-t border-[var(--mh-line)]">{item.content}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
