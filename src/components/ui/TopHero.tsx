import type { ReactNode } from 'react';
import { SchoolBadge } from '../brand/SchoolBadge';
import { MaterialSymbol } from './MaterialSymbol';

interface TopHeroProps {
  firstName: string;
  subtitle: string;
  schoolName: string;
  schoolInitials: string;
  schoolBadgeUrl?: string | null;
  unreadCount?: number;
  onBellClick?: () => void;
  onMenuClick?: () => void;
  rightExtra?: ReactNode;
}

export function TopHero({
  firstName,
  subtitle,
  schoolName,
  schoolInitials,
  schoolBadgeUrl,
  unreadCount = 0,
  onBellClick,
  onMenuClick,
  rightExtra,
}: TopHeroProps) {
  return (
    <header className="hero print:hidden">
      <div className="max-w-6xl mx-auto">

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <div className="shrink-0 rounded-full ring-2 ring-white/90 p-0.5 bg-white/15">
              <SchoolBadge
                size={44}
                badge={schoolBadgeUrl}
                name={schoolName}
                initials={schoolInitials}
              />
            </div>

            <div className="min-w-0 flex-1">
              <h1 className="font-[var(--font-head)] text-[24px] leading-tight font-extrabold text-white truncate">
                Hello, {firstName}
              </h1>
              <p className="text-[13.5px] font-semibold text-white/80 truncate mt-0.5">
                {subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {rightExtra}

            {onBellClick && (
              <button
                type="button"
                onClick={onBellClick}
                aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
                className="relative min-h-[48px] min-w-[48px] rounded-full bg-white/14 text-white inline-flex items-center justify-center active:scale-95 transition-transform"
              >
                <MaterialSymbol name="notifications" size={24} />
                {unreadCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2.5 right-2.5 h-2.5 w-2.5 rounded-full bg-[var(--mh-gold)] ring-2 ring-[var(--mh-navy)]"
                  />
                )}
              </button>
            )}

            {onMenuClick && (
              <button
                type="button"
                onClick={onMenuClick}
                aria-label="More options"
                className="min-h-[48px] min-w-[44px] -mr-2 rounded-full text-white inline-flex items-center justify-center active:scale-95 transition-transform"
              >
                <MaterialSymbol name="more_vert" size={24} />
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
