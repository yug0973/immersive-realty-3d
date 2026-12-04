import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { ArrowLeft, CalendarCheck, Images, Maximize, Minimize, MousePointerClick, Moon, Sun, Sunset } from 'lucide-react';
import type { TimeOfDay } from './Atmosphere';
import { EnquiryModal } from '../features/enquiry/EnquiryModal';
import { useAppStore } from '../store/useAppStore';
import { CARPET_SQFT, LEVELS, PROJECT, ROOM_LABELS, TERRACE_SQFT, formatPrice, getResidence } from './config';
import { unitStates, useCrm } from '../crm/store';
import type { Mode } from './TowerEngine';
import { TowerEngine } from './TowerEngine';
import './tower.css';

/** The photo tour only downloads when a visitor chooses to open it. */
const TIMES: { key: TimeOfDay; label: string; Icon: typeof Sun }[] = [
  { key: 'day', label: 'Day', Icon: Sun },
  { key: 'evening', label: 'Evening', Icon: Sunset },
  { key: 'night', label: 'Night', Icon: Moon },
];

const ImmersiveTour = lazy(() => import('../immersive/ImmersiveTour').then((module) => ({ default: module.ImmersiveTour })));

const STATUS: Record<string, string> = { available: 'Available', reserved: 'Reserved', sold: 'Sold' };
const sqft = (n: number) => n.toLocaleString('en-IN');

