import { useMemo, useState } from 'react';
import { BookOpen, Compass, LifeBuoy, Play, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router';
import { triggerWafulaTourReplay } from '../../components/WafulaTour';
import { ProductLogo } from '../../components/brand/ProductLogo';
import { Chip, GlassCard, Pill } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { PRODUCT_POWERED_BY } from '../../lib/brand';
import { ROLE_GUIDES, type GuideRoleId } from '../../lib/wafulaGuideData';

// [2] "Wafula" Guided Tour Replay & Role-Based Guide (Admin, DOS, Teacher, Learner, Parent)
export function TeachHelpScreen() {
  const { profile } = useAuth();
  const navigate = useNavigate();

  const defaultRoleTab = useMemo<GuideRoleId>(() => {
    if (!profile) return 'teacher';
    if (profile.role === 'student') return 'learner';
    if (profile.role === 'admin') return 'admin';
    if (String(profile.trole || '').toLowerCase().includes('dos')) return 'dos';
    return 'teacher';
  }, [profile]);

  const [selectedRole, setSelectedRole] = useState<GuideRoleId>(defaultRoleTab);

  const activeGuide = useMemo(
    () => ROLE_GUIDES.find((g) => g.id === selectedRole) ?? ROLE_GUIDES[0],
    [selectedRole]
  );

  const supportRoute = profile?.role === 'student' ? '/learn/support' : '/teach/support';
  const careerRoute = profile?.role === 'student' ? '/learn/career' : '/teach/career';

  return (
    <div className="space-y-4 pb-6">
      {/* Wafula Guided Tour Replay Banner */}
      <GlassCard as="section" padding="lg" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="h-14 w-14 rounded-full bg-gradient-to-br from-[#0029b7] to-[#e0a925] p-0.5 shrink-0 shadow-[var(--mh-shadow-sm)]">
              <div className="h-full w-full rounded-full bg-white flex items-center justify-center overflow-hidden">
                <svg viewBox="0 0 64 64" className="h-12 w-12" aria-hidden="true">
                  <circle cx="32" cy="32" r="30" fill="#eef3ff" />
                  <circle cx="32" cy="28" r="14" fill="#6b3e26" />
                  <path d="M16 56c2-11 10-16 16-16s14 5 16 16" fill="#0029b7" />
                  <circle cx="27" cy="27" r="2" fill="#fff" />
                  <circle cx="37" cy="27" r="2" fill="#fff" />
                  <path
                    d="M27 33c2.5 2.5 7.5 2.5 10 0"
                    stroke="#f7b733"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <circle cx="48" cy="18" r="5" fill="#e0a925" />
                </svg>
              </div>
            </div>

            <div className="min-w-0 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--mh-primary)]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Wafula · Assistant &amp; Guide</span>
              </div>
              <h2 className="font-[var(--font-head)] text-base sm:text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Need a quick walkthrough?
              </h2>
              <p className="text-xs sm:text-sm font-semibold text-[var(--mh-muted)] max-w-xl">
                Replay Wafula&apos;s animated tour (and view Wafula career guidance inside Results) or pick any role below for step-by-step instructions.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => triggerWafulaTourReplay()}
              className="btn-primary !min-h-[48px] !px-5 text-xs sm:text-sm inline-flex items-center gap-2"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Replay Wafula tour</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(careerRoute)}
              className="btn-tonal !min-h-[48px] !px-4 text-xs sm:text-sm inline-flex items-center gap-2"
            >
              <Compass className="h-4 w-4 text-[#9a6e04] dark:text-[#f6c445]" aria-hidden="true" />
              <span>Career guidance</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(supportRoute)}
              className="btn-tonal !min-h-[48px] !px-4 text-xs sm:text-sm inline-flex items-center gap-2"
            >
              <LifeBuoy className="h-4 w-4 text-[var(--mh-primary)]" aria-hidden="true" />
              <span>Support Centre</span>
            </button>
          </div>
        </div>
      </GlassCard>

      {/* Role-Based Guide Selector (Admin, DOS, Teacher, Learner, Parent) */}
      <GlassCard as="section" padding="md" className="space-y-4">
        <div className="space-y-2">
          <p className="mh-label">Select role guide</p>
          <div className="flex flex-wrap gap-2">
            {ROLE_GUIDES.map((g) => (
              <Chip
                key={g.id}
                selected={selectedRole === g.id}
                onClick={() => setSelectedRole(g.id)}
              >
                {g.label}
              </Chip>
            ))}
          </div>
        </div>

        <div className="border-t border-[var(--mh-line)] pt-4 space-y-3">
          <div>
            <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {activeGuide.label} quick steps
            </h3>
            <p className="text-xs font-semibold text-[var(--mh-muted)]">{activeGuide.tagline}</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {activeGuide.steps.map((step, idx) => (
              <div
                key={step.title}
                className="rounded-[18px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-4 space-y-1.5"
              >
                <div className="flex items-center gap-2 text-xs font-extrabold text-[var(--mh-primary)]">
                  <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Step {idx + 1}: {step.title}
                  </span>
                </div>
                <p className="text-xs sm:text-sm font-medium text-[var(--mh-text)] leading-relaxed">
                  {step.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </GlassCard>

      {/* CBC Grading Reference & About Mwalimu Hub */}
      <GlassCard as="section" padding="lg" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <ProductLogo variant="wide" imgClassName="h-9 w-auto object-contain select-none" />
          <p className="text-xs sm:text-sm font-semibold text-[var(--mh-muted)] max-w-2xl leading-relaxed">
            CBC grading scale: 90–100 EE1 (8) · 75–89 EE2 (7) · 58–74 ME1 (6) · 41–57 ME2 (5) · 31–40 AE1 (4) · 21–30 AE2 (3) · 11–20 BE1 (2) · 0–10 BE2 (1).
          </p>
        </div>
        <Pill tone="ae" className="self-start sm:self-center shrink-0">
          {PRODUCT_POWERED_BY}
        </Pill>
      </GlassCard>
    </div>
  );
}
