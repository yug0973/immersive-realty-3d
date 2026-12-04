import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import React, { useEffect, useState } from 'react';
import { SITE, photo } from './content';

const ASSETS = ['anime-sky', 'anime-tower', 'anime-living', 'anime-kitchen', 'anime-bedroom'];
const EASE = [0.76, 0, 0.24, 1] as const;
const MIN_MS = 1500;

/**
 * The lift ride in. While the paintings load, a counter climbs from G to the top floor;
 * then the name rises, a pink line draws and the doors part to reveal the film.
 */
export const Loader: React.FC = () => {
  const reduced = useReducedMotion();
  const [loaded, setLoaded] = useState(0);
  const [shown, setShown] = useState(0);
  const [open, setOpen] = useState(true);
  const total = ASSETS.length + 1;

  useEffect(() => {
    let live = true;
    const bump = () => live && setLoaded((n) => n + 1);
    ASSETS.forEach((name) => {
      const img = new Image();
      img.onload = img.onerror = bump;
      img.src = photo(name, 'webp');
    });
    void document.fonts.ready.then(bump);
    // A slow network never holds the visitor for more than a few seconds.
    const cap = window.setTimeout(() => live && setLoaded(total), 6000);
    return () => {
      live = false;
      window.clearTimeout(cap);
    };
  }, [total]);

  // The shown floor eases toward the real progress, so the count never jumps.
  const target = Math.round((Math.min(loaded, total) / total) * SITE.floors);
  useEffect(() => {
    if (shown >= target) return undefined;
    const tick = window.setTimeout(() => setShown((s) => s + 1), 70);
    return () => window.clearTimeout(tick);
  }, [shown, target]);

  useEffect(() => {
    if (reduced && loaded >= total) setOpen(false);
  }, [reduced, loaded, total]);

  useEffect(() => {
    if (shown < SITE.floors) return undefined;
    const born = performance.now();
    const wait = window.setTimeout(() => setOpen(false), Math.max(900, MIN_MS - (performance.now() - born)));
    return () => window.clearTimeout(wait);
  }, [shown]);

  useEffect(() => {
    document.documentElement.classList.toggle('is-loading', open);
    return () => document.documentElement.classList.remove('is-loading');
  }, [open]);

  const arrived = shown >= SITE.floors;
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="loader" role="status" aria-label="Loading" exit={{ pointerEvents: 'none' }}>
          <motion.i className="loader-door left" exit={{ x: '-100%' }} transition={{ duration: 1.1, ease: EASE }} />
          <motion.i className="loader-door right" exit={{ x: '100%' }} transition={{ duration: 1.1, ease: EASE }} />
          <motion.div className="loader-card" exit={{ opacity: 0, scale: 0.96, filter: 'blur(8px)' }} transition={{ duration: 0.5 }}>
            <p className="loader-floor" aria-hidden="true">
              <b>{shown === 0 ? 'G' : shown}</b>
              <span>{arrived ? 'Doors opening' : 'Going up'}</span>
            </p>
            <span className="loader-mask">
              <motion.span className="loader-name" initial={{ y: '110%' }} animate={{ y: arrived ? '0%' : '110%' }} transition={{ duration: 0.9, ease: EASE }}>
                {SITE.name}
              </motion.span>
            </span>
            <span className="loader-track">
              <motion.span className="loader-line" animate={{ scaleX: shown / SITE.floors }} transition={{ duration: 0.3 }} />
            </span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
