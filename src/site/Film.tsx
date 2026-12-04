import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LiftButton } from './LiftButton';
import { Birds, City, TowerDrawing } from './scene';
import { SkyGL, type SkyState } from './SkyGL';
import { Title } from './Title';
import { SITE, photo } from './content';

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

const CHAPTERS = [
  { at: 0, title: 'Aarohan means ascent', line: `${SITE.floors} floors, one home on each, on the ${SITE.locality}. From ${SITE.from}.`, kana: '上昇' },
  { at: 0.26, title: 'Every floor has its own sky', line: 'No shared wall with a neighbour, and light from every side.', kana: '空' },
  { at: 0.52, title: 'Evenings belong to the deck', line: 'A deep terrace above the treetops, facing the sunset.', kana: '夕暮れ' },
  { at: 0.76, title: 'And the city lights up below', line: 'Fourteen floors up, the night is yours.', kana: '夜景' },
];


/** A painted image that hides itself when the file has not been added, so the drawn fallback shows. */
const Painting: React.FC<{ name: string; ext: string; className: string; alt?: string; fallback?: React.ReactNode }> = ({ name, ext, className, alt = '', fallback }) => {
  const [missing, setMissing] = useState(false);
  if (missing) return <>{fallback}</>;
  return <img className={className} src={photo(name, ext)} alt={alt} onError={() => setMissing(true)} draggable={false} />;
};

/**
 * The opening film. Scrolling raises the camera up the tower while the sky turns from golden hour to night.
 * Every moving part reads three numbers set here: --rise (camera height), --night (time of day) and --mx/--my (pointer).
 */
