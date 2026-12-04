import React, { Suspense, lazy, useEffect, useState } from 'react';

const Site = lazy(() => import('./site/Site').then((m) => ({ default: m.Site })));
const Crm = lazy(() => import('./crm/Crm').then((m) => ({ default: m.Crm })));
const TowerExperience = lazy(() => import('./tower/TowerExperience').then((m) => ({ default: m.TowerExperience })));
/** The earlier tower explorer, customiser and admin demo stay available and load only when asked for. */
const ClassicApp = lazy(() => import('./ClassicApp').then((m) => ({ default: m.ClassicApp })));

const CLASSIC_HASHES = new Set(['#classic', '#3d-explorer', '#image-journey', '#admin-demo']);
const CLASSIC_PARAMS = ['unit', 'wall', 'floor', 'furn', 'time', 'rooms', 'experience', 'debug'];

type Route = 'site' | 'tower' | 'crm' | 'classic';

const read = (): Route => {
  const query = new URLSearchParams(window.location.search);
  const hash = window.location.hash;
  // Saved-design links and the photo journey carry query parameters that only the classic app reads.
  if (CLASSIC_HASHES.has(hash) || CLASSIC_PARAMS.some((key) => query.has(key))) return 'classic';
  if (hash === '#crm') return 'crm';
  return hash.startsWith('#tower') ? 'tower' : 'site';
};

export const App: React.FC = () => {
  const [route, setRoute] = useState(read);

  useEffect(() => {
    const onHashChange = () => {
      // The classic app manages its own routes once it is open.
      setRoute((current) => (current === 'classic' ? current : read()));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const Screen = { site: Site, tower: TowerExperience, crm: Crm, classic: ClassicApp }[route];
  return (
    <Suspense fallback={<div style={{ minHeight: '100svh', background: '#060d19' }} />}>
      <Screen />
    </Suspense>
  );
};
