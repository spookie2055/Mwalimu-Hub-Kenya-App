import {
  CalendarDays,
  ChevronRight,
  Compass,
  Gift,
  HelpCircle,
  LifeBuoy,
  LogOut,
  MessageSquare,
  Sparkles,
  User,
  Video,
  Wallet,
} from 'lucide-react';
import { NavLink } from 'react-router';
import { ProductLogo } from '../../components/brand/ProductLogo';
import { GlassCard, SectionHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { PRODUCT_POWERED_BY } from '../../lib/brand';
import { canLearnersSeeFees } from '../../lib/fees';

export function LearnMoreScreen() {
  const { signOut } = useAuth();
  const { docs: schoolDocs } = useDocs('school');
  const settingsDoc = schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null;
  const showFees = canLearnersSeeFees(settingsDoc?.body);

  return (
    <div className="space-y-3.5 pb-4">
      <section className="space-y-2">
        <SectionHeader title="Classroom & Account" className="!mt-0" />

        <div className="grid grid-cols-2 min-[760px]:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-2.5">
          <NavLink to="/learn/timetable" className="block min-w-0">
            <GlassCard
              padding="sm"
              className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <div className="w-full flex items-start justify-between gap-2">
                <span className="h-8 w-8 rounded-[10px] bg-blue-500/15 text-blue-700 inline-flex items-center justify-center shrink-0">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  My timetable
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                  Daily &amp; weekly lessons
                </p>
              </div>
            </GlassCard>
          </NavLink>

          <NavLink to="/learn/wafula" className="block min-w-0">
            <GlassCard
              padding="sm"
              className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <div className="w-full flex items-start justify-between gap-2">
                <span className="h-8 w-8 rounded-[10px] bg-sky-500/15 text-sky-700 inline-flex items-center justify-center shrink-0">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  Wafula AI
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                  Tutor, research &amp; badges
                </p>
              </div>
            </GlassCard>
          </NavLink>

          <NavLink to="/learn/live" className="block min-w-0">
            <GlassCard
              padding="sm"
              className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <div className="w-full flex items-start justify-between gap-2">
                <span className="h-8 w-8 rounded-[10px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] inline-flex items-center justify-center shrink-0">
                  <Video className="h-4 w-4" aria-hidden="true" />
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  Live class
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                  Join active lessons
                </p>
              </div>
            </GlassCard>
          </NavLink>

          {showFees && (
            <NavLink to="/learn/fees" className="block min-w-0">
              <GlassCard
                padding="sm"
                className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
              >
                <div className="w-full flex items-start justify-between gap-2">
                  <span className="h-8 w-8 rounded-[10px] bg-emerald-500/12 text-emerald-700 inline-flex items-center justify-center shrink-0">
                    <Wallet className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
                </div>
                <div className="min-w-0 w-full">
                  <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                    My fees
                  </p>
                  <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                    Balance &amp; statement
                  </p>
                </div>
              </GlassCard>
            </NavLink>
          )}

          <NavLink to="/learn/messages" className="block min-w-0">
            <GlassCard
              padding="sm"
              className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <div className="w-full flex items-start justify-between gap-2">
                <span className="h-8 w-8 rounded-[10px] bg-[var(--mh-ee-bg)] text-[var(--mh-ee)] inline-flex items-center justify-center shrink-0">
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  Messages
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                  Teacher messages
                </p>
              </div>
            </GlassCard>
          </NavLink>

          <NavLink to="/learn/account" className="block min-w-0">
            <GlassCard
              padding="sm"
              className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <div className="w-full flex items-start justify-between gap-2">
                <span className="h-8 w-8 rounded-[10px] bg-[var(--mh-me-bg)] text-[var(--mh-me)] inline-flex items-center justify-center shrink-0">
                  <User className="h-4 w-4" aria-hidden="true" />
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  My account
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                  Profile &amp; password
                </p>
              </div>
            </GlassCard>
          </NavLink>

          <NavLink to="/learn/career" className="block min-w-0">
            <GlassCard
              padding="sm"
              className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <div className="w-full flex items-start justify-between gap-2">
                <span className="h-8 w-8 rounded-[10px] bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445] inline-flex items-center justify-center shrink-0">
                  <Compass className="h-4 w-4" aria-hidden="true" />
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  Career guidance
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                  Wafula CBC pathways
                </p>
              </div>
            </GlassCard>
          </NavLink>

          <NavLink to="/learn/guide" className="block min-w-0">
            <GlassCard
              padding="sm"
              className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <div className="w-full flex items-start justify-between gap-2">
                <span className="h-8 w-8 rounded-[10px] bg-sky-500/12 text-sky-700 dark:bg-sky-500/25 dark:text-sky-300 inline-flex items-center justify-center shrink-0">
                  <HelpCircle className="h-4 w-4" aria-hidden="true" />
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  Guide
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                  Wafula tour &amp; tips
                </p>
              </div>
            </GlassCard>
          </NavLink>

          <NavLink to="/learn/support" className="block min-w-0">
            <GlassCard
              padding="sm"
              className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <div className="w-full flex items-start justify-between gap-2">
                <span className="h-8 w-8 rounded-[10px] bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300 inline-flex items-center justify-center shrink-0">
                  <LifeBuoy className="h-4 w-4" aria-hidden="true" />
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  Support Centre
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                  Help, Customer Service &amp; Complaints
                </p>
              </div>
            </GlassCard>
          </NavLink>

          <NavLink to="/learn/referrals" className="block min-w-0">
            <GlassCard
              padding="sm"
              className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <div className="w-full flex items-start justify-between gap-2">
                <span className="h-8 w-8 rounded-[10px] bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445] inline-flex items-center justify-center shrink-0">
                  <Gift className="h-4 w-4" aria-hidden="true" />
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0" aria-hidden="true" />
              </div>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  Refer &amp; Earn
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
                  Invite friends &amp; earn rewards
                </p>
              </div>
            </GlassCard>
          </NavLink>

          <button
            type="button"
            onClick={() => void signOut()}
            className="block min-w-0 text-left"
          >
            <GlassCard
              padding="sm"
              className="h-full !bg-[var(--mh-be-bg)] flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
            >
              <span className="h-8 w-8 rounded-[10px] bg-[var(--mh-be)]/15 text-[var(--mh-be)] inline-flex items-center justify-center shrink-0">
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 w-full">
                <p className="text-[13px] font-extrabold text-[var(--mh-be)] line-clamp-1 leading-tight font-[var(--font-head)]">
                  Sign out
                </p>
                <p className="text-[10.5px] font-semibold text-[var(--mh-be)]/80 line-clamp-1 mt-0.5">
                  End this session
                </p>
              </div>
            </GlassCard>
          </button>
        </div>
      </section>

      <div className="pt-2 flex items-center justify-center gap-2.5">
        <ProductLogo
          variant="icon"
          className="!p-1 !rounded-[10px]"
          imgClassName="h-4 w-4 object-contain select-none"
        />
        <span className="text-xs font-bold text-[var(--mh-muted)]">
          {PRODUCT_POWERED_BY}
        </span>
      </div>
    </div>
  );
}
