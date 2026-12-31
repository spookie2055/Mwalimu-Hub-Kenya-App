import { Suspense, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { trackAnalyticsEvent } from '../lib/analyticsTracker';
import { lazyWithRetry as lazy } from '../lib/lazyWithRetry';
import { applyRouteSeo, isSearchCrawler, loadPublicSeoOverrides } from '../lib/seo';
import { NotFoundScreen } from '../screens/NotFoundScreen';
import { SignInScreen } from '../screens/SignInScreen';
import {
  clearProfileOnboardingFlags,
  isProfileOnboardingDismissed,
} from '../lib/profileCompletion';
import { ProductLogo } from './brand/ProductLogo';
import { FriendlyLoader, GlassCard, Skeleton } from './ui';

// Lazy-load shell, onboarding gates, overlays, and authenticated screens so / stays tiny on mobile
const AppShell = lazy(() => import('./AppShell').then((m) => ({ default: m.AppShell })));
const ProfileCompletionGate = lazy(() =>
  import('./ProfileCompletionGate').then((m) => ({ default: m.ProfileCompletionGate }))
);
const StaffEmailPrompt = lazy(() =>
  import('./StaffEmailPrompt').then((m) => ({ default: m.StaffEmailPrompt }))
);
const WafulaAssistantWidget = lazy(() =>
  import('./WafulaAssistantWidget').then((m) => ({ default: m.WafulaAssistantWidget }))
);
const WafulaTour = lazy(() => import('./WafulaTour').then((m) => ({ default: m.WafulaTour })));
const WhatsNewModal = lazy(() =>
  import('./WhatsNewModal').then((m) => ({ default: m.WhatsNewModal }))
);
const ChangePasswordScreen = lazy(() =>
  import('../screens/ChangePasswordScreen').then((m) => ({ default: m.ChangePasswordScreen }))
);
const SessionExpiredScreen = lazy(() =>
  import('../screens/SessionExpiredScreen').then((m) => ({ default: m.SessionExpiredScreen }))
);
const ReferAndEarnScreen = lazy(() =>
  import('../screens/ReferAndEarnScreen').then((m) => ({ default: m.ReferAndEarnScreen }))
);
const ReferralRedirectScreen = lazy(() =>
  import('../screens/ReferralRedirectScreen').then((m) => ({ default: m.ReferralRedirectScreen }))
);
const LearnAccountScreen = lazy(() =>
  import('../screens/learn/LearnAccountScreen').then((m) => ({ default: m.LearnAccountScreen }))
);
const LearnMoreScreen = lazy(() =>
  import('../screens/learn/LearnMoreScreen').then((m) => ({ default: m.LearnMoreScreen }))
);
const LearnOverviewScreen = lazy(() =>
  import('../screens/learn/LearnOverviewScreen').then((m) => ({ default: m.LearnOverviewScreen }))
);
const LearnTimetableScreen = lazy(() =>
  import('../screens/learn/LearnTimetableScreen').then((m) => ({ default: m.LearnTimetableScreen }))
);
const TeachAccountScreen = lazy(() =>
  import('../screens/teach/TeachAccountScreen').then((m) => ({ default: m.TeachAccountScreen }))
);
const TeachBoardingScreen = lazy(() =>
  import('../screens/teach/TeachBoardingScreen').then((m) => ({ default: m.TeachBoardingScreen }))
);
const TeachCalendarScreen = lazy(() =>
  import('../screens/teach/TeachCalendarScreen').then((m) => ({ default: m.TeachCalendarScreen }))
);
const TeachExamsScreen = lazy(() =>
  import('../screens/teach/TeachExamsScreen').then((m) => ({ default: m.TeachExamsScreen }))
);
const TeachHelpScreen = lazy(() =>
  import('../screens/teach/TeachHelpScreen').then((m) => ({ default: m.TeachHelpScreen }))
);
const TeachLearnersScreen = lazy(() =>
  import('../screens/teach/TeachLearnersScreen').then((m) => ({ default: m.TeachLearnersScreen }))
);
const TeachMarksScreen = lazy(() =>
  import('../screens/teach/TeachMarksScreen').then((m) => ({ default: m.TeachMarksScreen }))
);
const TeachMoreScreen = lazy(() =>
  import('../screens/teach/TeachMoreScreen').then((m) => ({ default: m.TeachMoreScreen }))
);
const TeachOverviewScreen = lazy(() =>
  import('../screens/teach/TeachOverviewScreen').then((m) => ({ default: m.TeachOverviewScreen }))
);
const TeachSchemeDetailScreen = lazy(() =>
  import('../screens/teach/TeachSchemeDetailScreen').then((m) => ({
    default: m.TeachSchemeDetailScreen,
  }))
);
const TeachSchemesScreen = lazy(() =>
  import('../screens/teach/TeachSchemesScreen').then((m) => ({ default: m.TeachSchemesScreen }))
);
const TeachSettingsScreen = lazy(() =>
  import('../screens/teach/TeachSettingsScreen').then((m) => ({ default: m.TeachSettingsScreen }))
);
const TeachTeachersScreen = lazy(() =>
  import('../screens/teach/TeachTeachersScreen').then((m) => ({ default: m.TeachTeachersScreen }))
);
const TeachTimetableScreen = lazy(() =>
  import('../screens/teach/TeachTimetableScreen').then((m) => ({ default: m.TeachTimetableScreen }))
);
const TeachWorkspaceScreen = lazy(() =>
  import('../screens/teach/TeachWorkspaceScreen').then((m) => ({ default: m.TeachWorkspaceScreen }))
);

// [3] Low data use: lazy-load heavy modules (PDF, OCR, charts, analytics, live class, forms) only when visited
const ParentResultsPortalScreen = lazy(() =>
  import('../screens/ParentResultsPortalScreen').then((m) => ({
    default: m.ParentResultsPortalScreen,
  }))
);
const SupportCentreScreen = lazy(() =>
  import('../screens/SupportCentreScreen').then((m) => ({
    default: m.SupportCentreScreen,
  }))
);
const PublicInfoScreen = lazy(() =>
  import('../screens/PublicInfoScreen').then((m) => ({
    default: m.PublicInfoScreen,
  }))
);
const GuidesScreen = lazy(() =>
  import('../screens/GuidesScreen').then((m) => ({
    default: m.GuidesScreen,
  }))
);
const CareerGuidanceScreen = lazy(() =>
  import('../screens/CareerGuidanceScreen').then((m) => ({
    default: m.CareerGuidanceScreen,
  }))
);
const WafulaLibraryScreen = lazy(() =>
  import('../screens/WafulaLibraryScreen').then((m) => ({
    default: m.WafulaLibraryScreen,
  }))
);
const PublicLibraryScreen = lazy(() =>
  import('../screens/PublicLibraryScreen').then((m) => ({
    default: m.PublicLibraryScreen,
  }))
);
const PublicResourceDetailScreen = lazy(() =>
  import('../screens/PublicResourceDetailScreen').then((m) => ({
    default: m.PublicResourceDetailScreen,
  }))
);
const PublicLibraryAdminPanel = lazy(() =>
  import('./publicLibrary/PublicLibraryAdminPanel').then((m) => ({
    default: m.PublicLibraryAdminPanel,
  }))
);
const WafulaWorkspaceScreen = lazy(() =>
  import('../screens/WafulaWorkspaceScreen').then((m) => ({
    default: m.WafulaWorkspaceScreen,
  }))
);
const WafulaAdminScreen = lazy(() =>
  import('../screens/WafulaAdminScreen').then((m) => ({
    default: m.WafulaAdminScreen,
  }))
);

const LearnAssignmentsScreen = lazy(() =>
  import('../screens/learn/LearnAssignmentsScreen').then((m) => ({
    default: m.LearnAssignmentsScreen,
  }))
);
const LearnLibraryScreen = lazy(() =>
  import('../screens/learn/LearnLibraryScreen').then((m) => ({ default: m.LearnLibraryScreen }))
);
const LearnLiveClassScreen = lazy(() =>
  import('../screens/learn/LearnLiveClassScreen').then((m) => ({ default: m.LearnLiveClassScreen }))
);
const LearnMessagesScreen = lazy(() =>
  import('../screens/learn/LearnMessagesScreen').then((m) => ({ default: m.LearnMessagesScreen }))
);
const LearnResultsScreen = lazy(() =>
  import('../screens/learn/LearnResultsScreen').then((m) => ({ default: m.LearnResultsScreen }))
);
const LearnFeesScreen = lazy(() =>
  import('../screens/learn/LearnFeesScreen').then((m) => ({ default: m.LearnFeesScreen }))
);
const TeachFeesScreen = lazy(() =>
  import('../screens/teach/TeachFeesScreen').then((m) => ({ default: m.TeachFeesScreen }))
);
const TeachProjectRequestsScreen = lazy(() =>
  import('../screens/teach/TeachProjectRequestsScreen').then((m) => ({
    default: m.TeachProjectRequestsScreen,
  }))
);
const ParentProjectPayScreen = lazy(() =>
  import('../screens/ParentProjectPayScreen').then((m) => ({
    default: m.ParentProjectPayScreen,
  }))
);

const TeachActivityLogScreen = lazy(() =>
  import('../screens/teach/TeachActivityLogScreen').then((m) => ({
    default: m.TeachActivityLogScreen,
  }))
);
const TeachAssignmentsScreen = lazy(() =>
  import('../screens/teach/TeachAssignmentsScreen').then((m) => ({
    default: m.TeachAssignmentsScreen,
  }))
);
const TeachCommunicationsScreen = lazy(() =>
  import('../screens/teach/TeachCommunicationsScreen').then((m) => ({
    default: m.TeachCommunicationsScreen,
  }))
);
const TeachDataScreen = lazy(() =>
  import('../screens/teach/TeachDataScreen').then((m) => ({ default: m.TeachDataScreen }))
);
const TeachDocumentsScreen = lazy(() =>
  import('../screens/teach/TeachDocumentsScreen').then((m) => ({ default: m.TeachDocumentsScreen }))
);
const TeachInsightsScreen = lazy(() =>
  import('../screens/teach/TeachInsightsScreen').then((m) => ({ default: m.TeachInsightsScreen }))
);
const TeachLibraryScreen = lazy(() =>
  import('../screens/teach/TeachLibraryScreen').then((m) => ({ default: m.TeachLibraryScreen }))
);
const TeachLiveClassScreen = lazy(() =>
  import('../screens/teach/TeachLiveClassScreen').then((m) => ({ default: m.TeachLiveClassScreen }))
);
const TeachMessagesScreen = lazy(() =>
  import('../screens/teach/TeachMessagesScreen').then((m) => ({ default: m.TeachMessagesScreen }))
);
const TeachNoticesScreen = lazy(() =>
  import('../screens/teach/TeachNoticesScreen').then((m) => ({ default: m.TeachNoticesScreen }))
);
const TeachRegisterScreen = lazy(() =>
  import('../screens/teach/TeachRegisterScreen').then((m) => ({ default: m.TeachRegisterScreen }))
);
const TeachResultsScreen = lazy(() =>
  import('../screens/teach/TeachResultsScreen').then((m) => ({ default: m.TeachResultsScreen }))
);
const TeachSummaryScreen = lazy(() =>
  import('../screens/teach/TeachSummaryScreen').then((m) => ({ default: m.TeachSummaryScreen }))
);
const TeachSystemAuditScreen = lazy(() =>
  import('../screens/teach/TeachSystemAuditScreen').then((m) => ({
    default: m.TeachSystemAuditScreen,
  }))
);
const TeachUserAnalyticsScreen = lazy(() =>
  import('../screens/teach/TeachUserAnalyticsScreen').then((m) => ({
    default: m.TeachUserAnalyticsScreen,
  }))
);
const TeachWalletScreen = lazy(() =>
  import('../screens/teach/TeachWalletScreen').then((m) => ({
    default: m.TeachWalletScreen,
  }))
);
const TeachEmailAdminScreen = lazy(() =>
  import('../screens/teach/TeachEmailAdminScreen').then((m) => ({
    default: m.TeachEmailAdminScreen,
  }))
);

function RouteFallback() {
  return (
    <div className="space-y-4 py-2">
      <FriendlyLoader compact label="Loading your page…" />
      <Skeleton variant="card" count={1} />
    </div>
  );
}

function SplashOverlay({ visible }: { visible: boolean }) {
  const [rendered, setRendered] = useState(visible);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (visible) {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setRendered(true);
      return;
    }

    timerRef.current = window.setTimeout(() => {
      setRendered(false);
    }, 300);

    return () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [visible]);

  if (!rendered) return null;

  return (
    <div
      aria-hidden={!visible}
      className={`fixed inset-0 z-[100] bg-[var(--mh-bg)] text-[var(--mh-text)] flex items-center justify-center p-6 transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    >
      <div className="flex flex-col items-center gap-4 text-center">
        <ProductLogo
          variant="wide"
          className="!border-0 !bg-transparent !shadow-none !p-0"
          imgClassName="h-8 w-auto object-contain select-none"
        />
        <FriendlyLoader
          label="Wafula is getting ready…"
          subtitle="Your AI learning & research assistant"
        />
      </div>
    </div>
  );
}

function getHomeRoute(role: 'admin' | 'teacher' | 'student'): string {
  return role === 'student' ? '/learn' : '/teach';
}

function isReturnPathAllowed(
  path: string | null,
  role: 'admin' | 'teacher' | 'student'
): path is string {
  if (!path) return false;
  if (role === 'student') {
    return path.startsWith('/learn');
  }
  if (role === 'teacher') {
    if (
      path.startsWith('/teach/summary') ||
      path.startsWith('/teach/insights') ||
      path.startsWith('/teach/wallet') ||
      path.startsWith('/teach/teachers') ||
      path.startsWith('/teach/activity') ||
      path.startsWith('/teach/settings') ||
      path.startsWith('/teach/data') ||
      path.startsWith('/teach/audit') ||
      path.startsWith('/teach/email-admin')
    ) {
      return false;
    }
    return path.startsWith('/teach');
  }
  return path.startsWith('/teach');
}

export function RoleRouter() {
  const {
    session,
    profile,
    loading,
    profileError,
    isPlatformAdmin,
    sessionExpired,
    returnToPath,
    clearReturnToPath,
    refreshProfile,
    signOut,
  } = useAuth();
  const navigate = useNavigate();

  // [1] Track whether first-login profile completion is satisfied or skipped/deferred for now
  const [onboardingUnlocked, setOnboardingUnlocked] = useState(false);
  const [onboardingManualOpen, setOnboardingManualOpen] = useState(false);

  const dismissedSync = Boolean(profile?.id && isProfileOnboardingDismissed(profile.id));

  useEffect(() => {
    if (!profile?.id) {
      setOnboardingUnlocked(false);
      setOnboardingManualOpen(false);
      return;
    }
    setOnboardingUnlocked(isProfileOnboardingDismissed(profile.id));
  }, [profile?.id]);

  // Allow users to re-open their profile completion sheet from Overview ("Finish up") or Settings
  useEffect(() => {
    const handler = () => {
      if (profile?.id) {
        clearProfileOnboardingFlags(profile.id);
        setOnboardingManualOpen(true);
        setOnboardingUnlocked(false);
      }
    };
    window.addEventListener('mh:open-profile-completion', handler);
    return () => window.removeEventListener('mh:open-profile-completion', handler);
  }, [profile?.id]);

  // Restore user's pre-expiry path after re-authentication when valid for their role
  useEffect(() => {
    if (!session || !profile || profile.must_change || !returnToPath) return;
    const target = isReturnPathAllowed(returnToPath, profile.role)
      ? returnToPath
      : getHomeRoute(profile.role);
    clearReturnToPath();
    navigate(target, { replace: true });
  }, [session, profile, returnToPath, clearReturnToPath, navigate]);

  const location = useLocation();
  const showSplash = loading || Boolean(session && !profile && !profileError);

  useEffect(() => {
    applyRouteSeo(location.pathname);
  }, [location.pathname]);

  // Defer floating assistant mount until idle so initial paint/LCP stays uncontended
  const [mountAssistant, setMountAssistant] = useState(false);
  useEffect(() => {
    const idleApi = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let timerId: number | undefined;
    let idleId: number | undefined;
    if (typeof idleApi.requestIdleCallback === 'function') {
      idleId = idleApi.requestIdleCallback(() => setMountAssistant(true), { timeout: 2200 });
    } else {
      timerId = window.setTimeout(() => setMountAssistant(true), 1200);
    }
    return () => {
      if (idleId !== undefined && typeof idleApi.cancelIdleCallback === 'function') {
        idleApi.cancelIdleCallback(idleId);
      }
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, []);

  useEffect(() => {
    if (isSearchCrawler()) return;
    const isHome = location.pathname === '/' || location.pathname === '/login';
    if (isHome && !session) return;
    const idleApi = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let timerId: number | undefined;
    let idleId: number | undefined;
    const load = () => {
      void loadPublicSeoOverrides().then(() => applyRouteSeo(location.pathname));
    };
    if (isHome) {
      if (typeof idleApi.requestIdleCallback === 'function') {
        idleId = idleApi.requestIdleCallback(load, { timeout: 4000 });
      } else {
        timerId = window.setTimeout(load, 2500);
      }
    } else {
      load();
    }
    return () => {
      if (idleId !== undefined && typeof idleApi.cancelIdleCallback === 'function') {
        idleApi.cancelIdleCallback(idleId);
      }
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!session || !profile) return;
    trackAnalyticsEvent({ type: 'page_visit', path: location.pathname });
  }, [session, profile, location.pathname]);

  if (
    location.pathname === '/results-portal' ||
    location.pathname === '/portal' ||
    location.pathname === '/results' ||
    location.pathname.startsWith('/results/')
  ) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <ParentResultsPortalScreen />
      </Suspense>
    );
  }

  if (sessionExpired) {
    return (
      <>
        <SplashOverlay visible={showSplash} />
        <Suspense fallback={<RouteFallback />}>
          <SessionExpiredScreen />
        </Suspense>
      </>
    );
  }

  if (session && !profile && profileError) {
    return (
      <>
        <SplashOverlay visible={showSplash} />
        <div className="min-h-dvh text-[var(--mh-text)] flex items-center justify-center p-4">
          <GlassCard padding="lg" className="w-full max-w-md space-y-4">
            <h1 className="text-lg font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Could not load profile
            </h1>
            <p className="text-sm font-semibold text-[var(--mh-muted)]">{profileError}</p>
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => void refreshProfile().catch(() => {})}
                className="btn-primary flex-1"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="btn-tonal"
              >
                Sign out
              </button>
            </div>
          </GlassCard>
        </div>
      </>
    );
  }

  // Unauthenticated -> /login (preserve public Parent Results Portal & 404 for unknown paths)
  if (!session || !profile) {
    return (
      <>
        <SplashOverlay visible={showSplash} />
        {!showSplash && (
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<SignInScreen />} />
              <Route path="/login" element={<SignInScreen />} />
              <Route path="/wafula" element={<WafulaLibraryScreen />} />
              <Route path="/library" element={<PublicLibraryScreen />} />
              <Route path="/library/resource/:slug" element={<PublicResourceDetailScreen expectedType="resource" />} />
              <Route path="/library/course/:slug" element={<PublicResourceDetailScreen expectedType="course" />} />
              <Route path="/library/:idOrSlug" element={<PublicLibraryScreen />} />
              <Route path="/library-assistant" element={<WafulaLibraryScreen />} />
              <Route path="/results-portal" element={<ParentResultsPortalScreen />} />
              <Route path="/portal" element={<ParentResultsPortalScreen />} />
              <Route path="/results" element={<ParentResultsPortalScreen />} />
              <Route path="/results/:slug" element={<ParentResultsPortalScreen />} />
              <Route path="/about" element={<PublicInfoScreen page="about" />} />
              <Route path="/contact" element={<PublicInfoScreen page="contact" />} />
              <Route path="/support" element={<PublicInfoScreen page="support" />} />
              <Route path="/privacy" element={<PublicInfoScreen page="privacy" />} />
              <Route path="/terms" element={<PublicInfoScreen page="terms" />} />
              <Route path="/guides" element={<GuidesScreen />} />
              <Route path="/guides/:slug" element={<GuidesScreen />} />
              <Route path="/pay/:requestId" element={<ParentProjectPayScreen />} />
              <Route path="/ref/:code" element={<ReferralRedirectScreen />} />
              <Route path="/change-password" element={<Navigate to="/login" replace />} />
              <Route path="/teach/*" element={<Navigate to="/login" replace />} />
              <Route path="/learn/*" element={<Navigate to="/login" replace />} />
              <Route
                path="*"
                element={<NotFoundScreen homePath="/login" ctaLabel="Go to sign in" />}
              />
            </Routes>
          </Suspense>
        )}
        {!showSplash &&
          mountAssistant &&
          location.pathname !== '/' &&
          location.pathname !== '/login' && (
            <Suspense fallback={null}>
              <WafulaAssistantWidget />
            </Suspense>
          )}
      </>
    );
  }

  // Forced password change when must_change is true
  if (profile.must_change) {
    return (
      <>
        <SplashOverlay visible={showSplash} />
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/change-password" element={<ChangePasswordScreen />} />
            <Route path="*" element={<Navigate to="/change-password" replace />} />
          </Routes>
        </Suspense>
      </>
    );
  }

  // [1] First-login Profile Completion Gate (never flash when already dismissed/completed)
  const effectiveOnboardingUnlocked = !onboardingManualOpen && (onboardingUnlocked || dismissedSync);
  if (!effectiveOnboardingUnlocked) {
    return (
      <>
        <SplashOverlay visible={showSplash} />
        <Suspense fallback={<RouteFallback />}>
          <ProfileCompletionGate
            manuallyOpened={onboardingManualOpen}
            onUnlocked={() => {
              setOnboardingManualOpen(false);
              setOnboardingUnlocked(true);
            }}
          />
        </Suspense>
      </>
    );
  }

  const homePath = getHomeRoute(profile.role);
  const isDosUser = String(profile.trole || '').toLowerCase().includes('dos');

  return (
    <>
      <SplashOverlay visible={showSplash} />
      {/* Wafula Guided Tour (first visit only; replayable via More > Guide) */}
      <Suspense fallback={null}>
        <WafulaTour isDos={isDosUser} />
        <WhatsNewModal />
        <StaffEmailPrompt />
      </Suspense>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Navigate to={homePath} replace />} />
          <Route path="/login" element={<Navigate to={homePath} replace />} />
          <Route path="/wafula" element={<WafulaLibraryScreen />} />
          <Route path="/library" element={<PublicLibraryScreen />} />
          <Route path="/library/resource/:slug" element={<PublicResourceDetailScreen expectedType="resource" />} />
          <Route path="/library/course/:slug" element={<PublicResourceDetailScreen expectedType="course" />} />
          <Route path="/library/:idOrSlug" element={<PublicLibraryScreen />} />
          <Route path="/library-assistant" element={<WafulaLibraryScreen />} />
          <Route path="/change-password" element={<Navigate to={homePath} replace />} />
          <Route path="/results-portal" element={<ParentResultsPortalScreen />} />
          <Route path="/portal" element={<ParentResultsPortalScreen />} />
          <Route path="/results" element={<ParentResultsPortalScreen />} />
          <Route path="/results/:slug" element={<ParentResultsPortalScreen />} />
          <Route path="/about" element={<PublicInfoScreen page="about" />} />
          <Route path="/contact" element={<PublicInfoScreen page="contact" />} />
          <Route path="/support" element={<PublicInfoScreen page="support" />} />
          <Route path="/privacy" element={<PublicInfoScreen page="privacy" />} />
          <Route path="/terms" element={<PublicInfoScreen page="terms" />} />
          <Route path="/guides" element={<GuidesScreen />} />
          <Route path="/guides/:slug" element={<GuidesScreen />} />
          <Route path="/pay/:requestId" element={<ParentProjectPayScreen />} />
          <Route path="/ref/:code" element={<ReferralRedirectScreen />} />

          {/* Teacher & Admin Workspace */}
          {profile.role !== 'student' && (
            <Route path="/teach" element={<AppShell />}>
              <Route index element={<TeachOverviewScreen />} />
              <Route path="learners" element={<TeachLearnersScreen />} />
              <Route path="register" element={<TeachRegisterScreen />} />
              <Route path="boarding" element={<TeachBoardingScreen />} />
              <Route path="marks" element={<TeachMarksScreen />} />
              <Route path="results" element={<TeachResultsScreen />} />
              <Route path="more" element={<TeachMoreScreen />} />
              <Route path="assignments" element={<TeachAssignmentsScreen />} />
              <Route path="calendar" element={<TeachCalendarScreen />} />
              <Route path="timetable" element={<TeachTimetableScreen />} />
              <Route path="library" element={<TeachLibraryScreen />} />
              <Route path="schemes" element={<TeachSchemesScreen />} />
              <Route path="schemes/:schemeId" element={<TeachSchemeDetailScreen />} />
              <Route path="live" element={<TeachLiveClassScreen />} />
              <Route path="documents" element={<TeachDocumentsScreen />} />
              <Route path="communications" element={<TeachCommunicationsScreen />} />
              <Route path="messages" element={<TeachMessagesScreen />} />
              <Route path="notices" element={<TeachNoticesScreen />} />
              <Route path="exams" element={<TeachExamsScreen />} />
              <Route path="support" element={<SupportCentreScreen />} />
              <Route path="help" element={<TeachHelpScreen />} />
              <Route path="wafula" element={<WafulaWorkspaceScreen />} />
              <Route path="career" element={<CareerGuidanceScreen />} />
              <Route path="workspace" element={<TeachWorkspaceScreen />} />
              <Route path="account" element={<TeachAccountScreen />} />
              <Route path="wallet" element={<TeachWalletScreen />} />
              <Route path="referrals" element={<ReferAndEarnScreen />} />
              <Route path="fees" element={<TeachFeesScreen />} />
              <Route path="projects" element={<TeachProjectRequestsScreen />} />
              {(profile.role === 'admin' || (profile.role as string) === 'head') && (
                <>
                  <Route path="summary" element={<TeachSummaryScreen />} />
                  <Route path="insights" element={<TeachInsightsScreen />} />
                  <Route path="teachers" element={<TeachTeachersScreen />} />
                  <Route path="activity" element={<TeachActivityLogScreen />} />
                  <Route path="settings" element={<TeachSettingsScreen />} />
                  <Route path="data" element={<TeachDataScreen />} />
                  <Route path="audit" element={<TeachSystemAuditScreen />} />
                  <Route path="wafula-admin" element={<WafulaAdminScreen />} />
                  <Route path="public-library-admin" element={<PublicLibraryAdminPanel />} />
                  <Route path="user-analytics" element={<TeachUserAnalyticsScreen />} />
                </>
              )}
              {isPlatformAdmin && (
                <Route path="email-admin" element={<TeachEmailAdminScreen />} />
              )}
              <Route
                path="*"
                element={<NotFoundScreen homePath="/teach" ctaLabel="Back to home" embedded />}
              />
            </Route>
          )}

          {/* Student Workspace */}
          {profile.role === 'student' && (
            <Route path="/learn" element={<AppShell />}>
              <Route index element={<LearnOverviewScreen />} />
              <Route path="results" element={<LearnResultsScreen />} />
              <Route path="fees" element={<LearnFeesScreen />} />
              <Route path="assignments" element={<LearnAssignmentsScreen />} />
              <Route path="timetable" element={<LearnTimetableScreen />} />
              <Route path="library" element={<LearnLibraryScreen />} />
              <Route path="more" element={<LearnMoreScreen />} />
              <Route path="live" element={<LearnLiveClassScreen />} />
              <Route path="messages" element={<LearnMessagesScreen />} />
              <Route path="support" element={<SupportCentreScreen />} />
              <Route path="guide" element={<TeachHelpScreen />} />
              <Route path="wafula" element={<WafulaWorkspaceScreen />} />
              <Route path="career" element={<CareerGuidanceScreen />} />
              <Route path="account" element={<LearnAccountScreen />} />
              <Route path="referrals" element={<ReferAndEarnScreen />} />
              <Route
                path="*"
                element={<NotFoundScreen homePath="/learn" ctaLabel="Back to home" embedded />}
              />
            </Route>
          )}

          <Route
            path="*"
            element={<NotFoundScreen homePath={homePath} ctaLabel="Back to home" />}
          />
        </Routes>
      </Suspense>
      {mountAssistant && (
        <Suspense fallback={null}>
          <WafulaAssistantWidget />
        </Suspense>
      )}
    </>
  );
}
