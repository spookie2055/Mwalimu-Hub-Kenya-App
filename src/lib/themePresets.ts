import { BRAND_ASSETS, PRODUCT_NAME } from './brand';
import { getSafeBadgeUrl } from './resultsHelpers';

export type AppIconMode = 'mwalimu' | 'school' | 'custom';
export type DashboardTileStyle = 'clean' | 'tinted' | 'bordered' | 'solid-accent';

export interface BrandThemeConfig {
  presetId: string;
  primaryHex?: string;
  accentHex?: string;
  appIconMode: AppIconMode;
  customIconUrl?: string;
  tileStyle?: DashboardTileStyle;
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
  tileStyle: 'clean',
};

export const SCHOOL_THEME_PRESETS: ReadonlyArray<ThemePreset> = [
  { id: 'royal-blue', label: 'Royal Blue', primary: '#0038c7', primary2: '#1b5cff', navy: '#0d1b5e', gold: '#d9a21b' },
  { id: 'navy-blue', label: 'Navy Blue', primary: '#1e3a8a', primary2: '#2563eb', navy: '#0f1f4b', gold: '#d9a21b' },
  { id: 'sky-blue', label: 'Sky Blue', primary: '#38bdf8', primary2: '#7dd3fc', navy: '#0c4a6e', gold: '#0284c7' },
  { id: 'teal', label: 'Teal', primary: '#0f766e', primary2: '#14b8a6', navy: '#083a37', gold: '#f59e0b' },
  { id: 'emerald', label: 'Emerald Green', primary: '#0b7a4b', primary2: '#15a064', navy: '#073b26', gold: '#e0a91f' },
  { id: 'forest-green', label: 'Forest Green', primary: '#166534', primary2: '#15803d', navy: '#0b321b', gold: '#ca8a04' },
  { id: 'purple', label: 'Purple', primary: '#7e22ce', primary2: '#9333ea', navy: '#3b0764', gold: '#f59e0b' },
  { id: 'violet', label: 'Violet', primary: '#6d28d9', primary2: '#8b5cf6', navy: '#2d1160', gold: '#f59e0b' },
  { id: 'burgundy', label: 'Burgundy', primary: '#881337', primary2: '#be123c', navy: '#4c0519', gold: '#d97706' },
  { id: 'rose', label: 'Rose', primary: '#e11d48', primary2: '#fb7185', navy: '#6b0f26', gold: '#f59e0b' },
  { id: 'coral', label: 'Coral', primary: '#e05a47', primary2: '#f07c6a', navy: '#5a1e16', gold: '#0d9488' },
  { id: 'orange', label: 'Orange', primary: '#ea580c', primary2: '#f97316', navy: '#5a2104', gold: '#0284c7' },
  { id: 'amber', label: 'Amber', primary: '#f59e0b', primary2: '#fbbf24', navy: '#5c3104', gold: '#1d4ed8' },
  { id: 'gold', label: 'Gold', primary: '#eab308', primary2: '#facc15', navy: '#422006', gold: '#1e3a8a' },
  { id: 'slate', label: 'Slate', primary: '#475569', primary2: '#64748b', navy: '#1e293b', gold: '#0284c7' },
  { id: 'charcoal', label: 'Charcoal', primary: '#27272a', primary2: '#3f3f46', navy: '#18181b', gold: '#d9a21b' },
  { id: 'turquoise', label: 'Turquoise', primary: '#06b6d4', primary2: '#22d3ee', navy: '#164e63', gold: '#f59e0b' },
];

