import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LEVELS, PODIUM_HEIGHT, STOREY } from './config';

/**
 * The tower's exterior in physically based materials, lit live by the sun and sky: slab edges,
 * stone cladding, punched windows with deep reveals, balconies and the roof. Browser coordinates, metres.
 */

const ROOF = PODIUM_HEIGHT + LEVELS * STOREY;

/** Slab outline of one storey as (x, z) pairs, measured from tower.glb. */
const OUTLINE: ReadonlyArray<readonly [number, number]> = [
  [-4.0, 0.17], [4.3, 0.17], [4.3, -0.22], [12.45, -0.22], [12.45, -8.45], [12.25, -8.45], [12.25, -11.85],
  [14.12, -11.85], [14.12, -14.75], [13.55, -15.95], [12.7, -16.85], [5.1, -18.32], [5.1, -14.4], [3.0, -14.4],
  [3.0, -15.85], [-3.0, -15.85], [-3.0, -14.4], [-5.1, -14.4], [-5.1, -18.32], [-12.7, -16.85], [-13.55, -15.95],
  [-14.12, -14.75], [-14.12, -11.85], [-12.25, -11.85], [-12.25, -8.45], [-12.42, -8.45], [-12.42, -5.8],
  [-12.25, -5.8], [-12.25, -2.72], [-4.0, -2.72],
];

/** Windows on the solid south wall: centre x, width, wall face z. */
const WINDOWS: ReadonlyArray<readonly [number, number, number]> = [
  [-9.25, 1.7, -2.53], [-7.07, 1.15, -2.33], [-5.0, 1.65, -2.33], [-2.72, 1.15, 0.19],
  [0.27, 1.7, 0.35], [2.95, 1.15, 0.19], [6.13, 1.75, -0.01], [8.55, 1.75, -0.01], [10.93, 1.75, -0.01],
];

/** The solid south wall as runs: left x, right x, finished face z. */
const SOUTH_WALL: ReadonlyArray<readonly [number, number, number]> = [
  [-12.08, -8.05, -2.53], [-8.05, -3.78, -2.33], [-3.78, -1.7, 0.19], [-1.7, 1.7, 0.35], [1.7, 4.4, 0.19], [4.4, 12.25, -0.01],
];

/** South balconies: left x, right x, wall face z. */
const BALCONIES: ReadonlyArray<readonly [number, number, number]> = [
  [-10.4, -8.1, -2.53], [7.42, 12.05, -0.01],
];

type Kind = 'stone' | 'concrete' | 'bronze' | 'glass' | 'glassLit' | 'rail' | 'dark' | 'floor' | 'green';

const noiseCanvas = (size: number, base: string, grain: number, veins: number, joints: boolean): THREE.CanvasTexture => {
  const element = document.createElement('canvas');
  element.width = element.height = size;
  const c = element.getContext('2d') as CanvasRenderingContext2D;
  let seed = 91;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  c.fillStyle = base;
  c.fillRect(0, 0, size, size);
  // Soft mottling, then sedimentary streaks.
  for (let i = 0; i < 320; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 6 + rnd() * 48;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rnd() < 0.5 ? 'rgba(255,250,238,0.09)' : 'rgba(70,52,32,0.07)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < veins; i += 1) {
    c.fillStyle = `rgba(105,80,52,${0.03 + rnd() * 0.07})`;
    c.fillRect(rnd() * size, rnd() * size, 20 + rnd() * 120, 1 + rnd() * 2);
  }
  const image = c.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    const n = (rnd() - 0.5) * grain;
    image.data[i] += n;
    image.data[i + 1] += n;
    image.data[i + 2] += n;
  }
  c.putImageData(image, 0, 0);
  if (joints) {
    // The texture covers 2.4 m x 2.4 m: two panels wide, four courses high.
    c.fillStyle = 'rgba(48,36,24,0.55)';
    for (let i = 0; i < 4; i += 1) c.fillRect(0, (i * size) / 4, size, 2);
    for (let i = 0; i < 4; i += 1) {
      for (let k = 0; k < 2; k += 1) c.fillRect(((k + (i % 2) * 0.5) * size) / 2, (i * size) / 4, 2, size / 4);
    }
  }
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
};

