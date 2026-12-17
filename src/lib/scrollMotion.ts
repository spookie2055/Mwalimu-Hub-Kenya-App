/**
 * Hardware-accelerated scroll parallax & IntersectionObserver staggered pop-up reveals.
 * Sets `--mh-scroll-y` and `--mh-scroll-progress` on `:root` for hero parallax layers
 * and applies `.mh-scroll-item` / `.is-revealed` transitions cleanly to newly mounted cards.
 */
export function initScrollMotion(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;
  let rafId = 0;

  const updateScrollVars = () => {
    rafId = 0;
    const y = Math.max(0, window.scrollY || window.pageYOffset || 0);
    const clamped = Math.min(480, y);
    const docHeight = Math.max(1, root.scrollHeight - window.innerHeight);
    const progress = Math.min(1, Math.max(0, y / docHeight));
    root.style.setProperty('--mh-scroll-y', `${clamped.toFixed(1)}px`);
    root.style.setProperty('--mh-scroll-progress', progress.toFixed(3));
  };

  const onScroll = () => {
    if (!rafId) {
      rafId = window.requestAnimationFrame(updateScrollVars);
    }
  };

  updateScrollVars();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });

  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const observed = new WeakSet<HTMLElement>();

  const io =
    !reduced && 'IntersectionObserver' in window
      ? new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting) return;
              const el = entry.target as HTMLElement;
              el.classList.add('is-revealed');
              io?.unobserve(el);
            });
          },
          { threshold: 0.04, rootMargin: '0px 0px -20px 0px' }
        )
      : null;

  const REVEAL_SELECTOR = [
    'main .glass',
    'main section',
    'main .stat-tile',
    'main .mh-reveal',
    'main .m3-tile-grid > *',
  ].join(', ');

  const registerElement = (el: HTMLElement, index: number) => {
    if (observed.has(el)) return;
    if (el.closest('nav, aside, [role="dialog"], .print\\:block')) return;
    observed.add(el);

    if (reduced || !io) {
      el.classList.add('mh-scroll-item', 'is-revealed');
      return;
    }

    const rect = el.getBoundingClientRect();
    const delayMs = Math.min(220, (index % 6) * 42);
    el.style.setProperty('--mh-reveal-delay', `${delayMs}ms`);
    el.classList.add('mh-scroll-item');

    if (rect.top < window.innerHeight * 0.96) {
      window.requestAnimationFrame(() => {
        el.classList.add('is-revealed');
      });
    } else {
      io.observe(el);
      // Safety net so off-screen / dynamically scrolled items never remain invisible
      window.setTimeout(() => {
        if (!el.classList.contains('is-revealed')) {
          const curRect = el.getBoundingClientRect();
          if (curRect.top < window.innerHeight * 1.15) {
            el.classList.add('is-revealed');
            io.unobserve(el);
          }
        }
      }, 650);
    }
  };

  const scanTargets = () => {
    const nodes = document.querySelectorAll<HTMLElement>(REVEAL_SELECTOR);
    nodes.forEach((node, idx) => registerElement(node, idx));
  };

  scanTargets();

  const mo =
    'MutationObserver' in window
      ? new MutationObserver(() => {
          scanTargets();
        })
      : null;

  const observeRoot = document.getElementById('root') || document.body;
  if (mo && observeRoot) {
    mo.observe(observeRoot, { childList: true, subtree: true });
  }

  return () => {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
    if (rafId) window.cancelAnimationFrame(rafId);
    io?.disconnect();
    mo?.disconnect();
  };
}
