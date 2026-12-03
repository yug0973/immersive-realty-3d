import { useCallback, useEffect, useRef, useState } from 'react';
import { Ambience } from './Ambience';
import { FrameInfo, PanoEngine } from './PanoEngine';
import { GUIDED_TOUR, RoomId, START_ROOM, TimeKey, getRoom, planPercent } from './tourData';

const TOUR_PAUSE_MS = 6500;

export interface DomTargets {
  markers: Map<RoomId, HTMLButtonElement>;
  playerDot: HTMLElement | null;
}

/** Owns the 3D engine and exposes its state to React without re-rendering every frame. */
export const useTourEngine = (host: React.RefObject<HTMLDivElement>) => {
  const engineRef = useRef<PanoEngine | null>(null);
  const ambienceRef = useRef<Ambience | null>(null);
  const targets = useRef<DomTargets>({ markers: new Map(), playerDot: null });
  const tourRun = useRef(0);

  const [ready, setReady] = useState(false);
  const [room, setRoom] = useState<RoomId>(START_ROOM);
  const [time, setTimeState] = useState<TimeKey>('sunset');
  const [times, setTimes] = useState<TimeKey[]>(['sunset']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sound, setSound] = useState(false);
  const [touring, setTouring] = useState(false);
  const [gyro, setGyro] = useState(false);

  const stopTour = useCallback(() => {
    tourRun.current += 1;
    setTouring(false);
    engineRef.current?.setAutoRotate(0);
  }, []);

  useEffect(() => {
    const element = host.current;
    if (!element) return undefined;
    let cancelled = false;
    ambienceRef.current = new Ambience();

    const onFrame = (info: FrameInfo) => {
      const { markers, playerDot } = targets.current;
      const seen = new Set<RoomId>();
      for (const marker of info.markers) {
        const button = markers.get(marker.id);
        if (!button) continue;
        seen.add(marker.id);
        const scale = Math.min(Math.max(1.25 - marker.distance * 0.05, 0.72), 1.1);
        button.style.transform = `translate3d(${marker.x}px, ${marker.y}px, 0) translate(-50%, -50%) scale(${scale})`;
        button.dataset.visible = String(marker.visible);
        button.dataset.floor = String(marker.onFloor);
      }
      markers.forEach((button, id) => {
        if (!seen.has(id)) button.dataset.visible = 'false';
      });
      if (playerDot) {
        const { left, top } = planPercent(info.position);
        playerDot.style.left = `${left}%`;
        playerDot.style.top = `${top}%`;
        playerDot.style.setProperty('--heading', `${info.heading}rad`);
      }
    };

    let engine: PanoEngine;
    try {
      engine = new PanoEngine(element, START_ROOM, 'sunset', {
        onFrame,
        onRoomChange: (next) => !cancelled && setRoom(next),
        onBusyChange: (value) => !cancelled && setBusy(value),
        onUserLook: stopTour,
        onError: (message) => !cancelled && setError(message),
      });
    } catch (cause) {
      console.error(cause);
      setError('This device could not start 3D graphics. Please try an up-to-date browser.');
      return undefined;
    }
    engineRef.current = engine;
    (window as Window & { __tour?: PanoEngine }).__tour = engine;

    engine
      .start()
      .then(() => !cancelled && setReady(true))
      .catch((cause) => {
        // An engine that was torn down mid-load (React strict mode does this once) is not an error.
        if (cancelled) return;
        console.error(cause);
        setError('The residence could not be loaded. Please refresh the page.');
      });

    fetch('/tour/manifest.json')
      .then((response) => (response.ok ? response.json() : null))
      .then((manifest: { times?: TimeKey[] } | null) => {
        if (!cancelled && manifest?.times?.length) setTimes(manifest.times);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      tourRun.current += 1;
      engine.dispose();
      ambienceRef.current?.dispose();
      engineRef.current = null;
      setReady(false);
    };
  }, [host, stopTour]);

  useEffect(() => {
    ambienceRef.current?.setScene(getRoom(room).outdoor, time);
  }, [room, time, sound]);

  const goTo = useCallback(
    (id: RoomId) => {
      stopTour();
      setError(null);
      void engineRef.current?.goTo(id);
    },
    [stopTour],
  );

  const setTime = useCallback((next: TimeKey) => {
    const engine = engineRef.current;
    if (!engine) return;
    setError(null);
    void engine.setTime(next).then((changed) => changed && setTimeState(next));
  }, []);

  const toggleSound = useCallback((enabled: boolean) => {
    setSound(enabled);
    if (enabled) void ambienceRef.current?.enable();
    else ambienceRef.current?.disable();
  }, []);

  const startTour = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    const run = (tourRun.current += 1);
    setTouring(true);
    const pause = () => new Promise<void>((resolve) => window.setTimeout(resolve, TOUR_PAUSE_MS));
    for (let i = 0; tourRun.current === run; i += 1) {
      engine.setAutoRotate(0);
      await engine.goTo(GUIDED_TOUR[i % GUIDED_TOUR.length]);
      if (tourRun.current !== run) return;
      engine.setAutoRotate(i % 2 === 0 ? 0.085 : -0.085);
      await pause();
    }
  }, []);

  const toggleGyro = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (gyro) {
      engine.disableGyro();
      setGyro(false);
    } else {
      stopTour();
      const enabled = await engine.enableGyro();
      setGyro(enabled);
      if (!enabled) setError('Motion control is not available on this device.');
    }
  }, [gyro, stopTour]);

  return {
    engineRef,
    targets,
    ready,
    room,
    time,
    times,
    busy,
    error,
    sound,
    touring,
    gyro,
    goTo,
    setTime,
    toggleSound,
    startTour,
    stopTour,
    toggleGyro,
  };
};