/** Collects boxes per material and merges them, so a whole storey costs a handful of draw calls. */
class Builder {
  private readonly parts = new Map<Kind, THREE.BufferGeometry[]>();

  add(kind: Kind, geometry: THREE.BufferGeometry): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    worldUv(flat);
    const list = this.parts.get(kind) ?? [];
    list.push(flat);
    this.parts.set(kind, list);
  }

  box(kind: Kind, x: number, y: number, z: number, sx: number, sy: number, sz: number, heading = 0): void {
    const geometry = new THREE.BoxGeometry(sx, sy, sz);
    if (heading) geometry.rotateY(heading);
    geometry.translate(x, y, z);
    this.add(kind, geometry);
  }

  /** A box running along the segment a-b in plan, centred `offset` metres outward of it. */
  along(kind: Kind, a: readonly [number, number], b: readonly [number, number], y: number, height: number, depth: number, offset: number, extend = 0): void {
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    // OUTLINE runs so that (-dz, dx) points out of the building.
    const nx = -dz / length;
    const nz = dx / length;
    this.box(kind, (a[0] + b[0]) / 2 + nx * offset, y, (a[1] + b[1]) / 2 + nz * offset, length + extend, height, depth, -Math.atan2(dz, dx));
  }

  build(materials: Record<Kind, THREE.Material>, name: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    this.parts.forEach((list, kind) => {
      const merged = mergeGeometries(list);
      list.forEach((g) => g.dispose());
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, materials[kind]);
      mesh.name = `ARCH_${kind}`;
      mesh.receiveShadow = true;
      if (kind === 'rail') mesh.renderOrder = 2;
      group.add(mesh);
    });
    return group;
  }
}

/** Box-projected texture coordinates in metres, so stone joints keep their real size on any face. */
const worldUv = (geometry: THREE.BufferGeometry): void => {
  const p = geometry.getAttribute('position');
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const n = geometry.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 1) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    const u = ay > ax && ay > az ? p.getX(i) : ax > az ? p.getZ(i) : p.getX(i);
    const v = ay > ax && ay > az ? p.getZ(i) : p.getY(i);
    uv[i * 2] = u / 2.4;
    uv[i * 2 + 1] = v / 2.4;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
};

