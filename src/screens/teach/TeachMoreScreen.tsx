import {
  Activity,
  Award,
  Banknote,
  BarChart3,
  BedDouble,
  BookMarked,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Compass,
  Database,
  FileText,
  FlaskConical,
  Gift,
  HelpCircle,
  LifeBuoy,
  LogOut,
  Mail,
  Megaphone,
  MessageCircle,
  Settings,
  ShieldCheck,
  Sparkles,
  User,
  UserCheck,
  UserCog,
  Users,
  Video,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useMemo } from 'react';
import { NavLink } from 'react-router';
import { AppUpdateButton } from '../../components/PWAInstallButton';
import { ProductLogo } from '../../components/brand/ProductLogo';
import { GlassCard, SectionHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useDocs } from '../../hooks/useDocs';
import { PRODUCT_POWERED_BY } from '../../lib/brand';
import { canAccessFees } from '../../lib/fees';
import { canControlAcademic, isHeadTeacher } from '../../lib/teachHelpers';

interface MoreTile {
  to: string;
  label: string;
  subtitle: string;
  icon: LucideIcon;
  tone: string;
}

const PLAN_TILES: MoreTile[] = [
  {
    to: '/teach/workspace',
    label: "Teacher's Workspace",
    subtitle: 'Classes, plans, GNC & reports',
    icon: ShieldCheck,
    tone: 'bg-[#0038c7]/12 text-[#0038c7] dark:bg-[#8da2ff]/20 dark:text-[#a5b4fc]',
  },
  {
    to: '/teach/wafula',
    label: 'Wafula AI',
    subtitle: 'Lesson plans, notes & research',
    icon: Sparkles,
    tone: 'bg-sky-500/15 text-sky-700 dark:bg-sky-500/25 dark:text-sky-300',
  },
  {
    to: '/library',
    label: 'Public Library',
    subtitle: 'Open learning materials (Hart Tech)',
    icon: BookMarked,
    tone: 'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300',
  },
  {
    to: '/teach/register',
    label: 'Class register',
    subtitle: 'Daily roll call',
    icon: UserCheck,
    tone: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300',
  },
  {
    to: '/teach/assignments',
    label: 'Assignments',
    subtitle: 'Set work & mark',
    icon: ClipboardList,
    tone: 'bg-[#0029b7]/10 text-[#0029b7] dark:bg-[#0029b7]/25 dark:text-[#8eaeff]',
  },
  {
    to: '/teach/schemes',
    label: 'Schemes',
    subtitle: 'Schemes of work',
    icon: BookMarked,
    tone: 'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300',
  },
  {
    to: '/teach/library',
    label: 'Teachers Lab',
    subtitle: 'Notes & papers',
    icon: FlaskConical,
    tone: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300',
  },
  {
    to: '/teach/calendar',
    label: 'Calendar',
    subtitle: 'Term events',
    icon: CalendarDays,
    tone: 'bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445]',
  },
  {
    to: '/teach/timetable',
    label: 'Timetable',
    subtitle: 'Class schedules',
    icon: Clock,
    tone: 'bg-sky-500/12 text-sky-700 dark:bg-sky-500/25 dark:text-sky-300',
  },
  {
    to: '/teach/live',
    label: 'Live class',
    subtitle: 'Board & video',
    icon: Video,
    tone: 'bg-rose-500/12 text-rose-700 dark:bg-rose-500/25 dark:text-rose-300',
  },
  {
    to: '/teach/career',
    label: 'Career guidance',
    subtitle: 'Wafula CBC pathways',
    icon: Compass,
    tone: 'bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445]',
  },
];

const COMMUNICATE_TILES: MoreTile[] = [
  {
    to: '/teach/documents',
    label: 'Documents',
    subtitle: 'Letters & approvals',
    icon: FileText,
    tone: 'bg-[#0029b7]/10 text-[#0029b7] dark:bg-[#0029b7]/25 dark:text-[#8eaeff]',
  },
  {
    to: '/teach/communications',
    label: 'Communications & notices',
    subtitle: 'Bulk SMS, notices & staffroom',
    icon: Megaphone,
    tone: 'bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445]',
  },
  {
    to: '/teach/messages',
    label: 'Staffroom & Inbox',
    subtitle: 'Role-labeled chat',
    icon: MessageCircle,
    tone: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300',
  },
];

