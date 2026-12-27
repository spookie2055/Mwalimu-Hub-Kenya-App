import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_BRAND_THEME,
  applyDynamicFaviconAndManifest,
  computeThemeCssVars,
  resolveEffectiveAppIconUrl,
  sanitizeBrandThemeConfig,
  type BrandThemeConfig,
} from '../lib/themePresets';

export type Theme = 'light' | 'dark';
export type ThemePreference = 'system' | 'light' | 'dark';

interface SchoolBrandContextSync {
  brandTheme?: BrandThemeConfig | null;
  schoolBadgeUrl?: string | null;
  schoolName?: string | null;
  schoolLocked?: boolean;
}

interface ThemeContextValue {
  theme: Theme;
  preference: ThemePreference;
  toggleTheme: () => void;
  setTheme: (next: Theme) => void;
  setPreference: (next: ThemePreference) => void;
  effectiveBrandConfig: BrandThemeConfig;
  schoolBrandConfig: BrandThemeConfig;
  userBrandOverride: BrandThemeConfig | null;
  schoolLocked: boolean;
  effectiveAppIconUrl: string;
  schoolBadgeUrl: string | null;
  schoolName: string;
  activeUserScopeId: string | null;
  setUserBrandOverride: (next: BrandThemeConfig | null) => void;
  syncSchoolBrandContext: (next: SchoolBrandContextSync) => void;
  syncUserThemeScope: (userId: string | null) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const THEME_STORAGE_KEY = 'mwalimu_theme';
const BRAND_USER_PREF_PREFIX = 'mh_brand_user_pref_';
const LEGACY_BRAND_USER_PREF_KEY = 'mh_brand_user_pref';
const META_LIGHT_KEY = 'mh_theme_color_light';

export function isWebAppEnvironment(): boolean {
  if (typeof window === 'undefined') return true;
  const host = window.location?.hostname ?? '';
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  const isNative =
    host === 'app.mwalimuhub.hub' || Boolean(win.Capacitor?.isNativePlatform?.());
  return !isNative;
}

function getUserPrefStorageKey(userId: string | null): string {
  return userId ? `${BRAND_USER_PREF_PREFIX}${userId}` : LEGACY_BRAND_USER_PREF_KEY;
}

function readUserBrandOverride(userId: string | null): BrandThemeConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getUserPrefStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return sanitizeBrandThemeConfig(parsed);
  } catch {
    return null;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Permanent LIGHT MODE — dark mode and OS dark-mode switching are disabled across the platform.
  const theme: Theme = 'light';
  const preference: ThemePreference = 'light';

  const [activeUserScopeId, setActiveUserScopeId] = useState<string | null>(null);
  const [userBrandOverride, setUserBrandOverrideState] = useState<BrandThemeConfig | null>(() =>
    readUserBrandOverride(null)
  );
  const [schoolBrandConfig, setSchoolBrandConfig] = useState<BrandThemeConfig>(DEFAULT_BRAND_THEME);
  const [schoolLocked, setSchoolLocked] = useState(false);
  const [schoolBadgeUrl, setSchoolBadgeUrl] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState<string>('Mwalimu Hub');

  // Inside a school workspace, the Head Teacher / Admin school theme applies to ALL school accounts.
  const effectiveBrandConfig = useMemo<BrandThemeConfig>(() => {
    if (schoolLocked) {
      return schoolBrandConfig;
    }
    return DEFAULT_BRAND_THEME;
  }, [schoolLocked, schoolBrandConfig]);

  const effectiveAppIconUrl = useMemo(
    () => resolveEffectiveAppIconUrl(effectiveBrandConfig, schoolBadgeUrl),
    [effectiveBrandConfig, schoolBadgeUrl]
  );

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark');
    root.setAttribute('data-theme', 'light');
    root.setAttribute('data-tile-style', effectiveBrandConfig.tileStyle ?? 'clean');
    root.style.colorScheme = 'light';

    const computed = computeThemeCssVars(effectiveBrandConfig, false);
    Object.entries(computed.cssVars).forEach(([key, value]) => {
      root.style.setProperty(key, value);
    });

    const appleStatusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (appleStatusMeta) {
      appleStatusMeta.setAttribute('content', 'default');
    }

    applyDynamicFaviconAndManifest({
      iconUrl: effectiveAppIconUrl,
      themeColor: computed.metaThemeColor,
      schoolName,
    });

    try {
      localStorage.setItem(THEME_STORAGE_KEY, 'light');
      localStorage.setItem(META_LIGHT_KEY, computed.basePrimary);
    } catch {
      // Ignore storage write errors
    }
  }, [effectiveBrandConfig, effectiveAppIconUrl, schoolName]);

  const syncUserThemeScope = useCallback((userId: string | null) => {
    const cleanId = userId?.trim() || null;
    setActiveUserScopeId((prev) => {
      if (prev === cleanId) return prev;
      setUserBrandOverrideState(readUserBrandOverride(cleanId));
      return cleanId;
    });
  }, []);

  const setUserBrandOverride = useCallback(
    (next: BrandThemeConfig | null) => {
      const storageKey = getUserPrefStorageKey(activeUserScopeId);
      if (!next) {
        setUserBrandOverrideState(null);
        try {
          localStorage.removeItem(storageKey);
        } catch {
          // Ignore
        }
        return;
      }
      const clean = sanitizeBrandThemeConfig(next);
      setUserBrandOverrideState(clean);
      try {
        localStorage.setItem(storageKey, JSON.stringify(clean));
      } catch {
        // Ignore
      }
    },
    [activeUserScopeId]
  );

  const syncSchoolBrandContext = useCallback((next: SchoolBrandContextSync) => {
    if (next.brandTheme !== undefined) {
      setSchoolBrandConfig(
        next.brandTheme ? sanitizeBrandThemeConfig(next.brandTheme) : { ...DEFAULT_BRAND_THEME }
      );
    }
    if (next.schoolBadgeUrl !== undefined) {
      setSchoolBadgeUrl(next.schoolBadgeUrl || null);
    }
    if (next.schoolName !== undefined) {
      setSchoolName(next.schoolName?.trim() || 'Mwalimu Hub');
    }
    if (next.schoolLocked !== undefined) {
      setSchoolLocked(Boolean(next.schoolLocked));
    }
  }, []);

  // No-op dark-mode setters kept for API compatibility
  const setPreference = useCallback((_next: ThemePreference) => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.remove('dark');
    }
  }, []);
  const setTheme = useCallback((_next: Theme) => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.remove('dark');
    }
  }, []);
  const toggleTheme = useCallback(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      preference,
      toggleTheme,
      setTheme,
      setPreference,
      effectiveBrandConfig,
      schoolBrandConfig,
      userBrandOverride,
      schoolLocked,
      effectiveAppIconUrl,
      schoolBadgeUrl,
      schoolName,
      activeUserScopeId,
      setUserBrandOverride,
      syncSchoolBrandContext,
      syncUserThemeScope,
    }),
    [
      theme,
      preference,
      toggleTheme,
      setTheme,
      setPreference,
      effectiveBrandConfig,
      schoolBrandConfig,
      userBrandOverride,
      schoolLocked,
      effectiveAppIconUrl,
      schoolBadgeUrl,
      schoolName,
      activeUserScopeId,
      setUserBrandOverride,
      syncSchoolBrandContext,
      syncUserThemeScope,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useOptionalTheme(): ThemeContextValue | null {
  return useContext(ThemeContext);
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
