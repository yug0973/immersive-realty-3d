import { motion } from 'motion/react';
import React from 'react';
import type { UnitState } from '../crm/store';
import { photo } from './content';

/** Where the residential floors sit in anime-tower.webp, as shares of the picture's height. */
const TOP = 0.118;
const BOTTOM = 0.835;

interface Props {
  units: { level: number; state: UnitState }[];
  level: number;
  onPick: (n: number) => void;
}

/** The painted tower with one band per floor. Hovering or choosing a band picks that floor. */
export const TowerPicker: React.FC<Props> = ({ units, level, onPick }) => {
  const band = (BOTTOM - TOP) / units.length;
  return (
    <div className="picker" data-cursor="Choose">
      <img className="picker-img" src={photo('anime-tower', 'webp')} alt="The tower, illustration. Choose a floor on it." draggable={false} />
      <div className="picker-bands" role="radiogroup" aria-label="Floors on the tower">
        {units.map((u) => {
          const on = u.level === level;
          return (
            <button
              key={u.level}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`Floor ${u.level}, ${u.state}`}
              className={`picker-band is-${u.state}`}
              style={{ top: `${(BOTTOM - band * u.level) * 100}%`, height: `${band * 100}%` }}
              onMouseEnter={() => onPick(u.level)}
              onFocus={() => onPick(u.level)}
              onClick={() => onPick(u.level)}
            >
              {on && <motion.span layoutId="picker-glow" className="picker-glow" transition={{ type: 'spring', bounce: 0.2, duration: 0.5 }} />}
            </button>
          );
        })}
      </div>
    </div>
  );
};
