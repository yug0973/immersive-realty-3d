import { motion, useMotionValue, useSpring } from 'motion/react';
import React, { useEffect, useState } from 'react';

/**
 * A ring that trails the pointer and swells over anything clickable. Elements can name the action
 * with data-cursor="Ride" and the ring shows that word. Mouse only; touch and reduced motion keep the plain pointer.
 */
export const Cursor: React.FC = () => {
  const [enabled, setEnabled] = useState(false);
  const [label, setLabel] = useState('');
  const [hot, setHot] = useState(false);
  const [down, setDown] = useState(false);
  const x = useMotionValue(-100);
  const y = useMotionValue(-100);
  const ringX = useSpring(x, { stiffness: 380, damping: 32, mass: 0.6 });
  const ringY = useSpring(y, { stiffness: 380, damping: 32, mass: 0.6 });

  useEffect(() => {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fine || still) return undefined;
    setEnabled(true);
    document.documentElement.classList.add('has-cursor');
    const move = (e: PointerEvent) => {
      x.set(e.clientX);
      y.set(e.clientY);
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-cursor], a, button, select, label, [role="radio"]');
      setHot(Boolean(target));
      setLabel(target?.dataset.cursor ?? '');
    };
    const press = () => setDown(true);
    const lift = () => setDown(false);
    const leave = () => {
      x.set(-100);
      y.set(-100);
    };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', press);
    window.addEventListener('pointerup', lift);
    document.addEventListener('pointerleave', leave);
    return () => {
      document.documentElement.classList.remove('has-cursor');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', press);
      window.removeEventListener('pointerup', lift);
      document.removeEventListener('pointerleave', leave);
    };
  }, [x, y]);

  if (!enabled) return null;
  return (
    <>
      <motion.div className="cursor-dot" style={{ x, y }} aria-hidden="true" />
      <motion.div
        className={`cursor-ring${label ? ' has-label' : ''}`}
        style={{ x: ringX, y: ringY }}
        animate={{ scale: down ? 0.85 : label ? 2.4 : hot ? 1.6 : 1 }}
        transition={{ type: 'spring', stiffness: 300, damping: 22 }}
        aria-hidden="true"
      >
        {label && <span>{label}</span>}
      </motion.div>
    </>
  );
};