export const TowerExperience: React.FC = () => {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<TowerEngine | null>(null);
  const hoverTag = useRef<HTMLDivElement>(null);
  const roomRefs = useRef(new Map<string, HTMLElement>());
  const openEnquiry = useAppStore((s) => s.openEnquiryModal);

  const [progress, setProgress] = useState(0);
  const [mode, setMode] = useState<Mode>('loading');
  const [level, setLevel] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [furnish, setFurnish] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [inside, setInside] = useState(false);
  const [veil, setVeil] = useState(false);
  const [cover, setCover] = useState(false);
  const [time, setTime] = useState<TimeOfDay>('evening');
  const [timeBusy, setTimeBusy] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);

  useEffect(() => {
    const element = host.current;
    if (!element) return undefined;
    let instance: TowerEngine;
    try {
      instance = new TowerEngine(element, {
        onProgress: setProgress,
        onMode: (next, current) => {
          setMode(next);
          setLevel(current);
        },
        onHover: setHovered,
        onFurnishProgress: setFurnish,
        onError: setError,
      });
    } catch (cause) {
      console.error(cause);
      setError('This device could not start 3D graphics. Please use an up-to-date browser.');
      return undefined;
    }
    engine.current = instance;
    (window as Window & { __tower?: TowerEngine }).__tower = instance;
    instance.bindOverlay({ hoverTag: hoverTag.current, rooms: roomRefs.current });
    instance.start().catch((cause) => {
      console.error(cause);
      setError('The tower could not be loaded. Please refresh the page.');
    });
    return () => {
      instance.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const registerRoom = useCallback(
    (name: string) => (element: HTMLElement | null) => {
      if (element) roomRefs.current.set(name, element);
      else roomRefs.current.delete(name);
    },
    [],
  );

  useEffect(() => {
    engine.current?.setPaused(inside);
  }, [inside]);

  /** Pushes the camera toward the residence, fades to black, and only swaps once the tour code is ready. */
  const stepInside = async () => {
    if (veil || inside) return;
    setVeil(true);
    const ready = import('../immersive/ImmersiveTour');
    await Promise.all([ready, new Promise((resolve) => window.setTimeout(resolve, 700))]);
    setInside(true);
  };

  const leaveInside = () => {
    setCover(true);
    window.setTimeout(() => {
      setInside(false);
      setCover(false);
      window.setTimeout(() => setVeil(false), 80);
    }, 650);
  };

  const chooseTime = (next: TimeOfDay) => {
    if (next === time || timeBusy || !engine.current) return;
    setTimeBusy(true);
    engine.current
      .setTimeOfDay(next)
      .then((applied) => applied && setTime(next))
      .catch(() => setError('That time of day could not be loaded. Check your connection and try again.'))
      .finally(() => setTimeBusy(false));
  };

  const open = (n: number) => void engine.current?.openFloor(n);

  // The website can ask for a floor with #tower/<level>; open it once the model is ready.
  const asked = useRef(Number(window.location.hash.split('/')[1]) || 0);
  useEffect(() => {
    if (mode !== 'tower' || !asked.current) return;
    const wanted = asked.current;
    asked.current = 0;
    if (wanted >= 1 && wanted <= LEVELS) void engine.current?.openFloor(wanted);
  }, [mode]);
  // Availability follows the sales desk, so the tower and the website always agree.
  const leads = useCrm((s) => s.leads);
  const residences = useMemo(() => unitStates(leads).map((u) => ({ ...getResidence(u.level), availability: u.state })), [leads]);
  const shown = hovered ? residences[hovered - 1] : null;
  const residence = level ? residences[level - 1] : null;
  const busy = mode === 'moving' || mode === 'loading';

  return (
    <>
      <main className={clsx('twr', `is-${mode}`)}>
        <div ref={host} className="twr-stage" />

        {mode === 'loading' && (
          <section className="twr-loading" aria-live="polite">
            <p className="twr-eyebrow">{PROJECT.locality}</p>
            <h1>{PROJECT.name}</h1>
            <div className="twr-progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ transform: `scaleX(${progress})` }} />
            </div>
            <p className="twr-muted">Preparing the tower · {Math.round(progress * 100)}%</p>
          </section>
        )}

        <header className="twr-header">
          <div className="twr-brand">
            <strong>{PROJECT.name}</strong>
            <span>{PROJECT.locality}</span>
          </div>
          <div className="twr-actions">
            <a className="twr-ghost twr-home" href="#">
              <ArrowLeft size={15} /> <span>Website</span>
            </a>
            {mode !== 'loading' && (
              <div className="twr-segment" role="group" aria-label="Time of day">
                {TIMES.map(({ key, label, Icon }) => (
                  <button key={key} type="button" className={clsx(time === key && 'is-active')} aria-pressed={time === key} disabled={timeBusy} onClick={() => chooseTime(key)}>
                    <Icon size={15} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
            {document.fullscreenEnabled && (
              <button
                type="button"
                className="twr-icon twr-fullscreen"
                aria-label={fullscreen ? 'Leave full screen' : 'Full screen'}
                onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen())}
              >
                {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
              </button>
            )}
            <button type="button" className="twr-cta is-compact" onClick={openEnquiry}>
              <CalendarCheck size={16} />
              <span>Book site visit</span>
            </button>
          </div>
        </header>

        {(mode === 'tower' || (mode === 'moving' && !level)) && (
          <aside className="twr-list" aria-label="Residences">
            <p className="twr-eyebrow">Sky residences</p>
            <h2>{PROJECT.tagline}</h2>
            <ol>
              {residences.slice()
                .reverse()
                .map((r) => (
                  <li key={r.level}>
                    <button
                      type="button"
                      className={clsx(hovered === r.level && 'is-hover', `is-${r.availability}`)}
                      onMouseEnter={() => engine.current?.previewLevel(r.level)}
                      onMouseLeave={() => engine.current?.previewLevel(null)}
                      onFocus={() => engine.current?.previewLevel(r.level)}
                      onBlur={() => engine.current?.previewLevel(null)}
                      onClick={() => open(r.level)}
                      disabled={busy}
                    >
                      <span className="twr-level">L{String(r.level).padStart(2, '0')}</span>
                      <span className="twr-price">{formatPrice(r.priceCr)}</span>
                      <span className="twr-status">{STATUS[r.availability]}</span>
                    </button>
                  </li>
                ))}
            </ol>
          </aside>
        )}

        <div ref={hoverTag} className="twr-tag" data-visible="false" aria-hidden={!shown}>
          {shown && (
            <>
              <strong>Level {shown.level}</strong>
              <span>
                {sqft(CARPET_SQFT)} sq ft · {formatPrice(shown.priceCr)}
              </span>
              <em className={`is-${shown.availability}`}>{STATUS[shown.availability]}</em>
              {touch ? (
                <button type="button" className="twr-cta is-compact" onClick={() => open(shown.level)}>
                  Open floor
                </button>
              ) : (
                <small>
                  <MousePointerClick size={13} /> Click to slide it out
                </small>
              )}
            </>
          )}
        </div>

        <div className="twr-rooms" aria-hidden={mode !== 'floor'}>
          {ROOM_LABELS.map((room) => (
            <span key={room.name} ref={registerRoom(room.name)} className="twr-room" data-visible="false">
              {room.name}
            </span>
          ))}
        </div>

        {residence && (mode === 'floor' || mode === 'moving') && (
          <aside className="twr-card" aria-live="polite">
            <p className="twr-eyebrow">Level {residence.level} of {LEVELS}</p>
            <h2>Sky Residence</h2>
            <dl>
              <div>
                <dt>Carpet area</dt>
                <dd>{sqft(CARPET_SQFT)} sq ft</dd>
              </div>
              <div>
                <dt>Terraces</dt>
                <dd>{sqft(TERRACE_SQFT)} sq ft</dd>
              </div>
              <div>
                <dt>Configuration</dt>
                <dd>3 bed · family lounge</dd>
              </div>
              <div>
                <dt>Indicative price</dt>
                <dd>{formatPrice(residence.priceCr)}</dd>
              </div>
            </dl>
            <p className={clsx('twr-chip', `is-${residence.availability}`)}>{STATUS[residence.availability]}</p>
            {furnish < 1 && <p className="twr-muted">Furnishing the residence · {Math.round(furnish * 100)}%</p>}
            <div className="twr-card-actions">
              <button type="button" className="twr-cta" disabled={mode !== 'floor'} onClick={() => void stepInside()}>
                <Images size={17} /> Photo tour
              </button>
              <button type="button" className="twr-ghost" disabled={mode !== 'floor'} onClick={() => void engine.current?.closeFloor()}>
                <ArrowLeft size={16} /> Back to tower
              </button>
            </div>
          </aside>
        )}

        {mode === 'tower' && (
          <p className="twr-footnote">
            {PROJECT.disclaimer}
            <br />
            {PROJECT.credits}
          </p>
        )}
        {error && (
          <p className="twr-error" role="alert">
            {error}
          </p>
        )}
      </main>
      {inside && (
        <Suspense fallback={null}>
          <ImmersiveTour onExit={leaveInside} />
        </Suspense>
      )}
      <div className={`twr-veil${veil ? ' is-on' : ''}${inside && !cover ? ' is-inside' : ''}`} aria-hidden="true" />
      <EnquiryModal />
    </>
  );
};
