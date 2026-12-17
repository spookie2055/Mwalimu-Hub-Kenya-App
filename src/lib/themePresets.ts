import { BRAND_ASSETS, PRODUCT_NAME } from './brand';
import { getSafeBadgeUrl } from './resultsHelpers';

export type AppIconMode = 'mwalimu' | 'school' | 'custom';

export interface BrandThemeConfig {
  presetId: string;
  primaryHex?: string;
  accentHex?: string;
  appIconMode: AppIconMode;
  customIconUrl?: string;
}

export interface ThemePreset {
  id: string;
  label: string;
  primary: string;
  primary2: string;
  navy: string;
  gold: string;
}

export const DEFAULT_BRAND_THEME: BrandThemeConfig = {
  presetId: 'royal-blue',
  appIconMode: 'mwalimu',
};

export const SCHOOL_THEME_PRESETS: ReadonlyArray<ThemePreset> = [
  {
    id: 'royal-blue',
    label: 'Royal Blue',
    primary: '#0038c7',
    primary2: '#1b5cff',
    navy: '#0d1b5e',
    gold: '#d9a21b',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    primary: '#0b7a4b',
    primary2: '#15a064',
    navy: '#073b26',
    gold: '#e0a91f',
  },
  {
    id: 'crimson',
    label: 'Crimson',
    primary: '#b91c1c',
    primary2: '#e12d39',
    navy: '#4c0d0d',
    gold: '#eab308',
  },
  {
    id: 'violet',
    label: 'Violet',
    primary: '#6d28d9',
    primary2: '#8b5cf6',
    navy: '#2d1160',
    gold: '#f59e0b',
  },
  {
    id: 'teal',
    label: 'Ocean Teal',
    primary: '#0f766e',
    primary2: '#14b8a6',
    navy: '#083a37',
    gold: '#f59e0b',
  },
  {
    id: 'amber-navy',
    label: 'Amber Navy',
    primary: '#b45309',
    primary2: '#d97706',
    navy: '#10214d',
    gold: '#fbbf24',
  },
];

export function normalizeHexColor(value: unknown, fallback = '#0038c7'): string {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-f]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  return fallback;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const safe = normalizeHexColor(hex, '#0038c7');
  return [
    parseInt(safe.slice(1, 3), 16),
    parseInt(safe.slice(3, 5), 16),
    parseInt(safe.slice(5, 7), 16),
  ];
}

export function hexToRgbTriplet(hex: string): string {
  const [r, g, b] = hexToRgbTuple(hex);
  return `${r}, ${g}, ${b}`;
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const w = Math.min(1, Math.max(0, weightB));
  const [r1, g1, b1] = hexToRgbTuple(hexA);
  const [r2, g2, b2] = hexToRgbTuple(hexB);
  const r = Math.round(r1 + (r2 - r1) * w);
  const g = Math.round(g1 + (g2 - g1) * w);
  const b = Math.round(b1 + (b2 - b1) * w);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function sanitizeBrandThemeConfig(raw: unknown): BrandThemeConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BRAND_THEME };
  }
  const rec = raw as Record<string, unknown>;
  const presetIdRaw = typeof rec.presetId === 'string' ? rec.presetId.trim() : 'royal-blue';
  const validPreset =
    presetIdRaw === 'custom' || SCHOOL_THEME_PRESETS.some((p) => p.id === presetIdRaw)
      ? presetIdRaw
      : 'royal-blue';

  const modeRaw = typeof rec.appIconMode === 'string' ? rec.appIconMode.trim() : 'mwalimu';
  const appIconMode: AppIconMode =
    modeRaw === 'school' || modeRaw === 'custom' ? modeRaw : 'mwalimu';

  const primaryHex =
    typeof rec.primaryHex === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(rec.primaryHex.trim())
      ? normalizeHexColor(rec.primaryHex)
      : undefined;

  const accentHex =
    typeof rec.accentHex === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(rec.accentHex.trim())
      ? normalizeHexColor(rec.accentHex)
      : undefined;

  const customIconUrl =
    typeof rec.customIconUrl === 'string' ? getSafeBadgeUrl(rec.customIconUrl) ?? undefined : undefined;

  return {
    presetId: validPreset,
    primaryHex,
    accentHex,
    appIconMode,
    customIconUrl,
  };
}

