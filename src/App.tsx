import React, { Suspense, lazy, useEffect, useState } from 'react';
import { TowerExperience } from './tower/TowerExperience';

/** The earlier tower explorer, customiser and CRM demo stay available and load only when asked for. */
const ClassicApp = lazy(() => import('./ClassicApp').then((module) => ({ default: module.ClassicApp })));

const CLASSIC_HASHES = new Set(['#classic', '#3d-explorer', '#image-journey', '#admin-demo']);

const CLASSIC_PARAMS = ['unit', 'wall', 'floor', 'furn', 'time', 'rooms', 'experience', 'debug'];

const wantsClassic = (): boolean => {
  const query = new URLSearchParams(window.location.search);
  // Saved-design links and the photo journey carry query parameters that only the classic app reads.
  return CLASSIC_HASHES.has(window.location.hash) || CLASSIC_PARAMS.some((key) => query.has(key));
};

export const App: React.FC = () => {
  const [classic, setClassic] = useState(wantsClassic);

  useEffect(() => {
    const onHashChange = () => {
      // Once inside the classic app it manages its own routes; a full reload returns to the tower.
      if (wantsClassic()) setClassic(true);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  if (!classic) return <TowerExperience />;

  return (
    <Suspense fallback={<p className="p-8 text-sm text-ink-muted">Loading the explorer…</p>}>
      <ClassicApp />
    </Suspense>
  );
};
