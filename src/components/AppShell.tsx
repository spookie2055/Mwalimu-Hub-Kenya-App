import { HelpCircle, LifeBuoy, LogOut, Monitor, Moon, Settings, Sparkles, Sun, User, X, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { AppShellContext } from '../context/AppShellContext';
import { useAppUpdate } from '../context/AppUpdateContext';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemePreference } from '../context/ThemeContext';
import { useDocs } from '../hooks/useDocs';
import { PRODUCT_ATTRIBUTION, getSchoolBrand } from '../lib/brand';
import { getStaffRolesMap, resolveStaffCategoryAndLabel } from '../lib/staffRoles';
import { isHeadTeacher } from '../lib/teachHelpers';
import { AdminSchoolPicker } from './AdminSchoolControls';
import { ErrorBoundary } from './ErrorBoundary';
import { AppUpdateButton } from './PWAInstallButton';
import { ProductLogo } from './brand/ProductLogo';
import { AppBar, BottomNav, GlassCard, NavRail, Sheet, type NavItemConfig } from './ui';

const TEACH_PRIMARY_NAV: NavItemConfig[] = [
  { to: '/teach', label: 'Home', icon: 'home', end: true },
  { to: '/teach/learners', label: 'Learners', icon: 'groups' },
  { to: '/teach/marks', label: 'Marks', icon: 'edit_note' },
  { to: '/teach/results', label: 'Results', icon: 'emoji_events' },
  { to: '/teach/more', label: 'More', icon: 'apps' },
];

const LEARN_PRIMARY_NAV: NavItemConfig[] = [
  { to: '/learn', label: 'Home', icon: 'home', end: true },
  { to: '/learn/results', label: 'Results', icon: 'emoji_events' },
  { to: '/learn/assignments', label: 'Work', icon: 'assignment' },
  { to: '/learn/library', label: 'Library', icon: 'menu_book' },
  { to: '/learn/more', label: 'More', icon: 'apps' },
];

const ROUTE_TITLES: Record<string, string> = {
  '/teach': 'Home',
  '/teach/learners': 'Learners',
  '/teach/marks': 'Marks',
  '/teach/results': 'Results',
  '/teach/more': 'More',
  '/teach/register': 'Class register',
  '/teach/boarding': 'Boarding',
  '/teach/summary': 'Summary',
  '/teach/insights': 'Finance Insights',
  '/teach/wallet': 'School Wallet',
  '/teach/exams': 'Exams',
  '/teach/assignments': 'Assignments',
  '/teach/schemes': 'Schemes of work',
  '/teach/library': 'Teachers Lab',
  '/teach/calendar': 'Calendar',
  '/teach/timetable': 'Timetable',
  '/teach/live': 'Live class',
  '/teach/documents': 'Documents',
  '/teach/communications': 'Communications & notices',
  '/teach/messages': 'Communications & notices',
  '/teach/notices': 'Communications & notices',
  '/teach/teachers': 'Staff & teachers',
  '/teach/activity': 'Activity log',
  '/teach/settings': 'Settings',
  '/teach/data': 'Data',
  '/teach/audit': 'System audit',
  '/teach/user-analytics': 'User analytics',
  '/teach/help': 'Wafula Guide & About',
  '/teach/career': 'Career guidance',
  '/teach/support': 'Support Centre',
  '/teach/account': 'My account',
  '/learn': 'Home',
  '/learn/results': 'My results',
  '/learn/assignments': 'Work',
  '/learn/library': 'Library',
  '/learn/more': 'More',
  '/learn/live': 'Live class',
  '/learn/messages': 'Messages',
  '/learn/guide': 'Wafula Guide',
  '/learn/career': 'Career guidance',
  '/learn/support': 'Support Centre',
  '/learn/account': 'My account',
};

function formatRoleMeta(profile: NonNullable<ReturnType<typeof useAuth>['profile']>): string {
  const parts: string[] = [];
  if (isHeadTeacher(profile)) {
    parts.push(profile.school_id ? 'Head Teacher' : 'Administrator');
  } else if (profile.role === 'teacher') {
    parts.push(profile.trole === 'class' ? 'Class Teacher' : 'Subject Teacher');
  } else {
    parts.push('Learner');
  }
  if (profile.cgrade) {
    parts.push(String(profile.cgrade));
  }
  return parts.join(' · ');
}

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'U';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

function getPageTitle(pathname: string): string {
  if (ROUTE_TITLES[pathname]) return ROUTE_TITLES[pathname];
  if (pathname.startsWith('/teach/schemes/')) return 'Scheme details';
  return 'Mwalimu Hub';
}

