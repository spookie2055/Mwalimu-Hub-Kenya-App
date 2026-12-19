import { useState, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { MASCOT_ASSETS } from '../../lib/mascotAssets';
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
  /** Optional friendly action button inside the hero banner */
  ctaLabel?: string;
  onCtaClick?: () => void;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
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
  ctaLabel,
  onCtaClick,
}: TopHeroProps) {
  const [bannerFailed, setBannerFailed] = useState(false);
  const greeting = getTimeGreeting();

  return (
    <header className="px-3 sm:px-5 pt-3 sm:pt-4 print:hidden">
      <div className="max-w-6xl mx-auto relative overflow-hidden rounded-[28px] sm:rounded-[32px] bg-gradient-to-br from-[#d9eeff] via-[#e8f4ff] to-[#f4f9ff] border border-white/90 shadow-[0_14px_34px_-16px_rgba(30,64,145,0.22),inset_0_1px_0_rgba(255,255,255,0.95)] min-h-[168px] sm:min-h-[196px] flex flex-col justify-between mh-pop-in">
        {/* Friendly 3D cartoon mascot banner backdrop */}
        {!bannerFailed && (
          <img
            src={MASCOT_ASSETS.heroBanner}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setBannerFailed(true)}
            className="absolute inset-0 h-full w-full object-cover object-[78%_52%] sm:object-[82%_45%] select-none pointer-events-none"
          />
        )}

        {/* Soft left-to-right sky scrim to guarantee crisp text contrast on every screen width */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none bg-gradient-to-r from-[#eaf4ff]/96 via-[#e9f4ff]/82 sm:via-[#e9f4ff]/52 to-transparent"
        />

        {/* Top control row (school badge + actions) */}
        <div className="relative z-10 flex items-center justify-between gap-2 px-4 sm:px-6 pt-3.5 sm:pt-4">
          <div className="inline-flex items-center gap-2 min-w-0 rounded-full bg-white/82 backdrop-blur-md pl-1 pr-3 py-1 border border-white/90 shadow-[0_4px_12px_-6px_rgba(30,64,145,0.18)]">
            <SchoolBadge
              size={28}
              badge={schoolBadgeUrl}
              name={schoolName}
              initials={schoolInitials}
            />
            <span className="text-[12px] font-extrabold font-[var(--font-head)] text-[var(--mh-navy)] truncate max-w-[160px] sm:max-w-[240px]">
              {schoolName}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {rightExtra}

            {onBellClick && (
              <button
                type="button"
                onClick={onBellClick}
                aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
                className="relative min-h-[44px] min-w-[44px] rounded-full bg-white/88 hover:bg-white text-[var(--mh-navy)] border border-white shadow-[0_4px_14px_-6px_rgba(30,64,145,0.22)] inline-flex items-center justify-center mh-bounce-tap"
              >
                <MaterialSymbol name="notifications" size={22} />
                {unreadCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 right-2 h-2.5 w-2.5 rounded-full bg-[var(--mh-gold)] ring-2 ring-white shadow-[0_0_8px_rgba(var(--mh-gold-rgb),0.8)]"
                  />
                )}
              </button>
            )}

            {onMenuClick && (
              <button
                type="button"
                onClick={onMenuClick}
                aria-label="More options"
                className="min-h-[44px] min-w-[44px] rounded-full bg-white/88 hover:bg-white text-[var(--mh-navy)] border border-white shadow-[0_4px_14px_-6px_rgba(30,64,145,0.22)] inline-flex items-center justify-center mh-bounce-tap"
              >
                <MaterialSymbol name="more_vert" size={22} />
              </button>
            )}
          </div>
        </div>

        {/* Main friendly greeting */}
        <div className="relative z-10 px-4 sm:px-7 pb-5 pt-3 max-w-[68%] sm:max-w-[56%]">
          <h1 className="font-[var(--font-head)] text-[22px] sm:text-[30px] leading-[1.15] font-extrabold text-[var(--mh-navy)] tracking-tight">
            {greeting},{' '}
            <span className="text-[var(--mh-primary)]">{firstName}!</span>{' '}
            <span aria-hidden="true" className="mh-wave text-[20px] sm:text-[26px] align-baseline">
              👋
            </span>
          </h1>
          <p className="text-[13px] sm:text-[14.5px] font-bold text-[#3a4f78] mt-1.5 leading-snug line-clamp-2">
            {subtitle}
          </p>

          {ctaLabel && onCtaClick && (
            <button
              type="button"
              onClick={onCtaClick}
              className="mt-3.5 btn-primary !min-h-[44px] !rounded-full !px-5 !text-[13.5px] shadow-[0_8px_20px_-8px_rgba(var(--mh-primary-rgb),0.45)] mh-bounce-tap"
            >
              <span>{ctaLabel}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
