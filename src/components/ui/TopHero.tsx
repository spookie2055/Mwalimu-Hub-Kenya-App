import { type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { SchoolBadge } from '../brand/SchoolBadge';
import { MaterialSymbol } from './MaterialSymbol';
import {
  WafulaHeroAnimation,
  type WafulaHeroMoment,
  type WafulaHeroMood,
} from './WafulaHeroAnimation';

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
  /** Subtle context-aware reaction for the live Wafula animation without restarting playback */
  moment?: WafulaHeroMoment;
}

function getTimeContext(): { greeting: string; mood: WafulaHeroMood } {
  const hour = new Date().getHours();
  if (hour < 12) return { greeting: 'Good morning', mood: 'morning' };
  if (hour < 17) return { greeting: 'Good afternoon', mood: 'afternoon' };
  return { greeting: 'Good evening', mood: 'evening' };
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
  moment = 'idle',
}: TopHeroProps) {
  const { greeting, mood } = getTimeContext();

  return (
    <header className="px-2.5 sm:px-3.5 lg:px-4 pt-2 sm:pt-2.5 print:hidden">
      <div className="max-w-[1440px] mx-auto relative overflow-hidden rounded-[20px] sm:rounded-[22px] bg-gradient-to-br from-[#d9eeff] via-[#e8f4ff] to-[#f4f9ff] border border-white/90 shadow-[0_10px_28px_-16px_rgba(30,64,145,0.18),inset_0_1px_0_rgba(255,255,255,0.95)] min-h-[120px] sm:min-h-[138px] flex flex-col justify-between">
        {/* Live muted seamless autoplay Wafula hero scene with poster, reduced-motion & contrast scrim */}
        <WafulaHeroAnimation mood={mood} moment={moment} />

        {/* Top control row (school badge + actions) */}
        <div className="relative z-10 flex items-center justify-between gap-2 px-3 sm:px-4 pt-2.5 sm:pt-3">
          <div className="inline-flex items-center gap-1.5 min-w-0 rounded-full bg-white/82 backdrop-blur-md pl-1 pr-2.5 py-0.5 border border-white/90 shadow-[0_4px_12px_-6px_rgba(30,64,145,0.18)]">
            <SchoolBadge
              size={24}
              badge={schoolBadgeUrl}
              name={schoolName}
              initials={schoolInitials}
            />
            <span className="text-[11.5px] font-extrabold font-[var(--font-head)] text-[var(--mh-navy)] truncate max-w-[130px] min-[380px]:max-w-[175px] sm:max-w-[260px]">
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
                className="relative min-h-[36px] min-w-[36px] h-9 w-9 rounded-full bg-white/88 hover:bg-white text-[var(--mh-navy)] border border-white shadow-[0_4px_14px_-6px_rgba(30,64,145,0.22)] inline-flex items-center justify-center mh-bounce-tap"
              >
                <MaterialSymbol name="notifications" size={19} />
                {unreadCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[var(--mh-gold)] ring-2 ring-white shadow-[0_0_8px_rgba(var(--mh-gold-rgb),0.8)]"
                  />
                )}
              </button>
            )}

            {onMenuClick && (
              <button
                type="button"
                onClick={onMenuClick}
                aria-label="More options"
                className="min-h-[36px] min-w-[36px] h-9 w-9 rounded-full bg-white/88 hover:bg-white text-[var(--mh-navy)] border border-white shadow-[0_4px_14px_-6px_rgba(30,64,145,0.22)] inline-flex items-center justify-center mh-bounce-tap"
              >
                <MaterialSymbol name="more_vert" size={19} />
              </button>
            )}
          </div>
        </div>

        {/* Main friendly greeting */}
        <div className="relative z-10 px-3 sm:px-5 pb-3 pt-1.5 max-w-[88%] min-[400px]:max-w-[74%] sm:max-w-[60%]">
          <h1 className="font-[var(--font-head)] text-[clamp(1.1rem,3.6vw,1.5rem)] leading-[1.15] font-extrabold text-[var(--mh-navy)] tracking-tight break-words">
            {greeting},{' '}
            <span className="text-[var(--mh-primary)]">{firstName}!</span>{' '}
            <span aria-hidden="true" className="mh-wave text-[18px] sm:text-[21px] align-baseline">
              👋
            </span>
          </h1>
          <p className="text-[12px] sm:text-[13px] font-bold text-[#3a4f78] mt-0.5 leading-snug line-clamp-1">
            {subtitle}
          </p>

          {ctaLabel && onCtaClick && (
            <button
              type="button"
              onClick={onCtaClick}
              className="mt-2 btn-primary !min-h-[34px] !rounded-full !px-4 !text-[12px] shadow-[0_8px_20px_-8px_rgba(var(--mh-primary-rgb),0.45)] mh-bounce-tap"
            >
              <span>{ctaLabel}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
