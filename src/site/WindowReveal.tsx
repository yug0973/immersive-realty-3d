import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import React, { useRef } from 'react';
import { photo } from './content';

/**
 * From the night outside to the warm room inside: an arched window in the dark opens as you scroll
 * until the living room fills the screen.
 */
export const WindowReveal: React.FC = () => {
  const ref = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const side = useTransform(p, [0, 0.7], [37, 0]);
  const top = useTransform(p, [0, 0.7], [22, 0]);
  const arch = useTransform(p, [0, 0.7], [50, 0]);
  const clip = useTransform([side, top, arch], ([s, t, a]: number[]) => `inset(${t}% ${s}% ${t * 0.6}% ${s}% round ${a}vw ${a}vw 0.5vw 0.5vw)`);
  const zoom = useTransform(p, [0, 0.8], [1.45, 1]);
  const titleY = useTransform(p, [0, 0.45], ['0%', '-60%']);
  const titleOpacity = useTransform(p, [0.15, 0.45], [1, 0]);
  const captionOpacity = useTransform(p, [0.7, 0.85], [0, 1]);
  const captionY = useTransform(p, [0.7, 0.85], [30, 0]);

  return (
    <section ref={ref} className="window" aria-label="Come home">
      <div className="window-view">
        <motion.div className="window-frame" style={reduced ? undefined : { clipPath: clip }}>
          <motion.img src={photo('anime-living', 'webp')} alt="The living and dining room at golden hour, illustration" style={reduced ? undefined : { scale: zoom }} draggable={false} />
        </motion.div>
        <motion.h2 className="window-title" style={reduced ? undefined : { y: titleY, opacity: titleOpacity }}>
          Come home
        </motion.h2>
        <motion.div className="window-caption" style={reduced ? undefined : { opacity: captionOpacity, y: captionY }}>
          <h3>Inside, the evening lasts longer</h3>
          <p>The living and dining room runs the width of the floor and opens onto the deck through a full wall of glass.</p>
        </motion.div>
      </div>
    </section>
  );
};
