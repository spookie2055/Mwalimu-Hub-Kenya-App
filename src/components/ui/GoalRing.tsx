import type { ReactNode } from 'react';

interface GoalRingProps {
  /** Progress value between 0 and 100 */
  percent: number;
  /** Size in pixels of the ring SVG */
  size?: number;
  /** Stroke thickness in pixels */
  strokeWidth?: number;
  /** Primary figure shown centered inside the ring (e.g. "8/10" or "75%") */
  valueText: string;
  /** Tiny caption under valueText (e.g. "Complete" or "Today") */
  caption?: string;
  /** Optional small icon above the figure */
  icon?: ReactNode;
  /** Optional hex/CSS accent color; defaults to theme primary */
  accentColor?: string;
  className?: string;
}

/**
 * Animated circular progress ring inspired by warm, approachable learning trackers.
 */
export function GoalRing({
  percent,
  size = 112,
  strokeWidth = 9,
  valueText,
  caption,
  icon,
  accentColor = 'var(--mh-primary)',
  className = '',
}: GoalRingProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`.trim()}
      style={{ width: size, height: size }}
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90 overflow-visible"
        aria-hidden="true"
      >
        {/* Soft track */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(148, 184, 232, 0.30)"
          strokeWidth={strokeWidth}
        />
        {/* Animated progress arc */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={accentColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="mh-ring-arc"
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
        {icon && <div className="mb-0.5 leading-none">{icon}</div>}
        <span className="num font-[var(--font-head)] text-[17px] leading-tight font-extrabold text-[var(--mh-navy)]">
          {valueText}
        </span>
        {caption && (
          <span className="text-[11px] font-bold text-[var(--mh-muted)] leading-tight mt-0.5">
            {caption}
          </span>
        )}
      </div>
    </div>
  );
}