/** Copies a loaded (possibly quantised) mesh into plain world-space triangles with flat normals. */
const flatten = (mesh: THREE.Mesh, keep: (centroidY: number) => boolean): THREE.BufferGeometry | null => {
  mesh.updateWorldMatrix(true, false);
  const source = mesh.geometry;
  const position = source.getAttribute('position');
  const index = source.index;
  const count = index ? index.count : position.count;
  const out: number[] = [];
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const face = new THREE.Triangle();
  for (let i = 0; i < count; i += 3) {
    corners.forEach((v, k) => v.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(mesh.matrixWorld));
    if (!keep((corners[0].y + corners[1].y + corners[2].y) / 3)) continue;
    // A zero-area triangle has no normal. Lighting it yields NaN pixels, which bloom spreads into black blocks.
    if (face.set(corners[0], corners[1], corners[2]).getArea() < 1e-5) continue;
    corners.forEach((v) => out.push(v.x, v.y, v.z));
  }
  if (!out.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  geometry.computeVertexNormals();
  return geometry;
};

export class Architecture {
  readonly materials: Record<Kind, THREE.MeshStandardMaterial>;

  constructor(reflections: THREE.Texture | null) {
    const stoneMap = noiseCanvas(512, '#b59a78', 16, 260, true);
    const concreteMap = noiseCanvas(256, '#d8d3c8', 12, 20, false);
    const pbr = (name: string, parameters: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({ name, envMap: reflections, envMapIntensity: 1.4, ...parameters });
    this.materials = {
      stone: pbr('Stone', { map: stoneMap, roughness: 0.82 }),
      concrete: pbr('Concrete', { map: concreteMap, roughness: 0.74 }),
      bronze: pbr('Bronze', { color: 0x6d5339, metalness: 0.85, roughness: 0.34, envMapIntensity: 2.4 }),
      glass: pbr('WindowGlass', { color: 0x1b252c, metalness: 0.92, roughness: 0.05, envMapIntensity: 3.6 }),
      glassLit: pbr('WindowGlassLit', { color: 0x2a221a, metalness: 0.6, roughness: 0.08, envMapIntensity: 2.4, emissive: 0xffb568, emissiveIntensity: 0.35 }),
      rail: pbr('BalustradeGlass', { color: 0x9fb8bd, metalness: 0.5, roughness: 0.04, transparent: true, opacity: 0.28, depthWrite: false, envMapIntensity: 4, side: THREE.DoubleSide }),
      dark: pbr('ShadowGap', { color: 0x1c1a18, roughness: 0.9 }),
      floor: pbr('LobbyStone', { color: 0xbfb4a2, roughness: 0.18, envMapIntensity: 1.8 }),
      green: pbr('Planting', { color: 0x3f5a2a, roughness: 0.95 }),
    };
  }

  /** Removes parts of the light furniture that reach past the south wall or below the floor and would show outside. */
  clipOutsideSouthWall(root: THREE.Object3D): void {
    root.updateWorldMatrix(true, true);
    const v = new THREE.Vector3();
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const position = mesh.geometry.getAttribute('position');
      const index = mesh.geometry.index;
      const count = index ? index.count : position.count;
      const kept: number[] = [];
      for (let i = 0; i < count; i += 3) {
        const corners = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
        const inside = corners.every((c) => {
          v.fromBufferAttribute(position, c).applyMatrix4(mesh.matrixWorld);
          const wall = SOUTH_WALL.find(([x0, x1]) => v.x >= x0 && v.x < x1);
          return v.y > -0.05 && (!wall || v.z < wall[2] - 0.12);
        });
        if (inside) kept.push(...corners);
      }
      mesh.geometry.setIndex(kept);
    });
  }

  /** Window glow rises as the light falls. `night` is 0 by day and 1 at night. */
  setNight(night: number): void {
    this.materials.glassLit.emissiveIntensity = 0.12 + night * 2.2;
  }

  /** Re-materials the modelled cladding of one storey, shared by every floor. */
  restyleCommon(common: THREE.Object3D): THREE.Group {
    const builder = new Builder();
    common.updateWorldMatrix(true, true);
    common.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const kind: Kind = /Stone/.test(material.name) ? 'stone' : /Bronze/.test(material.name) ? 'bronze' : 'concrete';
      const geometry = flatten(mesh, () => true);
      if (geometry) builder.add(kind, geometry);
    });
    this.addSlabEdge(builder, -0.12);
    // A continuous stone skin, so the apartment's inner wall shell never shows through the facade.
    for (const [x0, x1, z] of SOUTH_WALL) builder.box('stone', (x0 + x1) / 2, 1.6, z - 0.08, x1 - x0, 3.3, 0.16);
    return builder.build(this.materials, 'FacadeCommon');
  }

  /** The parts that differ from floor to floor: which windows are lit, where the planters sit. */
  storey(random: () => number): THREE.Group {
    const builder = new Builder();
    for (const [x, width, z] of WINDOWS) this.addWindow(builder, x, width, z, random() < 0.28);
    for (const [x0, x1, z] of BALCONIES) this.addBalcony(builder, x0, x1, z, random);
    return builder.build(this.materials, 'FacadeStorey');
  }

  private addSlabEdge(builder: Builder, y: number): void {
    OUTLINE.forEach((a, i) => {
      const b = OUTLINE[(i + 1) % OUTLINE.length];
      builder.along('concrete', a, b, y, 0.3, 0.2, 0.08, 0.16);
      builder.along('bronze', a, b, y + 0.16, 0.035, 0.22, 0.09, 0.18);
      builder.along('dark', a, b, y - 0.19, 0.08, 0.06, 0.03, 0.04);
    });
  }

  private addWindow(builder: Builder, x: number, width: number, face: number, lit: boolean): void {
    const sill = 0.72;
    const head = 2.86;
    const middle = (sill + head) / 2;
    const height = head - sill;
    const z = face + 0.13;
    builder.box(lit ? 'glassLit' : 'glass', x, middle, face + 0.035, width, height, 0.03);
    // Deep stone-coloured surround, so the glass sits back in shadow.
    builder.box('concrete', x - width / 2 - 0.07, middle, z, 0.14, height + 0.28, 0.26);
    builder.box('concrete', x + width / 2 + 0.07, middle, z, 0.14, height + 0.28, 0.26);
    builder.box('concrete', x, head + 0.07, z + 0.05, width + 0.28, 0.14, 0.36);
    builder.box('concrete', x, sill - 0.06, z + 0.02, width + 0.32, 0.12, 0.32);
    for (const dx of [-width / 2 + 0.03, 0, width / 2 - 0.03]) builder.box('bronze', x + dx, middle, face + 0.075, 0.055, height, 0.06);
    for (const y of [sill + 0.03, head - 0.52, head - 0.03]) builder.box('bronze', x, y, face + 0.075, width, 0.055, 0.06);
  }

  private addBalcony(builder: Builder, x0: number, x1: number, face: number, random: () => number): void {
    const depth = 1.25;
    const width = x1 - x0;
    const cx = (x0 + x1) / 2;
    const front = face + depth;
    builder.box('concrete', cx, -0.09, face + depth / 2, width, 0.2, depth);
    builder.box('dark', cx, -0.2, face + depth / 2 - 0.05, width - 0.12, 0.03, depth - 0.18);
    builder.box('rail', cx, 0.58, front - 0.05, width - 0.06, 1.02, 0.02);
    builder.box('bronze', cx, 1.12, front - 0.05, width, 0.05, 0.08);
    for (const side of [x0 + 0.03, x1 - 0.03]) {
      builder.box('rail', side, 0.58, face + depth / 2, 0.02, 1.02, depth - 0.1);
      builder.box('bronze', side, 1.12, face + depth / 2, 0.08, 0.05, depth);
    }
    const posts = Math.max(1, Math.round(width / 1.2));
    for (let i = 0; i <= posts; i += 1) builder.box('bronze', x0 + 0.03 + ((width - 0.06) * i) / posts, 0.56, front - 0.05, 0.045, 1.1, 0.06);
    // A planter on some balconies, so the floors do not repeat exactly.
    if (random() < 0.6) {
      const px = x0 + 0.4 + random() * (width - 0.8);
      builder.box('dark', px, 0.22, front - 0.35, 0.55, 0.4, 0.35);
      const bush = new THREE.IcosahedronGeometry(0.3 + random() * 0.14, 1);
      bush.translate(px, 0.64, front - 0.35);
      builder.add('green', bush);
    }
  }

  /** Parapet, stair and lift rooms, tanks, a slatted pergola and roof planting. */
  crown(): THREE.Group {
    const builder = new Builder();
    const deck = ROOF + 0.25;
    this.addSlabEdge(builder, ROOF - 0.12);
    OUTLINE.forEach((a, i) => {
      const b = OUTLINE[(i + 1) % OUTLINE.length];
      builder.along('stone', a, b, deck + 0.3, 0.6, 0.22, -0.12, 0.1);
      builder.along('rail', a, b, deck + 0.95, 0.7, 0.03, -0.12);
      builder.along('bronze', a, b, deck + 1.32, 0.06, 0.1, -0.12, 0.08);
    });
    // Lift overrun and stair room.
    builder.box('stone', -0.5, deck + 2.1, -6.2, 7.6, 4.2, 6.2);
    builder.box('concrete', -0.5, deck + 4.32, -6.2, 8.2, 0.24, 6.8);
    builder.box('glass', -0.5, deck + 1.4, -3.07, 1.3, 2.8, 0.05);
    // Water tank enclosure behind bronze louvres.
    builder.box('concrete', -8.4, deck + 1.1, -7.4, 4.2, 2.2, 4.4);
    for (let i = 0; i < 13; i += 1) builder.box('bronze', -10.4 + i * 0.33, deck + 1.35, -5.1, 0.08, 2.7, 0.18);
    // Pergola over the sky lounge.
    for (const x of [4.4, 11.4]) for (const z of [-3.0, -9.4]) builder.box('bronze', x, deck + 1.6, z, 0.16, 3.2, 0.16);
    for (const z of [-3.0, -9.4]) builder.box('bronze', 7.9, deck + 3.28, z, 7.4, 0.2, 0.14);
    for (let i = 0; i <= 18; i += 1) builder.box('bronze', 4.4 + i * (7 / 18), deck + 3.45, -6.2, 0.07, 0.14, 7.0);
    // Planters along the north terraces.
    for (const x of [-10.5, -7.5, 7.5, 10.5]) {
      builder.box('dark', x, deck + 0.28, -14.6, 2.2, 0.55, 0.7);
      for (let i = -2; i <= 2; i += 1) {
        const bush = new THREE.IcosahedronGeometry(0.34 + (i % 2) * 0.07, 1);
        bush.translate(x + i * 0.4, deck + 0.78, -14.6);
        builder.add('green', bush);
      }
    }
    return builder.build(this.materials, 'Crown');
  }

  /**
   * Re-materials the modelled entrance and lobby, dropping the old roof pieces (replaced by `crown`)
   * and the old glowing ring that floated above the building.
   */
  restyleSite(site: THREE.Object3D): void {
    site.updateWorldMatrix(true, true);
    const below = (y: number) => y < ROOF - 0.3;
    const builder = new Builder();
    const retired: THREE.Mesh[] = [];
    site.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = `${mesh.name} ${mesh.parent?.name ?? ''}`;
      if (!/VB_Site|VB_EmitSite|GL_Site/.test(name)) return;
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (/GL_Site/.test(name) || /VB_EmitSite/.test(name)) {
        // Keep the original material; only cut away what sat on the roof.
        const geometry = flatten(mesh, below);
        const parent = mesh.parent;
        if (geometry && parent) {
          geometry.applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert());
          if (material.vertexColors) {
            const white = new Float32Array(geometry.getAttribute('position').count * 3).fill(1);
            geometry.setAttribute('color', new THREE.BufferAttribute(white, 3));
          }
          const copy = new THREE.Mesh(geometry, material);
          copy.name = mesh.name;
          copy.renderOrder = mesh.renderOrder;
          retired.push(mesh);
          queueMicrotask(() => parent.add(copy));
        }
        return;
      }
      const kind: Kind = /LobbyFloor/.test(material.name) ? 'floor' : /Stone/.test(material.name) ? 'stone' : /Bronze/.test(material.name) ? 'bronze' : 'concrete';
      const geometry = flatten(mesh, below);
      if (geometry) builder.add(kind, geometry);
      retired.push(mesh);
    });
    retired.forEach((mesh) => {
      mesh.geometry.dispose();
      mesh.removeFromParent();
    });
    const built = builder.build(this.materials, 'Entrance');
    built.applyMatrix4(new THREE.Matrix4().copy(site.matrixWorld).invert());
    site.add(built);
  }
}
