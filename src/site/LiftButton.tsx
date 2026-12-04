import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import React, { useState } from 'react';

const PULL = { stiffness: 220, damping: 16, mass: 0.4 };

/**
 * A lift call button that leans toward the pointer on a spring. Pressing it fires speed lines and closes
 * a pair of lift doors over the page, then opens the 3D tower, so the visitor rides up into the model.
 */
export const LiftButton: React.FC<{ label: string; floor?: number; size?: 'large' | 'small' }> = ({ label, floor, size = 'large' }) => {
  const reduced = useReducedMotion();
  const [riding, setRiding] = useState(false);
  const x = useSpring(useMotionValue(0), PULL);
  const y = useSpring(useMotionValue(0), PULL);
  const faceX = useSpring(useMotionValue(0), PULL);
  const faceY = useSpring(useMotionValue(0), PULL);

  const pull = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (reduced || e.pointerType !== 'mouse') return;
    const box = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (box.left + box.width / 2);
    const dy = e.clientY - (box.top + box.height / 2);
    x.set(dx * 0.16);
    y.set(dy * 0.28);
    faceX.set(dx * 0.1);
    faceY.set(dy * 0.18);
  };
  const release = () => [x, y, faceX, faceY].forEach((v) => v.set(0));

  const ride = () => {
    if (riding) return;
    setRiding(true);
    window.setTimeout(() => {
      window.location.hash = floor ? `tower/${floor}` : 'tower';
    }, reduced ? 0 : 820);
  };

  return (
    <>
      <motion.button type="button" className={`lift lift-${size}`} style={{ x, y }} onClick={ride} onPointerMove={pull} onPointerLeave={release} aria-busy={riding} data-cursor="Ride">
        <motion.span className="lift-face" style={{ x: faceX, y: faceY }} aria-hidden="true">
          <svg viewBox="0 0 64 64">
            <circle className="lift-ring" cx="32" cy="32" r="29" pathLength="1" />
            <path className="lift-arrow" d="M32 44V21M22 31l10-10 10 10" />
          </svg>
        </motion.span>
        <span className="lift-label">{label}</span>
      </motion.button>
      {riding && (
        <div className="lift-doors" aria-hidden="true">
          <i />
          <i />
        </div>
      )}
    </>
  );
};
