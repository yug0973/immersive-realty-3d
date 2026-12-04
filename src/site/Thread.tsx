import React, { useEffect, useRef, useState } from 'react';

/**
 * A thread of pink light, the lift cable, drawn down the page as you scroll. It runs in the side gutter and
 * crosses to the other side in the empty space at the top of each section, with a glowing tip where it is being drawn.
 */
export const Thread: React.FC<{ host: React.RefObject<HTMLElement> }> = ({ host }) => {
  const path = useRef<SVGPathElement>(null);
  const glow = useRef<SVGPathElement>(null);
  const tip = useRef<SVGCircleElement>(null);
  const [shape, setShape] = useState({ d: '', w: 0, h: 0 });

  // Lay the path out from the sections' positions.
  useEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    const layout = () => {
      const w = el.clientWidth;
      const h = el.scrollHeight;
      const gutter = Math.max(10, Math.min(36, w * 0.022));
      const sides = [gutter, w - gutter];
      const sections = [...el.querySelectorAll<HTMLElement>(':scope > section')];
      let side = 0;
      let d = `M ${sides[0]} 0`;
      sections.forEach((s, i) => {
        if (i === 0) return;
        const top = s.offsetTop;
        const from = sides[side];
        side = 1 - side;
        const to = sides[side];
        const y0 = top + 20;
        const y1 = top + Math.min(110, s.offsetHeight * 0.1);
        d += ` L ${from} ${y0} C ${from} ${(y0 + y1) / 2}, ${to} ${(y0 + y1) / 2}, ${to} ${y1}`;
      });
      d += ` L ${sides[side]} ${h}`;
      setShape({ d, w, h });
    };
    layout();
    const sizes = new ResizeObserver(layout);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [host]);

  // Draw it to the point that sits 65% of the way down the screen.
  useEffect(() => {
    const p = path.current;
    const g = glow.current;
    const c = tip.current;
    const el = host.current;
    if (!p || !g || !c || !el || !shape.d) return undefined;
    const total = p.getTotalLength();
    const samples: [number, number][] = [];
    for (let i = 0; i <= 600; i++) {
      const l = (total * i) / 600;
      samples.push([l, p.getPointAtLength(l).y]);
    }
    p.style.strokeDasharray = g.style.strokeDasharray = `${total}`;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const y = window.innerHeight * 0.65 - el.getBoundingClientRect().top;
      let len = 0;
      for (const [l, sy] of samples) {
        if (sy > y) break;
        len = l;
      }
      p.style.strokeDashoffset = g.style.strokeDashoffset = String(total - len);
      const pt = p.getPointAtLength(len);
      c.setAttribute('cx', String(pt.x));
      c.setAttribute('cy', String(pt.y));
      c.style.opacity = len > 0 && len < total - 1 ? '1' : '0';
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
    };
  }, [host, shape]);

  return (
    <svg className="thread" width={shape.w} height={shape.h} viewBox={`0 0 ${shape.w || 1} ${shape.h || 1}`} aria-hidden="true">
      <path ref={glow} d={shape.d} className="thread-glow" />
      <path ref={path} d={shape.d} className="thread-line" />
      <circle ref={tip} r="5" className="thread-tip" />
    </svg>
  );
};
