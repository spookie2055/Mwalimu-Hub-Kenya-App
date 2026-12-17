import { getSafeBadgeUrl } from './resultsHelpers';
import { sanitizeBrandThemeConfig, type BrandThemeConfig } from './themePresets';
import type { DocRecord } from '../types/app';

export const BRAND_ASSETS = {
  logoStacked: '/brand/logo-stacked.jpg',
  logoWide: '/brand/logo-wide.jpg',
  logoIcon: '/brand/logo-icon.jpg',
  watermarkBw: '/brand/watermark-bw.jpg',
  favicon32: '/favicon-32.png',
  appleTouchIcon: '/apple-touch-icon.png',
  icon192: '/icon-192.png',
  icon512: '/icon-512.png',
} as const;

export const BRAND_COLORS = {
  navy: '#0d1b5e',
  royalBlue: '#0029b7',
  gold: '#d9a21b',
  lightBg: '#f2f4f8',
} as const;

export const PRODUCT_NAME = 'Mwalimu Hub';
export const PRODUCT_POWERED_BY = 'Powered by Hart Technologies';
export const PRODUCT_ATTRIBUTION = 'Mwalimu Hub powered by Hart Technologies';

export interface SchoolBrand {
  name: string;
  motto: string;
  badge: string | null;
  contacts: string;
  initials: string;
  county: string;
  address: string;
  phone: string;
  email: string;
  abbreviation: string;
  brandTheme?: BrandThemeConfig;
}

export interface SchoolBrandFallback {
  name?: string | null;
  logo?: string | null;
  county?: string | null;
  address?: string | null;
}

export function getSchoolInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'SC';
  const words = cleaned
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ''))
    .filter(Boolean);
  if (words.length === 0) return 'SC';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function resolveSettingsBody(settings: unknown): Record<string, unknown> {
  if (!settings) return {};
  if (Array.isArray(settings)) {
    const docs = settings as ReadonlyArray<DocRecord<Record<string, unknown>>>;
    const found = docs.find((d) => d.path === 'school/settings') ?? docs[0];
    return found?.body && typeof found.body === 'object' ? found.body : {};
  }
  if (typeof settings === 'object') {
    const rec = settings as Record<string, unknown>;
    if ('body' in rec && rec.body && typeof rec.body === 'object' && 'path' in rec) {
      return rec.body as Record<string, unknown>;
    }
    return rec;
  }
  return {};
}

export function getSchoolBrand(
  settings: unknown,
  fallbackSchool?: SchoolBrandFallback | null
): SchoolBrand {
  const body = resolveSettingsBody(settings);
  const schoolObj =
    body.school && typeof body.school === 'object'
      ? (body.school as Record<string, unknown>)
      : {};

  const name = String(
    schoolObj.name ?? body.name ?? fallbackSchool?.name ?? 'School Workspace'
  ).trim();
  const abbreviation = String(
    schoolObj.abbreviation ?? schoolObj.abbr ?? body.abbreviation ?? ''
  ).trim();
  const motto = String(schoolObj.motto ?? '').trim();
  const county = String(schoolObj.county ?? fallbackSchool?.county ?? '').trim();
  const address = String(schoolObj.address ?? fallbackSchool?.address ?? '').trim();
  const phone = String(schoolObj.phone ?? '').trim();
  const email = String(schoolObj.email ?? '').trim();
  const badge = getSafeBadgeUrl(body.badge ?? schoolObj.badge ?? fallbackSchool?.logo);

  const contacts = [
    address,
    county ? `${county} County` : '',
    phone ? `Tel: ${phone}` : '',
    email,
  ]
    .filter(Boolean)
    .join(' · ');

  const rawBrandTheme = body.brandTheme ?? schoolObj.brandTheme;
  const brandTheme = rawBrandTheme ? sanitizeBrandThemeConfig(rawBrandTheme) : undefined;

  return {
    name: name || 'School Workspace',
    motto,
    badge,
    contacts,
    initials: getSchoolInitials(abbreviation || name || 'School'),
    county,
    address,
    phone,
    email,
    abbreviation,
    brandTheme,
  };
}

// In-memory cache converting brand/school badge image URLs to data URLs once for PDF rendering
const dataUrlPromiseCache = new Map<string, Promise<string | null>>();
const dataUrlResolvedCache = new Map<string, string>();

function loadImageAsDataUrl(src: string): Promise<string | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 128;
        const h = img.naturalHeight || img.height || 128;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function getSyncCachedDataUrl(src: string | null | undefined): string | null {
  if (!src) return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) return trimmed;
  return dataUrlResolvedCache.get(trimmed) ?? null;
}

export function getCachedImageDataUrl(src: string | null | undefined): Promise<string | null> {
  if (!src) return Promise.resolve(null);
  const trimmed = src.trim();
  if (!trimmed) return Promise.resolve(null);
  if (trimmed.startsWith('data:image/')) {
    dataUrlResolvedCache.set(trimmed, trimmed);
    return Promise.resolve(trimmed);
  }
  const existingResolved = dataUrlResolvedCache.get(trimmed);
  if (existingResolved) return Promise.resolve(existingResolved);

  const pending = dataUrlPromiseCache.get(trimmed);
  if (pending) return pending;

  const task = loadImageAsDataUrl(trimmed).then((dataUrl) => {
    if (dataUrl) {
      dataUrlResolvedCache.set(trimmed, dataUrl);
    } else {
      dataUrlPromiseCache.delete(trimmed);
    }
    return dataUrl;
  });
  dataUrlPromiseCache.set(trimmed, task);
  return task;
}

export async function preloadBrandPdfCache(badgeUrl?: string | null): Promise<{
  badgeDataUrl: string | null;
  watermarkDataUrl: string | null;
}> {
  const [badgeDataUrl, watermarkDataUrl] = await Promise.all([
    getCachedImageDataUrl(badgeUrl),
    getCachedImageDataUrl(BRAND_ASSETS.watermarkBw),
  ]);
  return { badgeDataUrl, watermarkDataUrl };
}
