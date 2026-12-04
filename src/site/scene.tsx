import React, { useMemo } from 'react';

/** Small seeded generator so the painted city looks the same on every visit. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

interface Props {
  seed: number;
  height: number;
  /** Fill of the buildings and trees, darker for nearer layers. */
  tone: string;
  tree: string;
  /** Share of windows that light up at night, 0 to 1. */
  lit: number;
  className?: string;
}

/** One layer of rooftops, water tanks and tree canopy, drawn as flat painted shapes. */
export const City: React.FC<Props> = ({ seed, height, tone, tree, lit, className }) => {
  const shapes = useMemo(() => {
    const rand = seeded(seed);
    const blocks: { x: number; w: number; h: number; tank: boolean; windows: [number, number][] }[] = [];
    const trees: [number, number, number][] = [];
    for (let x = -20; x < 1620; ) {
      const w = 40 + rand() * 90;
      const h = height * (0.35 + rand() * 0.6);
      const windows: [number, number][] = [];
      for (let wy = 400 - h + 14; wy < 380; wy += 18) for (let wx = x + 8; wx < x + w - 12; wx += 16) if (rand() < lit) windows.push([wx, wy]);
      blocks.push({ x, w, h, tank: rand() > 0.55, windows });
      if (rand() > 0.35) trees.push([x + rand() * w, 400 - rand() * height * 0.3, 14 + rand() * 30]);
      x += w + rand() * 14;
    }
    return { blocks, trees };
  }, [seed, height, lit]);

  return (
    <svg className={className} viewBox="0 0 1600 400" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {shapes.blocks.map((b, i) => (
        <g key={i}>
          <rect x={b.x} y={400 - b.h} width={b.w} height={b.h} fill={tone} />
          {b.tank && <rect x={b.x + b.w * 0.6} y={400 - b.h - 12} width={16} height={12} rx={3} fill={tone} />}
          {b.windows.map(([x, y], j) => (
            <rect key={j} className="win" style={{ animationDelay: `${(j * 7 + i * 13) % 40}00ms` }} x={x} y={y} width={7} height={9} />
          ))}
        </g>
      ))}
      {shapes.trees.map(([x, y, r], i) => (
        <g key={`t${i}`} fill={tree}>
          <circle cx={x} cy={y} r={r} />
          <circle cx={x + r * 0.8} cy={y + r * 0.3} r={r * 0.75} />
          <circle cx={x - r * 0.8} cy={y + r * 0.35} r={r * 0.7} />
          <rect x={x - r * 1.5} y={y + r * 0.3} width={r * 3} height={400} />
        </g>
      ))}
    </svg>
  );
};

/** A cumulus cloud: a cluster of soft lobes with a warm lit underside. */
export const Cloud: React.FC<{ seed: number; className?: string; style?: React.CSSProperties }> = ({ seed, className, style }) => {
  const lobes = useMemo(() => {
    const rand = seeded(seed);
    return Array.from({ length: 9 }, (_, i) => [60 + i * 42 + rand() * 20, 120 - Math.sin((i / 8) * Math.PI) * (50 + rand() * 40), 40 + rand() * 38] as const);
  }, [seed]);
  return (
    <svg className={className} style={style} viewBox="0 0 480 200" aria-hidden="true">
      <g filter="url(#soft)">
        {lobes.map(([x, y, r], i) => (
          <circle key={`u${i}`} cx={x} cy={y + 14} r={r} fill="var(--cloud-under)" />
        ))}
        {lobes.map(([x, y, r], i) => (
          <circle key={i} cx={x - 6} cy={y} r={r * 0.92} fill="var(--cloud-top)" />
        ))}
      </g>
    </svg>
  );
};

/** A loose V of birds whose wings beat at slightly different rates. */
export const Birds: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 220 90" aria-hidden="true">
    {[
      [20, 50, 1],
      [60, 34, 0.8],
      [96, 20, 1.1],
      [70, 62, 0.7],
      [130, 40, 0.9],
      [168, 28, 0.75],
    ].map(([x, y, s], i) => (
      <g key={i} transform={`translate(${x} ${y}) scale(${s})`}>
        <path className="wing" style={{ animationDelay: `${i * 90}ms` }} d="M-12 0 Q-6 -7 0 0 Q6 -7 12 0" />
      </g>
    ))}
  </svg>
);

/** Shared SVG filters, mounted once. */
export const SceneDefs: React.FC = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
    <filter id="soft">
      <feGaussianBlur stdDeviation="12" />
    </filter>
  </svg>
);

/** Draws a tower in the painted style when the generated picture has not been added yet. */
export const TowerDrawing: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 200 520" aria-hidden="true">
    <rect x="40" y="30" width="120" height="490" fill="#c98b5b" />
    <rect x="40" y="30" width="22" height="490" fill="#9c4a33" />
    <rect x="138" y="30" width="22" height="490" fill="#7e3a2a" />
    {Array.from({ length: 14 }, (_, i) => (
      <g key={i}>
        <rect x="62" y={44 + i * 32} width="76" height="20" className="win" style={{ animationDelay: `${i * 300}ms` }} />
        <rect x="56" y={66 + i * 32} width="88" height="5" fill="#f1dcc0" />
      </g>
    ))}
    <rect x="52" y="490" width="96" height="30" fill="#ffd08a" />
  </svg>
);
