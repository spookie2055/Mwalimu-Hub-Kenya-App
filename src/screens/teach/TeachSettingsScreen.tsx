import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Gauge,
  Hash,
  RotateCcw,
  Save,
  ShieldAlert,
  Upload,
  WifiOff,
} from 'lucide-react';
import { AdminSchoolPicker } from '../../components/AdminSchoolControls';
import { BrandCustomizerSection } from '../../components/BrandCustomizerSection';
import { AppUpdateButton } from '../../components/PWAInstallButton';
import { QueryErrorBanner } from '../../components/QueryErrorBanner';
import { SchoolBadge } from '../../components/brand/SchoolBadge';
import { CurriculumManagementSection } from '../../components/teach/CurriculumManagementSection';
import { ExamsManagerSection } from '../../components/teach/ExamsManagerSection';
import { ExtraSchoolSettingsCard } from '../../components/teach/ExtraSchoolSettingsCard';
import { GuidesAdminSection } from '../../components/teach/GuidesAdminSection';
import { PromoteLearnersSection } from '../../components/teach/PromoteLearnersSection';
import { SeoManagementSection } from '../../components/teach/SeoManagementSection';
import { TermDatesSettingsSection } from '../../components/teach/TermDatesSettingsSection';
import { M3PullToRefresh } from '../../components/m3/M3PullToRefresh';
import { Chip, EmptyState, GlassCard, Pill, SaveButton, Skeleton } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useLowData } from '../../context/LowDataContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { useDocs } from '../../hooks/useDocs';
import { saveDoc } from '../../lib/docs';
import { formatServerError } from '../../lib/errors';
import { getSafeBadgeUrl } from '../../lib/resultsHelpers';
import { supabase } from '../../lib/supabase';
import { canControlAcademic, isHeadTeacher } from '../../lib/teachHelpers';
import {
  DEFAULT_BRAND_THEME,
  sanitizeBrandThemeConfig,
  type BrandThemeConfig,
} from '../../lib/themePresets';

const MAX_LOGO_DIM = 240;
const MAX_LOGO_BYTES = 150 * 1024; // 150 KB

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.ceil((base64.length * 3) / 4);
}

