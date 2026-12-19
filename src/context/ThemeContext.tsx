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
  effectiveAppIconUrl: string;
  schoolBadgeUrl: string | null;
  schoolName: string;
  setUserBrandOverride: (next: BrandThemeConfig | null) => void;
  syncSchoolBrandContext: (next: SchoolBrandContextSync) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const THEME_STORAGE_KEY = 'mwalimu_theme';
const BRAND_USER_PREF_KEY = 'mh_brand_user_pref';
const META_LIGHT_KEY = 'mh_theme_color_light';
const META_DARK_KEY = 'mh_theme_color_dark';

export function isWebAppEnvironment(): boolean {
  if (typeof window === 'undefined') return true;
  const host = window.location?.hostname ?? '';
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  const isNative =
    host === 'app.mwalimuhub.hub' || Boolean(win.Capacitor?.isNativePlatform?.());
  return !isNative;
}

function getInitialPreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  if (isWebAppEnvironment()) return 'system';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // Ignore storage read errors
  }
  return 'system';
}

function getInitialUserBrandOverride(): BrandThemeConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(BRAND_USER_PREF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return sanitizeBrandThemeConfig(parsed);
  } catch {
    return null;
  }
}

function getSystemDark(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(getInitialPreference);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemDark);
  const [userBrandOverride, setUserBrandOverrideState] = useState<BrandThemeConfig | null>(
    getInitialUserBrandOverride
  );
  const [schoolBrandConfig, setSchoolBrandConfig] = useState<BrandThemeConfig>(DEFAULT_BRAND_THEME);
  const [schoolBadgeUrl, setSchoolBadgeUrl] = useState<string | null>(null);
  const [schoolName, setSchoolName] = useState<string>('Mwalimu Hub');

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  const isWeb = isWebAppEnvironment();
  const effectivePref: ThemePreference = isWeb ? 'system' : preference;
  const theme: Theme = effectivePref === 'system' ? (systemDark ? 'dark' : 'light') : effectivePref;

  const effectiveBrandConfig = useMemo<BrandThemeConfig>(() => {
    if (userBrandOverride) {
      return userBrandOverride;
    }
    return schoolBrandConfig;
  }, [userBrandOverride, schoolBrandConfig]);

  const effectiveAppIconUrl = useMemo(
    () => resolveEffectiveAppIconUrl(effectiveBrandConfig, schoolBadgeUrl),
    [effectiveBrandConfig, schoolBadgeUrl]
  );

  useEffect(() => {
    const root = document.documentElement;
    const isDark = theme === 'dark';
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    const computed = computeThemeCssVars(effectiveBrandConfig, isDark);
    const computedLight = computeThemeCssVars(effectiveBrandConfig, false);
    Object.entries(computed.cssVars).forEach(([key, value]) => {
      root.style.setProperty(key, value);
    });

    const appleStatusMeta = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (appleStatusMeta) {
      appleStatusMeta.setAttribute('content', isDark ? 'black-translucent' : 'default');
    }

    applyDynamicFaviconAndManifest({
      iconUrl: effectiveAppIconUrl,
      themeColor: computed.metaThemeColor,
      schoolName,
    });

    try {
      localStorage.setItem(THEME_STORAGE_KEY, preference);
      localStorage.setItem(META_LIGHT_KEY, computedLight.basePrimary);
      localStorage.setItem(META_DARK_KEY, '#0a1020');
    } catch {
      // Ignore storage write errors
    }
  }, [theme, preference, effectiveBrandConfig, effectiveAppIconUrl, schoolName]);

  const setUserBrandOverride = useCallback((next: BrandThemeConfig | null) => {
    if (!next) {
      setUserBrandOverrideState(null);
      try {
        localStorage.removeItem(BRAND_USER_PREF_KEY);
      } catch {
        // Ignore
      }
      return;
    }
    const clean = sanitizeBrandThemeConfig(next);
    setUserBrandOverrideState(clean);
    try {
      localStorage.setItem(BRAND_USER_PREF_KEY, JSON.stringify(clean));
    } catch {
      // Ignore
    }
  }, []);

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
  }, []);

  const setPreference = (next: ThemePreference) => {
    if (isWebAppEnvironment()) {
      setPreferenceState('system');
      return;
    }
    setPreferenceState(next);
  };
  const setTheme = (next: Theme) => {
    if (isWebAppEnvironment()) return;
    setPreferenceState(next);
  };
  const toggleTheme = () => {
    if (isWebAppEnvironment()) return;
    setPreferenceState(theme === 'dark' ? 'light' : 'dark');
  };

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
      effectiveAppIconUrl,
      schoolBadgeUrl,
      schoolName,
      setUserBrandOverride,
      syncSchoolBrandContext,
    }),
    [
      theme,
      preference,
      effectiveBrandConfig,
      schoolBrandConfig,
      userBrandOverride,
      effectiveAppIconUrl,
      schoolBadgeUrl,
      schoolName,
      setUserBrandOverride,
      syncSchoolBrandContext,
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
