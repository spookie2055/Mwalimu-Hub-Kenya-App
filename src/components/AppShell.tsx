import { HelpCircle, LifeBuoy, LogOut, Settings, User } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { AppShellContext } from '../context/AppShellContext';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useDocs } from '../hooks/useDocs';
import { PRODUCT_ATTRIBUTION, getSchoolBrand } from '../lib/brand';
import { initScrollMotion } from '../lib/scrollMotion';
import { getStaffRolesMap, resolveStaffCategoryAndLabel } from '../lib/staffRoles';
import { supabase } from '../lib/supabase';
import { isHeadTeacher } from '../lib/teachHelpers';
import { sanitizeBrandThemeConfig, type BrandThemeConfig } from '../lib/themePresets';
import { AdminSchoolPicker } from './AdminSchoolControls';
import { ErrorBoundary } from './ErrorBoundary';
import { MiniUpdateLoader } from './MiniUpdateLoader';
import { AppUpdateButton } from './PWAInstallButton';
import { ProductLogo } from './brand/ProductLogo';
import { AppBar, BottomNav, GlassCard, NavRail, Sheet, type NavItemConfig } from './ui';

const TEACH_PRIMARY_NAV: NavItemConfig[] = [
  { to: '/teach', label: 'Home', icon: 'home', end: true },
  { to: '/teach/learners', label: 'Learners', icon: 'groups' },
  { to: '/teach/exams', label: 'Exams', icon: 'edit_note' },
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
  '/teach/marks': 'Exams',
  '/teach/results': 'Results',
  '/teach/more': 'More',
  '/teach/register': 'Class register',
  '/teach/boarding': 'Boarding',
  '/teach/summary': 'Summary',
  '/teach/insights': 'Finance Insights',
  '/teach/wallet': 'School Wallet',
  '/teach/referrals': 'Refer & Earn',
  '/teach/fees': 'Fees & Invoicing',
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
  '/teach/wafula': 'Wafula AI',
  '/teach/wafula-admin': 'Wafula Control Centre',
  '/teach/public-library-admin': 'Public Library Manager',
  '/library': 'Public Learning Library',
  '/teach/career': 'Career guidance',
  '/teach/workspace': "Teacher's Workspace",
  '/teach/support': 'Support Centre',
  '/teach/account': 'My account',
  '/learn': 'Home',
  '/learn/results': 'My results',
  '/learn/fees': 'My fees',
  '/learn/assignments': 'Work',
  '/learn/timetable': 'My timetable',
  '/learn/library': 'Library',
  '/learn/more': 'More',
  '/learn/live': 'Live class',
  '/learn/messages': 'Messages',
  '/learn/guide': 'Wafula Guide',
  '/learn/wafula': 'Wafula AI',
  '/learn/career': 'Career guidance',
  '/learn/support': 'Support Centre',
  '/learn/account': 'My account',
  '/learn/referrals': 'Refer & Earn',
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

function getPageTitle(pathname: string, isHead = true): string {
  if (pathname === '/teach/wallet') {
    return isHead ? 'School Wallet' : 'My Wallet';
  }
  if (pathname === '/teach/projects') {
    return 'Project Requests';
  }
  if (ROUTE_TITLES[pathname]) return ROUTE_TITLES[pathname];
  if (pathname.startsWith('/teach/schemes/')) return 'Scheme details';
  return 'Mwalimu Hub';
}

export function AppShell() {
  const { profile, activeSchool, activeSchoolId, isPlatformAdmin, signOut } = useAuth();
  const { syncSchoolBrandContext, syncUserThemeScope } = useTheme();
  const { docs: schoolDocs } = useDocs('school');
  const { docs: staffContactsDocs } = useDocs('staff_contacts');
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [remoteSchoolTheme, setRemoteSchoolTheme] = useState<BrandThemeConfig | null>(null);

  const effectiveSchoolId = activeSchoolId || activeSchool?.id || profile?.school_id || '';

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname, location.search]);

  useEffect(() => {
    return initScrollMotion();
  }, []);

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

  useEffect(() => {
    let active = true;
    if (!effectiveSchoolId) {
      setRemoteSchoolTheme(null);
      return;
    }
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('school_theme_preferences')
          .select('preset_id, primary_hex, accent_hex, tile_style, app_icon_mode, custom_icon_url')
          .eq('school_id', effectiveSchoolId)
          .maybeSingle();
        if (!active || error || !data) {
          if (active) setRemoteSchoolTheme(null);
          return;
        }
        setRemoteSchoolTheme(
          sanitizeBrandThemeConfig({
            presetId: data.preset_id,
            primaryHex: data.primary_hex ?? undefined,
            accentHex: data.accent_hex ?? undefined,
            tileStyle: data.tile_style,
            appIconMode: data.app_icon_mode,
            customIconUrl: data.custom_icon_url ?? undefined,
          })
        );
      } catch {
        if (active) setRemoteSchoolTheme(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [effectiveSchoolId]);

  useEffect(() => {
    syncSchoolBrandContext({
      brandTheme: schoolBrand.brandTheme ?? remoteSchoolTheme ?? null,
      schoolBadgeUrl: schoolBrand.badge,
      schoolName: schoolBrand.name,
      schoolLocked: Boolean(effectiveSchoolId),
    });
  }, [
    schoolBrand.brandTheme,
    remoteSchoolTheme,
    schoolBrand.badge,
    schoolBrand.name,
    effectiveSchoolId,
    syncSchoolBrandContext,
  ]);

  useEffect(() => {
    return () => {
      syncSchoolBrandContext({
        brandTheme: null,
        schoolBadgeUrl: null,
        schoolName: 'Mwalimu Hub',
        schoolLocked: false,
      });
    };
  }, [syncSchoolBrandContext]);

  useEffect(() => {
    syncUserThemeScope(profile?.id ?? null);
  }, [profile?.id, syncUserThemeScope]);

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
  const isLibraryRoute =
    location.pathname === '/teach/library' ||
    location.pathname === '/learn/library' ||
    location.pathname === '/library';
  const isWafulaRoute =
    location.pathname === '/teach/wafula' || location.pathname === '/learn/wafula';
  const hideSideNav = isLibraryRoute || isWafulaRoute;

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

  const pageTitle = getPageTitle(location.pathname, isHeadTeacher(profile));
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

  return (
    <AppShellContext.Provider value={appShellCtx}>
      <div className="min-h-dvh overflow-x-clip text-[var(--mh-text)] print:bg-white print:text-[#0d1b5e]">
        {/* Left Navigation Rail (76px, >= 600px) — shown only where needed */}
        {!hideSideNav && (
          <NavRail
            items={primaryNav}
            isItemActive={isPrimaryDirectTab}
            homePath={homePath}
            schoolName={schoolBrand.name}
            schoolBadgeUrl={schoolBrand.badge}
            schoolInitials={schoolBrand.initials}
          />
        )}

        {/* Main Column */}
        <div
          className={`${
            hideSideNav ? '' : 'min-[600px]:pl-[76px]'
          } print:pl-0 flex flex-col min-h-dvh min-w-0`}
        >
          {/* [UX] Non-Home Slim 50px Glass AppBar (hidden on Home and full-screen Library) */}
          {!isHome && !isLibraryRoute && !isWafulaRoute && (
            <AppBar
              title={pageTitle}
              showBack={showBackArrow}
              onBack={handleBack}
              onMenuClick={openOverflowMenu}
            />
          )}

          {/* Screen Body */}
          <main
            className={
              isLibraryRoute
                ? 'flex-1 min-h-0 min-w-0 p-0 w-full flex flex-col'
                : isWafulaRoute
                  ? 'flex-1 min-h-0 min-w-0 p-0 w-full flex flex-col'
                  : isHome
                    ? 'flex-1 min-h-0 min-w-0 p-0 pb-20 min-[600px]:pb-4 w-full flex flex-col'
                    : 'flex-1 min-h-0 min-w-0 px-2.5 py-2.5 pb-20 sm:px-3.5 lg:px-4 min-[600px]:pb-4 max-w-[1440px] w-full mx-auto flex flex-col'
            }
          >
            <ErrorBoundary resetKey={location.pathname} inline>
              <div key={location.pathname} className={isLibraryRoute || isWafulaRoute ? 'flex-1 min-h-0 min-w-0' : 'rise flex-1 min-h-0 min-w-0'}>
                <Outlet />
              </div>
            </ErrorBoundary>
          </main>
        </div>

        {/* Floating Glass Pill BottomNav (< 600px) — hidden on full-screen Library & Wafula */}
        {!hideSideNav && <BottomNav items={primaryNav} isItemActive={isPrimaryDirectTab} />}

        {/* Persistent Compact GitHub Sync & Update Progress Loader */}
        <MiniUpdateLoader />

        {/* Overflow Menu Sheet (⋮) */}
        <Sheet
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title={schoolBrand.name}
          subtitle={schoolBrand.motto || 'Mwalimu Hub'}
        >
          <div className="space-y-2.5">
            <GlassCard padding="sm" className="flex items-center gap-2.5 !rounded-[14px]">
              {profile.photo ? (
                <img
                  src={profile.photo}
                  alt={profile.name}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-full object-cover border border-[var(--mh-line)] shrink-0"
                />
              ) : (
                <div className="h-9 w-9 rounded-full bg-[#0d1b5e] text-white flex items-center justify-center text-xs font-extrabold font-[var(--font-head)] shrink-0">
                  {getInitials(profile.name || profile.username)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="font-[var(--font-head)] text-sm font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                  {profile.name || profile.username}
                </p>
                <p className="text-[11px] font-semibold text-[var(--mh-muted)] truncate">{roleMeta}</p>
              </div>
            </GlassCard>

            {!isStudent && <AdminSchoolPicker variant="embedded" />}

            <div className="space-y-1.5">
              {isPlatformAdmin && <AppUpdateButton variant="row" />}

              {!isStudent && isHeadTeacher(profile) && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/teach/settings');
                  }}
                  className="btn-tonal w-full !min-h-[42px] !px-3.5 !rounded-[13px] !justify-start gap-2.5 text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                >
                  <Settings className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <span className="flex-1 text-left">School &amp; exam settings</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  navigate(isStudent ? '/learn/account' : '/teach/account');
                }}
                className="btn-tonal w-full !min-h-[42px] !px-3.5 !rounded-[13px] !justify-start gap-2.5 text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
              >
                <User className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span className="flex-1 text-left">My account</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  navigate(isStudent ? '/learn/support' : '/teach/support');
                }}
                className="btn-tonal w-full !min-h-[42px] !px-3.5 !rounded-[13px] !justify-start gap-2.5 text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
              >
                <LifeBuoy className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                <span className="flex-1 text-left">Support Centre</span>
              </button>

              {!isStudent && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/teach/help');
                  }}
                  className="btn-tonal w-full !min-h-[42px] !px-3.5 !rounded-[13px] !justify-start gap-2.5 text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                >
                  <HelpCircle className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <span className="flex-1 text-left">How to use &amp; About</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void signOut();
                }}
                className="w-full min-h-[42px] px-3.5 rounded-[13px] bg-[var(--mh-be-bg)] text-[var(--mh-be)] text-[13px] font-extrabold font-[var(--font-head)] flex items-center gap-2.5 active:scale-[0.98] transition-transform"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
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
