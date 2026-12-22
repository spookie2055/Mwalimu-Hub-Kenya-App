import type { WafulaMascotState } from '../../lib/wafulaMascot';

export type WafulaRigStateInput =
  | WafulaMascotState
  | 'speaking'
  | 'teaching'
  | 'success'
  | 'encouragement'
  | 'loading';

function normalizeState(input: WafulaRigStateInput | undefined): WafulaMascotState {
  switch (input) {
    case 'speaking':
      return 'explaining';
    case 'teaching':
      return 'teacher_assistance';
    case 'success':
      return 'celebrating';
    case 'encouragement':
      return 'encouraging';
    case 'loading':
      return 'researching';
    case undefined:
      return 'idle';
    default:
      return input;
  }
}

interface WafulaBirdRigProps {
  state?: WafulaRigStateInput;
  /** Force static pose (used when minimized launcher is rendered or motion paused) */
  paused?: boolean;
  className?: string;
}

/**
 * Single coherent, continuous animated 2D rigged Wafula the Bird character.
 * Replaces static JPEG photo swapping so Wafula keeps the same proportions,
 * explorer goggles/cap, scarf, and royal-blue plumage across every state.
 */
export function WafulaBirdRig({
  state = 'idle',
  paused = false,
  className = '',
}: WafulaBirdRigProps) {
  const s = normalizeState(state);
  const anim = !paused;

  const isWaving = s === 'greeting' || s === 'goodbye';
  const isSpeaking = s === 'explaining' || s === 'teacher_assistance';
  const isThinking = s === 'thinking';
  const isResearching = s === 'researching';
  const isCelebrating = s === 'celebrating' || s === 'discovery';
  const isEncouraging = s === 'encouraging';
  const isListening = s === 'listening';
  const isError = s === 'error';
  const isTeaching = s === 'teacher_assistance';

  const bodyAnimClass = !anim
    ? ''
    : isCelebrating
      ? 'wafula-rig-hop'
      : isResearching || isEncouraging
        ? 'wafula-rig-bob'
        : 'wafula-rig-breathe';

  const headAnimClass = !anim
    ? ''
    : isThinking || isListening || isError
      ? 'wafula-rig-tilt'
      : '';

  const rightWingClass = !anim
    ? ''
    : isWaving
      ? 'wafula-rig-wave'
      : isSpeaking || isCelebrating
        ? 'wafula-rig-gesture'
        : '';

  return (
    <svg
      viewBox="0 0 100 100"
      className={`w-full h-full select-none ${className}`.trim()}
      role="img"
      aria-label={`Wafula the bird — ${s}`}
      data-wafula-rig-state={s}
    >
      <defs>
        <linearGradient id="wafulaSkyBg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={isError ? '#fff1f2' : isCelebrating ? '#fef9c3' : '#e0f2fe'} />
          <stop offset="100%" stopColor={isError ? '#ffe4e6' : isEncouraging ? '#ccfbf1' : '#dbeafe'} />
        </linearGradient>
        <linearGradient id="wafulaBodyGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="52%" stopColor="#1d4ed8" />
          <stop offset="100%" stopColor="#0f2f8f" />
        </linearGradient>
        <linearGradient id="wafulaScarfGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
      </defs>

      {/* Soft sky disc */}
      <circle cx="50" cy="50" r="49" fill="url(#wafulaSkyBg)" />

      {/* Subtle ambient sparkles on celebrating / discovery */}
      {isCelebrating && (
        <g className={anim ? 'wafula-rig-sparkle' : ''}>
          <path d="M18 24l2-5 2 5 5 2-5 2-2 5-2-5-5-2z" fill="#f59e0b" />
          <path d="M81 20l1.6-4 1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6z" fill="#0ea5e9" />
          <circle cx="24" cy="40" r="2.2" fill="#eab308" />
          <circle cx="84" cy="39" r="2" fill="#22c55e" />
        </g>
      )}

      {/* Encouraging warm heart glow */}
      {isEncouraging && (
        <g className={anim ? 'wafula-rig-bob' : ''}>
          <path
            d="M80 28c-1.8-2.4-5.4-1.8-5.6 1.2-.2 2.4 2.5 4.4 5.6 6.8 3.1-2.4 5.8-4.4 5.6-6.8-.2-3-3.8-3.6-5.6-1.2z"
            fill="#14b8a6"
          />
        </g>
      )}

      {/* Ground shadow */}
      <ellipse cx="50" cy="91" rx="22" ry="4.5" fill="rgba(15,47,143,0.14)" />

      {/* Feet */}
      <g fill="#f59e0b" stroke="#b45309" strokeWidth="1">
        <path d="M36 86c0-2 3-3 6-2l1 4c-3 1-7 1-7-2z" />
        <path d="M58 86c0-2 3-3 6-2l1 4c-3 1-7 1-7-2z" />
      </g>

      {/* Animated body group */}
      <g className={bodyAnimClass}>
        {/* Left wing (tucked or holding teaching book) */}
        <path
          d={
            isTeaching || isResearching
              ? 'M29 56c-10 2-14 11-10 17 4 5 11 4 15-3z'
              : 'M28 54c-9 5-10 16-5 21 5 4 11 1 13-7z'
          }
          fill="#0c4a6e"
        />

        {/* Tail tuft */}
        <path d="M24 72c-7-1-10 4-7 8 4 2 9 0 11-4z" fill="#1e40af" />

        {/* Plump main torso */}
        <ellipse cx="50" cy="64" rx="24" ry="24" fill="url(#wafulaBodyGrad)" />

        {/* Soft cream belly patch */}
        <ellipse cx="50" cy="69" rx="15" ry="15.5" fill="#f8fafc" opacity="0.96" />

        {/* Gold Mwalimu Hub explorer scarf */}
        <path
          d="M31 54c11 6 27 6 38 0 2 3 1 7-1 8-12 6-24 6-36 0-2-1-3-5-1-8z"
          fill="url(#wafulaScarfGrad)"
          stroke="#b45309"
          strokeWidth="1"
        />
        <path d="M56 59l4 15-7 1-3-14z" fill="#eab308" stroke="#b45309" strokeWidth="1" />

        {/* Right wing (waving/gesturing pivot at 72,58) */}
        <g className={rightWingClass}>
          <path
            d={
              isWaving
                ? 'M70 55c11-9 18-16 14-21-4-4-11 2-17 12z'
                : isCelebrating
                  ? 'M70 54c11-7 17-13 15-19-4-3-11 2-18 11z'
                  : 'M71 54c9 5 10 16 5 21-5 4-11 1-13-7z'
            }
            fill="#1e3a8a"
            stroke="#0f2f8f"
            strokeWidth="1"
          />
        </g>

        {/* Teacher prop: miniature open book */}
        {isTeaching && (
          <g transform="translate(10,59) rotate(-8)">
            <rect x="0" y="0" width="16" height="12" rx="2" fill="#0d1b5e" />
            <rect x="2" y="1.5" width="5.5" height="9" rx="0.8" fill="#fef3c7" />
            <rect x="8.5" y="1.5" width="5.5" height="9" rx="0.8" fill="#ffffff" />
            <line x1="3.2" y1="4" x2="6.4" y2="4" stroke="#94a3b8" strokeWidth="0.9" />
            <line x1="3.2" y1="6.5" x2="6.4" y2="6.5" stroke="#94a3b8" strokeWidth="0.9" />
            <line x1="9.6" y1="4" x2="12.8" y2="4" stroke="#94a3b8" strokeWidth="0.9" />
          </g>
        )}

        {/* Research prop: subtle magnifying glass */}
        {isResearching && (
          <g transform="translate(14,58)">
            <line x1="11" y1="11" x2="17" y2="17" stroke="#78350f" strokeWidth="2.6" strokeLinecap="round" />
            <circle cx="7.5" cy="7.5" r="6" fill="rgba(186,230,253,0.75)" stroke="#0d1b5e" strokeWidth="2.2" />
            <path d="M5 5.5a3 3 0 0 1 3.5-1" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" fill="none" />
          </g>
        )}

        {/* Head group */}
        <g className={headAnimClass}>
          {/* Head sphere */}
          <ellipse cx="50" cy="40" rx="22" ry="19.5" fill="url(#wafulaBodyGrad)" />

          {/* Cheek highlight ovals */}
          <ellipse cx="35" cy="46" rx="4.2" ry="2.4" fill="#fb7185" opacity={isCelebrating || isEncouraging ? 0.55 : 0.28} />
          <ellipse cx="65" cy="46" rx="4.2" ry="2.4" fill="#fb7185" opacity={isCelebrating || isEncouraging ? 0.55 : 0.28} />

          {/* Explorer brown leather cap & goggles strap */}
          <path
            d="M28 33c3-14 41-14 44 0-12-4-32-4-44 0z"
            fill="#7c5338"
            stroke="#5b3a24"
            strokeWidth="1.2"
          />
          <rect x="29" y="29" width="42" height="5" rx="2.5" fill="#5b3a24" />
          {/* Left & right goggle lenses */}
          <circle cx="40" cy="27.5" r="6.8" fill="#cbd5e1" stroke="#5b3a24" strokeWidth="2.2" />
          <circle cx="40" cy="27.5" r="4.6" fill="#93c5fd" />
          <path d="M37.5 25.5a2.6 2.6 0 0 1 3.5 0" stroke="#ffffff" strokeWidth="1.3" strokeLinecap="round" fill="none" />
          <circle cx="60" cy="27.5" r="6.8" fill="#cbd5e1" stroke="#5b3a24" strokeWidth="2.2" />
          <circle cx="60" cy="27.5" r="4.6" fill="#93c5fd" />
          <path d="M57.5 25.5a2.6 2.6 0 0 1 3.5 0" stroke="#ffffff" strokeWidth="1.3" strokeLinecap="round" fill="none" />

          {/* Eyes (with continuous natural blink) */}
          <g className={anim && !isError ? 'wafula-rig-blink' : ''}>
            {/* White sclera */}
            <circle cx="40" cy="41.5" r="6.1" fill="#ffffff" />
            <circle cx="60" cy="41.5" r="6.1" fill="#ffffff" />
            {/* Pupils */}
            <circle
              cx={isThinking ? 41.8 : isResearching ? 38.6 : 40}
              cy={isThinking ? 39.8 : 41.8}
              r="3.3"
              fill="#0f172a"
            />
            <circle
              cx={isThinking ? 61.8 : isResearching ? 58.6 : 60}
              cy={isThinking ? 39.8 : 41.8}
              r="3.3"
              fill="#0f172a"
            />
            {/* Eye shine */}
            <circle cx="41.4" cy="40.3" r="1.2" fill="#ffffff" />
            <circle cx="61.4" cy="40.3" r="1.2" fill="#ffffff" />
          </g>

          {/* Subtle brow expression for error / listening */}
          {isError && (
            <g stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round">
              <line x1="35" y1="35" x2="43" y2="37" />
              <line x1="65" y1="35" x2="57" y2="37" />
            </g>
          )}

          {/* Beak (upper + animated lower jaw when speaking/explaining) */}
          <path d="M44 47.5Q50 44.5 56 47.5L50 54.5z" fill="#f59e0b" stroke="#b45309" strokeWidth="0.9" />
          <g className={anim && isSpeaking ? 'wafula-rig-beak' : ''}>
            <path d="M46.5 49.5Q50 55.2 53.5 49.5z" fill="#d97706" />
          </g>
        </g>
      </g>

      {/* Thinking floating dots */}
      {isThinking && (
        <g transform="translate(71, 14)">
          <rect x="0" y="0" width="21" height="11" rx="5.5" fill="#ffffff" stroke="#c7d2fe" strokeWidth="1.2" />
          <circle cx="5.5" cy="5.5" r="1.6" fill="#4f46e5" className={anim ? 'wafula-rig-dot-1' : ''} />
          <circle cx="10.5" cy="5.5" r="1.6" fill="#4f46e5" className={anim ? 'wafula-rig-dot-2' : ''} />
          <circle cx="15.5" cy="5.5" r="1.6" fill="#4f46e5" className={anim ? 'wafula-rig-dot-3' : ''} />
        </g>
      )}

      {/* Listening pulse arcs */}
      {isListening && (
        <g stroke="#10b981" strokeWidth="2" strokeLinecap="round" fill="none" className={anim ? 'wafula-rig-sparkle' : ''}>
          <path d="M77 35a7 7 0 0 1 0 11" />
          <path d="M82 32a12 12 0 0 1 0 17" opacity="0.65" />
        </g>
      )}

      {/* Discovery lightbulb indicator */}
      {s === 'discovery' && (
        <g transform="translate(74, 10)" className={anim ? 'wafula-rig-sparkle' : ''}>
          <circle cx="7" cy="7" r="6" fill="#fef08a" stroke="#ca8a04" strokeWidth="1.4" />
          <rect x="4.8" y="12.5" width="4.4" height="3" rx="1" fill="#64748b" />
        </g>
      )}
    </svg>
  );
}
