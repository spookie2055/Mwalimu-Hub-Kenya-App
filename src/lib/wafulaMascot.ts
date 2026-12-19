/**
 * Unified 12-state Wafula mascot controller.
 * Provides a single state contract so existing 3D bird assets can be upgraded
 * seamlessly to Rive/Lottie or richer animated rigs later without rewriting UI.
 */

export type WafulaMascotState =
  | 'idle'
  | 'greeting'
  | 'thinking'
  | 'listening'
  | 'explaining'
  | 'celebrating'
  | 'encouraging'
  | 'researching'
  | 'teacher_assistance'
  | 'discovery'
  | 'error'
  | 'goodbye';

export interface WafulaMascotSpec {
  state: WafulaMascotState;
  label: string;
  caption: string;
  assetKey: 'avatarWave' | 'emptyNest' | 'studyBuddy' | 'celebrateGift' | 'heroBanner';
  ringClass: string;
  badgeColorClass: string;
  badgeSymbol: string;
  motionClass: string;
  reducedMotionFallback: string;
}

export const WAFULA_MASCOT_STATES: readonly WafulaMascotState[] = [
  'idle',
  'greeting',
  'thinking',
  'listening',
  'explaining',
  'celebrating',
  'encouraging',
  'researching',
  'teacher_assistance',
  'discovery',
  'error',
  'goodbye',
] as const;

export const WAFULA_MASCOT_SPECS: Record<WafulaMascotState, WafulaMascotSpec> = {
  idle: {
    state: 'idle',
    label: 'Ready',
    caption: 'Wafula is ready to help.',
    assetKey: 'avatarWave',
    ringClass: 'from-[#38bdf8] via-[#2563eb] to-[#f59e0b]',
    badgeColorClass: 'bg-sky-500 text-white',
    badgeSymbol: '•',
    motionClass: '',
    reducedMotionFallback: 'opacity-100',
  },
  greeting: {
    state: 'greeting',
    label: 'Welcome!',
    caption: 'Habari! Ready to explore today?',
    assetKey: 'avatarWave',
    ringClass: 'from-[#38bdf8] via-[#0ea5e9] to-[#facc15]',
    badgeColorClass: 'bg-amber-400 text-slate-900',
    badgeSymbol: '✦',
    motionClass: 'mh-wave',
    reducedMotionFallback: 'opacity-100',
  },
  thinking: {
    state: 'thinking',
    label: 'Thinking…',
    caption: 'Working through your question carefully…',
    assetKey: 'studyBuddy',
    ringClass: 'from-[#60a5fa] via-[#2563eb] to-[#a78bfa]',
    badgeColorClass: 'bg-indigo-600 text-white',
    badgeSymbol: '…',
    motionClass: 'mh-halo-pulse',
    reducedMotionFallback: 'opacity-95',
  },
  listening: {
    state: 'listening',
    label: 'Listening',
    caption: 'Go ahead—I am listening.',
    assetKey: 'avatarWave',
    ringClass: 'from-[#22d3ee] via-[#0284c7] to-[#34d399]',
    badgeColorClass: 'bg-emerald-500 text-white',
    badgeSymbol: '◉',
    motionClass: 'mh-halo-pulse',
    reducedMotionFallback: 'opacity-100',
  },
  explaining: {
    state: 'explaining',
    label: 'Explaining',
    caption: 'Let us break this down step by step.',
    assetKey: 'emptyNest',
    ringClass: 'from-[#3b82f6] via-[#0284c7] to-[#fbbf24]',
    badgeColorClass: 'bg-blue-600 text-white',
    badgeSymbol: 'i',
    motionClass: 'wafula-bob',
    reducedMotionFallback: 'opacity-100',
  },
  celebrating: {
    state: 'celebrating',
    label: 'Milestone!',
    caption: 'Hongera! You unlocked a new learning milestone.',
    assetKey: 'celebrateGift',
    ringClass: 'from-[#fbbf24] via-[#f59e0b] to-[#38bdf8]',
    badgeColorClass: 'bg-amber-500 text-white',
    badgeSymbol: '★',
    motionClass: 'mh-float',
    reducedMotionFallback: 'opacity-100',
  },
  encouraging: {
    state: 'encouraging',
    label: 'Here for you',
    caption: 'Take it one step at a time—you are not alone.',
    assetKey: 'avatarWave',
    ringClass: 'from-[#34d399] via-[#38bdf8] to-[#fbbf24]',
    badgeColorClass: 'bg-teal-600 text-white',
    badgeSymbol: '♥',
    motionClass: 'wafula-bob',
    reducedMotionFallback: 'opacity-100',
  },
  researching: {
    state: 'researching',
    label: 'Researching',
    caption: 'Checking approved notes and reliable sources…',
    assetKey: 'emptyNest',
    ringClass: 'from-[#0ea5e9] via-[#1d4ed8] to-[#f59e0b]',
    badgeColorClass: 'bg-sky-600 text-white',
    badgeSymbol: '⌕',
    motionClass: 'mh-halo-pulse',
    reducedMotionFallback: 'opacity-95',
  },
  teacher_assistance: {
    state: 'teacher_assistance',
    label: 'Teacher Mode',
    caption: 'Drafting CBC-aligned teaching materials for review.',
    assetKey: 'studyBuddy',
    ringClass: 'from-[#1e40af] via-[#0284c7] to-[#eab308]',
    badgeColorClass: 'bg-[#0d1b5e] text-white',
    badgeSymbol: '✎',
    motionClass: 'wafula-bob',
    reducedMotionFallback: 'opacity-100',
  },
  discovery: {
    state: 'discovery',
    label: 'Discovery!',
    caption: 'Look what we found for your topic!',
    assetKey: 'celebrateGift',
    ringClass: 'from-[#38bdf8] via-[#22c55e] to-[#facc15]',
    badgeColorClass: 'bg-emerald-600 text-white',
    badgeSymbol: '!',
    motionClass: 'mh-float',
    reducedMotionFallback: 'opacity-100',
  },
  error: {
    state: 'error',
    label: 'Paused',
    caption: 'Something interrupted that request. Let us try again.',
    assetKey: 'avatarWave',
    ringClass: 'from-[#f87171] via-[#ef4444] to-[#fbbf24]',
    badgeColorClass: 'bg-rose-600 text-white',
    badgeSymbol: '!',
    motionClass: '',
    reducedMotionFallback: 'opacity-100',
  },
  goodbye: {
    state: 'goodbye',
    label: 'See you soon!',
    caption: 'Great session—rest well and come back anytime.',
    assetKey: 'avatarWave',
    ringClass: 'from-[#60a5fa] via-[#38bdf8] to-[#facc15]',
    badgeColorClass: 'bg-sky-500 text-white',
    badgeSymbol: '→',
    motionClass: 'mh-wave',
    reducedMotionFallback: 'opacity-100',
  },
};

export function resolveWafulaMascotSpec(
  state?: WafulaMascotState,
  legacyPose: 'wave' | 'read' = 'wave'
): WafulaMascotSpec {
  if (state && WAFULA_MASCOT_SPECS[state]) {
    return WAFULA_MASCOT_SPECS[state];
  }
  return legacyPose === 'read' ? WAFULA_MASCOT_SPECS.explaining : WAFULA_MASCOT_SPECS.idle;
}

/**
 * Placeholder renderer adapter contract for swapping in Rive/Lottie rigs later
 * without changing any screen or workspace component.
 */
export type WafulaRendererKind = 'illustrated_bird' | 'rive_future' | 'lottie_future';
export const ACTIVE_WAFULA_RENDERER: WafulaRendererKind = 'illustrated_bird';