export const Film: React.FC = () => {
  const root = useRef<HTMLElement>(null);
  const sky = useRef<HTMLCanvasElement>(null);
  const [chapter, setChapter] = useState(0);
  const [floor, setFloor] = useState(0);
  const [clock, setClock] = useState('5:40 pm');
  const live = useRef<SkyState>({ rise: 0, night: 0, mx: 0, my: 0 });
  const [glFailed, setGlFailed] = useState(false);
  const fail = useCallback(() => setGlFailed(true), []);

  useEffect(() => {
    const el = root.current;
    const canvas = sky.current;
    if (!el || !canvas) return undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ctx = canvas.getContext('2d');
    let night = 0;
    let visible = true;
    let frame = 0;

    // Stars stay put and twinkle; cherry-blossom petals drift down on the evening breeze, tumbling as they fall.
    const stars = Array.from({ length: 160 }, () => ({ x: Math.random(), y: Math.random() * 0.6, r: Math.random() * 1.3 + 0.3, t: Math.random() * 6 }));
    const petal = (y = Math.random()) => ({ x: Math.random() * 1.2 - 0.2, y, vx: 0.02 + Math.random() * 0.03, vy: 0.03 + Math.random() * 0.04, r: 5 + Math.random() * 6, rot: Math.random() * 6.3, spin: (Math.random() - 0.5) * 2.4, t: Math.random() * 6 });
    const petals = Array.from({ length: 38 }, () => petal());

    const size = () => {
      const ratio = Math.min(window.devicePixelRatio, 2);
      canvas.width = canvas.clientWidth * ratio;
      canvas.height = canvas.clientHeight * ratio;
      ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const read = () => {
      const box = el.getBoundingClientRect();
      const p = clamp(-box.top / Math.max(1, box.height - window.innerHeight));
      night = smooth(clamp((p - 0.45) / 0.4));
      el.style.setProperty('--rise', String(smooth(p)));
      el.style.setProperty('--night', String(night));
      el.style.setProperty('--birds', String(clamp((p - 0.06) / 0.4)));
      setChapter(CHAPTERS.reduce((n, c, i) => (p >= c.at ? i : n), 0));
      setFloor(Math.round(smooth(clamp(p / 0.8)) * SITE.floors));
      live.current.rise = smooth(p);
      live.current.night = night;
      // A day in the life: the scroll runs the clock from 5:40 in the evening to 8:10 at night.
      const minutes = 17 * 60 + 40 + Math.round(p * 150);
      const h = Math.floor(minutes / 60) - 12;
      setClock(`${h}:${String(minutes % 60).padStart(2, '0')} pm`);
    };

    let last = performance.now();
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (!visible || !ctx) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        s.t += dt;
        ctx.globalAlpha = night * (0.55 + Math.sin(s.t * 2) * 0.45);
        ctx.fillStyle = '#fff0f6';
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const pt of petals) {
        pt.t += dt;
        pt.x += (pt.vx + Math.sin(pt.t * 1.3) * 0.012) * dt;
        pt.y += pt.vy * dt;
        pt.rot += pt.spin * dt;
        if (pt.y > 1.05 || pt.x > 1.1) Object.assign(pt, petal(-0.05));
        // A petal is a teardrop with a notch, squashed by a cosine so it seems to flip as it turns.
        ctx.save();
        ctx.translate(pt.x * w, pt.y * h);
        ctx.rotate(pt.rot);
        ctx.scale(1, 0.35 + Math.abs(Math.cos(pt.t * 2.2)) * 0.65);
        ctx.globalAlpha = 0.85 - night * 0.25;
        ctx.fillStyle = night > 0.5 ? '#f5b8d0' : '#ffc1d4';
        const r = pt.r;
        ctx.beginPath();
        ctx.moveTo(0, r);
        ctx.bezierCurveTo(r * 1.1, r * 0.4, r * 0.8, -r * 0.9, r * 0.18, -r);
        ctx.lineTo(0, -r * 0.72);
        ctx.lineTo(-r * 0.18, -r);
        ctx.bezierCurveTo(-r * 0.8, -r * 0.9, -r * 1.1, r * 0.4, 0, r);
        ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    };

    let pending = 0;
    const queue = () => {
      if (!pending) pending = requestAnimationFrame(() => ((pending = 0), read()));
    };
    const point = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      live.current.mx = e.clientX / window.innerWidth - 0.5;
      live.current.my = e.clientY / window.innerHeight - 0.5;
      el.style.setProperty('--mx', String(live.current.mx));
      el.style.setProperty('--my', String(live.current.my));
    };
    const watch = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    const sizes = new ResizeObserver(size);

    size();
    read();
    watch.observe(el);
    sizes.observe(canvas);
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    if (!still) {
      window.addEventListener('pointermove', point, { passive: true });
      frame = requestAnimationFrame(draw);
    } else {
      draw(last);
      cancelAnimationFrame(frame);
    }
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(pending);
      watch.disconnect();
      sizes.disconnect();
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', queue);
      window.removeEventListener('pointermove', point);
    };
  }, []);

  const now = CHAPTERS[chapter];
  return (
    <section ref={root} className="film" aria-label={SITE.name}>
      <div className="film-view">
        <div className="layer sky-layer">
          <Painting name="anime-sky" ext="webp" className="sky-img" fallback={<div className="sky-img sky-paint" />} />
          <div className="sky-dusk" />
        </div>
        {!glFailed && <SkyGL src={photo('anime-sky', 'webp')} state={live} onFail={fail} />}
        <canvas ref={sky} className="layer sparkle" aria-hidden="true" />
        <Birds className="birds" />
        <City className="city city-far" seed={7} height={150} tone="#8b6a9a" tree="#7a5f8c" lit={0.18} />
        <div className="tower">
          <Painting name="anime-tower" ext="webp" className="tower-img" alt="Aarohan Residences, illustration" fallback={<TowerDrawing className="tower-img" />} />
        </div>
        <City className="city city-mid" seed={19} height={190} tone="#4e3366" tree="#3f2c55" lit={0.24} />
        <City className="city city-near" seed={31} height={120} tone="#24152f" tree="#1e1428" lit={0.3} />

        <div className="film-copy" key={chapter}>
          <p className="kana" aria-hidden="true">
            {now.kana}
          </p>
          <Title as={chapter === 0 ? 'h1' : 'h2'} text={now.title} />
          <p className="film-line">{now.line}</p>
        </div>
        <div className="film-action">
          <LiftButton label="Ride up to the 3D tower" />
        </div>
        <p className="film-floor" aria-hidden="true">
          <b>{floor === 0 ? 'G' : floor}</b>
          <span>{floor === 0 ? 'Ground' : 'Floor'}</span>
          <span className="film-clock">{clock}</span>
        </p>
        <p className="film-note">Illustration</p>
        <p className="film-hint" aria-hidden="true">
          Scroll to rise
        </p>
      </div>
    </section>
  );
};
