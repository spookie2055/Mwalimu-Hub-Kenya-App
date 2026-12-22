import {
  resolveWafulaMascotSpec,
  type WafulaMascotState,
} from '../../lib/wafulaMascot';
import { WafulaBirdRig, type WafulaRigStateInput } from './WafulaBirdRig';

interface WafulaAvatarProps {
  /** Pixel size (width & height) */
  size?: number;
  /** Legacy pose support: 'wave' (default waving bird) or 'read' (explaining/reading) */
  pose?: 'wave' | 'read';
  /** Unified 12-state mascot controller state (plus friendly aliases) */
  state?: WafulaRigStateInput;
  /** Show compact state badge on corner when using explicit mascot state */
  showStateBadge?: boolean;
  /** Gentle bob animation while Wafula is active or speaking */
  animated?: boolean;
  /** Pause continuous rig animations (e.g. minimized static launcher) */
  paused?: boolean;
  className?: string;
}

/**
 * Official Wafula the Bird avatar component used across guided tours,
 * coaching notices, career guidance, loaders, navigation chrome, and the
 * full Wafula AI workspace — powered by a single continuous animated bird rig.
 */
export function WafulaAvatar({
  size = 56,
  pose = 'wave',
  state,
  showStateBadge = false,
  animated = false,
  paused = false,
  className = '',
}: WafulaAvatarProps) {
  const mappedLegacyState: WafulaMascotState | undefined =
    state === 'speaking'
      ? 'explaining'
      : state === 'teaching'
        ? 'teacher_assistance'
        : state === 'success'
          ? 'celebrating'
          : state === 'encouragement'
            ? 'encouraging'
            : state === 'loading'
              ? 'researching'
              : state;
  const spec = resolveWafulaMascotSpec(mappedLegacyState, pose);
  const activeRigState: WafulaRigStateInput = state ?? (pose === 'read' ? 'explaining' : 'idle');
  const badgeSize = Math.max(16, Math.round(size * 0.28));

  return (
    <div
      style={{ width: size, height: size }}
      data-wafula-state={spec.state}
      title={state ? `Wafula — ${spec.label}: ${spec.caption}` : 'Wafula the bird'}
      className={`relative rounded-full bg-gradient-to-br ${spec.ringClass} p-[2.5px] shrink-0 shadow-[0_8px_20px_-8px_rgba(37,99,235,0.34)] ${className}`.trim()}
    >
      <div className="h-full w-full rounded-full bg-[#eaf4ff] border border-white flex items-center justify-center overflow-hidden">
        <WafulaBirdRig state={activeRigState} paused={paused && !animated} />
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
