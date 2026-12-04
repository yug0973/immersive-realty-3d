/**
 * Expanding panel gallery. Adapted from "Hover Expand" by educalvolpz on 21st.dev:
 * the active panel grows on hover, focus or tap and the rest fold into narrow strips with a turned label.
 */
import { motion, useReducedMotion } from 'motion/react';
import React, { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';

export interface HoverExpandItem {
  id: string;
  title: string;
  description?: string;
  image: string;
  alt?: string;
}

interface Props {
  items: HoverExpandItem[];
  className?: string;
  expandedFlex?: number;
  collapsedFlex?: number;
  onActiveIndexChange?: (index: number) => void;
}

const SPRING = { type: 'spring', bounce: 0.12, duration: 0.55 } as const;

export const HoverExpand: React.FC<Props> = ({ items, className, expandedFlex = 5, collapsedFlex = 1, onActiveIndexChange }) => {
  const reduced = useReducedMotion();
  const [active, setActiveState] = useState(0);
  const [hoverDevice, setHoverDevice] = useState(false);
  const panels = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const query = window.matchMedia('(hover: hover) and (pointer: fine)');
    setHoverDevice(query.matches);
    const change = (e: MediaQueryListEvent) => setHoverDevice(e.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);

  const setActive = (i: number) => {
    setActiveState(i);
    onActiveIndexChange?.(i);
  };

  const keys = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = e.key === 'ArrowRight' ? Math.min(i + 1, items.length - 1) : e.key === 'ArrowLeft' ? Math.max(i - 1, 0) : -1;
    if (next < 0) return;
    e.preventDefault();
    setActive(next);
    panels.current[next]?.focus();
  };

  const transition = reduced ? { duration: 0 } : SPRING;
  return (
    <div className={cn('expand', className)} role="group" aria-label="Rooms">
      {items.map((item, i) => {
        const on = i === active;
        return (
          <motion.button
            key={item.id}
            type="button"
            ref={(el) => {
              panels.current[i] = el;
            }}
            className="expand-panel"
            aria-pressed={on}
            aria-label={item.title}
            style={{ flexBasis: 0 }}
            initial={false}
            animate={{ flexGrow: on ? expandedFlex : collapsedFlex }}
            transition={transition}
            onMouseEnter={() => hoverDevice && setActive(i)}
            onClick={() => !hoverDevice && setActive(i)}
            onFocus={() => setActive(i)}
            onKeyDown={(e) => keys(e, i)}
          >
            <motion.img
              src={item.image}
              alt={item.alt ?? item.title}
              draggable={false}
              className="expand-img"
              initial={false}
              animate={{ scale: on ? 1 : 1.18 }}
              transition={reduced ? { duration: 0 } : { duration: 1.1, ease: [0.19, 1, 0.22, 1] }}
            />
            <span className="expand-shade" aria-hidden="true" />
            <span className={cn('expand-label', !on && 'is-folded')}>
              <b>{item.title}</b>
              {on && item.description && (
                <motion.em initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25, duration: 0.5 }}>
                  {item.description}
                </motion.em>
              )}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
};

export default HoverExpand;
