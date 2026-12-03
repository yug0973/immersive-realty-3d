import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The neighbourhood around the tower: real road network (OpenStreetMap) with plots, trees, street lights, traffic and
 * pedestrians generated along it. Everything is instanced, so thousands of objects cost a handful of draw calls.
 */

export interface LocalityData {
  /** [class (1 lane / 2 collector / 3 arterial), width in metres, flat x,z pairs] */
  roads: [number, number, number[]][];
  /** [x, z, width, depth, heading, floors, r, g, b] */
  buildings: number[][];
  /** [x, z, scale, variation] */
  trees: number[][];
  /** [x, z, heading] */
  lamps: number[][];
  mainRoad: [number, number][];
}

export interface LocalityTextures {
  grass: THREE.Texture;
  plaza: THREE.Texture;
}

/** What the surroundings need to know about the time of day; the engine owns the sky and sun. */
export interface NightState {
  /** 0 in daylight, 1 in full night. */
  night: number;
}

const FLOOR_HEIGHT = 3.3;
const SITE = { x: 88, zMin: -78, zMax: 50 };

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  return [el, el.getContext('2d') as CanvasRenderingContext2D];
};

const configure = (t: THREE.Texture, renderer: THREE.WebGLRenderer, srgb = true): THREE.Texture => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  t.needsUpdate = true;
  return t;
};

/** One storey and one window bay: plaster with a recessed window, sill and a slab band at the bottom. */
const facadeTextures = (renderer: THREE.WebGLRenderer): { albedo: THREE.Texture; glow: THREE.Texture } => {
  const W = 128;
  const H = 128;
  const [a, ca] = canvas(W, H);
  ca.fillStyle = '#ffffff';
  ca.fillRect(0, 0, W, H);
  // slab band
  ca.fillStyle = '#d9d6cf';
  ca.fillRect(0, 0, W, 20);
  ca.fillStyle = '#bdb9b0';
  ca.fillRect(0, 20, W, 3);
  // window
  const wx = 26;
  const wy = 40;
  const ww = 76;
  const wh = 62;
  ca.fillStyle = '#ece9e2';
  ca.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
  const glass = ca.createLinearGradient(0, wy, 0, wy + wh);
  glass.addColorStop(0, '#5f7384');
  glass.addColorStop(1, '#2d3944');
  ca.fillStyle = glass;
  ca.fillRect(wx, wy, ww, wh);
  ca.fillStyle = '#e6e3dc';
  ca.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
  ca.fillStyle = '#a9a59c';
  ca.fillRect(wx - 8, wy + wh + 6, ww + 16, 4);
  // grain so large walls are not flat
  const grain = ca.getImageData(0, 0, W, H);
  for (let i = 0; i < grain.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 9;
    grain.data[i] += n;
    grain.data[i + 1] += n;
    grain.data[i + 2] += n;
  }
  ca.putImageData(grain, 0, 0);

  const [g, cg] = canvas(W, H);
  cg.fillStyle = '#000';
  cg.fillRect(0, 0, W, H);
  const warm = cg.createLinearGradient(0, wy, 0, wy + wh);
  warm.addColorStop(0, '#ffd9a0');
  warm.addColorStop(1, '#ffb866');
  cg.fillStyle = warm;
  cg.fillRect(wx, wy, ww, wh);

  const albedo = configure(new THREE.CanvasTexture(a), renderer);
  const glow = configure(new THREE.CanvasTexture(g), renderer);
  return { albedo, glow };
};

const roadTexture = (renderer: THREE.WebGLRenderer, major: boolean): THREE.Texture => {
  const W = 128;
  const H = 256;
  const [el, c] = canvas(W, H);
  c.fillStyle = '#3a3b3d';
  c.fillRect(0, 0, W, H);
  const img = c.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 26;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  c.putImageData(img, 0, 0);
  // worn edges
  c.fillStyle = 'rgba(25,25,25,0.35)';
  c.fillRect(0, 0, 10, H);
  c.fillRect(W - 10, 0, 10, H);
  c.fillStyle = 'rgba(70,70,70,0.18)';
  c.fillRect(W * 0.28, 0, 12, H);
  c.fillRect(W * 0.62, 0, 12, H);
  if (major) {
    c.fillStyle = '#e8e4d8';
    c.fillRect(7, 0, 3, H);
    c.fillRect(W - 10, 0, 3, H);
    c.fillStyle = '#e9c24a';
    c.fillRect(W / 2 - 1.5, 0, 3, H * 0.5);
  }
  return configure(new THREE.CanvasTexture(el), renderer);
};

