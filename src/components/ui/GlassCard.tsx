import type { FormHTMLAttributes, HTMLAttributes, ReactNode } from 'react';

type GlassCardBaseProps = {
  children: ReactNode;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  className?: string;
};

type GlassCardContainerProps = GlassCardBaseProps & {
  as?: 'div' | 'section' | 'article';
} & Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'className'>;

type GlassCardFormProps = GlassCardBaseProps & {
  as: 'form';
} & Omit<FormHTMLAttributes<HTMLFormElement>, 'children' | 'className'>;

type GlassCardProps = GlassCardContainerProps | GlassCardFormProps;

const PAD_CLASSES = {
  none: '',
  sm: 'p-3.5',
  md: 'p-4 sm:p-5',
  lg: 'p-5 sm:p-6',
} as const;

export function GlassCard(props: GlassCardProps) {
  const { children, as = 'div', padding = 'md', className = '', ...rest } = props;
  const classes = `glass min-w-0 ${PAD_CLASSES[padding]} ${className}`.trim();

  if (as === 'form') {
    return (
      <form className={classes} {...(rest as FormHTMLAttributes<HTMLFormElement>)}>
        {children}
      </form>
    );
  }

  const Tag = as;
  return (
    <Tag className={classes} {...(rest as HTMLAttributes<HTMLDivElement>)}>
      {children}
    </Tag>
  );
}
