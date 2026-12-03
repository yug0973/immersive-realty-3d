import React, { useCallback, useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  MousePointerClick,
  Map as MapIcon,
  Maximize,
  Minimize,
  Moon,
  Pause,
  Play,
  Smartphone,
  Sunset,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { EnquiryModal } from '../features/enquiry/EnquiryModal';
import { useAppStore } from '../store/useAppStore';
import { FloorPlan } from './FloorPlan';
import { PROJECT, ROOMS, RoomId, TimeKey, getRoom } from './tourData';
import { useTourEngine } from './useTourEngine';
import './immersive.css';

const TIME_LABELS: Record<TimeKey, { label: string; Icon: typeof Sunset }> = {
  sunset: { label: 'Sunset', Icon: Sunset },
  night: { label: 'Night', Icon: Moon },
};

const isTouchDevice = (): boolean => window.matchMedia('(pointer: coarse)').matches;

interface ImmersiveTourProps {
  /** When set the tour is embedded: it skips the intro, shows a way back, and leaves the enquiry form to its host. */
  onExit?: () => void;
}

export const ImmersiveTour: React.FC<ImmersiveTourProps> = ({ onExit }) => {
  const host = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const tour = useTourEngine(host);
  const { engineRef, targets, ready, room, busy, goTo, stopTour } = tour;
  const openEnquiry = useAppStore((state) => state.openEnquiryModal);
  const enquiryOpen = useAppStore((state) => state.isEnquiryModalOpen);

  const [entered, setEntered] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(() => window.innerWidth >= 760);
  const [hint, setHint] = useState(false);
  const [touch] = useState(isTouchDevice);
  const info = getRoom(room);

  // Before entry the view drifts slowly across the skyline, like an opening shot.
  useEffect(() => {
    if (ready && !entered) engineRef.current?.setAutoRotate(0.045);
  }, [ready, entered, engineRef]);

  const enter = useCallback(
    (withSound: boolean) => {
      setEntered(true);
      setHint(true);
      tour.toggleSound(withSound);
      engineRef.current?.setAutoRotate(0);
      void engineRef.current?.goTo('lounge');
    },
    [tour, engineRef],
  );

  // Embedded in the tower view the visitor has already chosen to come inside, so skip the intro.
  useEffect(() => {
    if (onExit && ready && !entered) enter(false);
  }, [onExit, ready, entered, enter]);

  useEffect(() => {
    if (!hint) return undefined;
    const timer = window.setTimeout(() => setHint(false), 7000);
    return () => window.clearTimeout(timer);
  }, [hint]);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    if (!entered || enquiryOpen) return undefined;
    const onKey = (event: KeyboardEvent) => {
      const engine = engineRef.current;
      if (!engine || event.metaKey || event.ctrlKey || event.altKey) return;
      const actions: Record<string, () => void> = {
        ArrowUp: () => engine.step(1),
        w: () => engine.step(1),
        ArrowDown: () => engine.step(-1),
        s: () => engine.step(-1),
        ArrowLeft: () => engine.lookBy(-0.22),
        a: () => engine.lookBy(-0.22),
        ArrowRight: () => engine.lookBy(0.22),
        d: () => engine.lookBy(0.22),
        '+': () => engine.zoomBy(-8),
        '=': () => engine.zoomBy(-8),
        '-': () => engine.zoomBy(8),
        Escape: () => (planOpen ? setPlanOpen(false) : onExit?.()),
      };
      const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
      if (!action) return;
      event.preventDefault();
      stopTour();
      action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entered, enquiryOpen, engineRef, stopTour, planOpen, onExit]);

  // Keep the active room visible in the bottom rail.
  useEffect(() => {
    const container = rail.current;
    const active = container?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!container || !active) return;
    container.scrollTo({
      left: active.offsetLeft - (container.clientWidth - active.clientWidth) / 2,
      behavior: 'smooth',
    });
  }, [room, entered]);

  const registerMarker = useCallback(
    (id: RoomId) => (element: HTMLButtonElement | null) => {
      if (element) targets.current.markers.set(id, element);
      else targets.current.markers.delete(id);
    },
    [targets],
  );
  const registerDot = useCallback(
    (element: HTMLSpanElement | null) => {
      targets.current.playerDot = element;
    },
    [targets],
  );

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  };

  const selectFromPlan = (id: RoomId) => {
    setPlanOpen(false);
    goTo(id);
  };

  return (
    <>
      <main className={clsx('tour', entered && 'is-entered', busy && 'is-busy', tour.touring && 'is-touring')}>
        <div ref={host} className="tour-stage" />
        <div className="tour-vignette" aria-hidden="true" />

        {!entered && (
          <section className="tour-intro" aria-labelledby="tour-title">
            <p className="tour-eyebrow">{PROJECT.locality}</p>
            <h1 id="tour-title">{PROJECT.name}</h1>
            <p className="tour-tagline">{PROJECT.tagline}</p>
            <div className="tour-intro-actions">
              <button type="button" className="tour-cta" disabled={!ready} onClick={() => enter(true)}>
                {ready ? 'Step inside' : 'Preparing your residence…'}
                {ready && <ArrowRight size={18} />}
              </button>
              <button type="button" className="tour-ghost" disabled={!ready} onClick={() => enter(false)}>
                Enter without sound
              </button>
            </div>
            <p className="tour-disclaimer">{PROJECT.disclaimer}</p>
          </section>
        )}

        {entered && (
          <>
            <header className="tour-header">
              <div className="tour-brand">
                <strong>{PROJECT.name}</strong>
                <span>{PROJECT.residence}</span>
              </div>
              <div className="tour-toolbar">
                {onExit && (
                  <button type="button" className="tour-ghost is-compact" onClick={onExit}>
                    <ArrowLeft size={15} />
                    <span>Back to tower</span>
                  </button>
                )}
                {tour.times.length > 1 && (
                  <div className="tour-segment" role="group" aria-label="Time of day">
                    {tour.times.map((key) => {
                      const { label, Icon } = TIME_LABELS[key];
                      return (
                        <button
                          key={key}
                          type="button"
                          className={clsx(tour.time === key && 'is-active')}
                          aria-pressed={tour.time === key}
                          disabled={busy}
                          onClick={() => {
                            stopTour();
                            tour.setTime(key);
                          }}
                        >
                          <Icon size={15} />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  className="tour-icon"
                  onClick={() => tour.toggleSound(!tour.sound)}
                  aria-label={tour.sound ? 'Mute sound' : 'Turn sound on'}
                  aria-pressed={tour.sound}
                >
                  {tour.sound ? <Volume2 size={17} /> : <VolumeX size={17} />}
                </button>
                {touch && (
                  <button
                    type="button"
                    className={clsx('tour-icon', tour.gyro && 'is-active')}
                    onClick={() => void tour.toggleGyro()}
                    aria-label="Look around by moving your phone"
                    aria-pressed={tour.gyro}
                  >
                    <Smartphone size={17} />
                  </button>
                )}
                {document.fullscreenEnabled && (
                  <button
                    type="button"
                    className="tour-icon tour-fullscreen"
                    onClick={toggleFullscreen}
                    aria-label={fullscreen ? 'Leave full screen' : 'Full screen'}
                  >
                    {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
                  </button>
                )}
                <button type="button" className="tour-cta is-compact" onClick={openEnquiry}>
                  <CalendarCheck size={16} />
                  <span>Book site visit</span>
                </button>
              </div>
            </header>

            <div className="tour-markers">
              {ROOMS.map((item) => (
                <button
                  key={item.id}
                  ref={registerMarker(item.id)}
                  type="button"
                  className="tour-marker"
                  data-visible="false"
                  onClick={() => goTo(item.id)}
                >
                  <i aria-hidden="true" />
                  <span>{item.name}</span>
                </button>
              ))}
            </div>

            <aside className={clsx('tour-card', detailsOpen && 'is-open')} aria-live="polite">
              <button
                type="button"
                className="tour-card-head"
                onClick={() => setDetailsOpen((open) => !open)}
                aria-expanded={detailsOpen}
              >
                <h2>{info.name}</h2>
                {info.areaSqFt && <span>≈ {info.areaSqFt} sq ft</span>}
              </button>
              {detailsOpen && (
                <div key={info.id} className="tour-card-body">
                  <p>{info.caption}</p>
                  <ul>
                    {info.features.map((feature) => (
                      <li key={feature}>{feature}</li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>

            <button type="button" className="tour-minimap" onClick={() => setPlanOpen(true)} aria-label="Open floor plan">
              {!planOpen && <FloorPlan current={room} onSelect={selectFromPlan} dotRef={registerDot} labelled={false} />}
              <span>
                <MapIcon size={13} /> Floor plan
              </span>
            </button>

            <nav className="tour-dock" aria-label="Rooms">
              <button
                type="button"
                className={clsx('tour-play', tour.touring && 'is-active')}
                onClick={() => (tour.touring ? stopTour() : void tour.startTour())}
                aria-pressed={tour.touring}
              >
                {tour.touring ? <Pause size={15} /> : <Play size={15} />}
                <span>{tour.touring ? 'Stop tour' : 'Guided tour'}</span>
              </button>
              <div ref={rail} className="tour-rail">
                {ROOMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={clsx(item.id === room && 'is-current')}
                    aria-current={item.id === room ? 'location' : undefined}
                    disabled={busy}
                    onClick={() => goTo(item.id)}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </nav>

            {tour.touring && (
              <p key={room} className="tour-caption">
                {info.caption}
              </p>
            )}

            {hint && !tour.touring && (
              <p className="tour-hint">
                <MousePointerClick size={15} />
                {touch
                  ? 'Drag to look around. Pinch to zoom. Tap a ring to move there.'
                  : 'Drag to look around. Scroll to zoom. Click a ring to move there.'}
              </p>
            )}

            {planOpen && (
              <div className="tour-overlay" role="dialog" aria-modal="true" aria-label="Floor plan">
                <div className="tour-overlay-panel">
                  <div className="tour-overlay-head">
                    <h2>Choose where to stand</h2>
                    <button type="button" className="tour-icon" onClick={() => setPlanOpen(false)} aria-label="Close floor plan">
                      <X size={18} />
                    </button>
                  </div>
                  <FloorPlan current={room} onSelect={selectFromPlan} dotRef={registerDot} labelled />
                  {/* Small screens have no space for labels on the plan itself. */}
                  <ul className="tour-plan-list">
                    {ROOMS.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={clsx(item.id === room && 'is-current')}
                          onClick={() => selectFromPlan(item.id)}
                        >
                          {item.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="tour-disclaimer">{PROJECT.disclaimer}</p>
                </div>
              </div>
            )}
          </>
        )}

        {tour.error && (
          <p className="tour-error" role="alert">
            {tour.error}
          </p>
        )}
      </main>
      {/* Rendered outside the tour so the form keeps its own light theme and stacking. */}
      {!onExit && <EnquiryModal />}
    </>
  );
};
