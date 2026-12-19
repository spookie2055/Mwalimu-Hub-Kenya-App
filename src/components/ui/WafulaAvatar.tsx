import { useState } from 'react';
import { MASCOT_ASSETS } from '../../lib/mascotAssets';
import {
  resolveWafulaMascotSpec,
  type WafulaMascotState,
} from '../../lib/wafulaMascot';

interface WafulaAvatarProps {
  /** Pixel size (width & height) */
  size?: number;
  /** Legacy pose support: 'wave' (default waving bird) or 'read' (perched on books) */
  pose?: 'wave' | 'read';
  /** Unified 12-state mascot controller state */
  state?: WafulaMascotState;
  /** Show compact state badge on corner when using explicit mascot state */
  showStateBadge?: boolean;
  /** Gentle bob animation while Wafula is active or speaking */
  animated?: boolean;
  className?: string;
}

/**
 * Official Wafula the Bird avatar component used across guided tours,
 * coaching notices, career guidance, loaders, navigation chrome, and the
 * full Wafula AI workspace (supporting all 12 unified mascot states).
 */
export function WafulaAvatar({
  size = 56,
  pose = 'wave',
  state,
  showStateBadge = false,
  animated = false,
  className = '',
}: WafulaAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const spec = resolveWafulaMascotSpec(state, pose);
  const src = state ? MASCOT_ASSETS[spec.assetKey] : pose === 'read' ? MASCOT_ASSETS.emptyNest : MASCOT_ASSETS.avatarWave;
  const motionClass = state
    ? `motion-safe:${spec.motionClass || (animated ? 'wafula-bob' : '')}`
    : animated
      ? 'wafula-bob'
      : '';
  const badgeSize = Math.max(16, Math.round(size * 0.28));

  return (
    <div
      style={{ width: size, height: size }}
      data-wafula-state={spec.state}
      title={state ? `Wafula — ${spec.label}: ${spec.caption}` : 'Wafula the bird'}
      className={`relative rounded-full bg-gradient-to-br ${spec.ringClass} p-[2.5px] shrink-0 shadow-[0_8px_20px_-8px_rgba(37,99,235,0.34)] ${motionClass} ${className}`.trim()}
    >
      <div className="h-full w-full rounded-full bg-[#eaf4ff] border border-white flex items-center justify-center overflow-hidden">
        {!imgFailed ? (
          <img
            src={src}
            alt={`Wafula the bird — ${spec.label}`}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover select-none"
          />
        ) : (
          <svg
            viewBox="0 0 64 64"
            className="h-[88%] w-[88%]"
            aria-label="Wafula the bird"
          >
            <circle cx="32" cy="32" r="30" fill="#eaf4ff" />
            <ellipse cx="32" cy="36" rx="17" ry="16" fill="#2f8df5" />
            <ellipse cx="32" cy="41" rx="10" ry="9" fill="#ffffff" />
            <path d="M18 24c4-6 24-6 28 0" stroke="#7c5338" strokeWidth="5" fill="none" strokeLinecap="round" />
            <circle cx="25" cy="22" r="4.5" fill="#9ca3af" stroke="#5b3a24" strokeWidth="2" />
            <circle cx="39" cy="22" r="4.5" fill="#9ca3af" stroke="#5b3a24" strokeWidth="2" />
            <circle cx="26" cy="31" r="2.2" fill="#0f172a" />
            <circle cx="38" cy="31" r="2.2" fill="#0f172a" />
            <path d="M29 34l3 4 3-4z" fill="#f59e0b" />
            <path d="M19 39c6 4 20 4 26 0" stroke="#eab308" strokeWidth="4.5" strokeLinecap="round" fill="none" />
            <path d="M36 41v8" stroke="#eab308" strokeWidth="4.5" strokeLinecap="round" />
          </svg>
        )}
      </div>

      {showStateBadge && (
        <span
          style={{ width: badgeSize, height: badgeSize, fontSize: Math.max(9, Math.round(badgeSize * 0.56)) }}
          aria-hidden="true"
          className={`absolute -right-0.5 -bottom-0.5 rounded-full border-2 border-white flex items-center justify-center font-extrabold leading-none shadow-sm ${spec.badgeColorClass}`}
        >
          {spec.badgeSymbol}
        </span>
      )}
    </div>
  );
}
