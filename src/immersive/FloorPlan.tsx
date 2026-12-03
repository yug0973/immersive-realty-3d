import React from 'react';
import { clsx } from 'clsx';
import { PLAN, ROOMS, RoomId, planPercent } from './tourData';

interface FloorPlanProps {
  current: RoomId;
  onSelect: (room: RoomId) => void;
  /** Receives the "you are here" dot so the engine can move it every frame. */
  dotRef: (element: HTMLSpanElement | null) => void;
  labelled: boolean;
}

export const FloorPlan: React.FC<FloorPlanProps> = ({ current, onSelect, dotRef, labelled }) => (
  <div className="tour-plan" style={{ aspectRatio: `${PLAN.width} / ${PLAN.height}` }}>
    <img src={PLAN.url} alt="Furnished floor plan of the residence" draggable={false} />
    {ROOMS.map((room) => {
      const { left, top } = planPercent(room.position);
      const className = clsx('tour-plan-node', room.id === current && 'is-current');
      const style = { left: `${left}%`, top: `${top}%` };
      // The unlabelled mini map sits inside a button, so its dots are decoration only.
      if (!labelled) return <span key={room.id} className={className} style={style} aria-hidden="true" />;
      return (
        <button
          key={room.id}
          type="button"
          className={className}
          style={style}
          onClick={() => onSelect(room.id)}
          aria-label={`Go to ${room.name}`}
          aria-current={room.id === current ? 'location' : undefined}
        >
          <span>{room.name}</span>
        </button>
      );
    })}
    <span ref={dotRef} className="tour-plan-player" aria-hidden="true" />
  </div>
);