export function AppShell() {
  const { profile, activeSchool, signOut } = useAuth();
  const { preference, setPreference } = useTheme();
  const { docs: schoolDocs } = useDocs('school');
  const { docs: staffContactsDocs } = useDocs('staff_contacts');
  const location = useLocation();
  const navigate = useNavigate();
  const { isApprovedForUpdate, pendingVersion, applyApprovedUpdate, updating } = useAppUpdate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  const openOverflowMenu = useCallback(() => {
    setMenuOpen(true);
  }, []);

  const appShellCtx = useMemo(
    () => ({ openOverflowMenu }),
    [openOverflowMenu]
  );

  const schoolBrand = useMemo(
    () => getSchoolBrand(schoolDocs, activeSchool),
    [schoolDocs, activeSchool]
  );

  const staffRolesMap = useMemo(
    () => getStaffRolesMap(staffContactsDocs),
    [staffContactsDocs]
  );

  if (!profile) return null;

  const isStudent = profile.role === 'student';
  const primaryNav = isStudent ? LEARN_PRIMARY_NAV : TEACH_PRIMARY_NAV;
  const homePath = isStudent ? '/learn' : '/teach';
  const morePath = isStudent ? '/learn/more' : '/teach/more';
  const isHome = location.pathname === homePath;

  const primaryExactRoutes = new Set(primaryNav.map((item) => item.to));
  const showBackArrow = !primaryExactRoutes.has(location.pathname);

  const isPrimaryDirectTab = (item: NavItemConfig) => {
    if (item.to === homePath) return location.pathname === homePath;
    if (item.to === morePath) {
      const nonMorePrimary = primaryNav
        .filter((p) => p.to !== morePath && p.to !== homePath)
        .some((p) => location.pathname.startsWith(p.to));
      return location.pathname !== homePath && !nonMorePrimary;
    }
    return location.pathname.startsWith(item.to);
  };

  const pageTitle = getPageTitle(location.pathname);
  const roleMeta =
    profile.role === 'teacher'
      ? resolveStaffCategoryAndLabel(profile, staffRolesMap).label
      : formatRoleMeta(profile);

  const handleBack = () => {
    if (location.pathname.startsWith('/teach/schemes/')) {
      navigate('/teach/schemes');
      return;
    }
    if (window.history.length > 2) {
      navigate(-1);
    } else {
      navigate(morePath);
    }
  };

  const themeOptions: Array<{ value: ThemePreference; label: string; icon: LucideIcon }> = [
    { value: 'system', label: 'Phone', icon: Monitor },
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
  ];

  return (
    <AppShellContext.Provider value={appShellCtx}>
      <div className="min-h-dvh overflow-x-hidden text-[var(--mh-text)] print:bg-white print:text-[#0d1b5e]">
        {/* Tablet Navigation Rail (88px, >= 600px) */}
        <NavRail
          items={primaryNav}
          isItemActive={isPrimaryDirectTab}
          homePath={homePath}
          schoolName={schoolBrand.name}
          schoolBadgeUrl={schoolBrand.badge}
          schoolInitials={schoolBrand.initials}
        />

        {/* Main Column */}
        <div className="min-[600px]:pl-[88px] print:pl-0 flex flex-col min-h-dvh min-w-0">
          {/* [UX] Non-Home Slim 56px Glass AppBar (Offline/Saved status removed) */}
          {!isHome && (
            <AppBar
              title={pageTitle}
              showBack={showBackArrow}
              onBack={handleBack}
              onMenuClick={openOverflowMenu}
            />
          )}

          {/* Scrollable Screen Body */}
          <main
            className={
              isHome
                ? 'flex-1 min-w-0 p-0 pb-24 min-[600px]:pb-10 w-full'
                : 'flex-1 min-w-0 p-4 pb-24 min-[600px]:p-6 min-[600px]:pb-10 max-w-6xl w-full mx-auto'
            }
          >
            {/* [4] Update available notification with Update now button (approval-gated) */}
            {isApprovedForUpdate && !updateBannerDismissed && (
              <div className={isHome ? 'px-4 pt-3' : 'mb-4'}>
                <GlassCard
                  padding="sm"
                  className="!rounded-[16px] !bg-[var(--mh-ee-bg)] border border-[var(--mh-ee)]/25 flex flex-wrap items-center justify-between gap-2.5"
                >
                  <button
                    type="button"
                    disabled={updating}
                    onClick={() => void applyApprovedUpdate()}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                  >
                    <Sparkles className="h-4 w-4 text-[var(--mh-ee)] shrink-0" aria-hidden="true" />
                    <span className="text-xs font-extrabold text-[var(--mh-ee)] truncate">
                      Update available {pendingVersion ? `v${pendingVersion}` : ''}
                    </span>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() => void applyApprovedUpdate()}
                      className="min-h-[36px] px-3 rounded-[12px] bg-[var(--mh-ee)] text-white text-xs font-extrabold disabled:opacity-60"
                    >
                      {updating ? 'Updating...' : 'Update'}
                    </button>
                    <button
                      type="button"
                      aria-label="Dismiss update notice"
                      onClick={() => setUpdateBannerDismissed(true)}
                      className="h-8 w-8 rounded-full inline-flex items-center justify-center text-[var(--mh-ee)] hover:bg-black/5 shrink-0"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </GlassCard>
              </div>
            )}

            <ErrorBoundary resetKey={location.pathname} inline>
              <div key={location.pathname} className="rise min-w-0">
                <Outlet />
              </div>
            </ErrorBoundary>
          </main>
        </div>

        {/* Floating Glass Pill BottomNav (< 600px) */}
        <BottomNav items={primaryNav} isItemActive={isPrimaryDirectTab} />

        {/* Overflow Menu Sheet (⋮) */}
        <Sheet
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title={schoolBrand.name}
          subtitle={schoolBrand.motto || 'Mwalimu Hub'}
        >
          <div className="space-y-4">
            <GlassCard padding="sm" className="flex items-center gap-3 !rounded-[18px]">
              {profile.photo ? (
                <img
                  src={profile.photo}
                  alt={profile.name}
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-full object-cover border border-[var(--mh-line)] shrink-0"
                />
              ) : (
                <div className="h-11 w-11 rounded-full bg-[#0d1b5e] text-white flex items-center justify-center text-sm font-extrabold font-[var(--font-head)] shrink-0">
                  {getInitials(profile.name || profile.username)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                  {profile.name || profile.username}
                </p>
                <p className="text-xs font-semibold text-[var(--mh-muted)] truncate">{roleMeta}</p>
              </div>
            </GlassCard>

            {!isStudent && <AdminSchoolPicker variant="embedded" />}

            <div className="space-y-2">
              <p className="mh-label px-1">Theme</p>
              <div className="grid grid-cols-3 gap-2">
                {themeOptions.map((opt) => {
                  const Icon = opt.icon;
                  const selected = preference === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPreference(opt.value)}
                      className={
                        selected
                          ? 'btn-primary !min-h-[46px] !px-2 !text-xs !rounded-[14px]'
                          : 'btn-tonal !min-h-[46px] !px-2 !text-xs !rounded-[14px]'
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <AppUpdateButton variant="row" />

              {!isStudent && isHeadTeacher(profile) && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/teach/settings');
                  }}
                  className="btn-tonal w-full !min-h-[52px] !px-4 !rounded-[16px] !justify-start gap-3 text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                >
                  <Settings className="h-5 w-5 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <span className="flex-1 text-left">School &amp; exam settings</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  navigate(isStudent ? '/learn/account' : '/teach/account');
                }}
                className="btn-tonal w-full !min-h-[52px] !px-4 !rounded-[16px] !justify-start gap-3 text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
              >
                <User className="h-5 w-5 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span className="flex-1 text-left">My account</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  navigate(isStudent ? '/learn/support' : '/teach/support');
                }}
                className="btn-tonal w-full !min-h-[52px] !px-4 !rounded-[16px] !justify-start gap-3 text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
              >
                <LifeBuoy className="h-5 w-5 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span className="flex-1 text-left">Support Centre</span>
              </button>

              {!isStudent && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/teach/help');
                  }}
                  className="btn-tonal w-full !min-h-[52px] !px-4 !rounded-[16px] !justify-start gap-3 text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                >
                  <HelpCircle className="h-5 w-5 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <span className="flex-1 text-left">How to use &amp; About</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void signOut();
                }}
                className="w-full min-h-[52px] px-4 rounded-[16px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] text-sm font-extrabold font-[var(--font-head)] flex items-center gap-3 active:scale-[0.98] transition-transform"
              >
                <LogOut className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="flex-1 text-left">Sign out</span>
              </button>
            </div>

            <div className="pt-2.5 flex items-center justify-center gap-2 border-t border-[var(--mh-line)]">
              <ProductLogo
                variant="icon"
                className="!p-1 !rounded-[8px]"
                imgClassName="h-4 w-4 object-contain select-none"
              />
              <span className="text-[11px] font-semibold text-[var(--mh-muted)]">
                {PRODUCT_ATTRIBUTION}
              </span>
            </div>
          </div>
        </Sheet>
      </div>
    </AppShellContext.Provider>
  );
}
