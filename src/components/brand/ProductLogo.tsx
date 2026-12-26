import { useOptionalTheme } from '../../context/ThemeContext';
import { BRAND_ASSETS, PRODUCT_NAME } from '../../lib/brand';

export type ProductLogoVariant = 'stacked' | 'wide' | 'icon';

interface ProductLogoProps {
  variant?: ProductLogoVariant;
  className?: string;
  imgClassName?: string;
  pulse?: boolean;
  alt?: string;
  forceDefaultBrand?: boolean;
}

const VARIANT_SRC: Record<ProductLogoVariant, string> = {
  stacked: BRAND_ASSETS.logoStacked,
  wide: BRAND_ASSETS.logoWide,
  icon: BRAND_ASSETS.logoIcon,
};

const VARIANT_WEBP: Record<ProductLogoVariant, string> = {
  stacked: '/brand/logo-stacked.webp',
  wide: '/brand/logo-wide.webp',
  icon: '/brand/logo-icon.webp',
};

const VARIANT_DIMS: Record<ProductLogoVariant, { width: number; height: number }> = {
  stacked: { width: 338, height: 251 },
  wide: { width: 558, height: 131 },
  icon: { width: 198, height: 174 },
};

const DEFAULT_WRAPPER: Record<ProductLogoVariant, string> = {
  stacked:
    'rounded-[22px] bg-white p-3.5 border-[1.5px] border-[var(--mh-line)] shadow-[var(--mh-shadow)] inline-flex items-center justify-center',
  wide:
    'rounded-[16px] bg-white px-3.5 py-2 border-[1.5px] border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] inline-flex items-center justify-center',
  icon:
    'rounded-[14px] bg-white p-1 border-[1.5px] border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] inline-flex items-center justify-center',
};

const DEFAULT_IMG: Record<ProductLogoVariant, string> = {
  stacked: 'h-24 w-auto object-contain select-none',
  wide: 'h-9 w-auto object-contain select-none',
  icon: 'h-6 w-6 object-contain select-none',
};

/**
 * Renders the main app logo/icon: defaults to the official Mwalimu Hub logo variants,
 * or displays the chosen school badge / custom app icon when customized.
 */
export function ProductLogo({
  variant = 'wide',
  className = '',
  imgClassName = '',
  pulse = false,
  alt,
  forceDefaultBrand = false,
}: ProductLogoProps) {
  const themeCtx = useOptionalTheme();
  const mode = themeCtx?.effectiveBrandConfig.appIconMode ?? 'mwalimu';
  const customIcon = themeCtx?.effectiveAppIconUrl ?? '';
  const useCustomBrandIcon =
    !forceDefaultBrand &&
    mode !== 'mwalimu' &&
    Boolean(customIcon) &&
    customIcon !== BRAND_ASSETS.logoIcon;

  const src = useCustomBrandIcon ? customIcon : VARIANT_SRC[variant];
  const dims = VARIANT_DIMS[variant];
  const resolvedAlt =
    alt ||
    (useCustomBrandIcon && themeCtx?.schoolName ? themeCtx.schoolName : PRODUCT_NAME);

  const customImgClasses = useCustomBrandIcon
    ? variant === 'stacked'
      ? 'h-20 w-20 rounded-2xl object-contain select-none'
      : variant === 'wide'
        ? 'h-9 w-9 rounded-xl object-contain select-none'
        : 'rounded-lg object-contain select-none'
    : '';

  return (
    <span
      className={`${DEFAULT_WRAPPER[variant]} ${pulse ? 'animate-[pulse_2.2s_ease-in-out_infinite]' : ''} ${className}`.trim()}
    >
      {useCustomBrandIcon ? (
        <img
          src={src}
          alt={resolvedAlt}
          width={variant === 'stacked' ? 80 : variant === 'wide' ? 36 : 24}
          height={variant === 'stacked' ? 80 : variant === 'wide' ? 36 : 24}
          decoding="async"
          referrerPolicy="no-referrer"
          className={`${DEFAULT_IMG[variant]} ${imgClassName} ${customImgClasses}`.trim()}
        />
      ) : (
        <picture className="inline-flex items-center">
          <source srcSet={VARIANT_WEBP[variant]} type="image/webp" />
          <img
            src={src}
            alt={resolvedAlt}
            width={dims.width}
            height={dims.height}
            decoding="async"
            referrerPolicy="no-referrer"
            className={`${DEFAULT_IMG[variant]} ${imgClassName}`.trim()}
          />
        </picture>
      )}
      {useCustomBrandIcon && variant !== 'icon' && themeCtx?.schoolName && (
        <span className="ml-2.5 pr-1 font-[var(--font-head)] font-extrabold text-sm text-[#0d1b5e] max-w-[160px] truncate">
          {themeCtx.schoolName}
        </span>
      )}
    </span>
  );
}