const radialGlow = (): THREE.Texture => {
  const [el, c] = canvas(128, 128);
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,200,120,1)');
  g.addColorStop(0.35, 'rgba(255,180,90,0.35)');
  g.addColorStop(1, 'rgba(255,170,80,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

const seeded = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

export class Locality {
  readonly group = new THREE.Group();
  private readonly disposables: { dispose: () => void }[] = [];
  private readonly nightUniform = { value: 0 };
  private readonly litUniform = { value: 0.55 };
  private cars: { mesh: THREE.InstancedMesh; lights: THREE.InstancedMesh; data: CarState[]; path: PathSampler } | null = null;
  private walkers: { mesh: THREE.InstancedMesh; data: Walker[] } | null = null;
  private lampHeads: THREE.MeshBasicMaterial | null = null;
  private lampPools: THREE.MeshBasicMaterial | null = null;
  private carLights: THREE.MeshBasicMaterial | null = null;
  private clock = 0;

  constructor(
    private readonly data: LocalityData,
    private readonly textures: LocalityTextures,
    private readonly renderer: THREE.WebGLRenderer,
  ) {
    this.group.name = 'Locality';
    this.buildGround();
    this.buildRoads();
    this.buildSite();
    this.buildBuildings();
    this.buildTrees();
    this.buildLamps();
    this.buildTraffic();
    this.buildWalkers();
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  // ------------------------------------------------------------------ ground

  private buildGround(): void {
    const grass = configure(this.textures.grass, this.renderer);
    grass.repeat.set(500, 500);
    const material = this.track(new THREE.MeshStandardMaterial({ map: grass, roughness: 1, metalness: 0, color: new THREE.Color(0.5, 0.52, 0.36) }));
    // Large-scale patches of dry soil and green so the ground does not read as one tiled texture.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec2 vWp;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
float soil = vn(vWp * 0.006) * 0.6 + vn(vWp * 0.031) * 0.4;
vec3 dry = vec3(1.25, 1.05, 0.72);
vec3 lush = vec3(0.78, 1.0, 0.62);
diffuseColor.rgb *= mix(dry, lush, smoothstep(0.3, 0.7, soil));`,
        );
    };
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), material);
    ground.position.y = -0.12;
    ground.name = 'Ground';
    ground.receiveShadow = true;
    this.group.add(ground);
    this.track(ground.geometry);
  }

  // ------------------------------------------------------------------ roads

  private ribbon(points: number[], width: number, y: number): THREE.BufferGeometry {
    const n = points.length / 2;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let run = 0;
    for (let i = 0; i < n; i += 1) {
      const x = points[i * 2];
      const z = points[i * 2 + 1];
      const px = points[Math.max(i - 1, 0) * 2];
      const pz = points[Math.max(i - 1, 0) * 2 + 1];
      const nx = points[Math.min(i + 1, n - 1) * 2];
      const nz = points[Math.min(i + 1, n - 1) * 2 + 1];
      let tx = nx - px;
      let tz = nz - pz;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      if (i > 0) run += Math.hypot(x - points[(i - 1) * 2], z - points[(i - 1) * 2 + 1]);
      const ox = -tz * (width / 2);
      const oz = tx * (width / 2);
      pos.push(x + ox, y, z + oz, x - ox, y, z - oz);
      uv.push(0, run / 16, 1, run / 16);
      if (i < n - 1) {
        const a = i * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(idx);
    geometry.computeVertexNormals();
    // The winding above faces down for roads running along +x; make sure normals point up.
    const normal = geometry.getAttribute('normal');
    for (let i = 0; i < normal.count; i += 1) normal.setXYZ(i, 0, 1, 0);
    return geometry;
  }

  private buildRoads(): void {
    const major = this.track(new THREE.MeshStandardMaterial({ map: roadTexture(this.renderer, true), roughness: 0.92 }));
    const minor = this.track(new THREE.MeshStandardMaterial({ map: roadTexture(this.renderer, false), roughness: 0.95 }));
    const path = this.track(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.46, 0.45, 0.42), roughness: 1 }));
    for (const m of [major, minor, path]) {
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -1;
    }
    const roads = [
      ...this.data.roads,
      // The plot's own approach road and drop-off drive.
      [3, 9, [0, 66, 0, 42, 0, 18]],
      [1, 8, [-32, 17.5, 32, 17.5]],
    ] as [number, number, number[]][];

    for (const cls of [1, 2, 3]) {
      const set = roads.filter((r) => r[0] === cls);
      if (!set.length) continue;
      const lane = mergeGeometries(set.map(([, width, pts]) => this.ribbon(pts, width, 0.1 + cls * 0.05)));
      const walk = mergeGeometries(set.map(([, width, pts]) => this.ribbon(pts, width + 4.2, 0.03 + cls * 0.012)));
      if (lane) {
        const mesh = new THREE.Mesh(lane, cls === 1 ? minor : major);
        mesh.name = `Roads${cls}`;
        mesh.receiveShadow = true;
        this.group.add(mesh);
        this.track(lane);
      }
      if (walk) {
        const mesh = new THREE.Mesh(walk, path);
        mesh.receiveShadow = true;
        this.group.add(mesh);
        this.track(walk);
      }
    }
  }

  // ------------------------------------------------------------------ the plot's own grounds

  private buildSite(): void {
    const lawnTex = configure(this.textures.grass.clone(), this.renderer);
    lawnTex.repeat.set(30, 24);
    const lawn = this.track(new THREE.MeshStandardMaterial({ map: lawnTex, color: new THREE.Color(0.55, 0.78, 0.42), roughness: 1 }));
    const lawnMesh = new THREE.Mesh(new THREE.PlaneGeometry(SITE.x * 2, SITE.zMax - SITE.zMin).rotateX(-Math.PI / 2), lawn);
    lawnMesh.position.set(0, -0.02, (SITE.zMax + SITE.zMin) / 2);
    lawnMesh.receiveShadow = true;
    this.group.add(lawnMesh);

    const plazaTex = configure(this.textures.plaza.clone(), this.renderer);
    plazaTex.repeat.set(16, 12);
    const stone = this.track(new THREE.MeshStandardMaterial({ map: plazaTex, roughness: 0.72, color: new THREE.Color(1.05, 1.02, 0.96) }));
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(64, 0.12, 50), stone);
    plaza.position.set(0, 0.0, -9);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(30, 0.12, 12), stone);
    deck.position.set(0, 0.0, -40);
    plaza.receiveShadow = deck.receiveShadow = true;
    this.group.add(plaza, deck);
    const water = this.track(
      new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.2, 0.26), roughness: 0.05, metalness: 0.1, emissive: new THREE.Color(0.02, 0.2, 0.25), emissiveIntensity: 0.6 }),
    );
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(22, 6.5).rotateX(-Math.PI / 2), water);
    pool.position.set(-1, 0.1, -40);
    this.group.add(pool);
    [plaza.geometry, deck.geometry, lawnMesh.geometry, pool.geometry].forEach((g) => this.track(g));
  }

  // ------------------------------------------------------------------ buildings

  private buildBuildings(): void {
    const { albedo, glow } = facadeTextures(this.renderer);
    const uNight = this.nightUniform;
    const uLit = this.litUniform;
    const make = (solid: boolean): THREE.MeshStandardMaterial => {
      const material = this.track(new THREE.MeshStandardMaterial({ map: albedo, roughness: 0.86, metalness: 0 }));
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uNight = uNight;
        shader.uniforms.uLit = uLit;
        shader.uniforms.uGlow = { value: glow };
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vInst;\nvarying float vH;')
          .replace(
            '#include <uv_vertex>',
            `#include <uv_vertex>
vInst = float(gl_InstanceID);
vH = (instanceMatrix * vec4(position, 1.0)).y;
${
  solid
    ? 'vMapUv = vec2(0.5, 0.06);'
    : `vec3 isz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
vec3 an = abs(normal);
float across = an.x > 0.5 ? isz.z : isz.x;
vMapUv = an.y > 0.5 ? vec2(0.5, 0.06) : uv * vec2(across / 4.0, isz.y / ${FLOOR_HEIGHT.toFixed(2)});`
}`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vInst;\nvarying float vH;\nuniform float uNight;\nuniform float uLit;\nuniform sampler2D uGlow;')
          .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 7.0, vH));
diffuseColor.rgb *= 0.93 + 0.14 * fract(sin(vInst * 91.7) * 437.5);`)
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
${
  solid
    ? ''
    : `vec2 cell = floor(vMapUv);
float rnd = fract(sin(dot(cell + vec2(vInst * 1.713, vInst * 0.377), vec2(12.9898, 78.233))) * 43758.5453);
float lit = step(1.0 - uLit, rnd);
totalEmissiveRadiance += texture2D(uGlow, vMapUv).rgb * lit * uNight * 1.35;`
}`,
          );
      };
      return material;
    };

    const body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const buildings = this.data.buildings.filter(([x, z]) => Math.hypot(x, z + 9) < 640);
    const mesh = new THREE.InstancedMesh(body, make(false), buildings.length);
    mesh.name = 'Buildings';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const matrix = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const colour = new THREE.Color();
    const rnd = seeded(97);
    const roofItems: { x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number }[] = [];
    buildings.forEach((b, i) => {
      const [x, z, w, d, heading, floors, r, g, bl] = b;
      const height = floors * FLOOR_HEIGHT + 0.5;
      e.set(0, -heading, 0);
      q.setFromEuler(e);
      matrix.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(w, height, d));
      mesh.setMatrixAt(i, matrix);
      const grey = (r + g + bl) / 3;
      colour.setRGB(grey + (r - grey) * 0.7, grey + (g - grey) * 0.7, grey + (bl - grey) * 0.7, THREE.SRGBColorSpace);
      mesh.setColorAt(i, colour);
      if (floors >= 3 && rnd() < 0.7) {
        const ox = (rnd() - 0.5) * w * 0.4;
        const oz = (rnd() - 0.5) * d * 0.4;
        roofItems.push({
          x: x + Math.cos(heading) * ox - Math.sin(heading) * oz,
          z: z + Math.sin(heading) * ox + Math.cos(heading) * oz,
          y: height,
          rot: -heading,
          sx: 2.6,
          sy: 2.5,
          sz: 2.6,
        });
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.track(body);

    // Stair rooms and water tanks on the roofs break the flat skyline.
    const roof = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), make(true), roofItems.length);
    const tint = new THREE.Color(0.82, 0.8, 0.74);
    roofItems.forEach((item, i) => {
      e.set(0, item.rot, 0);
      q.setFromEuler(e);
      matrix.compose(new THREE.Vector3(item.x, item.y, item.z), q, new THREE.Vector3(item.sx, item.sy, item.sz));
      roof.setMatrixAt(i, matrix);
      roof.setColorAt(i, tint);
    });
    roof.frustumCulled = false;
    roof.castShadow = true;
    this.group.add(roof);
  }

  // ------------------------------------------------------------------ trees

  /** A cluster of leaves with ragged, see-through edges, painted once and shared by every tree card. */
  private leafTexture(): THREE.Texture {
    const [el, c] = canvas(256, 256);
    const rnd = seeded(11);
    for (let i = 0; i < 620; i += 1) {
      const angle = rnd() * Math.PI * 2;
      const radius = Math.sqrt(rnd()) * 112;
      const x = 128 + Math.cos(angle) * radius;
      const y = 128 + Math.sin(angle) * radius;
      const light = 22 + rnd() * 22 + (128 - y) * 0.07;
      c.fillStyle = `hsl(${78 + rnd() * 34}, ${34 + rnd() * 22}%, ${light}%)`;
      c.beginPath();
      c.ellipse(x, y, 7 + rnd() * 7, 3 + rnd() * 3, rnd() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
    const texture = new THREE.CanvasTexture(el);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  }

  /** Trunk plus crown of leaf cards. Card normals point away from the crown so it shades as one volume. */
  private treeGeometry(): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
    const rnd = seeded(5);
    const trunk = new THREE.CylinderGeometry(0.1, 0.24, 4.2, 7).translate(0, 2.1, 0);
    const cards: THREE.BufferGeometry[] = [];
    const centre = new THREE.Vector3(0, 5.2, 0);
    for (let i = 0; i < 46; i += 1) {
      const direction = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
      const reach = 0.45 + rnd() * 0.55;
      const position = new THREE.Vector3(direction.x * 2.7, direction.y * 2.0, direction.z * 2.7).multiplyScalar(reach).add(centre);
      const size = 1.5 + rnd() * 1.1;
      const card = new THREE.PlaneGeometry(size, size);
      card.rotateX(rnd() * Math.PI).rotateY(rnd() * Math.PI * 2);
      card.translate(position.x, position.y, position.z);
      const p = card.getAttribute('position');
      const normal = card.getAttribute('normal');
      const n = new THREE.Vector3();
      for (let k = 0; k < p.count; k += 1) {
        n.fromBufferAttribute(p, k).sub(centre).normalize();
        n.y += 0.45;
        n.normalize();
        normal.setXYZ(k, n.x, n.y, n.z);
      }
      cards.push(card);
    }
    const crown = mergeGeometries(cards) as THREE.BufferGeometry;
    cards.forEach((card) => card.dispose());
    return { trunk, crown };
  }

  private buildTrees(): void {
    const { trunk, crown } = this.treeGeometry();
    this.track(trunk);
    this.track(crown);
    const leaves = this.track(this.leafTexture());
    const bark = this.track(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.16, 0.11, 0.07), roughness: 1 }));
    // Cut out rather than blended, and double sided without flipping the normal, so the far side stays soft.
    const foliage = this.track(new THREE.MeshStandardMaterial({ map: leaves, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }));
    foliage.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\n normal *= gl_FrontFacing ? 1.0 : -1.0;',
      );
    };
    const trees = this.data.trees.filter(([x, z], i) => i % 2 === 0 && Math.hypot(x, z + 9) < 560);
    const trunks = new THREE.InstancedMesh(trunk, bark, trees.length);
    const crowns = new THREE.InstancedMesh(crown, foliage, trees.length);
    crowns.name = 'Trees';
    const matrix = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const colour = new THREE.Color();
    trees.forEach(([x, z, scale, variation], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), variation * Math.PI * 2);
      const s = scale * (0.8 + variation * 0.35);
      matrix.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * (0.85 + variation * 0.35), s));
      trunks.setMatrixAt(i, matrix);
      crowns.setMatrixAt(i, matrix);
      colour.setHSL(0.2 + variation * 0.1, 0.25, 0.62 + (variation - 0.5) * 0.3);
      crowns.setColorAt(i, colour);
    });
    for (const mesh of [trunks, crowns]) {
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    // Solid-card shadows would look square, so only the trunks and a dappled crown cast them.
    trunks.castShadow = true;
    crowns.castShadow = true;
    const shadow = this.track(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leaves, alphaTest: 0.5 }));
    crowns.customDepthMaterial = shadow;
  }

  // ------------------------------------------------------------------ street lights

  private buildLamps(): void {
    const pole = new THREE.CylinderGeometry(0.07, 0.1, 8, 6).translate(0, 4, 0);
    const arm = new THREE.BoxGeometry(2.2, 0.1, 0.1).translate(1.1, 8, 0);
    const poleGeo = this.track(mergeGeometries([pole.toNonIndexed(), arm.toNonIndexed()]) as THREE.BufferGeometry);
    const metal = this.track(new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.6, metalness: 0.6 }));
    const head = this.track(new THREE.BoxGeometry(0.9, 0.12, 0.38).translate(2.1, 7.92, 0));
    const lampMaterial = this.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.33, 0.3), toneMapped: true }));
    this.lampHeads = lampMaterial;
    const pools = this.track(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2).translate(2.1, 0.3, 0));
    const poolMaterial = this.track(
      new THREE.MeshBasicMaterial({ map: radialGlow(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(1, 0.8, 0.55) }),
    );
    this.lampPools = poolMaterial;
    const lamps = this.data.lamps;
    const posts = new THREE.InstancedMesh(poleGeo, metal, lamps.length);
    const heads = new THREE.InstancedMesh(head, lampMaterial, lamps.length);
    const glows = new THREE.InstancedMesh(pools, poolMaterial, lamps.length);
    const matrix = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    lamps.forEach(([x, z, heading], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -(heading + Math.PI));
      matrix.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 1));
      posts.setMatrixAt(i, matrix);
      heads.setMatrixAt(i, matrix);
      glows.setMatrixAt(i, matrix);
    });
    [posts, heads, glows].forEach((m) => {
      m.frustumCulled = false;
      this.group.add(m);
    });
    glows.renderOrder = 3;
  }

  // ------------------------------------------------------------------ traffic and pedestrians

  private carGeometry(): { body: THREE.BufferGeometry; lamps: THREE.BufferGeometry } {
    const parts: THREE.BufferGeometry[] = [];
    const tint = (g: THREE.BufferGeometry, r: number, gr: number, b: number) => {
      const n = g.getAttribute('position').count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i += 1) c.set([r, gr, b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return g.toNonIndexed();
    };
    parts.push(tint(new THREE.BoxGeometry(4.2, 0.7, 1.75).translate(0, 0.65, 0), 1, 1, 1));
    parts.push(tint(new THREE.BoxGeometry(2.2, 0.62, 1.55).translate(-0.2, 1.3, 0), 0.25, 0.3, 0.34));
    for (const [x, z] of [[1.35, 0.85], [1.35, -0.85], [-1.35, 0.85], [-1.35, -0.85]]) {
      parts.push(tint(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 10).rotateX(Math.PI / 2).translate(x, 0.34, z), 0.06, 0.06, 0.06));
    }
    const body = mergeGeometries(parts) as THREE.BufferGeometry;
    const lampParts: THREE.BufferGeometry[] = [];
    for (const z of [0.6, -0.6]) {
      lampParts.push(tint(new THREE.BoxGeometry(0.1, 0.18, 0.34).translate(2.12, 0.7, z), 1, 0.95, 0.8));
      lampParts.push(tint(new THREE.BoxGeometry(0.1, 0.16, 0.3).translate(-2.12, 0.74, z), 1, 0.12, 0.08));
    }
    return { body, lamps: mergeGeometries(lampParts) as THREE.BufferGeometry };
  }

  private buildTraffic(): void {
    const main = this.data.mainRoad;
    if (main.length < 3) return;
    const path = new PathSampler(main);
    const { body, lamps } = this.carGeometry();
    this.track(body);
    this.track(lamps);
    const count = 46;
    const material = this.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.5 }));
    const lampMaterial = this.track(new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(0.9, 0.9, 0.9) }));
    this.carLights = lampMaterial;
    const mesh = new THREE.InstancedMesh(body, material, count);
    const lights = new THREE.InstancedMesh(lamps, lampMaterial, count);
    const rnd = seeded(31);
    const palette = [0xf2f2f0, 0xc9ccd0, 0x23262b, 0x8a1c1c, 0x1f3a64, 0xd9d4c3, 0x5b6068, 0xb8862d];
    const data: CarState[] = [];
    for (let i = 0; i < count; i += 1) {
      const dir = i % 2 === 0 ? 1 : -1;
      data.push({ s: rnd() * path.length, speed: (6 + rnd() * 5) * dir, lane: (2.6 + rnd() * 0.8) * -dir });
      mesh.setColorAt(i, new THREE.Color(palette[Math.floor(rnd() * palette.length)]));
    }
    mesh.frustumCulled = false;
    lights.frustumCulled = false;
    this.group.add(mesh, lights);
    this.cars = { mesh, lights, data, path };
    this.updateCars(0);
  }

  private updateCars(delta: number): void {
    if (!this.cars) return;
    const { mesh, lights, data, path } = this.cars;
    const matrix = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    data.forEach((car, i) => {
      car.s += car.speed * delta;
      if (car.s > path.length) car.s -= path.length;
      if (car.s < 0) car.s += path.length;
      const { x, z, tx, tz } = path.at(car.s);
      const heading = Math.atan2(tz, tx);
      const side = car.lane;
      const px = x - tz * side;
      const pz = z + tx * side;
      q.setFromAxisAngle(up, -heading + (car.speed < 0 ? Math.PI : 0));
      matrix.compose(new THREE.Vector3(px, 0.3, pz), q, new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(i, matrix);
      lights.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    lights.instanceMatrix.needsUpdate = true;
  }

  private buildWalkers(): void {
    const body = new THREE.CapsuleGeometry(0.22, 1.05, 4, 8).translate(0, 0.78, 0);
    const material = this.track(new THREE.MeshStandardMaterial({ roughness: 0.85 }));
    const routes: [number, number, number, number][] = [
      [-26, 15, 26, 15],
      [-30, -30, 30, -30],
      [-24, 2, -24, -28],
      [24, -26, 24, 12],
      [-3.8, 20, -3.8, 60],
      [3.8, 60, 3.8, 20],
      [-40, 62, 40, 62],
      [40, 66, -40, 66],
    ];
    const rnd = seeded(77);
    const data: Walker[] = [];
    const mesh = new THREE.InstancedMesh(body, material, 26);
    const palette = [0xd9c7a1, 0x3b5b7a, 0x8a3b3b, 0x4d6d4a, 0xe2dccd, 0x2c2c33, 0xb5733a];
    for (let i = 0; i < 26; i += 1) {
      const r = routes[i % routes.length];
      data.push({ route: r, t: rnd(), speed: 0.9 + rnd() * 0.5, dir: rnd() < 0.5 ? 1 : -1 });
      mesh.setColorAt(i, new THREE.Color(palette[Math.floor(rnd() * palette.length)]));
    }
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.walkers = { mesh, data };
    this.track(body);
    this.updateWalkers(0);
  }

  private updateWalkers(delta: number): void {
    if (!this.walkers) return;
    const { mesh, data } = this.walkers;
    const matrix = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    data.forEach((w, i) => {
      const [x0, z0, x1, z1] = w.route;
      const length = Math.hypot(x1 - x0, z1 - z0);
      w.t += (w.dir * w.speed * delta) / length;
      if (w.t > 1 || w.t < 0) {
        w.dir *= -1;
        w.t = THREE.MathUtils.clamp(w.t, 0, 1);
      }
      const x = x0 + (x1 - x0) * w.t;
      const z = z0 + (z1 - z0) * w.t;
      const heading = Math.atan2(z1 - z0, x1 - x0) + (w.dir < 0 ? Math.PI : 0);
      q.setFromAxisAngle(up, -heading);
      const bob = Math.abs(Math.sin(this.clock * 6 + i)) * 0.04;
      matrix.compose(new THREE.Vector3(x, 0.12 + bob, z), q, new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------ public

  /** Called every frame: moves the traffic and the people. */
  update(delta: number): void {
    this.clock += delta;
    this.updateCars(delta);
    this.updateWalkers(delta);
  }

  /** Switches window glow, street lights and car lamps for the time of day. */
  setNight(state: NightState): void {
    const n = THREE.MathUtils.clamp(state.night, 0, 1);
    this.nightUniform.value = n;
    this.litUniform.value = 0.18 + 0.42 * n;
    this.lampHeads?.color.setRGB(0.35 + 5 * n, 0.33 + 3.6 * n, 0.3 + 1.8 * n);
    if (this.lampPools) this.lampPools.opacity = n * 0.55;
    this.carLights?.color.setScalar(0.7 + 2.6 * n);
  }

  dispose(): void {
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
    });
    this.disposables.forEach((d) => d.dispose());
    this.group.removeFromParent();
  }
}

interface CarState {
  s: number;
  speed: number;
  lane: number;
}

interface Walker {
  route: [number, number, number, number];
  t: number;
  speed: number;
  dir: number;
}

class PathSampler {
  readonly length: number;
  private readonly cumulative: number[] = [0];

  constructor(private readonly points: [number, number][]) {
    for (let i = 1; i < points.length; i += 1) {
      this.cumulative.push(this.cumulative[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    }
    this.length = this.cumulative[this.cumulative.length - 1];
  }

  at(s: number): { x: number; z: number; tx: number; tz: number } {
    let lo = 0;
    let hi = this.cumulative.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.cumulative[mid] <= s) lo = mid;
      else hi = mid;
    }
    const a = this.points[lo];
    const b = this.points[hi];
    const span = this.cumulative[hi] - this.cumulative[lo] || 1;
    const t = (s - this.cumulative[lo]) / span;
    const tx = (b[0] - a[0]) / span;
    const tz = (b[1] - a[1]) / span;
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, tx, tz };
  }
}
