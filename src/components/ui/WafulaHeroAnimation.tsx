import { useEffect, useRef, useState } from 'react';
import { MASCOT_ASSETS } from '../../lib/mascotAssets';
import { useWafulaMinimized } from '../../lib/wafulaPrefs';

export type WafulaHeroMood = 'morning' | 'afternoon' | 'evening';
export type WafulaHeroMoment = 'idle' | 'celebrating' | 'notification' | 'loading';

export interface WafulaHeroAnimationProps {
  /** Time-of-day warmth overlay (does not restart the video). */
  mood?: WafulaHeroMood;
  /** Subtle context-aware reaction without interrupting loop playback. */
  moment?: WafulaHeroMoment;
  /** Additional classes for outer absolute backdrop wrapper. */
  className?: string;
}

export const WAFULA_HERO_MEDIA = {
  webm: '/media/wafula-hero-loop.webm',
  mp4: '/media/wafula-hero-loop.mp4',
  poster: '/media/wafula-hero-poster.jpg',
} as const;

const MOOD_OVERLAY_CLASSES: Record<WafulaHeroMood, string> = {
  morning:
    'bg-[radial-gradient(circle_at_88%_18%,rgba(255,232,163,0.34),transparent_52%)]',
  afternoon:
    'bg-[radial-gradient(circle_at_86%_16%,rgba(186,230,253,0.22),transparent_50%)]',
  evening:
    'bg-[radial-gradient(circle_at_88%_24%,rgba(253,186,116,0.30),transparent_56%)]',
};

/**
 * Seamless, muted, inline-autoplaying Wafula hero animation rendered behind
 * the Mwalimu Hub welcome tile. Keeps the static poster mounted underneath
 * so phones and desktops never flash a black frame, respects
 * `prefers-reduced-motion`, pauses/hides when Wafula is minimized by the user,
 * and falls back gracefully if autoplay is blocked.
 */
export function WafulaHeroAnimation({
  mood = 'afternoon',
  moment = 'idle',
  className = '',
}: WafulaHeroAnimationProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { minimized } = useWafulaMinimized(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  // React live if the user toggles OS reduced-motion settings
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Ensure silent inline autoplay triggers cleanly on Android Chrome / iOS Safari
  useEffect(() => {
    const el = videoRef.current;
    if (minimized || reducedMotion || videoFailed) {
      if (el) el.pause();
      return;
    }
    if (!el) return;
    el.muted = true;
    const playAttempt = el.play();
    if (playAttempt && typeof playAttempt.catch === 'function') {
      playAttempt.catch(() => {
        // Autoplay blocked (e.g. strict battery saver): stay gracefully on static poster
        setVideoReady(false);
      });
    }
  }, [minimized, reducedMotion, videoFailed]);

  const showVideo = !minimized && !reducedMotion && !videoFailed;
  const posterSrc = posterFailed ? MASCOT_ASSETS.heroBanner : WAFULA_HERO_MEDIA.poster;

  return (
    <div
      aria-hidden="true"
      data-wafula-hero-mood={mood}
      data-wafula-hero-moment={moment}
      data-wafula-hero-minimized={minimized ? 'true' : 'false'}
      className={`absolute inset-0 overflow-hidden pointer-events-none select-none ${className}`.trim()}
    >
      {/* Always-mounted static poster eliminates black frames & serves as reduced-motion / error fallback */}
      <img
        src={posterSrc}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => {
          if (!posterFailed) setPosterFailed(true);
        }}
        className="absolute inset-0 h-full w-full object-cover object-[78%_52%] sm:object-[82%_45%]"
      />

      {/* Real muted seamless looping MP4 / WebM animation */}
      {showVideo && (
        <video
          ref={videoRef}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster={WAFULA_HERO_MEDIA.poster}
          disablePictureInPicture
          disableRemotePlayback
          onCanPlay={() => setVideoReady(true)}
          onPlaying={() => setVideoReady(true)}
          onError={() => {
            setVideoFailed(true);
            setVideoReady(false);
          }}
          className={`absolute inset-0 h-full w-full object-cover object-[78%_52%] sm:object-[82%_45%] transition-opacity duration-700 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <source src={WAFULA_HERO_MEDIA.webm} type="video/webm" />
          <source src={WAFULA_HERO_MEDIA.mp4} type="video/mp4" />
        </video>
      )}

      {/* Subtle atmospheric time-of-day glow (never restarts video) */}
      <div
        className={`absolute inset-0 transition-opacity duration-1000 ${MOOD_OVERLAY_CLASSES[mood]}`}
      />

      {/* Subtle context-aware aura for new notifications or celebratory moments */}
      {moment === 'celebrating' && (
        <div className="absolute right-4 top-2 h-28 w-28 rounded-full bg-amber-300/25 blur-2xl animate-pulse" />
      )}
      {moment === 'notification' && (
        <div className="absolute right-8 top-4 h-20 w-20 rounded-full bg-sky-300/25 blur-xl animate-pulse" />
      )}
      {moment === 'loading' && (
        <div className="absolute inset-0 bg-white/12 transition-opacity duration-500" />
      )}

      {/* Soft left-to-right sky scrim guaranteeing crisp contrast for greeting text & buttons */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#eaf4ff]/96 via-[#e9f4ff]/82 sm:via-[#e9f4ff]/52 to-transparent" />
    </div>
  );
}
