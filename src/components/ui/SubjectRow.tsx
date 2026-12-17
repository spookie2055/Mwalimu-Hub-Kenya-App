import type { ReactNode } from 'react';
import { Pill, levelToPillTone } from './Pill';

interface SubjectRowProps {
  name: string;
  code?: string;
  mark: string | number;
  pct?: number | null;
  level?: string | null;
  detail?: ReactNode;
  onClick?: () => void;
  className?: string;
}

function getLevelBarClass(level?: string | null): string {
  const tone = levelToPillTone(level);
  if (tone === 'ee') return 'lvl-bar-ee';
  if (tone === 'me') return 'lvl-bar-me';
  if (tone === 'ae') return 'lvl-bar-ae';
  return 'lvl-bar-be';
}

export function SubjectRow({
  name,
  code,
  mark,
  pct,
  level,
  detail,
  onClick,
  className = '',
}: SubjectRowProps) {
  const numericMark = typeof mark === 'number' ? mark : Number(String(mark).replace(/[^0-9.]/g, ''));
  const resolvedPct =
    pct !== undefined && pct !== null
      ? Math.max(0, Math.min(100, pct))
      : Number.isFinite(numericMark)
      ? Math.max(0, Math.min(100, numericMark))
      : 0;

  const tone = levelToPillTone(level);
  const barClass = getLevelBarClass(level);

  const content = (
    <div className="space-y-2.5 w-full min-w-0">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-[var(--font-head)] text-[15.5px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
            {name}
          </p>
          {(code || detail) && (
            <p className="text-xs font-semibold text-[var(--mh-muted)] truncate mt-0.5">
              {[code, detail].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="num text-[22px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {mark}
          </span>
          {level && <Pill tone={tone}>{level}</Pill>}
        </div>
      </div>

      <div className="h-[6px] w-full rounded-full bg-[var(--mh-navy)]/10 dark:bg-white/10 overflow-hidden">
        <div
          className={`h-full rounded-full ${barClass} transition-all duration-300`}
          style={{ width: `${resolvedPct}%` }}
        />
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`glass !rounded-[20px] p-3.5 w-full text-left active:scale-[0.985] transition-transform ${className}`.trim()}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={`glass !rounded-[20px] p-3.5 w-full min-w-0 ${className}`.trim()}>
      {content}
    </div>
  );
}
