import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  flushAnalyticsQueue,
  rotateAnalyticsSession,
  trackAnalyticsEvent,
} from '../lib/analyticsTracker';
import { setActiveSchoolId as syncDocsSchoolId } from '../lib/docs';
import { formatServerError, isSessionExpiredError } from '../lib/errors';
import { notifySessionExpired, subscribeSessionExpired } from '../lib/sessionEvents';
import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  fetchAllRows,
  resilientSupabaseFetch,
  supabase,
  usernameToEmail,
} from '../lib/supabase';
import type { SchoolRecord, UserProfile } from '../types/app';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  profileError: string | null;
  schools: SchoolRecord[];
  schoolsLoading: boolean;
  schoolsError: string | null;
  activeSchoolId: string | null;
  activeSchool: SchoolRecord | null;
  isPlatformAdmin: boolean;
  setSelectedSchoolId: (schoolId: string) => void;
  reloadSchools: () => Promise<void>;
  sessionExpired: boolean;
  returnToPath: string | null;
  acknowledgeSessionExpired: () => void;
  clearReturnToPath: () => void;
  signIn: (username: string, password: string) => Promise<UserProfile>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<UserProfile | null>;
  updatePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  requestPasswordReset: (username: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SESSION_CHECK_INTERVAL_MS = 45_000;
const SCHOOL_CHOICE_PREFIX = 'mwalimu_admin_school_';

function getStoredSchoolChoice(userId: string): string | null {
  try {
    const key = `${SCHOOL_CHOICE_PREFIX}${userId}`;
    return sessionStorage.getItem(key) || localStorage.getItem(key);
  } catch {
    return null;
  }
}

function setStoredSchoolChoice(userId: string, schoolId: string | null): void {
  const key = `${SCHOOL_CHOICE_PREFIX}${userId}`;
  try {
    if (schoolId) {
      sessionStorage.setItem(key, schoolId);
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
  try {
    if (schoolId) {
      localStorage.setItem(key, schoolId);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

function captureCurrentReturnPath(): string | null {
  if (typeof window === 'undefined') return null;
  const full = `${window.location.pathname}${window.location.search}`;
  if (
    full === '/' ||
    full.startsWith('/login') ||
    full.startsWith('/change-password')
  ) {
    return null;
  }
  return full;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Platform admin (role === 'admin' && school_id === null) school picker state
  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [schoolsLoading, setSchoolsLoading] = useState<boolean>(false);
  const [schoolsError, setSchoolsError] = useState<string | null>(null);
  const [selectedSchoolIdState, setSelectedSchoolIdState] = useState<string | null>(null);

  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [returnToPath, setReturnToPath] = useState<string | null>(null);

  const hadSessionRef = useRef<boolean>(false);
  const explicitSignOutRef = useRef<boolean>(false);
  const profileRef = useRef<UserProfile | null>(null);
  profileRef.current = profile;
  const profileInFlightRef = useRef<{ userId: string; promise: Promise<UserProfile | null> } | null>(null);

  const isPlatformAdmin = Boolean(profile && profile.role === 'admin' && !profile.school_id);

  const activeSchoolId = useMemo(() => {
    if (!profile) return null;
    if (profile.school_id) return profile.school_id;
    if (profile.role === 'admin') return selectedSchoolIdState;
    return null;
  }, [profile, selectedSchoolIdState]);

  const activeSchool = useMemo(
    () => schools.find((s) => s.id === activeSchoolId) ?? null,
    [schools, activeSchoolId]
  );

  // Keep docs.ts activeSchoolId synced whenever resolved activeSchoolId changes
  useEffect(() => {
    syncDocsSchoolId(activeSchoolId);
  }, [activeSchoolId]);

  const loadSchoolsForAdmin = useCallback(async (loadedProfile: UserProfile | null) => {
    if (!loadedProfile || loadedProfile.role !== 'admin') {
      setSchools([]);
      setSchoolsError(null);
      setSchoolsLoading(false);
      return;
    }

    setSchoolsLoading(true);
    setSchoolsError(null);
    try {
      const rows = await fetchAllRows<SchoolRecord>((from, to) =>
        supabase.from('schools').select('*').range(from, to)
      );
      const sorted = [...rows].sort((a, b) =>
        String(a.name ?? '').localeCompare(String(b.name ?? ''))
      );
      setSchools(sorted);

      if (!loadedProfile.school_id) {
        if (sorted.length === 1) {
          const onlyId = sorted[0].id;
          setSelectedSchoolIdState(onlyId);
          setStoredSchoolChoice(loadedProfile.id, onlyId);
        } else if (sorted.length > 1) {
          const remembered = getStoredSchoolChoice(loadedProfile.id);
          if (remembered && sorted.some((s) => s.id === remembered)) {
            setSelectedSchoolIdState(remembered);
          } else {
            setSelectedSchoolIdState((prev) =>
              prev && sorted.some((s) => s.id === prev) ? prev : null
            );
          }
        } else {
          setSelectedSchoolIdState(null);
        }
      }
    } catch (err) {
      if (isSessionExpiredError(err)) {
        notifySessionExpired();
        return;
      }
      setSchoolsError(formatServerError(err));
    } finally {
      setSchoolsLoading(false);
    }
  }, []);

  const setSelectedSchoolId = useCallback(
    (schoolId: string) => {
      const clean = schoolId.trim() || null;
      setSelectedSchoolIdState(clean);
      if (profile?.id) {
        setStoredSchoolChoice(profile.id, clean);
      }
    },
    [profile?.id]
  );

  const reloadSchools = useCallback(async () => {
    await loadSchoolsForAdmin(profile);
  }, [loadSchoolsForAdmin, profile]);

  const triggerSessionExpired = useCallback(() => {
    if (explicitSignOutRef.current) return;
    trackAnalyticsEvent({
      type: 'session_timeout',
      path: typeof window !== 'undefined' ? window.location.pathname || '/' : '/',
      label: 'Session expired or timed out',
      flushImmediately: true,
    });
    hadSessionRef.current = false;
    setReturnToPath((prev) => prev ?? captureCurrentReturnPath());
    setSession(null);
    setUser(null);
    setProfile(null);
    setProfileError(null);
    setSchools([]);
    setSchoolsError(null);
    setSelectedSchoolIdState(null);
    syncDocsSchoolId(null);
    setSessionExpired(true);
    void supabase.auth.signOut().catch(() => {});
  }, []);

  useEffect(() => {
    return subscribeSessionExpired(() => {
      triggerSessionExpired();
    });
  }, [triggerSessionExpired]);

  const fetchProfile = useCallback(async (userId: string): Promise<UserProfile | null> => {
    const existing = profileInFlightRef.current;
    if (existing && existing.userId === userId) {
      return existing.promise;
    }

    const run = (async (): Promise<UserProfile | null> => {
      setProfileError(null);
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      if (error) {
        if (isSessionExpiredError(error)) {
          notifySessionExpired();
        }
        const formatted = formatServerError(error);
        setProfileError(formatted);
        throw new Error(formatted);
      }

      const loaded = data as UserProfile;
      setProfile(loaded);
      if (loaded.school_id) {
        syncDocsSchoolId(loaded.school_id);
      } else if (loaded.role === 'admin') {
        const remembered = getStoredSchoolChoice(loaded.id);
        if (remembered) {
          setSelectedSchoolIdState(remembered);
          syncDocsSchoolId(remembered);
        }
      }
      return loaded;
    })();

    profileInFlightRef.current = { userId, promise: run };
    try {
      return await run;
    } finally {
      if (profileInFlightRef.current?.promise === run) {
        profileInFlightRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    const init = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!mounted) return;

        setSession(data.session);
        setUser(data.session?.user ?? null);

        if (data.session?.user) {
          hadSessionRef.current = true;
          try {
            await fetchProfile(data.session.user.id);
            trackAnalyticsEvent({ type: 'app_open', path: window.location.pathname || '/' });
          } catch {
            if (mounted) {
              setProfile(null);
              syncDocsSchoolId(null);
            }
          }
        } else {
          hadSessionRef.current = false;
          setProfile(null);
          syncDocsSchoolId(null);
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    void init();

    const { data: authSub } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (!nextSession?.user) {
        if (
          event === 'SIGNED_OUT' &&
          hadSessionRef.current &&
          !explicitSignOutRef.current
        ) {
          triggerSessionExpired();
        } else {
          hadSessionRef.current = false;
          setProfile(null);
          setProfileError(null);
          setSchools([]);
          setSelectedSchoolIdState(null);
          syncDocsSchoolId(null);
        }
        setLoading(false);
        return;
      }

      hadSessionRef.current = true;
      explicitSignOutRef.current = false;

      // Defer profile fetch outside the auth callback lock
      window.setTimeout(() => {
        if (!mounted) return;
        if (profileRef.current?.id === nextSession.user.id && event === 'TOKEN_REFRESHED') {
          return;
        }
        fetchProfile(nextSession.user.id).catch(() => {
          if (mounted && profileRef.current?.id !== nextSession.user.id) {
            setProfile(null);
            syncDocsSchoolId(null);
          }
        });
      }, 0);
    });

    return () => {
      mounted = false;
      authSub.subscription.unsubscribe();
    };
  }, [fetchProfile, triggerSessionExpired]);

  // Load `schools` whenever an admin profile is active (required for platform admin with school_id === null,
  // and useful to display active school name/logo for school admins too)
  useEffect(() => {
    if (!profile || profile.role !== 'admin') {
      setSchools([]);
      setSchoolsError(null);
      setSchoolsLoading(false);
      return;
    }
    void loadSchoolsForAdmin(profile);
  }, [profile, loadSchoolsForAdmin]);

  // Verify session on window focus and every 45 seconds while signed in
  useEffect(() => {
    if (!session) return;

    const verifySession = async () => {
      if (explicitSignOutRef.current) return;
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error && isSessionExpiredError(error)) {
          triggerSessionExpired();
          return;
        }
        if (!data.session && hadSessionRef.current && !explicitSignOutRef.current) {
          triggerSessionExpired();
        }
      } catch {
        // Ignore transient network errors during offline periods
      }
    };

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void verifySession();
      }
    };

    const onOffline = () => {
      trackAnalyticsEvent({
        type: 'network_frozen',
        path: window.location.pathname || '/',
        label: 'Internet access disconnected',
      });
    };

    const onOnline = () => {
      trackAnalyticsEvent({
        type: 'network_resumed',
        path: window.location.pathname || '/',
        label: 'Internet access restored',
        flushImmediately: true,
      });
      void flushAnalyticsQueue();
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    const intervalId = window.setInterval(() => {
      void verifySession();
    }, SESSION_CHECK_INTERVAL_MS);
    const heartbeatId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        trackAnalyticsEvent({
          type: 'heartbeat',
          path: window.location.pathname || '/',
        });
      }
    }, 60_000);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.clearInterval(intervalId);
      window.clearInterval(heartbeatId);
    };
  }, [session, triggerSessionExpired]);

  const acknowledgeSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const clearReturnToPath = useCallback(() => {
    setReturnToPath(null);
  }, []);

  const signIn = useCallback(
    async (username: string, password: string): Promise<UserProfile> => {
      explicitSignOutRef.current = false;
      setSessionExpired(false);

      const email = usernameToEmail(username);
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error || !data.user || !data.session) {
        throw new Error(formatServerError(error || 'Sign in failed.'));
      }

      hadSessionRef.current = true;
      setSession(data.session);
      setUser(data.user);
      const loadedProfile = await fetchProfile(data.user.id);
      if (!loadedProfile) {
        throw new Error('Your account profile could not be loaded.');
      }
      rotateAnalyticsSession();
      trackAnalyticsEvent({
        type: 'login',
        path: window.location.pathname || '/',
        label: loadedProfile.role,
        flushImmediately: true,
      });
      return loadedProfile;
    },
    [fetchProfile]
  );

  const signOut = useCallback(async () => {
    explicitSignOutRef.current = true;
    hadSessionRef.current = false;
    trackAnalyticsEvent({
      type: 'logout',
      path: typeof window !== 'undefined' ? window.location.pathname || '/' : '/',
      label: 'Signed out manually',
      flushImmediately: true,
    });
    await flushAnalyticsQueue().catch(() => {});
    if (profile?.id) {
      setStoredSchoolChoice(profile.id, null);
    }
    setSessionExpired(false);
    setReturnToPath(null);
    setSchools([]);
    setSchoolsError(null);
    setSelectedSchoolIdState(null);
    await supabase.auth.signOut();
    setSession(null);
    setUser(null);
    setProfile(null);
    setProfileError(null);
    syncDocsSchoolId(null);
  }, [profile?.id]);

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    if (!user?.id) return null;
    return fetchProfile(user.id);
  }, [user?.id, fetchProfile]);

  const updatePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<void> => {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        notifySessionExpired();
        throw new Error('Your session has expired. Please sign in again.');
      }

      const response = await resilientSupabaseFetch(`${SUPABASE_URL}/functions/v1/api`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'update_me',
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });

      let payload: { error?: string; message?: string } = {};
      try {
        payload = (await response.json()) as { error?: string; message?: string };
      } catch {
        // Ignore empty or non-JSON response bodies
      }

      if (response.status === 401) {
        notifySessionExpired();
        throw new Error('Your session has expired. Please sign in again.');
      }

      if (!response.ok || payload.error) {
        const msg = payload.error || payload.message || 'Could not update password.';
        if (isSessionExpiredError(msg)) {
          notifySessionExpired();
        }
        throw new Error(formatServerError(msg));
      }

      await refreshProfile();
    },
    [refreshProfile]
  );

  const requestPasswordReset = useCallback(async (username: string): Promise<void> => {
    const response = await resilientSupabaseFetch(`${SUPABASE_URL}/functions/v1/reset`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'pwreq_submit',
        username: username.trim(),
      }),
    });

    let payload: { error?: string; message?: string } = {};
    try {
      payload = (await response.json()) as { error?: string; message?: string };
    } catch {
      // Ignore non-JSON body
    }

    if (!response.ok || payload.error) {
      throw new Error(formatServerError(payload.error || payload.message || 'Could not submit reset request.'));
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        profile,
        loading,
        profileError,
        schools,
        schoolsLoading,
        schoolsError,
        activeSchoolId,
        activeSchool,
        isPlatformAdmin,
        setSelectedSchoolId,
        reloadSchools,
        sessionExpired,
        returnToPath,
        acknowledgeSessionExpired,
        clearReturnToPath,
        signIn,
        signOut,
        refreshProfile,
        updatePassword,
        requestPasswordReset,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
