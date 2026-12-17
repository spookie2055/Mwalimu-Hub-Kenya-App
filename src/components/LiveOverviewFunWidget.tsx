import { useEffect, useState } from 'react';
import { BookOpen, Brain, Lightbulb, RefreshCw, Sparkles } from 'lucide-react';
import { GlassCard, Pill } from './ui';
import { useLowData } from '../context/LowDataContext';

const DAILY_TIPS = [
  'Read each question carefully twice and underline action words like Compare, Explain, or Calculate.',
  'Spend 10 quiet minutes every evening reviewing notes you wrote in class today — memory sticks best before sleep.',
  'Practice 3 math problems daily rather than 20 the night before an exam.',
  'Teach a concept aloud to a friend or parent — if you can explain it simply, you have mastered it.',
  'Check rubrics before handing in an assignment: focus on neat working steps as well as final answers.',
];

const FUN_FACTS = [
  {
    tag: 'Kenyan Heritage',
    fact: 'Lake Turkana in northern Kenya is the world’s largest permanent desert lake and is home to the Koobi Fora fossil sites.',
  },
  {
    tag: 'Science & Math',
    fact: 'Honeybees build hexagonal cells because a 6-sided honeycomb stores the most honey using the least wax.',
  },
  {
    tag: 'Nature',
    fact: 'Baobab trees in coastal and eastern Kenya can live over 1,000 years and store thousands of litres of water inside their trunks.',
  },
  {
    tag: 'Space',
    fact: 'Light from the Sun takes about 8 minutes and 20 seconds to reach Kenya every morning.',
  },
  {
    tag: 'Kiswahili',
    fact: 'Kiswahili borrows mathematical and scholarly roots from Bantu grammar combined with coastal trade terms across East Africa.',
  },
];

const CBC_SNIPPETS = [
  {
    area: 'Critical Thinking',
    prompt: 'When solving word problems, write down what is Given, what is Asked, and the Unit before calculating.',
  },
  {
    area: 'Digital Literacy',
    prompt: 'Always cite sources when using online facts and verify measurements with at least two reliable examples.',
  },
  {
    area: 'Integrated Science',
    prompt: 'Fair scientific tests change only ONE variable at a time while keeping all other conditions constant.',
  },
  {
    area: 'Creative Arts',
    prompt: 'Rhythm in music follows fractions: a whole note splits cleanly into two halves, four quarters, or eighths.',
  },
];

const QUICK_CHALLENGES = [
  {
    q: 'If 3 exercise books cost KES 135, how much do 5 books cost?',
    a: 'KES 225 (KES 45 per book × 5)',
  },
  {
    q: 'Which gas in the air do plants absorb during photosynthesis?',
    a: 'Carbon dioxide (CO₂)',
  },
  {
    q: 'In Kiswahili, what is the plural of "kitabu"?',
    a: 'Vitabu',
  },
  {
    q: 'What is 15% of 200?',
    a: '30',
  },
];

// [11] Lively interactive Overview widget (tappable tiles, fun facts, snippets, daily tip)
// [3] Respects Data Saver and prefers-reduced-motion: pauses background rotation & live pulse
export function LiveOverviewFunWidget() {
  const { dataSaver, prefersReducedMotion } = useLowData();
  const daySeed = new Date().getDate();

  const [factIdx, setFactIdx] = useState(() => daySeed % FUN_FACTS.length);
  const [snippetIdx, setSnippetIdx] = useState(() => daySeed % CBC_SNIPPETS.length);
  const [challengeIdx, setChallengeIdx] = useState(() => daySeed % QUICK_CHALLENGES.length);
  const [showAnswer, setShowAnswer] = useState(false);

  const tip = DAILY_TIPS[daySeed % DAILY_TIPS.length];
  const activeFact = FUN_FACTS[factIdx];
  const activeSnippet = CBC_SNIPPETS[snippetIdx];
  const activeChallenge = QUICK_CHALLENGES[challengeIdx];

  const liveAnimationsAllowed = !dataSaver && !prefersReducedMotion;

  // Auto-cycle fun facts only when Data Saver is OFF & reduced motion is not set
  useEffect(() => {
    if (!liveAnimationsAllowed) return;
    const id = window.setInterval(() => {
      setFactIdx((prev) => (prev + 1) % FUN_FACTS.length);
    }, 12_000);
    return () => window.clearInterval(id);
  }, [liveAnimationsAllowed]);

  return (
    <section className="space-y-3" aria-label="Daily learning highlights">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
          <h2 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] font-[var(--font-head)]">
            Learning pulse
          </h2>
        </div>
        {liveAnimationsAllowed ? (
          <Pill tone="ee" className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[var(--mh-ee)] animate-ping" aria-hidden="true" />
            <span>Live</span>
          </Pill>
        ) : (
          <Pill tone="me">{dataSaver ? 'Data saver · tap tiles' : 'Interactive'}</Pill>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Tappable Fun Fact Card */}
        <GlassCard
          padding="md"
          className="space-y-2.5 cursor-pointer hover:border-[var(--mh-primary)]/40 transition-colors"
          onClick={() => setFactIdx((i) => (i + 1) % FUN_FACTS.length)}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--mh-primary)]">
              <Sparkles
                className={`h-3.5 w-3.5 ${liveAnimationsAllowed ? 'animate-pulse' : ''}`}
                aria-hidden="true"
              />
              <span>Fun fact · {activeFact.tag}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--mh-muted)]">
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Tap next</span>
            </span>
          </div>
          <p className="text-xs sm:text-sm font-semibold text-[var(--mh-text)] leading-relaxed">
            {activeFact.fact}
          </p>
        </GlassCard>

        {/* Daily Learning Tip */}
        <GlassCard padding="md" className="space-y-2.5 bg-gradient-to-br from-[#0029b7]/[0.06] to-transparent">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#b37000] dark:text-[#fbbf24]">
            <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Daily learning tip</span>
          </div>
          <p className="text-xs sm:text-sm font-semibold text-[var(--mh-text)] leading-relaxed">
            {tip}
          </p>
        </GlassCard>

        {/* Tappable CBC Educational Snippet */}
        <GlassCard
          padding="md"
          className="space-y-2.5 cursor-pointer hover:border-[var(--mh-ee)]/40 transition-colors"
          onClick={() => setSnippetIdx((i) => (i + 1) % CBC_SNIPPETS.length)}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--mh-ee)]">
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>CBC snippet · {activeSnippet.area}</span>
            </span>
            <span className="text-[11px] font-bold text-[var(--mh-muted)]">Tap to cycle</span>
          </div>
          <p className="text-xs sm:text-sm font-semibold text-[var(--mh-text)] leading-relaxed">
            {activeSnippet.prompt}
          </p>
        </GlassCard>

        {/* Interactive Brain Teaser Tile */}
        <GlassCard padding="md" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#6366f1]">
              <Brain className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Quick brain challenge</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setShowAnswer(false);
                setChallengeIdx((i) => (i + 1) % QUICK_CHALLENGES.length);
              }}
              className="text-[11px] font-bold text-[var(--mh-primary)]"
            >
              Next riddle
            </button>
          </div>
          <p className="text-xs sm:text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
            {activeChallenge.q}
          </p>
          <button
            type="button"
            onClick={() => setShowAnswer((v) => !v)}
            className="btn-tonal !min-h-[38px] !px-3.5 !text-xs"
          >
            {showAnswer ? activeChallenge.a : 'Tap to reveal answer'}
          </button>
        </GlassCard>
      </div>
    </section>
  );
}
