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
import {
  buildLoginEmailCandidates,
  isInvalidCredentialsError,
  isRetryableAuthOrServerError,
  resolveServerApiUrl,
  saveLiveServerOrigin,
} from '../lib/authHelpers';
import { setActiveSchoolId as syncDocsSchoolId } from '../lib/docs';
import { formatServerError, isSessionExpiredError } from '../lib/errors';
import { notifySessionExpired, subscribeSessionExpired } from '../lib/sessionEvents';
import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  fetchAllRows,
  resilientSupabaseFetch,
  supabase,
} from '../lib/supabase';
import type { SchoolRecord, TeacherRole, UserProfile, UserRole } from '../types/app';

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
const PROFILE_CACHE_PREFIX = 'mwalimu_profile_cache_';

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

function isUnavailableFallbackStatus(status: number, bodyError?: string): boolean {
  if (status === 404 || status === 405 || status === 501) return true;
  const lower = (bodyError || '').toLowerCase();
  return lower.includes('backend_origin') || lower.includes('not yet migrated');
}

function readCachedProfile(userId: string): UserProfile | null {
  try {
    const raw = localStorage.getItem(`${PROFILE_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    if (parsed && parsed.id === userId && parsed.role) {
      return parsed as UserProfile;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeCachedProfile(profile: UserProfile): void {
  try {
    localStorage.setItem(`${PROFILE_CACHE_PREFIX}${profile.id}`, JSON.stringify(profile));
  } catch {
    // Ignore storage write errors
  }
}

function clearCachedProfile(userId: string): void {
  try {
    localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${userId}`);
  } catch {
    // Ignore storage remove errors
  }
}

