import type { ReactNode } from 'react';

export type PillTone = 'ee' | 'me' | 'ae' | 'be' | 'primary' | 'gold' | 'neutral';

export function levelToPillTone(level?: string | null): PillTone {
  const upper = (level || '').trim().toUpperCase();
  if (upper.startsWith('EE')) return 'ee';
  if (upper.startsWith('ME')) return 'me';
  if (upper.startsWith('AE')) return 'ae';
  if (upper.startsWith('BE')) return 'be';
  return 'neutral';
}

export function Pill({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: PillTone;
  children: ReactNode;
  className?: string;
}) {
  return <span className={`pill ${tone} whitespace-nowrap shrink-0 ${className}`.trim()}>{children}</span>;
}
