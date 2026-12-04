import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { PROJECT_DATA } from '../data/projectData';
import { PODIUM_HEIGHT, LEVELS, STOREY, asset } from '../tower/config';

interface Locality {
  roads: [number, number, number[]][];
  buildings: number[][];
}

const PLACES = PROJECT_DATA.landmarks;
const FAR = Math.max(...PLACES.map((p) => p.distanceKm));

/**
 * A night model of the streets around the site, built from the same OpenStreetMap roads as the 3D tower.
 * The amber ring is a reading aid that grows with the distance of the chosen place.
 */
export const LocalityMap: React.FC = () => {
  const host = useRef<HTMLDivElement>(null);
  const chosen = useRef(0);
  const [pick, setPick] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    chosen.current = pick;
  }, [pick]);

  useEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    let dead = false;
    let teardown: (() => void) | undefined;

    const build = async () => {
      const response = await fetch(asset('locality.json'));
      if (!response.ok) throw new Error(`Map data: ${response.status}`);
      const data = (await response.json()) as Locality;
      if (dead) return;

      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      el.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#22152f');
      scene.fog = new THREE.Fog('#22152f', 900, 2100);
      const camera = new THREE.PerspectiveCamera(42, 1, 1, 4000);
      scene.add(new THREE.HemisphereLight('#d9b8f0', '#22152f', 1.5));
      const sun = new THREE.DirectionalLight('#ffd1e0', 1.1);
      sun.position.set(300, 500, 150);
      scene.add(sun);

      // Roads as flat ribbons, wider for arterials.
      const verts: number[] = [];
      for (const [, width, line] of data.roads) {
        for (let i = 0; i + 3 < line.length; i += 2) {
          const [ax, az, bx, bz] = line.slice(i, i + 4);
          const len = Math.hypot(bx - ax, bz - az) || 1;
          const nx = (-(bz - az) / len) * (width / 2);
          const nz = ((bx - ax) / len) * (width / 2);
          verts.push(ax + nx, 1, az + nz, bx + nx, 1, bz + nz, ax - nx, 1, az - nz);
          verts.push(bx + nx, 1, bz + nz, bx - nx, 1, bz - nz, ax - nx, 1, az - nz);
        }
      }
      const roadGeo = new THREE.BufferGeometry();
      roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      const roadMat = new THREE.MeshBasicMaterial({ color: '#a98cc9', side: THREE.DoubleSide });
      scene.add(new THREE.Mesh(roadGeo, roadMat));

      const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      const stone = new THREE.MeshLambertMaterial({ color: '#4a3463' });
      const blocks = new THREE.InstancedMesh(box, stone, data.buildings.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      data.buildings.forEach(([x, z, w, d, angle, floors], i) => {
        q.setFromAxisAngle(up, angle);
        m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(w, floors * 3.2, d));
        blocks.setMatrixAt(i, m);
      });
      scene.add(blocks);

      const amber = new THREE.MeshBasicMaterial({ color: '#ff9ebb' });
      const home = new THREE.Mesh(box, amber);
      home.scale.set(28, PODIUM_HEIGHT + LEVELS * STOREY, 20);
      home.position.set(0, 0, -9);
      scene.add(home);
      const ringGeo = new THREE.RingGeometry(0.975, 1, 96).rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, amber);
      ring.position.y = 2;
      scene.add(ring);

      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      let angle = 0.7;
      let dragX: number | null = null;
      let radius = 120;
      let visible = true;
      let frame = 0;
      let last = performance.now();

      const canvas = renderer.domElement;
      canvas.addEventListener('pointerdown', (e) => {
        dragX = e.clientX;
        canvas.setPointerCapture(e.pointerId);
      });
      canvas.addEventListener('pointermove', (e) => {
        if (dragX === null) return;
        angle -= (e.clientX - dragX) * 0.006;
        dragX = e.clientX;
      });
      canvas.addEventListener('pointerup', () => (dragX = null));
      canvas.addEventListener('pointercancel', () => (dragX = null));

      const resize = () => {
        const { clientWidth: w, clientHeight: h } = el;
        renderer.setSize(w, h, false);
        camera.aspect = w / Math.max(1, h);
        camera.updateProjectionMatrix();
      };
      const sizes = new ResizeObserver(resize);
      sizes.observe(el);
      resize();

      const draw = (now: number) => {
        frame = requestAnimationFrame(draw);
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!visible) return;
        if (dragX === null && !still) angle += dt * 0.05;
        // The map tips from a flat plan into a skyline as it scrolls into view.
        const tilt = still ? 1 : Math.max(0, Math.min(1, 1 - el.getBoundingClientRect().top / window.innerHeight));
        const reach = 80 + tilt * 520;
        camera.position.set(Math.sin(angle) * reach, 900 - tilt * 540, Math.cos(angle) * reach);
        camera.lookAt(0, 0, 0);
        const target = 110 + (PLACES[chosen.current].distanceKm / FAR) * 520;
        radius += (target - radius) * Math.min(1, dt * 5);
        ring.scale.set(radius, 1, radius);
        renderer.render(scene, camera);
      };
      const watch = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
      watch.observe(el);
      frame = requestAnimationFrame(draw);

      teardown = () => {
        cancelAnimationFrame(frame);
        sizes.disconnect();
        watch.disconnect();
        [roadGeo, box, ringGeo, roadMat, stone, amber].forEach((r) => r.dispose());
        blocks.dispose();
        renderer.dispose();
        canvas.remove();
      };
    };

    build().catch((cause) => {
      console.error(cause);
      if (!dead) setFailed(true);
    });
    return () => {
      dead = true;
      teardown?.();
    };
  }, []);

  const place = PLACES[pick];
  return (
    <div className="map">
      <div ref={host} className="map-stage" role="img" aria-label="Three dimensional model of the streets around the site, with the tower in amber">
        {failed && <p className="map-fail">The 3D map could not load on this device. The drive times are listed alongside.</p>}
      </div>
      <div className="map-side">
        <p className="map-readout" aria-live="polite">
          <b>{place.driveTimeMin}</b>
          <span>
            minutes to {place.name}, {place.distanceKm} km
          </span>
        </p>
        <ul className="map-places">
          {PLACES.map((p, i) => (
            <li key={p.name}>
              <button type="button" aria-pressed={i === pick} onClick={() => setPick(i)}>
                <span>{p.name}</span>
                <span>{p.driveTimeMin} min</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <p className="map-credit">
        Drag to turn. Road network © OpenStreetMap contributors (ODbL). Buildings, drive times and the ring are illustrative.{' '}
        <a href="https://www.google.com/maps/search/?api=1&query=Sevasi+Bhayli+Road+Vadodara" target="_blank" rel="noreferrer">
          Open the area in Google Maps
        </a>
      </p>
    </div>
  );
};