function buildFallbackProfileFromUser(authUser?: User | null): UserProfile | null {
  if (!authUser?.id) return null;
  const meta =
    authUser.user_metadata && typeof authUser.user_metadata === 'object'
      ? (authUser.user_metadata as Record<string, unknown>)
      : {};
  const rawRole = typeof meta.role === 'string' ? meta.role.toLowerCase().trim() : '';
  if (rawRole !== 'admin' && rawRole !== 'teacher' && rawRole !== 'student') {
    return null;
  }
  const emailUser = authUser.email ? authUser.email.split('@')[0] : '';
  const troleRaw = typeof meta.trole === 'string' ? meta.trole.toLowerCase().trim() : '';
  const trole: TeacherRole | null =
    troleRaw === 'class' || troleRaw === 'subject' ? troleRaw : null;
  return {
    id: authUser.id,
    username: String(meta.username ?? emailUser ?? authUser.id).trim(),
    name: String(meta.name ?? meta.full_name ?? meta.username ?? emailUser ?? 'Staff Member').trim(),
    role: rawRole as UserRole,
    assign:
      meta.assign && typeof meta.assign === 'object'
        ? (meta.assign as Record<string, string[]>)
        : null,
    must_change: Boolean(meta.must_change),
    school_id: typeof meta.school_id === 'string' ? meta.school_id : null,
    photo: typeof meta.photo === 'string' ? meta.photo : null,
    trole,
    cgrade: typeof meta.cgrade === 'string' ? meta.cgrade : null,
    learner_id: typeof meta.learner_id === 'string' ? meta.learner_id : null,
    tsc: typeof meta.tsc === 'string' ? meta.tsc : null,
  };
}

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

  const applyLoadedProfile = useCallback((loaded: UserProfile) => {
    setProfile(loaded);
    setProfileError(null);
    writeCachedProfile(loaded);
    if (loaded.school_id) {
      syncDocsSchoolId(loaded.school_id);
    } else if (loaded.role === 'admin') {
      const remembered = getStoredSchoolChoice(loaded.id);
      if (remembered) {
        setSelectedSchoolIdState(remembered);
        syncDocsSchoolId(remembered);
      }
    }
  }, []);

  const fetchProfile = useCallback(
    async (
      userId: string,
      authUser?: User | null,
      accessToken?: string
    ): Promise<UserProfile | null> => {
      const existing = profileInFlightRef.current;
      if (existing && existing.userId === userId) {
        return existing.promise;
      }

      const run = (async (): Promise<UserProfile | null> => {
        setProfileError(null);
        let lastErr: unknown = null;

        // 1. Resilient direct Supabase query (.limit(1) avoids .single() PGRST 406/500 pitfalls)
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (attempt > 0) await sleepMs(260);
          try {
            const { data, error } = await supabase
              .from('profiles')
              .select('*')
              .eq('id', userId)
              .limit(1);
            if (!error && Array.isArray(data) && data.length > 0) {
              const loaded = data[0] as UserProfile;
              applyLoadedProfile(loaded);
              return loaded;
            }
            if (error) {
              lastErr = error;
              if (isSessionExpiredError(error)) {
                notifySessionExpired();
                const formatted = formatServerError(error);
                setProfileError(formatted);
                throw new Error(formatted);
              }
            }
          } catch (err) {
            lastErr = err;
            if (isSessionExpiredError(err)) {
              notifySessionExpired();
              const formatted = formatServerError(err);
              setProfileError(formatted);
              throw new Error(formatted);
            }
          }
        }

        // 2. Resilient backend fallback (/api/auth/profile)
        const profileApiUrl = resolveServerApiUrl('/api/auth/profile');
        if (profileApiUrl) {
          try {
            let token = accessToken;
            if (!token) {
              const { data: sessionData } = await supabase.auth.getSession();
              token = sessionData.session?.access_token;
            }
            if (token) {
              const res = await fetchWithTimeout(
                profileApiUrl,
                {
                  headers: {
                    Authorization: `Bearer ${token}`,
                    ...(SUPABASE_ANON_KEY ? { 'x-supabase-apikey': SUPABASE_ANON_KEY } : {}),
                  },
                },
                6000
              );
              if (res.ok) {
                const payload = (await res.json().catch(() => ({}))) as { profile?: UserProfile };
                if (payload.profile && payload.profile.id === userId) {
                  applyLoadedProfile(payload.profile);
                  return payload.profile;
                }
              } else if (res.status === 401) {
                notifySessionExpired();
                throw new Error('Your session has expired. Please sign in again.');
              }
            }
          } catch (serverErr) {
            if (!lastErr) lastErr = serverErr;
          }
        }

        // 3. Cached profile / user_metadata recovery so transient DB hiccups never lock staff out
        const cached = readCachedProfile(userId) ?? buildFallbackProfileFromUser(authUser);
        if (cached) {
          applyLoadedProfile(cached);
          return cached;
        }

        const formatted = formatServerError(lastErr || 'Your account profile could not be loaded.');
        setProfileError(formatted);
        throw new Error(formatted);
      })();

      profileInFlightRef.current = { userId, promise: run };
      try {
        return await run;
      } finally {
        if (profileInFlightRef.current?.promise === run) {
          profileInFlightRef.current = null;
        }
      }
    },
    [applyLoadedProfile]
  );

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
            await fetchProfile(
              data.session.user.id,
              data.session.user,
              data.session.access_token
            );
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
        // Clear any stale profileError from a previous account once a new user signs in
        if (profileRef.current && profileRef.current.id !== nextSession.user.id) {
          setProfile(null);
          setProfileError(null);
        }
        fetchProfile(
          nextSession.user.id,
          nextSession.user,
          nextSession.access_token
        ).catch(() => {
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
      setProfileError(null);
      profileInFlightRef.current = null;
      if (typeof window !== 'undefined') {
        saveLiveServerOrigin(window.location.origin);
      }

      const candidates = buildLoginEmailCandidates(username);
      if (candidates.length === 0) {
        throw new Error('Enter your school username.');
      }

      let signedUser: User | null = null;
      let signedSession: Session | null = null;
      let lastError: unknown = null;
      let sawInvalidCredentials = false;

      // 1. Try client-side Supabase Auth across normalized email/username candidates with 1 quick retry on 5xx/network
      for (const email of candidates) {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (attempt > 0) await sleepMs(260);
          try {
            const { data, error } = await withTimeout(
              supabase.auth.signInWithPassword({
                email,
                password,
              }),
              12_000,
              'Sign-in timed out. Please check your connection and try again.'
            );
            if (!error && data.user && data.session) {
              signedUser = data.user;
              signedSession = data.session;
              break;
            }
            if (error) {
              lastError = error;
              if (isInvalidCredentialsError(error)) {
                sawInvalidCredentials = true;
                break;
              }
              if (!isRetryableAuthOrServerError(error)) {
                break;
              }
            }
          } catch (err) {
            lastError = err;
            if (!isRetryableAuthOrServerError(err)) {
              break;
            }
          }
        }
        if (signedUser && signedSession) break;
      }

      // 2. Resilient server-assisted sign-in fallback (/api/auth/sign-in)
      // Handles server-side proxy retries, email/recovery-email/TSC lookup, and transient Supabase 5xx errors
      if (!signedUser || !signedSession) {
        const serverSignInUrl = resolveServerApiUrl('/api/auth/sign-in');
        if (serverSignInUrl) {
          try {
            const res = await fetchWithTimeout(
              serverSignInUrl,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  ...(SUPABASE_ANON_KEY ? { 'x-supabase-apikey': SUPABASE_ANON_KEY } : {}),
                },
                body: JSON.stringify({
                  identifier: username.trim(),
                  password,
                }),
              },
              8000
            );
            const isHtml = (res.headers.get('content-type') || '').toLowerCase().includes('text/html');
            const body = isHtml
              ? {}
              : ((await res.json().catch(() => ({}))) as {
                  error?: string;
                  code?: string;
                  session?: Session;
                  user?: User;
                  profile?: UserProfile;
                });
            if (res.ok && body.session?.access_token && body.session?.refresh_token) {
              const { data: setData, error: setErr } = await supabase.auth.setSession({
                access_token: body.session.access_token,
                refresh_token: body.session.refresh_token,
              });
              const resolvedSession = setData?.session ?? body.session;
              const resolvedUser = setData?.user ?? body.user ?? resolvedSession.user;
              if (!setErr && resolvedUser && resolvedSession) {
                signedSession = resolvedSession;
                signedUser = resolvedUser;

                if (body.profile && body.profile.id === resolvedUser.id) {
                  hadSessionRef.current = true;
                  setSession(resolvedSession);
                  setUser(resolvedUser);
                  applyLoadedProfile(body.profile);
                  rotateAnalyticsSession();
                  trackAnalyticsEvent({
                    type: 'login',
                    path: window.location.pathname || '/',
                    label: body.profile.role,
                    flushImmediately: true,
                  });
                  return body.profile;
                }
              }
            } else if (
              !isHtml &&
              !isUnavailableFallbackStatus(res.status, body.error) &&
              body.error
            ) {
              // Never overwrite a real invalid-credentials error with a transient gateway error from the optional fallback
              if (!(sawInvalidCredentials && res.status >= 500)) {
                lastError = {
                  message: body.error,
                  status: res.status,
                  code: body.code,
                };
              }
              if (res.status === 401 || isInvalidCredentialsError(body.error)) {
                sawInvalidCredentials = true;
              }
            }
          } catch (serverErr) {
            if (!lastError) lastError = serverErr;
          }
        }
      }

      if (!signedUser || !signedSession) {
        if (sawInvalidCredentials) {
          throw new Error('Incorrect username or password.');
        }
        throw new Error(formatServerError(lastError || 'Sign in failed.'));
      }

      hadSessionRef.current = true;
      setSession(signedSession);
      setUser(signedUser);
      let loadedProfile: UserProfile | null = null;
      try {
        loadedProfile = await withTimeout(
          fetchProfile(signedUser.id, signedUser, signedSession.access_token),
          12_000,
          'Profile lookup timed out. Please try signing in again.'
        );
      } catch (profileErr) {
        // Roll back partial auth state so the user stays on Sign In and can try another account
        explicitSignOutRef.current = true;
        hadSessionRef.current = false;
        profileInFlightRef.current = null;
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setSession(null);
        setUser(null);
        setProfile(null);
        setProfileError(null);
        syncDocsSchoolId(null);
        explicitSignOutRef.current = false;
        throw profileErr;
      }
      if (!loadedProfile) {
        explicitSignOutRef.current = true;
        hadSessionRef.current = false;
        profileInFlightRef.current = null;
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setSession(null);
        setUser(null);
        setProfile(null);
        setProfileError(null);
        syncDocsSchoolId(null);
        explicitSignOutRef.current = false;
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
    [applyLoadedProfile, fetchProfile]
  );

  const signOut = useCallback(async () => {
    explicitSignOutRef.current = true;
    hadSessionRef.current = false;
    profileInFlightRef.current = null;
    trackAnalyticsEvent({
      type: 'logout',
      path: typeof window !== 'undefined' ? window.location.pathname || '/' : '/',
      label: 'Signed out manually',
      flushImmediately: true,
    });
    void flushAnalyticsQueue().catch(() => {});
    if (profile?.id) {
      setStoredSchoolChoice(profile.id, null);
      clearCachedProfile(profile.id);
    }
    try {
      await withTimeout(supabase.auth.signOut(), 4000, 'Sign out timed out');
    } catch {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    } finally {
      setSessionExpired(false);
      setReturnToPath(null);
      setSchools([]);
      setSchoolsError(null);
      setSelectedSchoolIdState(null);
      setSession(null);
      setUser(null);
      setProfile(null);
      setProfileError(null);
      syncDocsSchoolId(null);
    }
  }, [profile?.id]);

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    if (!user?.id) return null;
    return fetchProfile(user.id, user, session?.access_token);
  }, [user, session?.access_token, fetchProfile]);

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
