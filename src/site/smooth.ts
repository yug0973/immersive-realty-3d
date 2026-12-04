import Lenis from 'lenis';

/** One shared smooth scroller, so in-page links glide the same way the wheel does. */
let lenis: Lenis | null = null;

export const startSmoothScroll = (): (() => void) => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => undefined;
  lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9 });
  let frame = 0;
  const tick = (t: number) => {
    lenis?.raf(t);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    lenis?.destroy();
    lenis = null;
  };
};

export const scrollToId = (id: string): void => {
  const el = document.getElementById(id);
  if (!el) return;
  if (lenis) lenis.scrollTo(el, { offset: -60, duration: 1.6 });
  else el.scrollIntoView({ behavior: 'smooth' });
};

export const scrollToTop = (): void => (lenis ? lenis.scrollTo(0, { duration: 1.8 }) : window.scrollTo({ top: 0, behavior: 'smooth' }));
