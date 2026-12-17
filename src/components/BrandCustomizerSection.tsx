import { useState, type ChangeEvent } from 'react';
import { Check, Image as ImageIcon, Palette, RotateCcw, Sparkles, Upload } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { BRAND_ASSETS } from '../lib/brand';
import { resizeImageUnderLimit } from '../lib/imageResize';
import { getSafeBadgeUrl } from '../lib/resultsHelpers';
import {
  DEFAULT_BRAND_THEME,
  SCHOOL_THEME_PRESETS,
  computeThemeCssVars,
  normalizeHexColor,
  resolveEffectiveAppIconUrl,
  sanitizeBrandThemeConfig,
  type AppIconMode,
  type BrandThemeConfig,
} from '../lib/themePresets';
import { Chip, GlassCard } from './ui';

interface BrandCustomizerSectionProps {
  mode: 'school' | 'personal';
  value?: BrandThemeConfig;
  schoolBadgeOverride?: string | null;
  schoolNameOverride?: string;
  onChange?: (next: BrandThemeConfig) => void;
}

export function BrandCustomizerSection({
  mode,
  value,
  schoolBadgeOverride,
  schoolNameOverride,
  onChange,
}: BrandCustomizerSectionProps) {
  const {
    theme,
    schoolBrandConfig,
    userBrandOverride,
    schoolBadgeUrl,
    schoolName,
    setUserBrandOverride,
  } = useTheme();
  const { showError, showSuccess } = useToast();
  const [resizingIcon, setResizingIcon] = useState(false);

  const isPersonal = mode === 'personal';
  const currentConfig: BrandThemeConfig = sanitizeBrandThemeConfig(
    isPersonal ? (userBrandOverride ?? schoolBrandConfig) : (value ?? schoolBrandConfig)
  );

  const resolvedSchoolBadge =
    schoolBadgeOverride !== undefined ? getSafeBadgeUrl(schoolBadgeOverride) : schoolBadgeUrl;
  const resolvedSchoolName = schoolNameOverride?.trim() || schoolName;
  const currentPreviewIcon = resolveEffectiveAppIconUrl(
    currentConfig,
    resolvedSchoolBadge
  );
  const computedPreview = computeThemeCssVars(currentConfig, theme === 'dark');

  const commitChange = (next: BrandThemeConfig) => {
    const clean = sanitizeBrandThemeConfig(next);
    if (isPersonal) {
      setUserBrandOverride(clean);
    } else if (onChange) {
      onChange(clean);
    }
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = SCHOOL_THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    commitChange({
      ...currentConfig,
      presetId: preset.id,
      primaryHex: undefined,
      accentHex: undefined,
    });
  };

  const handleCustomPrimary = (hex: string) => {
    commitChange({
      ...currentConfig,
      presetId: 'custom',
      primaryHex: normalizeHexColor(hex, computedPreview.basePrimary),
      accentHex: currentConfig.accentHex ?? computedPreview.baseGold,
    });
  };

  const handleCustomAccent = (hex: string) => {
    commitChange({
      ...currentConfig,
      presetId: currentConfig.presetId || 'custom',
      primaryHex: currentConfig.primaryHex ?? computedPreview.basePrimary,
      accentHex: normalizeHexColor(hex, computedPreview.baseGold),
    });
  };

  const handleIconMode = (nextMode: AppIconMode) => {
    if (nextMode === 'school' && !resolvedSchoolBadge) {
      showError('Upload a school badge first to use it as the app icon.');
      return;
    }
    commitChange({
      ...currentConfig,
      appIconMode: nextMode,
    });
  };

  const handleCustomIconFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showError('Select an icon image smaller than 10 MB.');
      e.target.value = '';
      return;
    }
    setResizingIcon(true);
    try {
      const resized = await resizeImageUnderLimit(file, 192, 120 * 1024);
      commitChange({
        ...currentConfig,
        appIconMode: 'custom',
        customIconUrl: resized,
      });
      showSuccess(
        isPersonal
          ? 'Main app icon updated for your device.'
          : 'Main app icon ready. Tap Save school & report settings to publish.'
      );
    } catch (err) {
      showError(err);
    } finally {
      setResizingIcon(false);
      e.target.value = '';
    }
  };

  return (
    <GlassCard as="section" padding="md" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-[var(--mh-primary)] shrink-0" aria-hidden="true" />
            <h3 className="font-[var(--font-head)] text-base font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              {isPersonal ? 'Personal theme colors & app icon' : 'School theme colors & main app icon'}
            </h3>
          </div>
          <p className="text-xs font-semibold text-[var(--mh-muted)]">
            {isPersonal
              ? 'Override the school theme colors and main app icon to match your preference on this device.'
              : 'Set the default accent palette and main app icon across dashboards, navigation, and app shortcuts.'}
          </p>
        </div>

        {isPersonal && userBrandOverride && (
          <button
            type="button"
            onClick={() => {
              setUserBrandOverride(null);
              showSuccess('Switched back to school default colors and icon.');
            }}
            className="btn-tonal !min-h-[38px] !px-3 !text-xs shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Use school default</span>
          </button>
        )}

        {!isPersonal && (
          <button
            type="button"
            onClick={() => commitChange({ ...DEFAULT_BRAND_THEME })}
            className="btn-tonal !min-h-[38px] !px-3 !text-xs shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset default</span>
          </button>
        )}
      </div>

      {/* Color Presets */}
      <div className="space-y-2">
        <p className="mh-label">Color presets</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {SCHOOL_THEME_PRESETS.map((preset) => {
            const active =
              currentConfig.presetId === preset.id && !currentConfig.primaryHex;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                className={`min-h-[46px] px-3 py-2 rounded-[14px] border text-left flex items-center gap-2.5 transition-all duration-200 ${
                  active
                    ? 'border-[var(--mh-primary)] bg-[rgba(var(--mh-primary-rgb),0.10)] shadow-[0_0_14px_-4px_rgba(var(--mh-primary-rgb),0.4)]'
                    : 'border-[var(--mh-line)] bg-[var(--mh-bg)]/50 hover:border-[var(--mh-primary)]/40'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-6 w-6 rounded-full shrink-0 border border-white/60 shadow-sm flex items-center justify-center"
                  style={{
                    background: `linear-gradient(135deg, ${preset.primary2}, ${preset.primary})`,
                  }}
                >
                  {active && <Check className="h-3.5 w-3.5 text-white" />}
                </span>
                <span className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)] truncate">
                  {preset.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Hex Pickers */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <label className="min-h-[54px] rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 px-3 py-2 flex items-center justify-between gap-3 cursor-pointer">
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Primary brand color
            </p>
            <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)] num">
              {computedPreview.basePrimary}
            </p>
          </div>
          <input
            type="color"
            aria-label="Primary brand color"
            value={computedPreview.basePrimary}
            onChange={(e) => handleCustomPrimary(e.target.value)}
            className="h-9 w-12 rounded-[10px] border border-[var(--mh-line)] cursor-pointer bg-transparent shrink-0"
          />
        </label>

        <label className="min-h-[54px] rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 px-3 py-2 flex items-center justify-between gap-3 cursor-pointer">
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-[var(--mh-navy)] dark:text-[var(--mh-text)]">
              Highlight &amp; glow accent
            </p>
            <p className="text-[11px] font-bold uppercase text-[var(--mh-muted)] num">
              {computedPreview.baseGold}
            </p>
          </div>
          <input
            type="color"
            aria-label="Highlight and glow accent color"
            value={computedPreview.baseGold}
            onChange={(e) => handleCustomAccent(e.target.value)}
            className="h-9 w-12 rounded-[10px] border border-[var(--mh-line)] cursor-pointer bg-transparent shrink-0"
          />
        </label>
      </div>

      {/* Main App Icon Selector */}
      <div className="space-y-3 pt-2 border-t border-[var(--mh-line)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="mh-label">Main app icon</p>
            <p className="text-xs font-semibold text-[var(--mh-muted)]">
              Used for the app icon, navigation badge, browser tab icon, and sign-in crest
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-[14px] bg-white px-2.5 py-1.5 border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] shrink-0">
            <img
              src={currentPreviewIcon || BRAND_ASSETS.logoIcon}
              alt={`${resolvedSchoolName} icon preview`}
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-lg object-contain"
            />
            <span className="text-[11px] font-extrabold text-[#0d1b5e]">
              {currentConfig.appIconMode === 'school'
                ? 'School logo'
                : currentConfig.appIconMode === 'custom'
                  ? 'Custom icon'
                  : 'Mwalimu Hub'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Chip
            selected={currentConfig.appIconMode === 'mwalimu'}
            onClick={() => handleIconMode('mwalimu')}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mwalimu Hub logo</span>
          </Chip>

          <Chip
            selected={currentConfig.appIconMode === 'school'}
            disabled={!resolvedSchoolBadge}
            onClick={() => handleIconMode('school')}
          >
            <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{resolvedSchoolBadge ? 'Use school badge' : 'School badge (upload badge first)'}</span>
          </Chip>

          <Chip
            selected={currentConfig.appIconMode === 'custom'}
            onClick={() => handleIconMode('custom')}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Custom icon</span>
          </Chip>
        </div>

        {currentConfig.appIconMode === 'custom' && (
          <div className="rounded-[14px] border border-[var(--mh-line)] bg-[var(--mh-bg)]/55 p-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={currentConfig.customIconUrl ?? ''}
                onChange={(e) =>
                  commitChange({
                    ...currentConfig,
                    appIconMode: 'custom',
                    customIconUrl: e.target.value,
                  })
                }
                placeholder="Paste icon URL (https://...) or upload image"
                className="flex-1 !min-h-[44px] !text-xs"
              />
              <label className="btn-tonal !min-h-[44px] !px-4 text-xs cursor-pointer shrink-0">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{resizingIcon ? 'Processing...' : 'Upload icon'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleCustomIconFile(e)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </GlassCard>
  );
}