export function TeachMoreScreen() {
  const { profile, isPlatformAdmin, signOut } = useAuth();
  const { docs: schoolDocs } = useDocs('school');
  const { docs: staffContactsDocs } = useDocs('staff_contacts');
  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0] ?? null,
    [schoolDocs]
  );
  const isAdmin = isHeadTeacher(profile);
  const allowFees = canAccessFees(profile, staffContactsDocs);
  const academicControl = canControlAcademic(profile, settingsDoc?.body);

  const manageTiles: MoreTile[] = [
    ...(allowFees
      ? [
          {
            to: '/teach/fees',
            label: 'Fees & Invoicing',
            subtitle: 'Balances, receipts & reminders',
            icon: Banknote,
            tone: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300',
          },
        ]
      : []),
    {
      to: '/teach/projects',
      label: 'Project Requests',
      subtitle: 'Small-amount funds, approvals & SMS',
      icon: Banknote,
      tone: 'bg-sky-500/12 text-sky-700 dark:bg-sky-500/25 dark:text-sky-300',
    },
    {
      to: '/teach/wallet',
      label: isAdmin ? 'School Wallet' : 'My Wallet',
      subtitle: 'Wallet, Seller Wallet & payouts',
      icon: Wallet,
      tone: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300',
    },
    {
      to: '/teach/referrals',
      label: 'Refer & Earn',
      subtitle: 'Invite educators, credits & M-Pesa',
      icon: Gift,
      tone: 'bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445]',
    },
    ...(isAdmin
      ? [
          {
            to: '/teach/teachers',
            label: 'Teachers',
            subtitle: 'Staff & subjects',
            icon: UserCog,
            tone: 'bg-[#0029b7]/10 text-[#0029b7] dark:bg-[#0029b7]/25 dark:text-[#8eaeff]',
          },
          {
            to: '/teach/activity',
            label: 'Activity log',
            subtitle: 'Recent changes',
            icon: Activity,
            tone: 'bg-[var(--mh-me-bg)] text-[var(--mh-me)]',
          },
          {
            to: '/teach/settings',
            label: 'Settings',
            subtitle: 'Terms & grading',
            icon: Settings,
            tone: 'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300',
          },
          {
            to: '/teach/data',
            label: 'Data',
            subtitle: 'Backup & export',
            icon: Database,
            tone: 'bg-sky-500/12 text-sky-700 dark:bg-sky-500/25 dark:text-sky-300',
          },
          {
            to: '/teach/summary',
            label: 'Summary',
            subtitle: 'Merit & analytics',
            icon: BarChart3,
            tone: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300',
          },
          {
            to: '/teach/insights',
            label: 'Finance Dashboard',
            subtitle: 'All balances, sales, tax & reports',
            icon: BarChart3,
            tone: 'bg-[#0029b7]/10 text-[#0029b7] dark:bg-[#0029b7]/25 dark:text-[#8eaeff]',
          },
          {
            to: '/teach/wafula-admin',
            label: 'Wafula AI Admin',
            subtitle: 'Providers, safety & knowledge',
            icon: Sparkles,
            tone: 'bg-sky-500/15 text-sky-700 dark:bg-sky-500/25 dark:text-sky-300',
          },
        ]
      : []),
    ...(isPlatformAdmin
      ? [
          {
            to: '/teach/user-analytics',
            label: 'User analytics',
            subtitle: 'Logins, visits & behavior',
            icon: Users,
            tone: 'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300',
          },
          {
            to: '/teach/email-admin',
            label: 'Email management',
            subtitle: 'Aliases, SMTP & delivery queue',
            icon: Mail,
            tone: 'bg-sky-500/12 text-sky-700 dark:bg-sky-500/25 dark:text-sky-300',
          },
        ]
      : []),
    ...(academicControl
      ? [
          {
            to: '/teach/exams?tab=manage',
            label: 'Manage exams',
            subtitle: 'Create, publish & control',
            icon: Award,
            tone: 'bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445]',
          },
        ]
      : []),
    {
      to: '/teach/boarding',
      label: 'Boarding',
      subtitle: 'Dorm roll call',
      icon: BedDouble,
      tone: 'bg-[#d9a21b]/18 text-[#9a6e04] dark:bg-[#d9a21b]/25 dark:text-[#f6c445]',
    },
  ];

  const schoolTiles: MoreTile[] = [
    ...(isAdmin
      ? [
          {
            to: '/teach/settings',
            label: 'School details',
            subtitle: 'Badge & letterhead',
            icon: ClipboardCheck,
            tone: 'bg-[#0029b7]/10 text-[#0029b7] dark:bg-[#0029b7]/25 dark:text-[#8eaeff]',
          },
          {
            to: '/teach/audit',
            label: 'System audit',
            subtitle: 'Health & online',
            icon: ShieldCheck,
            tone: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/25 dark:text-emerald-300',
          },
        ]
      : []),
    {
      to: '/teach/support',
      label: 'Support Centre',
      subtitle: 'Help, Customer Service & Complaints',
      icon: LifeBuoy,
      tone: 'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300',
    },
    {
      to: '/teach/help',
      label: 'Guide',
      subtitle: 'Wafula tour & guides',
      icon: HelpCircle,
      tone: 'bg-sky-500/12 text-sky-700 dark:bg-sky-500/25 dark:text-sky-300',
    },
    {
      to: '/teach/account',
      label: 'My account',
      subtitle: 'Profile & password',
      icon: User,
      tone: 'bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-300',
    },
  ];

  const renderTileCard = (tile: MoreTile, keyPrefix: string) => {
    const Icon = tile.icon;
    return (
      <NavLink
        key={`${keyPrefix}-${tile.to}-${tile.label}`}
        to={tile.to}
        className="block min-w-0"
      >
        <GlassCard
          padding="sm"
          className="h-full flex flex-col items-start justify-between gap-1.5 active:scale-[0.98] transition-transform"
        >
          <div className="w-full flex items-start justify-between gap-2">
            <span
              className={`h-8 w-8 rounded-[10px] inline-flex items-center justify-center shrink-0 ${tile.tone}`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <ChevronRight
              className="h-3.5 w-3.5 text-[var(--mh-muted)] mt-1 shrink-0"
              aria-hidden="true"
            />
          </div>
          <div className="min-w-0 w-full">
            <p className="text-[13px] font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] line-clamp-1 leading-tight font-[var(--font-head)]">
              {tile.label}
            </p>
            <p className="text-[10.5px] font-semibold text-[var(--mh-muted)] line-clamp-1 mt-0.5">
              {tile.subtitle}
            </p>
          </div>
        </GlassCard>
      </NavLink>
    );
  };

  const renderGroup = (title: string, tiles: MoreTile[], first = false) => (
    <section className="space-y-2">
      <SectionHeader title={title} className={first ? '!mt-0' : ''} />
      <div className="grid grid-cols-2 min-[760px]:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-2.5">
        {tiles.map((tile) => renderTileCard(tile, title))}
      </div>
    </section>
  );

  return (
    <div className="space-y-3.5 pb-4">
      {renderGroup('Plan', PLAN_TILES, true)}
      {renderGroup('Communicate', COMMUNICATE_TILES)}
      {renderGroup('Manage', manageTiles)}

      <section className="space-y-2">
        <SectionHeader title="School" />
        <div className="grid grid-cols-2 min-[760px]:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-2.5">
          {schoolTiles.map((tile) => renderTileCard(tile, 'school'))}

          {isPlatformAdmin && <AppUpdateButton variant="tile" />}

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
