/**
 * Keeps root scroll CSS variables pinned to static neutral values and avoids
 * scroll-linked parallax or hidden reveal states so content remains stable.
 */
export function initScrollMotion(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;
  root.style.setProperty('--mh-scroll-y', '0px');
  root.style.setProperty('--mh-scroll-progress', '0');

  return () => {};
}