function resizeLogoUnder150Kb(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const tryEncode = (maxDim: number, mime: string, quality?: number): string => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return String(reader.result);
          if (mime === 'image/jpeg') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
          }
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL(mime, quality);
        };

        // 1. Try crisp PNG at up to 240px first (preserves transparency)
        const pngUrl = tryEncode(MAX_LOGO_DIM, 'image/png');
        if (pngUrl.length <= MAX_LOGO_BYTES && estimateDataUrlBytes(pngUrl) <= MAX_LOGO_BYTES) {
          resolve(pngUrl);
          return;
        }

        // 2. Step down WebP/JPEG quality and max dimension until both data URL & byte size are < 150 KB
        for (const dim of [MAX_LOGO_DIM, 200, 160, 128]) {
          for (const mime of ['image/webp', 'image/jpeg']) {
            for (const q of [0.9, 0.8, 0.7, 0.6, 0.5]) {
              const candidate = tryEncode(dim, mime, q);
              if (
                candidate.length <= MAX_LOGO_BYTES &&
                estimateDataUrlBytes(candidate) <= MAX_LOGO_BYTES
              ) {
                resolve(candidate);
                return;
              }
            }
          }
        }

        reject(new Error('Logo image could not be compressed below 150 KB. Choose a simpler image.'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function TeachSettingsScreen() {
  const { profile, activeSchoolId, activeSchool, isPlatformAdmin, reloadSchools } = useAuth();
  const { dataSaver, setDataSaver, sessionBytesLabel, resetSessionCounter } = useLowData();
  const { syncSchoolBrandContext } = useTheme();
  const { showError, showSuccess } = useToast();
  const { docs: schoolDocs, loading, error: schoolError, refetch } = useDocs('school');

  const headTeacher = isHeadTeacher(profile);
  const canEditSchoolBranding = headTeacher || isPlatformAdmin;

  const settingsDoc = useMemo(
    () => schoolDocs.find((d) => d.path === 'school/settings') ?? schoolDocs[0],
    [schoolDocs]
  );

  // School details
  const [name, setName] = useState('');
  const [abbreviation, setAbbreviation] = useState('');
  const [motto, setMotto] = useState('');
  const [county, setCounty] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [badge, setBadge] = useState('');

  // Learner reports & Merit list layout options
  const [levelsOnly, setLevelsOnly] = useState(false);
  const [showPosition, setShowPosition] = useState(true);
  const [showPoints, setShowPoints] = useState(true);
  const [showRemarks, setShowRemarks] = useState(true);
  const [minTotalPointsPct, setMinTotalPointsPct] = useState<string>('0');
  const [positionPlacement, setPositionPlacement] = useState<'first' | 'last'>('first');

  // [8] Admission numbers config
  const [admPrefix, setAdmPrefix] = useState('ADM');
  const [admYear, setAdmYear] = useState(String(new Date().getFullYear()));
  const [admNextSeq, setAdmNextSeq] = useState('1');
  const [admAllowOverride, setAdmAllowOverride] = useState(false);

  // School Brand Theme & App Icon
  const [brandTheme, setBrandTheme] = useState<BrandThemeConfig>(DEFAULT_BRAND_THEME);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const b = settingsDoc?.body ?? {};
    const schoolObj =
      b.school && typeof b.school === 'object'
        ? (b.school as Record<string, unknown>)
        : {};
    const examObj =
      (b.examOpts && typeof b.examOpts === 'object'
        ? (b.examOpts as Record<string, unknown>)
        : b.examOptions && typeof b.examOptions === 'object'
        ? (b.examOptions as Record<string, unknown>)
        : {}) as Record<string, unknown>;

    setName(String(schoolObj.name ?? b.name ?? activeSchool?.name ?? ''));
    setAbbreviation(
      String(schoolObj.abbreviation ?? schoolObj.abbr ?? b.abbreviation ?? '')
    );
    setMotto(String(schoolObj.motto ?? ''));
    setCounty(String(schoolObj.county ?? activeSchool?.county ?? ''));
    setAddress(String(schoolObj.address ?? activeSchool?.address ?? ''));
    setPhone(String(schoolObj.phone ?? ''));
    setEmail(String(schoolObj.email ?? ''));
    setBadge(String(b.badge ?? schoolObj.badge ?? activeSchool?.logo ?? ''));

    setLevelsOnly(examObj.levelsOnly === true);
    setShowPosition(examObj.showPosition !== false);
    setShowPoints(examObj.showPoints !== false);
    setShowRemarks(examObj.showRemarks !== false);
    const rawMinPct = Number(examObj.minTotalPointsPct ?? examObj.minPointsPct ?? 0);
    setMinTotalPointsPct(
      Number.isFinite(rawMinPct) && rawMinPct > 0
        ? String(Math.min(100, Math.max(0, Math.round(rawMinPct))))
        : '0'
    );
    const placement = String(examObj.positionPlacement ?? examObj.posPlacement ?? 'first').toLowerCase();
    setPositionPlacement(placement === 'last' ? 'last' : 'first');

    const admObj =
      b.admissionOpts && typeof b.admissionOpts === 'object'
        ? (b.admissionOpts as Record<string, unknown>)
        : {};
    setAdmPrefix(String(admObj.prefix ?? 'ADM'));
    setAdmYear(String(admObj.year ?? new Date().getFullYear()));
    const rawSeq = Number(admObj.nextSeq ?? 1);
    setAdmNextSeq(Number.isFinite(rawSeq) && rawSeq >= 1 ? String(Math.round(rawSeq)) : '1');
    setAdmAllowOverride(admObj.allowOverride === true);

    setBrandTheme(
      b.brandTheme || schoolObj.brandTheme
        ? sanitizeBrandThemeConfig(b.brandTheme ?? schoolObj.brandTheme)
        : { ...DEFAULT_BRAND_THEME }
    );
  }, [settingsDoc, activeSchool]);

  if (!headTeacher) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="Head teacher access required"
        description="Only the school administrator can update school details and exam settings."
      />
    );
  }

  const safeBadgePreview = getSafeBadgeUrl(badge);
  const logoSizeKb = badge.startsWith('data:image/')
    ? Math.max(1, Math.round(estimateDataUrlBytes(badge) / 1024))
    : null;

  const handleBadgeFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showError('Select an image file smaller than 10 MB.');
      e.target.value = '';
      return;
    }
    try {
      const resized = await resizeLogoUnder150Kb(file);
      setBadge(resized);
      showSuccess('Logo resized and ready to save.');
    } catch (err) {
      showError(err);
    } finally {
      e.target.value = '';
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaveError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      showError('Enter your school name.');
      return;
    }
    const trimmedBadge = badge.trim();
    if (trimmedBadge && !getSafeBadgeUrl(trimmedBadge)) {
      showError('Enter a valid http://, https://, or uploaded image logo.');
      return;
    }
    if (
      trimmedBadge.startsWith('data:image/') &&
      estimateDataUrlBytes(trimmedBadge) > MAX_LOGO_BYTES
    ) {
      showError('Uploaded logo must be under 150 KB.');
      return;
    }
    if (!activeSchoolId) {
      showError('Select a school first before saving settings.');
      return;
    }

    const parsedMinPct = Number(minTotalPointsPct.trim() || '0');
    if (!Number.isFinite(parsedMinPct) || parsedMinPct < 0 || parsedMinPct > 100) {
      showError('Minimum total points % must be between 0 and 100.');
      return;
    }

    setSaving(true);
    try {
      // 1. Save to doc 'school/settings' (read-merge-write preserves body.cal & other fields)
      await saveDoc('school/settings', {
        school: {
          name: trimmedName,
          abbreviation: abbreviation.trim(),
          motto: motto.trim(),
          county: county.trim(),
          address: address.trim(),
          phone: phone.trim(),
          email: email.trim(),
        },
        badge: trimmedBadge,
        examOpts: {
          levelsOnly,
          showPosition,
          showPoints,
          showRemarks,
          positionPlacement,
          minTotalPointsPct: Math.round(parsedMinPct),
        },
        admissionOpts: {
          prefix: (admPrefix.trim() || 'ADM').toUpperCase(),
          year: admYear.trim() || String(new Date().getFullYear()),
          nextSeq: Math.max(1, Math.round(Number(admNextSeq) || 1)),
          allowOverride: admAllowOverride,
        },
        ...(canEditSchoolBranding ? { brandTheme } : {}),
      });

      // Best-effort sync to school_theme_preferences so every account in this school shares the theme
      if (canEditSchoolBranding) {
        try {
          const cleanTheme = sanitizeBrandThemeConfig(brandTheme);
          await supabase.from('school_theme_preferences').upsert(
            {
              school_id: activeSchoolId,
              preset_id: cleanTheme.presetId,
              primary_hex: cleanTheme.primaryHex ?? null,
              accent_hex: cleanTheme.accentHex ?? null,
              tile_style: cleanTheme.tileStyle ?? 'clean',
              app_icon_mode: cleanTheme.appIconMode,
              custom_icon_url: cleanTheme.customIconUrl ?? null,
              updated_by: profile?.id ?? null,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'school_id' }
          );
        } catch {
          // Non-fatal: school/settings remains the primary persisted source
        }
      }

      // 2. Sync schools table (name, county, address, logo)
      const { error: schoolUpdateErr } = await supabase
        .from('schools')
        .update({
          name: trimmedName,
          county: county.trim() || null,
          address: address.trim() || null,
          logo: trimmedBadge || null,
        })
        .eq('id', activeSchoolId);

      if (schoolUpdateErr) {
        throw schoolUpdateErr;
      }

      showSuccess('School details saved.');
      await Promise.all([refetch(), reloadSchools()]);
    } catch (err) {
      const formatted = formatServerError(err);
      setSaveError(formatted);
      showError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <M3PullToRefresh onRefresh={refetch}>
      <div className="space-y-5 pb-4">
        <AdminSchoolPicker />

        {saveError && (
          <QueryErrorBanner
            error={saveError}
            title="Could not save school settings"
          />
        )}

        {loading ? (
          <Skeleton variant="card" count={3} />
        ) : schoolError ? (
          <QueryErrorBanner
            error={schoolError}
            title="Could not load school settings"
            onRetry={() => void refetch()}
          />
        ) : (
          <form onSubmit={handleSave} className="space-y-5" noValidate>
            {/* School Details */}
            <GlassCard as="section" padding="md" className="space-y-5">
              <div>
                <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                  School details
                </h3>
                <p className="text-xs font-semibold text-[var(--mh-muted)]">
                  Identity, contact information, and badge used across reports
                </p>
              </div>

              <div className="space-y-3 border-t border-[var(--mh-line)] pt-4">
                <p className="mh-label">Identity &amp; location</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">School name</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Ryal Christian School"
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Abbreviation</label>
                    <input
                      type="text"
                      value={abbreviation}
                      onChange={(e) => setAbbreviation(e.target.value)}
                      placeholder="e.g. RCS"
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2 min-w-0">
                    <label className="mh-label block">Motto</label>
                    <input
                      type="text"
                      value={motto}
                      onChange={(e) => setMotto(e.target.value)}
                      placeholder="e.g. Elimu ni Nguvu"
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">County</label>
                    <input
                      type="text"
                      value={county}
                      onChange={(e) => setCounty(e.target.value)}
                      placeholder="e.g. Kiambu"
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Postal / physical address</label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="e.g. P.O. Box 123 - 00900, Kiambu"
                      className="w-full"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 border-t border-[var(--mh-line)] pt-4">
                <p className="mh-label">Contacts</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Phone</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g. 0712 345 678"
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1.5 min-w-0">
                    <label className="mh-label block">Email</label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="e.g. info@school.ac.ke"
                      className="w-full"
                    />
                  </div>
                </div>
              </div>

              {/* Badge / School Logo */}
              <div className="pt-4 border-t border-[var(--mh-line)] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="mh-label block">
                    School logo / badge (auto-resized to max 240px and under 150 KB)
                  </label>
                  {logoSizeKb !== null && (
                    <span className="text-xs num text-[var(--mh-muted)]">
                      {logoSizeKb} KB
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="shrink-0">
                    <SchoolBadge
                      size={64}
                      badge={safeBadgePreview}
                      name={name || 'School'}
                      initials={abbreviation || undefined}
                    />
                  </div>

                  <div className="flex-1 space-y-2 min-w-0">
                    <input
                      type="text"
                      value={badge}
                      onChange={(e) => {
                        setBadge(e.target.value);
                      }}
                      placeholder="Paste logo URL (https://...) or upload below"
                      className="w-full !text-sm"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="btn-tonal !min-h-[48px] !px-4 text-xs cursor-pointer">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Upload logo</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleBadgeFile(e)}
                          className="sr-only"
                        />
                      </label>
                      {badge && (
                        <button
                          type="button"
                          onClick={() => {
                            setBadge('');
                          }}
                          className="btn-tonal !min-h-[48px] !px-3.5 !bg-[var(--mh-be-bg)] !text-[var(--mh-be)] text-xs"
                        >
                          Clear logo
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </GlassCard>

            {/* School Theme Colors & Main App Icon */}
            <BrandCustomizerSection
              mode="school"
              value={brandTheme}
              readOnly={!canEditSchoolBranding}
              schoolBadgeOverride={safeBadgePreview}
              schoolNameOverride={name || activeSchool?.name || 'Mwalimu Hub'}
              onChange={(next) => {
                if (!canEditSchoolBranding) return;
                setBrandTheme(next);
                syncSchoolBrandContext({
                  brandTheme: next,
                  schoolBadgeUrl: safeBadgePreview,
                  schoolName: name || activeSchool?.name || 'Mwalimu Hub',
                  schoolLocked: true,
                });
              }}
            />

            {/* Learner reports */}
            <GlassCard as="section" padding="md" className="space-y-3">
              <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Learner reports
              </h3>

              <div className="divide-y divide-[var(--mh-line)]">
                <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <label
                      htmlFor="min-total-points-pct"
                      className="block text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]"
                    >
                      Minimum total points (%)
                    </label>
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      Target percentage of maximum CBC points used on learner reports and exam-based promotion (0 = off)
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      id="min-total-points-pct"
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={minTotalPointsPct}
                      onChange={(e) => setMinTotalPointsPct(e.target.value)}
                      className="w-24 num text-right"
                    />
                    <span className="text-xs font-bold text-[var(--mh-muted)]">%</span>
                  </div>
                </div>

                <label className="min-h-[56px] py-3 flex items-center justify-between gap-4 cursor-pointer">
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Levels only by default
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      Hide percentage marks and show CBC performance levels (EE1–BE2) on reports
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={levelsOnly}
                    onChange={(e) => setLevelsOnly(e.target.checked)}
                    className="h-5 w-5 rounded accent-[var(--mh-primary)] shrink-0"
                  />
                </label>

                <label className="min-h-[56px] py-3 flex items-center justify-between gap-4 cursor-pointer">
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Show rank position
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      Include class merit position on learner result slips
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={showPosition}
                    onChange={(e) => setShowPosition(e.target.checked)}
                    className="h-5 w-5 rounded accent-[var(--mh-primary)] shrink-0"
                  />
                </label>

                <label className="min-h-[56px] py-3 flex items-center justify-between gap-4 cursor-pointer">
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Show CBC points total
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      Display 1–8 CBC subject points and aggregate total points
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={showPoints}
                    onChange={(e) => setShowPoints(e.target.checked)}
                    className="h-5 w-5 rounded accent-[var(--mh-primary)] shrink-0"
                  />
                </label>

                <label className="min-h-[56px] py-3 flex items-center justify-between gap-4 cursor-pointer">
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                      Include remarks line on printouts
                    </p>
                    <p className="text-xs font-semibold text-[var(--mh-muted)]">
                      Add class teacher and head teacher comment lines on printed reports
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={showRemarks}
                    onChange={(e) => setShowRemarks(e.target.checked)}
                    className="h-5 w-5 rounded accent-[var(--mh-primary)] shrink-0"
                  />
                </label>
              </div>
            </GlassCard>

            {/* Merit list layout */}
            <GlassCard as="section" padding="md">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5 min-w-0">
                  <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Merit list layout
                  </h3>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    Show the rank position column first or last in Results tables, CSVs, and PDFs
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Chip
                    selected={positionPlacement === 'first'}
                    onClick={() => setPositionPlacement('first')}
                  >
                    Position first
                  </Chip>
                  <Chip
                    selected={positionPlacement === 'last'}
                    onClick={() => setPositionPlacement('last')}
                  >
                    Position last
                  </Chip>
                </div>
              </div>
            </GlassCard>

            {/* [8] Admission Numbers configuration */}
            <GlassCard as="section" padding="md" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Hash className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
                  <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Admission numbers
                  </h3>
                </div>
                <Pill tone="me" className="num">
                  Preview: {(admPrefix.trim() || 'ADM').toUpperCase()}/{admYear.trim() || new Date().getFullYear()}/{String(Math.max(1, Math.round(Number(admNextSeq) || 1))).padStart(4, '0')}
                </Pill>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1.5 min-w-0">
                  <label htmlFor="adm-prefix" className="mh-label block">Prefix</label>
                  <input
                    id="adm-prefix"
                    type="text"
                    value={admPrefix}
                    onChange={(e) => setAdmPrefix(e.target.value)}
                    placeholder="ADM"
                    className="w-full"
                  />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <label htmlFor="adm-year" className="mh-label block">Year</label>
                  <input
                    id="adm-year"
                    type="text"
                    value={admYear}
                    onChange={(e) => setAdmYear(e.target.value)}
                    placeholder={String(new Date().getFullYear())}
                    className="w-full num"
                  />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <label htmlFor="adm-next-seq" className="mh-label block">Next sequential #</label>
                  <input
                    id="adm-next-seq"
                    type="number"
                    min={1}
                    value={admNextSeq}
                    onChange={(e) => setAdmNextSeq(e.target.value)}
                    className="w-full num"
                  />
                </div>
              </div>

              <label className="min-h-[52px] pt-2 border-t border-[var(--mh-line)] flex items-center justify-between gap-4 cursor-pointer">
                <div className="space-y-0.5">
                  <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                    Allow admission number override
                  </p>
                  <p className="text-xs font-semibold text-[var(--mh-muted)]">
                    Admission numbers are auto-generated and locked by default. Turning this on permits manual edits and logs every change to the audit trail.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={admAllowOverride}
                  onChange={(e) => setAdmAllowOverride(e.target.checked)}
                  className="h-5 w-5 rounded accent-[var(--mh-primary)] shrink-0"
                />
              </label>
            </GlassCard>

            <div className="flex justify-end">
              <SaveButton
                type="submit"
                saving={saving}
                idleLabel="Save school & report settings"
                savingLabel="Saving..."
                icon={<Save className="h-4 w-4" aria-hidden="true" />}
                className="w-full sm:w-auto"
              />
            </div>
          </form>
        )}

        {/* [3] Low Data Use & [4] Always-visible Update now control */}
        <GlassCard as="section" padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
              <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Data saver &amp; app update
              </h3>
            </div>
            <Pill tone="me" className="num">
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{sessionBytesLabel} this session</span>
            </Pill>
          </div>

          <label className="min-h-[52px] rounded-[16px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/60 p-3.5 flex items-center justify-between gap-4 cursor-pointer">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
                Data saver (on by default)
              </p>
              <p className="text-xs font-semibold text-[var(--mh-muted)]">
                Turns off autoplay, background fun-facts fetches, and heavy animations to save mobile bundles.
              </p>
            </div>
            <input
              type="checkbox"
              checked={dataSaver}
              onChange={(e) => {
                setDataSaver(e.target.checked);
                showSuccess(e.target.checked ? 'Data saver enabled.' : 'Data saver disabled.');
              }}
              className="h-5 w-5 rounded accent-[var(--mh-primary)] shrink-0"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[var(--mh-muted)]">
              Session transfer: <strong className="num text-[var(--mh-navy)] dark:text-[var(--mh-text)]">{sessionBytesLabel}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                resetSessionCounter();
                showSuccess('Session usage counter reset.');
              }}
              className="btn-tonal !min-h-[40px] !px-3 !text-xs inline-flex items-center gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset counter</span>
            </button>
          </div>

          {isPlatformAdmin && (
            <div className="pt-1">
              <AppUpdateButton variant="tile" className="w-full sm:max-w-[260px]" />
            </div>
          )}
        </GlassCard>

        {/* KICD lessons/week, merit display mode & learner fee visibility */}
        <ExtraSchoolSettingsCard settingsBody={settingsDoc?.body} />

        {/* Academic Configuration -> Permanent CBC Curriculum Defaults & Customisation */}
        <CurriculumManagementSection />

        {/* Term dates quick card */}
        <TermDatesSettingsSection />

        {/* Exams Management inside Settings (DOS controls academics once appointed) */}
        {canControlAcademic(profile, settingsDoc?.body) ? (
          <ExamsManagerSection />
        ) : (
          <GlassCard padding="md" className="space-y-2">
            <h3 className="text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Exams (Managed by DOS)
            </h3>
            <p className="text-xs font-semibold text-[var(--mh-muted)] leading-relaxed">
              Academic exam creation, publishing, and learner results access are managed by the appointed Director of Studies (DOS).
            </p>
          </GlassCard>
        )}

        {/* Promote learners */}
        <PromoteLearnersSection />

        {/* Platform Admin Google SEO & Search Visibility */}
        {isPlatformAdmin && <SeoManagementSection />}
        {isPlatformAdmin && <GuidesAdminSection />}
      </div>
    </M3PullToRefresh>
  );
}