export const DASHBOARD_TILE_STYLES: ReadonlyArray<{
  id: DashboardTileStyle;
  label: string;
  description: string;
}> = [
  { id: 'clean', label: 'Clean', description: 'Crisp white cards with subtle borders' },
  { id: 'tinted', label: 'Tinted', description: 'Soft theme-tinted surfaces' },
  { id: 'bordered', label: 'Bordered', description: 'Distinct themed outline frames' },
  { id: 'solid-accent', label: 'Accent', description: 'Bold header stripe with high contrast' },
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

export function relativeLuminance(hex: string): number {
  const [r8, g8, b8] = hexToRgbTuple(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r8) + 0.7152 * toLinear(g8) + 0.0722 * toLinear(b8);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

/**
 * Picks dark or white foreground text guaranteeing highest WCAG AA contrast (>= 4.5:1 where possible).
 */
export function getReadableTextOnColor(bgHex: string, darkCandidate = '#0f172a', lightCandidate = '#ffffff'): string {
  const darkRatio = contrastRatio(bgHex, darkCandidate);
  const lightRatio = contrastRatio(bgHex, lightCandidate);
  return lightRatio >= darkRatio ? lightCandidate : darkCandidate;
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
  const legacyAlias = presetIdRaw === 'crimson' ? 'burgundy' : presetIdRaw === 'amber-navy' ? 'amber' : presetIdRaw;
  const validPreset =
    legacyAlias === 'custom' || SCHOOL_THEME_PRESETS.some((p) => p.id === legacyAlias)
      ? legacyAlias
      : 'royal-blue';

  const modeRaw = typeof rec.appIconMode === 'string' ? rec.appIconMode.trim() : 'mwalimu';
  const appIconMode: AppIconMode =
    modeRaw === 'school' || modeRaw === 'custom' ? modeRaw : 'mwalimu';

  const tileRaw = typeof rec.tileStyle === 'string' ? rec.tileStyle.trim() : 'clean';
  const tileStyle: DashboardTileStyle =
    tileRaw === 'tinted' || tileRaw === 'bordered' || tileRaw === 'solid-accent' ? tileRaw : 'clean';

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
    tileStyle,
  };
}

/**
 * Always computes permanent LIGHT-MODE CSS variables with WCAG AA foreground contrast.
 * The `isDark` parameter is kept optional for backward compatibility but light mode is always enforced.
 */
export function computeThemeCssVars(config: BrandThemeConfig, _isDark = false) {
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
      ? mixHex(basePrimary, '#060c24', 0.62)
      : preset.navy;

  const baseGold = safe.accentHex ? normalizeHexColor(safe.accentHex, preset.gold) : preset.gold;

  const primaryFg = getReadableTextOnColor(basePrimary);
  const accentFg = getReadableTextOnColor(baseGold);
  const primaryContrastRatio = contrastRatio(basePrimary, primaryFg);

  // Darken primary link/text color if chosen primary is too bright against white cards
  const primaryTextSafe =
    contrastRatio(basePrimary, '#ffffff') >= 4.5
      ? basePrimary
      : mixHex(basePrimary, '#0f172a', 0.45);

  const primaryRgb = hexToRgbTriplet(basePrimary);
  const goldRgb = hexToRgbTriplet(baseGold);
  const lightBg = mixHex('#f1f5f9', basePrimary, 0.045);
  const lightBg2 = mixHex('#e2e8f0', basePrimary, 0.075);
  const borderColor = mixHex('#cbd5e1', basePrimary, 0.09);

  return {
    basePrimary,
    basePrimary2,
    baseNavy,
    baseGold,
    primary: basePrimary,
    primary2: basePrimary2,
    primaryFg,
    accentFg,
    primaryContrastRatio,
    primaryTextSafe,
    primaryRgb,
    goldRgb,
    metaThemeColor: basePrimary,
    tileStyle: safe.tileStyle ?? 'clean',
    cssVars: {
      '--mh-primary': basePrimary,
      '--mh-primary-fg': primaryFg,
      '--mh-primary-text': primaryTextSafe,
      '--mh-primary-2': basePrimary2,
      '--mh-primary-rgb': primaryRgb,
      '--mh-secondary': baseNavy,
      '--mh-navy': baseNavy,
      '--mh-accent': baseGold,
      '--mh-gold': baseGold,
      '--mh-accent-fg': accentFg,
      '--mh-gold-rgb': goldRgb,
      '--mh-bg': lightBg,
      '--mh-bg-2': lightBg2,
      '--mh-surface-solid': '#ffffff',
      '--mh-text': '#0f172a',
      '--mh-muted': '#475569',
      '--mh-line': borderColor,
      '--mh-border': borderColor,
      '--mh-ee': '#047857',
      '--mh-ae': '#b45309',
      '--mh-be': '#b91c1c',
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
      background_color: '#f1f5f9',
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
