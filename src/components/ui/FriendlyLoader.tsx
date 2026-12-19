import { useState } from 'react';
import { MASCOT_ASSETS } from '../../lib/mascotAssets';

interface FriendlyLoaderProps {
  /** Short welcoming message shown beneath the mascot */
  label?: string;
  /** Optional subtitle hint */
  subtitle?: string;
  /** Compact inline mode for lazy route transitions */
  compact?: boolean;
  className?: string;
}

/**
 * Cheerful animated mascot loader used for app splash and route transitions.
 * Gracefully falls back to a crisp inline SVG bird emblem if the image fails.
 */
export function FriendlyLoader({
  label = 'Getting things ready…',
  subtitle,
  compact = false,
  className = '',
}: FriendlyLoaderProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const imgSize = compact ? 'h-16 w-16 rounded-[20px]' : 'h-24 w-24 rounded-[28px]';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`flex flex-col items-center justify-center text-center ${
        compact ? 'py-8 px-4 gap-3' : 'py-2 px-2 gap-3.5'
      } ${className}`.trim()}
    >
      <div className="relative flex items-center justify-center">
        {/* Soft pulsing sky halo */}
        <span
          aria-hidden="true"
          className={`absolute -inset-2 rounded-full bg-gradient-to-tr from-sky-200/80 via-blue-100/70 to-amber-100/75 mh-halo-pulse`}
        />
        <div
          className={`relative ${imgSize} overflow-hidden bg-[#eaf4ff] border-2 border-white shadow-[0_12px_28px_-10px_rgba(37,99,235,0.28)] mh-float flex items-center justify-center`}
        >
          {!imgFailed ? (
            <img
              src={MASCOT_ASSETS.avatarWave}
              alt="Mwalimu Hub friendly mascot waving"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover select-none"
            />
          ) : (
            <svg
              viewBox="0 0 64 64"
              className="h-12 w-12 text-[var(--mh-primary)]"
              aria-hidden="true"
            >
              <circle cx="32" cy="34" r="18" fill="currentColor" opacity="0.18" />
              <circle cx="32" cy="33" r="15" fill="#38bdf8" />
              <ellipse cx="32" cy="38" rx="9" ry="8" fill="#ffffff" />
              <circle cx="27" cy="29" r="2.2" fill="#0f172a" />
              <circle cx="37" cy="29" r="2.2" fill="#0f172a" />
              <path d="M29 33l3 3.5 3-3.5z" fill="#f59e0b" />
              <path
                d="M20 35c5 4 19 4 24 0"
                stroke="#f59e0b"
                strokeWidth="4"
                strokeLinecap="round"
                fill="none"
              />
            </svg>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <p className="font-[var(--font-head)] text-[15px] font-extrabold text-[var(--mh-navy)]">
          {label}
        </p>
        {subtitle && (
          <p className="text-[12.5px] font-semibold text-[var(--mh-muted)] max-w-xs">
            {subtitle}
          </p>
        )}
      </div>

      {/* Friendly bouncing pastel dots */}
      <div className="flex items-center gap-1.5 pt-0.5" aria-hidden="true">
        <span className="h-2.5 w-2.5 rounded-full bg-[var(--mh-primary)] mh-loader-dot" />
        <span className="h-2.5 w-2.5 rounded-full bg-sky-400 mh-loader-dot mh-loader-dot-2" />
        <span className="h-2.5 w-2.5 rounded-full bg-[var(--mh-gold)] mh-loader-dot mh-loader-dot-3" />
      </div>
    </div>
  );
}
