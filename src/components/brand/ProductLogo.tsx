import { BRAND_ASSETS, PRODUCT_NAME } from '../../lib/brand';

export type ProductLogoVariant = 'stacked' | 'wide' | 'icon';

interface ProductLogoProps {
  variant?: ProductLogoVariant;
  className?: string;
  imgClassName?: string;
  pulse?: boolean;
  alt?: string;
}

const VARIANT_SRC: Record<ProductLogoVariant, string> = {
  stacked: BRAND_ASSETS.logoStacked,
  wide: BRAND_ASSETS.logoWide,
  icon: BRAND_ASSETS.logoIcon,
};

const DEFAULT_WRAPPER: Record<ProductLogoVariant, string> = {
  stacked:
    'rounded-[22px] bg-white p-3.5 border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] inline-flex items-center justify-center',
  wide:
    'rounded-[16px] bg-white px-3.5 py-2 border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] inline-flex items-center justify-center',
  icon:
    'rounded-[14px] bg-white p-1 border border-[var(--mh-line)] shadow-[var(--mh-shadow-sm)] inline-flex items-center justify-center',
};

const DEFAULT_IMG: Record<ProductLogoVariant, string> = {
  stacked: 'h-24 w-auto object-contain select-none',
  wide: 'h-9 w-auto object-contain select-none',
  icon: 'h-6 w-6 object-contain select-none',
};

/**
 * Renders the official Mwalimu Hub logo variants on a clean white card surface
 * (including in dark mode) without stretching, recolouring, or redrawing.
 */
export function ProductLogo({
  variant = 'wide',
  className = '',
  imgClassName = '',
  pulse = false,
  alt = PRODUCT_NAME,
}: ProductLogoProps) {
  return (
    <span
      className={`${DEFAULT_WRAPPER[variant]} ${pulse ? 'animate-[pulse_2.2s_ease-in-out_infinite]' : ''} ${className}`.trim()}
    >
      <img
        src={VARIANT_SRC[variant]}
        alt={alt}
        className={`${DEFAULT_IMG[variant]} ${imgClassName}`.trim()}
      />
    </span>
  );
}
