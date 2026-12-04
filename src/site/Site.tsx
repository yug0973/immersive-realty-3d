import { motion, useScroll, useTransform } from 'motion/react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { HoverExpand, type HoverExpandItem } from '../components/ui/hover-expand';
import { MaskedTextReveal } from '../components/ui/text-reveal-mask';
import { isoDay, unitStates, useCrm } from '../crm/store';
import { validateIndianMobile } from '../lib/utils';
import { CARPET_SQFT, TERRACE_SQFT, formatPrice } from '../tower/config';
import { Film } from './Film';
import { Cursor } from './Cursor';
import { Loader } from './Loader';
import { Roll } from './Roll';
import { Thread } from './Thread';
import { WindowReveal } from './WindowReveal';
import { LiftButton } from './LiftButton';
import { LocalityMap } from './LocalityMap';
import { SceneDefs } from './scene';
import { scrollToId, scrollToTop, startSmoothScroll } from './smooth';
import { TowerPicker } from './TowerPicker';
import { DETAILS, SITE, SPACES, photo } from './content';
import './site.css';

const go = scrollToId;
const LABEL = { available: 'Available', reserved: 'Reserved', sold: 'Sold' } as const;

const Floors: React.FC<{ level: number; onPick: (n: number) => void }> = ({ level, onPick }) => {
  const leads = useCrm((s) => s.leads);
  const units = useMemo(() => unitStates(leads), [leads]);
  const unit = units[level - 1];
  const open = units.filter((u) => u.state === 'available').length;
  return (
    <section id="floors" className="band floors">
      <div className="floors-body">
        <TowerPicker units={units} level={level} onPick={onPick} />
        <div className="floor-side">
          <header>
            <MaskedTextReveal as="h2" text="Pick your floor" />
            <MaskedTextReveal as="p" delay={0.2} text={`${open} of ${units.length} homes are open today. Point at the tower or choose below. The list follows the sales desk.`} />
          </header>
          <div className="floor-card" aria-live="polite">
            <p className="floor-big" key={unit.level} aria-hidden="true">
              {unit.level}
            </p>
            <div>
              <h3>
                Floor {unit.level}, {formatPrice(unit.priceCr)}
              </h3>
              <p>
                {CARPET_SQFT.toLocaleString('en-IN')} sq ft carpet area with {TERRACE_SQFT} sq ft of terraces. <b className={`is-${unit.state}`}>{LABEL[unit.state]}</b>
              </p>
            </div>
          </div>
          <ol className="chips" aria-label="Floors, top to bottom">
            {[...units].reverse().map((u) => (
              <li key={u.level}>
                <button type="button" className={`is-${u.state}`} aria-pressed={u.level === level} aria-label={`Floor ${u.level}, ${LABEL[u.state]}`} onClick={() => onPick(u.level)}>
                  {u.level}
                </button>
              </li>
            ))}
          </ol>
          <div className="floor-actions">
            <LiftButton size="small" floor={unit.level} label={`See floor ${unit.level} in 3D`} />
            {unit.state !== 'sold' && (
              <button type="button" className="flat" onClick={() => go('visit')}>
                <Roll>Book a visit</Roll>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

/** Rooms whose painting loads; a room without one is left out rather than shown empty. */
const useRooms = (): HoverExpandItem[] => {
  const [ready, setReady] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    SPACES.forEach((s) => {
      const probe = new Image();
      probe.onload = () => live && setReady((r) => (r.includes(s.name) ? r : [...r, s.name]));
      probe.src = photo(s.shots.Day!, 'webp');
    });
    return () => {
      live = false;
    };
  }, []);
  return SPACES.filter((s) => ready.includes(s.name)).map((s) => ({ id: s.name, title: s.name, description: s.line, image: photo(s.shots.Day!, 'webp'), alt: `${s.name}, illustration` }));
};

const Inside: React.FC = () => {
  const rooms = useRooms();
  return (
    <section id="inside" className="band inside">
      <header>
        <MaskedTextReveal as="h2" text="Inside the home" />
        <MaskedTextReveal as="p" delay={0.2} text="Every room faces the evening. Choose a room to open it." />
      </header>
      {rooms.length > 0 && (
        <div data-cursor="Open">
          <HoverExpand items={rooms} className="inside-expand" />
        </div>
      )}
    </section>
  );
};

/** The footer sky drifts slower than the page, so the closing scene has depth. */
const Closing: React.FC = () => {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end end'] });
  const y = useTransform(scrollYProgress, [0, 1], ['-18%', '0%']);
  const rise = useTransform(scrollYProgress, [0, 1], ['30%', '0%']);
  return (
    <footer ref={ref}>
      <motion.img className="foot-sky" src={photo('anime-sky', 'webp')} alt="" style={{ y }} />
      <motion.img className="foot-tower" src={photo('anime-tower', 'webp')} alt="" style={{ y: rise }} />
      <div className="foot-copy">
        <MaskedTextReveal as="h2" text="See it from the inside" />
        <LiftButton label="Ride up to the 3D tower" />
        <p>{SITE.disclaimer}</p>
      </div>
      <MaskedTextReveal as="p" splitBy="chars" stagger={0.04} duration={1.1} className="foot-mark" viewportMargin="0px" text="Aarohan" />
    </footer>
  );
};

const empty = () => ({ name: '', phone: '', email: '', date: isoDay(3) });

const Visit: React.FC<{ level: number; onPick: (n: number) => void }> = ({ level, onPick }) => {
  const add = useCrm((s) => s.add);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const field = (key: keyof ReturnType<typeof empty>) => ({
    id: `visit-${key}`,
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setDone('');
    if (form.name.trim().length < 2) return setError('Enter your name.');
    if (!validateIndianMobile(form.phone)) return setError('Enter a 10 digit Indian mobile number.');
    if (!/^\S+@\S+\.\S+$/.test(form.email)) return setError('Enter an email address like name@example.com.');
    if (!form.date || form.date < isoDay()) return setError('Choose today or a later date.');
    add({ name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim(), floor: level, source: 'Website', followUp: form.date, note: `Asked to visit floor ${level} on ${form.date}.` });
    setError('');
    setDone(`Visit requested for ${form.date}. In this demo it is saved only in this browser and now appears in the sales desk.`);
    setForm(empty());
  };

  return (
    <section id="visit" className="band visit">
      <header>
        <MaskedTextReveal as="h2" text="Book a visit" />
        <MaskedTextReveal as="p" delay={0.2} text="Choose a floor and a day. This is a demo, so please use made-up details." />
      </header>
      <form onSubmit={submit} noValidate>
        <label htmlFor="visit-name">
          Name
          <input {...field('name')} autoComplete="name" />
        </label>
        <label htmlFor="visit-phone">
          Mobile number
          <input {...field('phone')} type="tel" autoComplete="tel" />
        </label>
        <label htmlFor="visit-email">
          Email
          <input {...field('email')} type="email" autoComplete="email" />
        </label>
        <label htmlFor="visit-floor">
          Floor
          <select id="visit-floor" value={level} onChange={(e) => onPick(Number(e.target.value))}>
            {Array.from({ length: SITE.floors }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                Floor {n}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor="visit-date">
          Day
          <input {...field('date')} type="date" min={isoDay()} />
        </label>
        <button type="submit" className="solid">
          <Roll>Request this visit</Roll>
        </button>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p className="form-done" role="status">
            {done} <a href="#crm">Open the sales desk</a>
          </p>
        )}
      </form>
    </section>
  );
};

/** The bar hides while you read downward and returns as soon as you scroll back up. */
const useBar = () => {
  const [state, setState] = useState({ hidden: false, over: true });
  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    const read = () => {
      frame = 0;
      const y = window.scrollY;
      const film = document.querySelector<HTMLElement>('.film');
      const over = !film || y < film.offsetHeight - window.innerHeight * 0.5;
      const hidden = y > 200 && y > last + 2 ? true : y < last - 2 ? false : null;
      last = y;
      setState((s) => {
        const next = { hidden: hidden ?? s.hidden, over };
        return next.hidden === s.hidden && next.over === s.over ? s : next;
      });
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    window.addEventListener('scroll', queue, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', queue);
    };
  }, []);
  return state;
};

export const Site: React.FC = () => {
  const [level, setLevel] = useState(12);
  const story = useRef<HTMLDivElement>(null);
  const bar = useBar();
  useEffect(() => startSmoothScroll(), []);
  return (
    <div className="site">
      <SceneDefs />
      <Loader />
      <Cursor />
      <div className="grain" aria-hidden="true" />
      <nav className={`bar${bar.hidden ? ' is-hidden' : ''}${bar.over ? ' is-over' : ''}`} aria-label="Sections">
        <button type="button" className="brand" onClick={scrollToTop}>
          {SITE.name}
        </button>
        <div>
          {[
            ['floors', 'Floors'],
            ['inside', 'Inside'],
            ['location', 'Location'],
            ['visit', 'Visit'],
          ].map(([id, label]) => (
            <button key={id} type="button" onClick={() => go(id)}>
              <Roll>{label}</Roll>
            </button>
          ))}
          <a href="#crm">
            <Roll>Sales desk</Roll>
          </a>
        </div>
        <button type="button" className="solid" onClick={() => go('visit')}>
          <Roll>Book a visit</Roll>
        </button>
      </nav>
      <main>
        <Film />
        <div className="story" ref={story}>
          <WindowReveal />
          <Floors level={level} onPick={setLevel} />
          <Inside />
          <section id="location" className="band location">
            <header>
              <MaskedTextReveal as="h2" text="Where it stands" />
              <MaskedTextReveal as="p" delay={0.2} text={`The ${SITE.locality}. Choose a place to see how far the evening drive is.`} />
            </header>
            <div data-cursor="Drag">
              <LocalityMap />
            </div>
          </section>
          <section className="band details">
            {DETAILS.map((group, i) => (
              <div key={group.title}>
                <MaskedTextReveal as="h3" delay={i * 0.1} text={group.title} />
                <dl>
                  {group.items.map(([k, v]) => (
                    <React.Fragment key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </React.Fragment>
                  ))}
                </dl>
              </div>
            ))}
          </section>
          <Visit level={level} onPick={setLevel} />
          <Thread host={story} />
        </div>
      </main>
      <Closing />
    </div>
  );
};
