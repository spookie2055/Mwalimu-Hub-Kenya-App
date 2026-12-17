import { useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  PRODUCT_ATTRIBUTION,
  getSchoolBrand,
  preloadBrandPdfCache,
  type SchoolBrandFallback,
} from '../../lib/brand';
import { SchoolBadge } from '../brand/SchoolBadge';
import '../../screens/teach/teachPrint.css';
import type { DocRecord } from '../../types/app';

export interface SchoolBrandSettings {
  schoolName: string;
  abbreviation: string;
  motto: string;
  county: string;
  address: string;
  phone: string;
  email: string;
  contacts: string;
  initials: string;
  badgeUrl: string | null;
  examOpts: {
    levelsOnly: boolean;
    showPosition: boolean;
    showPoints: boolean;
    showRemarks: boolean;
    positionPlacement: 'first' | 'last';
    minTotalPointsPct: number;
  };
}

export function extractSchoolBrandSettings(
  schoolDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>,
  activeSchool?: SchoolBrandFallback | null
): SchoolBrandSettings {
  const settingsDoc =
    schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0];
  const body = settingsDoc?.body ?? {};
  const examObj =
    (body.examOpts && typeof body.examOpts === 'object'
      ? (body.examOpts as Record<string, unknown>)
      : body.examOptions && typeof body.examOptions === 'object'
      ? (body.examOptions as Record<string, unknown>)
      : {}) as Record<string, unknown>;

  const placementRaw = String(
    examObj.positionPlacement ?? examObj.posPlacement ?? 'first'
  ).toLowerCase();

  const rawMinPct = Number(
    examObj.minTotalPointsPct ?? examObj.minPointsPct ?? 0
  );
  const minTotalPointsPct =
    Number.isFinite(rawMinPct) && rawMinPct > 0
      ? Math.min(100, Math.max(0, Math.round(rawMinPct)))
      : 0;

  const schoolBrand = getSchoolBrand(settingsDoc ?? body, activeSchool);

  return {
    schoolName: schoolBrand.name,
    abbreviation: schoolBrand.abbreviation,
    motto: schoolBrand.motto,
    county: schoolBrand.county,
    address: schoolBrand.address,
    phone: schoolBrand.phone,
    email: schoolBrand.email,
    contacts: schoolBrand.contacts,
    initials: schoolBrand.initials,
    badgeUrl: schoolBrand.badge,
    examOpts: {
      levelsOnly: examObj.levelsOnly === true,
      showPosition: examObj.showPosition !== false,
      showPoints: examObj.showPoints !== false,
      showRemarks: examObj.showRemarks !== false,
      positionPlacement: placementRaw === 'last' ? 'last' : 'first',
      minTotalPointsPct,
    },
  };
}

export function useSchoolBrandSettings(
  schoolDocs: ReadonlyArray<DocRecord<Record<string, unknown>>>
): SchoolBrandSettings {
  const { activeSchool } = useAuth();
  const brand = useMemo(
    () => extractSchoolBrandSettings(schoolDocs, activeSchool),
    [schoolDocs, activeSchool]
  );

  // Warm the in-memory data-URL cache for PDF generation once per badge change
  useEffect(() => {
    void preloadBrandPdfCache(brand.badgeUrl);
  }, [brand.badgeUrl]);

  return brand;
}

/**
 * Watermark is rendered in print CSS via a fixed-position pseudo-element
 * (body::before) with watermark-bw.jpg at 5% opacity and never on screen.
 */
export function SchoolPrintWatermark(_props: {
  schoolName?: string;
  badgeUrl?: string | null;
}) {
  return null;
}

export function SchoolPrintLetterhead({
  brand,
  reportTitle,
  subtitle,
  rightMeta,
}: {
  brand: SchoolBrandSettings;
  reportTitle: string;
  subtitle?: string;
  rightMeta?: string;
}) {
  const contactLine =
    brand.contacts ||
    [
      brand.address,
      brand.county ? `${brand.county} County` : '',
      brand.phone ? `Tel: ${brand.phone}` : '',
      brand.email,
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <header className="hidden print-only print-letterhead pb-3 mb-4">
      <div className="grid grid-cols-[56px_1fr_56px] items-center gap-3 pb-3 border-b border-slate-300">
        <div className="flex items-center justify-start">
          <SchoolBadge
            size={52}
            badge={brand.badgeUrl}
            name={brand.schoolName}
            initials={brand.initials}
          />
        </div>

        <div className="min-w-0 text-center space-y-0.5">
          <h1 className="font-[var(--font-display)] text-xl font-bold uppercase tracking-wide text-[#0d1b5e] leading-tight">
            {brand.schoolName}
          </h1>
          {brand.motto && (
            <p className="text-[11px] italic text-slate-600">“{brand.motto}”</p>
          )}
          {contactLine && (
            <p className="text-[10.5px] text-slate-600">{contactLine}</p>
          )}
        </div>

        <div aria-hidden="true" />
      </div>

      {(reportTitle || subtitle || rightMeta) && (
        <div className="flex flex-wrap items-baseline justify-between gap-2 pt-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#0d1b5e]">
              {reportTitle}
            </span>
            {subtitle && (
              <span className="text-xs font-medium text-slate-700">· {subtitle}</span>
            )}
          </div>
          {rightMeta && (
            <span className="text-[10.5px] text-slate-600">{rightMeta}</span>
          )}
        </div>
      )}
    </header>
  );
}

export function SchoolPrintFooter({
  brand: _brand,
  note,
}: {
  brand?: SchoolBrandSettings;
  note?: string;
}) {
  const dateText = new Date().toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <footer className="print-footer">
      <span className="text-left truncate">
        {dateText}
        {note ? ` · ${note}` : ''}
      </span>
      <span className="text-center whitespace-nowrap">{PRODUCT_ATTRIBUTION}</span>
      <span className="text-right whitespace-nowrap print-page-counter" />
    </footer>
  );
}