export function computeThemeCssVars(config: BrandThemeConfig, isDark: boolean) {
  const safe = sanitizeBrandThemeConfig(config);
  const preset =
    SCHOOL_THEME_PRESETS.find((p) => p.id === safe.presetId) ?? SCHOOL_THEME_PRESETS[0];

  const basePrimary =
    safe.presetId === 'custom' || safe.primaryHex
      ? normalizeHexColor(safe.primaryHex, preset.primary)
      : preset.primary;

  const basePrimary2 =
    safe.presetId === 'custom' || safe.primaryHex
      ? mixHex(basePrimary, '#ffffff', 0.16)
      : preset.primary2;

  const baseNavy =
    safe.presetId === 'custom' || safe.primaryHex
      ? mixHex(basePrimary, '#060c24', 0.56)
      : preset.navy;

  const baseGold = safe.accentHex ? normalizeHexColor(safe.accentHex, preset.gold) : preset.gold;

  const darkReadablePrimary =
    safe.presetId === 'royal-blue' && !safe.primaryHex
      ? '#8da2ff'
      : mixHex(basePrimary, '#ffffff', 0.48);

  const primary = isDark ? darkReadablePrimary : basePrimary;
  const primary2 = basePrimary2;
  const primaryRgb = hexToRgbTriplet(primary);
  const goldRgb = hexToRgbTriplet(baseGold);
  const lightBg = mixHex('#f2f6fd', basePrimary, 0.045);
  const lightBg2 = mixHex('#e7eefb', basePrimary, 0.065);
  const metaThemeColor = isDark ? '#0a1020' : basePrimary;

  return {
    basePrimary,
    basePrimary2,
    baseNavy,
    baseGold,
    primary,
    primary2,
    primaryRgb,
    goldRgb,
    metaThemeColor,
    cssVars: {
      '--mh-primary': primary,
      '--mh-primary-2': primary2,
      '--mh-primary-rgb': primaryRgb,
      '--mh-navy': baseNavy,
      '--mh-gold': baseGold,
      '--mh-gold-rgb': goldRgb,
      '--mh-bg': isDark ? '#0a1020' : lightBg,
      '--mh-bg-2': isDark ? '#0e1730' : lightBg2,
    } as Record<string, string>,
  };
}

export function resolveEffectiveAppIconUrl(
  config: BrandThemeConfig,
  schoolBadgeUrl?: string | null
): string {
  const safe = sanitizeBrandThemeConfig(config);
  if (safe.appIconMode === 'custom' && safe.customIconUrl) {
    return safe.customIconUrl;
  }
  if (safe.appIconMode === 'school' && schoolBadgeUrl) {
    return getSafeBadgeUrl(schoolBadgeUrl) || BRAND_ASSETS.logoIcon;
  }
  return BRAND_ASSETS.logoIcon;
}

let activeManifestBlobUrl: string | null = null;

export function applyDynamicFaviconAndManifest(options: {
  iconUrl: string;
  themeColor: string;
  schoolName?: string;
}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const isCustomIcon =
    Boolean(options.iconUrl) && options.iconUrl !== BRAND_ASSETS.logoIcon;

  const favicons = document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]');
  if (favicons.length > 0) {
    favicons.forEach((link) => {
      if (isCustomIcon) {
        link.href = options.iconUrl;
      } else {
        const sizes = link.getAttribute('sizes');
        if (sizes === '32x32') link.href = BRAND_ASSETS.favicon32;
        else if (sizes === '192x192') link.href = BRAND_ASSETS.icon192;
        else link.href = BRAND_ASSETS.icon512;
      }
    });
  }

  const appleTouch = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (appleTouch) {
    appleTouch.href = isCustomIcon ? options.iconUrl : BRAND_ASSETS.appleTouchIcon;
  }

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', options.themeColor);
  }

  // Update dynamic runtime manifest so installed PWAs/tabs reflect school brand & app icon
  try {
    if (activeManifestBlobUrl) {
      URL.revokeObjectURL(activeManifestBlobUrl);
      activeManifestBlobUrl = null;
    }

    let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!isCustomIcon && options.themeColor === '#0038c7') {
      if (manifestLink && manifestLink.dataset.dynamic === 'true') {
        manifestLink.href = '/manifest.webmanifest';
        delete manifestLink.dataset.dynamic;
      }
      return;
    }

    const appTitle = options.schoolName?.trim() || PRODUCT_NAME;
    const shortTitle = appTitle.length > 16 ? PRODUCT_NAME : appTitle;
    const resolvedIcon = isCustomIcon ? options.iconUrl : `${window.location.origin}/icon-512.png`;
    const manifestPayload = {
      name: appTitle,
      short_name: shortTitle,
      start_url: '/',
      display: 'standalone',
      theme_color: options.themeColor,
      background_color: '#0a1020',
      icons: isCustomIcon
        ? [
            { src: resolvedIcon, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
            { src: resolvedIcon, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
          ]
        : [
            { src: `${window.location.origin}/icon-192.png`, sizes: '192x192', type: 'image/png' },
            { src: `${window.location.origin}/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
          ],
    };
    const blob = new Blob([JSON.stringify(manifestPayload)], { type: 'application/manifest+json' });
    activeManifestBlobUrl = URL.createObjectURL(blob);
    if (!manifestLink) {
      manifestLink = document.createElement('link');
      manifestLink.rel = 'manifest';
      document.head.appendChild(manifestLink);
    }
    manifestLink.href = activeManifestBlobUrl;
    manifestLink.dataset.dynamic = 'true';
  } catch {
    // Ignore runtime manifest update errors
  }
}
