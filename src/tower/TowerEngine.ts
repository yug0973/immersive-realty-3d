import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Architecture } from './Architecture';
import { Atmosphere, TimeOfDay } from './Atmosphere';
import { Locality, LocalityData } from './Locality';
import { applyBakedMaterials, createGlass, disposeTree, lightFloor } from './bakedMaterials';
import {
  ASSETS,
  EXPOSURE,
  LEVELS,
  PLATE_CENTRE,
  PLATE_SIZE,
  ROOM_LABELS,
  STOREY,
  floorBase,
} from './config';

export type Mode = 'loading' | 'tower' | 'moving' | 'floor';

export interface EngineCallbacks {
  onProgress: (fraction: number) => void;
  onMode: (mode: Mode, level: number | null) => void;
  onHover: (level: number | null) => void;
  onFurnishProgress: (fraction: number) => void;
  onError: (message: string) => void;
}

/** DOM elements the engine moves every frame, so React does not re-render at 60 fps. */
export interface Overlay {
  hoverTag: HTMLElement | null;
  rooms: Map<string, HTMLElement>;
}

const HOVER_SLIDE = 0.9;
const TOWER_TARGET = new THREE.Vector3(PLATE_CENTRE.x, floorBase(7), PLATE_CENTRE.z);

/** Glazing lines (Blender plan coordinates) where sheer curtains can hang, from tools/realtime. */
interface Facade {
  glazing: Array<[number, number, number, number]>;
}

interface Floor {
  level: number;
  /** The floor's own look from outside (lights, curtains, light furniture) and the open-floor look. */
  outside: THREE.Object3D[];
  restore: Array<() => void>;
  dress: Array<() => void>;
  slider: THREE.Group;
  plate: THREE.Group;
  ceiling: THREE.Object3D[];
  hitbox: THREE.Mesh;
  glow: THREE.MeshBasicMaterial;
  slide: number;
  slideVelocity: number;
  slideTarget: number;
  axis: THREE.Vector3;
}

interface Flight {
  fromPosition: THREE.Vector3;
  fromQuaternion: THREE.Quaternion;
  toPosition: THREE.Vector3;
  toQuaternion: THREE.Quaternion;
  via: THREE.Vector3 | null;
  duration: number;
  elapsed: number;
  done: () => void;
}

/** Small deterministic random generator, so each floor keeps the same look on every visit. */
const mulberry32 = (seed: number) => (): number => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const lookRotation = (from: THREE.Vector3, to: THREE.Vector3): THREE.Quaternion =>
  new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(from, to, new THREE.Vector3(0, 1, 0)));

export class TowerEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.12, 5000);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly controls: OrbitControls;
  private readonly loader = new GLTFLoader();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2(10, 10);
  private readonly resizeObserver: ResizeObserver;
  private readonly floors: Floor[] = [];
  private readonly tower = new THREE.Group();
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  private readonly atmosphere: Atmosphere;
  private locality: Locality | null = null;
  private architecture: Architecture | null = null;
  private reflections: THREE.Texture | null = null;
  private room: THREE.Texture | null = null;
  private facadeGlass: THREE.Material | null = null;
  private roomGlass: THREE.Material | null = null;
  private furnishLod: THREE.Object3D | null = null;
  private facade: Facade | null = null;
  private floorTemplate: THREE.Object3D | null = null;
  private furnish: THREE.Object3D | null = null;
  private furnishRequest: Promise<THREE.Object3D> | null = null;
  private mode: Mode = 'loading';
  private hovered: number | null = null;
  private selected: Floor | null = null;
  private flight: Flight | null = null;
  private reveal = 1;
  private overlay: Overlay = { hoverTag: null, rooms: new Map() };
  private frame = 0;
  private frameAverage = 0.016;
  private sinceAdapt = 0;
  private last = performance.now();
  private idle = 0;
  private disposed = false;
  private pointerDown = { x: 0, y: 0, at: 0 };
  private controlsTarget = TOWER_TARGET.clone();
  /** Floor highlighted from the residence list or by a tap, used when the pointer is not over a floor. */
  private pinned: number | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly callbacks: EngineCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1));
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = EXPOSURE;
    const canvas = this.renderer.domElement;
    canvas.className = 'tower-canvas';
    canvas.setAttribute('aria-label', 'Interactive 3D model of the tower. Drag to orbit, hover a floor, click to open it.');
    host.appendChild(canvas);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.6, 1.05);
    this.atmosphere = new Atmosphere(
      this.scene,
      this.renderer,
      this.bloom,
      () => this.locality,
      (previous, next) => this.swapReflections(previous, next),
    );
    this.composer.addPass(this.atmosphere.grade);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.scene.add(this.tower);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.55;
    this.controls.zoomSpeed = 0.7;
    this.controls.addEventListener('start', () => {
      this.idle = 0;
      this.controls.autoRotate = false;
    });
    this.setTowerLimits();
    this.camera.position.set(150, 120, 190);
    this.controls.target.copy(TOWER_TARGET);

    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('keydown', this.onKeyDown);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
  }

  // ------------------------------------------------------------------ public API

  bindOverlay(overlay: Overlay): void {
    this.overlay = overlay;
  }

  async start(): Promise<void> {
    const progress = [0, 0, 0, 0];
    const report = (slot: number) => (event: ProgressEvent) => {
      if (event.lengthComputable) progress[slot] = event.loaded / event.total;
      this.callbacks.onProgress(progress.reduce((a, b) => a + b, 0) / progress.length);
    };
    const textures = new THREE.TextureLoader();
    const json = <T,>(url: string): Promise<T | null> =>
      fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);
    const [lightmap, floor, tower, lod, facade, roomImage, locality, grass, plaza] = await Promise.all([
      textures.loadAsync(ASSETS.lightmap, report(1)),
      this.loader.loadAsync(ASSETS.floor, report(2)),
      this.loader.loadAsync(ASSETS.tower, report(3)).catch(() => null),
      this.loader.loadAsync(ASSETS.furnishLod).catch(() => null),
      json<Facade>(ASSETS.facade),
      textures.loadAsync(ASSETS.room).catch(() => null),
      json<LocalityData>(ASSETS.locality),
      textures.loadAsync(ASSETS.ground),
      textures.loadAsync(ASSETS.plaza),
      this.atmosphere.set('evening'),
    ]);
    if (this.disposed) return;
    this.callbacks.onProgress(1);

    if (locality) {
      this.locality = new Locality(locality, { grass, plaza }, this.renderer);
      this.scene.add(this.locality.group);
      this.atmosphere.refresh();
    }

    lightmap.colorSpace = THREE.SRGBColorSpace;
    lightmap.flipY = false;
    lightmap.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    if (roomImage) {
      roomImage.colorSpace = THREE.SRGBColorSpace;
      roomImage.mapping = THREE.EquirectangularReflectionMapping;
      this.room = roomImage;
    }
    // From outside, glass mostly reflects the sky; from inside a flat it is nearly clear.
    this.facadeGlass = createGlass(this.reflections, 0.3);
    this.roomGlass = createGlass(this.reflections, 0.9);
    const context = { lightmap, reflections: this.reflections, room: this.room };
    applyBakedMaterials(floor.scene, context, this.facadeGlass);
    this.floorTemplate = floor.scene;
    if (lod) {
      applyBakedMaterials(lod.scene, { lightmap: null, reflections: this.reflections }, this.facadeGlass);
      mergeByMaterial(lod.scene);
      this.furnishLod = lod.scene;
    }
    this.facade = facade;

    const architecture = new Architecture(this.reflections);
    architecture.setNight(this.atmosphere.night);
    this.architecture = architecture;
    if (this.furnishLod) architecture.clipOutsideSouthWall(this.furnishLod);

    let common: THREE.Object3D | null = null;
    if (tower) {
      applyBakedMaterials(tower.scene, { lightmap, reflections: this.reflections }, this.facadeGlass);
      const site = tower.scene.getObjectByName('Site');
      const cladding = tower.scene.getObjectByName('FloorCommon');
      if (cladding) common = architecture.restyleCommon(cladding);
      if (site) {
        this.thinNearTrees(site);
        this.tower.add(site);
        architecture.restyleSite(site);
      }
    }
    for (let level = 1; level <= LEVELS; level += 1) this.floors.push(this.buildFloor(level, common));

    this.tower.add(architecture.crown());
    this.renderer.compile(this.scene, this.camera);
    this.tower.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh && !/tree|shrub|plant|Tree|Avenue|Hedge|Bush|VB_Emit/.test(mesh.name)) mesh.castShadow = true;
    });
    this.renderer.shadowMap.needsUpdate = true;
    this.setMode('tower', null);
    this.frame = requestAnimationFrame(this.tick);
    await this.fly(new THREE.Vector3(68, 33, 84), TOWER_TARGET, this.reducedMotion ? 0.01 : 4.2);
    this.controls.autoRotate = !this.reducedMotion;
    this.controls.autoRotateSpeed = 0.35;
    // Fetch the furniture while the visitor looks at the tower, so opening a floor is instant.
    void this.loadFurnish().catch(() => undefined);
  }

  /** Switches the sky, lighting and window glow to day, evening or night. Resolves false if superseded. */
  async setTimeOfDay(time: TimeOfDay): Promise<boolean> {
    const applied = await this.atmosphere.set(time);
    if (applied) this.architecture?.setNight(this.atmosphere.night);
    return applied;
  }

  /** Points every material that reflects the sky at the new sky's reflection map. */
  private swapReflections(previous: THREE.Texture | null, next: THREE.Texture): void {
    this.reflections = next;
    const visit = (root: THREE.Object3D | null) =>
      root?.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => {
          const material = m as THREE.MeshStandardMaterial;
          if (material.envMap && (material.envMap === previous || material.envMap === this.reflections)) material.envMap = next;
        });
      });
    visit(this.scene);
    visit(this.floorTemplate);
    visit(this.furnish);
    visit(this.furnishLod);
    for (const glass of [this.facadeGlass, this.roomGlass]) {
      if (glass) (glass as THREE.MeshPhysicalMaterial).envMap = next;
    }
  }

  /** Stops rendering while another full-screen experience covers the tower, and resumes afterwards. */
  setPaused(paused: boolean): void {
    if (this.disposed) return;
    if (paused) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    } else if (!this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('keydown', this.onKeyDown);
    // Put every floor back in its tower-view state so the per-floor materials are in the tree,
    // then free the template that still holds the shared baked materials used inside.
    this.floors.forEach((floor) => floor.dress.forEach((apply) => apply()));
    disposeTree(this.scene);
    if (this.floorTemplate) disposeTree(this.floorTemplate);
    this.locality?.dispose();
    this.atmosphere.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    canvas.remove();
  }

  /** Slides a floor out of the tower and shows the furnished residence inside it. */
  async openFloor(level: number): Promise<void> {
    if (this.mode !== 'tower') return;
    const floor = this.floors[level - 1];
    this.selected = floor;
    this.pinned = null;
    this.setHover(null);
    this.setMode('moving', level);
    this.controls.autoRotate = false;

    floor.axis.copy(this.facadeTowardCamera());
    const distance = Math.abs(floor.axis.x) > 0.5 ? PLATE_SIZE.x + 6 : PLATE_SIZE.z + 8;
    floor.slideTarget = distance;
    floor.ceiling.forEach((c) => (c.visible = false));
    floor.hitbox.visible = false;
    floor.restore.forEach((f) => f());

    const furnish = this.loadFurnish().catch(() => null);
    const centre = this.plateCentreWorld(floor, distance);
    const view = centre.clone().addScaledVector(floor.axis, 22).add(new THREE.Vector3(0, 21, 0));
    view.addScaledVector(new THREE.Vector3(-floor.axis.z, 0, floor.axis.x), 10);
    await this.fly(view, centre, 2.3);
    const model = await furnish;
    if (this.disposed || this.selected !== floor) return;
    if (model) {
      floor.plate.add(model);
      model.visible = true;
      this.reveal = this.reducedMotion ? 1 : 0;
    }
    this.controls.target.copy(centre);
    this.setFloorLimits();
    this.setMode('floor', level);
  }

  /** Puts the open floor back and returns to the tower view. */
  async closeFloor(): Promise<void> {
    const floor = this.selected;
    if (!floor || this.mode !== 'floor') return;
    this.setMode('moving', floor.level);
    this.controls.enabled = true;
    floor.slideTarget = 0;
    if (this.furnish) this.furnish.visible = false;
    floor.ceiling.forEach((c) => (c.visible = true));
    floor.hitbox.visible = true;
    floor.dress.forEach((f) => f());
    this.selected = null;
    const back = TOWER_TARGET.clone().add(this.facadeTowardCamera().multiplyScalar(110)).add(new THREE.Vector3(0, 24, 0));
    this.setTowerLimits();
    await this.fly(back, TOWER_TARGET, 2.2);
    this.controls.target.copy(TOWER_TARGET);
    this.setMode('tower', null);
  }

  // ------------------------------------------------------------------ building the scene

  private buildFloor(level: number, common: THREE.Object3D | null): Floor {
    const slider = new THREE.Group();
    const plate = new THREE.Group();
    plate.position.y = floorBase(level);
    slider.add(plate);
    this.tower.add(slider);

    const shell = (this.floorTemplate as THREE.Object3D).clone(true);
    plate.add(shell);
    if (common) plate.add(common.clone(true));
    if (this.architecture) plate.add(this.architecture.storey(mulberry32(level * 104729)));
    const ceiling: THREE.Object3D[] = [];
    shell.traverse((o) => {
      if (/LM_Ceiling/.test(o.name)) ceiling.push(o);
    });

    // Each flat looks different from outside: lamps on or off, curtains drawn to different widths,
    // and a light version of the furniture behind the glass so no floor reads as an empty shell.
    const random = mulberry32(level * 7919);
    const lit = random() < 0.62;
    const outside: THREE.Object3D[] = [];
    const meshes: THREE.Mesh[] = [];
    shell.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const baked = meshes.map((m) => m.material);
    const glassMeshes = meshes.filter((m) => /GL_/.test(m.name));
    if (this.furnishLod) {
      const furniture = this.furnishLod.clone(true);
      furniture.name = 'LightFurniture';
      plate.add(furniture);
      outside.push(furniture);
    }
    const curtains = this.buildCurtains(random, lit);
    if (curtains) {
      plate.add(curtains);
      outside.push(curtains);
    }
    lightFloor(shell, lit ? 1.08 : 0.5, new THREE.Color(1.1, 0.95, 0.78));
    outside.forEach((o) => lightFloor(o, lit ? 1.08 : 0.5, new THREE.Color(1.1, 0.95, 0.78)));
    // Seen from outside, the plaster shell is far brighter than a real room behind glass at dusk
    // (it also carries the outward faces of the walls), so from the tower view it is dimmed to read
    // as interior depth instead of white panels. Inside, the full bake is restored.
    const wallShade = new Map<THREE.Material, THREE.Material>();
    const shadeWalls = (material: THREE.Material): THREE.Material => {
      let copy = wallShade.get(material);
      if (!copy) {
        const dim = (material as THREE.MeshBasicMaterial).clone();
        dim.color.multiplyScalar(lit ? 0.3 : 0.18);
        copy = dim;
        wallShade.set(material, copy);
      }
      return copy;
    };
    const varied = meshes.map((m) => {
      if (!/LM_Walls/.test(m.name)) return m.material;
      return Array.isArray(m.material) ? m.material.map(shadeWalls) : shadeWalls(m.material);
    });
    meshes.forEach((m, i) => (m.material = varied[i]));
    const restore = [
      () => {
        meshes.forEach((m, i) => (m.material = baked[i]));
        glassMeshes.forEach((m) => (m.material = this.roomGlass as THREE.Material));
        outside.forEach((o) => (o.visible = false));
      },
    ];
    const dress = [
      () => {
        meshes.forEach((m, i) => (m.material = varied[i]));
        outside.forEach((o) => (o.visible = true));
      },
    ];

    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(PLATE_SIZE.x + 1.2, STOREY - 0.05, PLATE_SIZE.z + 1.2),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitbox.position.set(PLATE_CENTRE.x, STOREY / 2 - 0.2, PLATE_CENTRE.z);
    hitbox.userData.level = level;
    plate.add(hitbox);

    // A thin band of light along the slab edge that brightens when the floor is hovered.
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 2.2), transparent: true, opacity: 0, depthWrite: false });
    const band = new THREE.Group();
    const w = PLATE_SIZE.x + 0.5;
    const d = PLATE_SIZE.z + 0.5;
    const t = 0.07;
    const pieces: Array<[number, number, number, number]> = [
      [w, t, 0, -d / 2],
      [w, t, 0, d / 2],
      [t, d, -w / 2, 0],
      [t, d, w / 2, 0],
    ];
    for (const [sx, sz, x, z] of pieces) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.07, sz), glow);
      bar.position.set(PLATE_CENTRE.x + x, -0.1, PLATE_CENTRE.z + z);
      band.add(bar);
    }
    plate.add(band);

    return {
      level, slider, plate, ceiling, hitbox, glow, outside, restore, dress,
      slide: 0, slideVelocity: 0, slideTarget: 0, axis: new THREE.Vector3(0, 0, -1),
    };
  }

  /** Sheer curtains just inside the glazing, drawn to a different width on every floor. */
  private buildCurtains(random: () => number, lit: boolean): THREE.Object3D | null {
    if (!this.facade) return null;
    const group = new THREE.Group();
    group.name = 'Curtains';
    const material = new THREE.MeshBasicMaterial({
      // Sheers glow amber when the lamps behind them are on; unlit ones read as soft grey linen.
      color: lit ? new THREE.Color(0.5, 0.33, 0.18) : new THREE.Color(0.15, 0.14, 0.13),
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const closedShare = random() * 0.7;
    for (const [x0, y0, x1, y1] of this.facade.glazing) {
      const length = Math.hypot(x1 - x0, y1 - y0);
      if (length < 1 || random() > 0.85) continue;
      const share = Math.min(1, closedShare + random() * 0.35);
      if (share < 0.12) continue;
      // Gathered on one side, like a real sheer pulled back.
      const width = length * share;
      const geometry = new THREE.PlaneGeometry(width, 2.95, Math.max(2, Math.round(width * 5)), 1);
      const position = geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < position.count; i += 1) position.setZ(i, Math.sin(position.getX(i) * 9) * 0.045);
      const panel = new THREE.Mesh(geometry, material);
      const t = random() < 0.5 ? width / 2 / length : 1 - width / 2 / length;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      panel.position.set(cx, 1.52, -cy);
      panel.rotation.y = Math.atan2(y1 - y0, x1 - x0);
      panel.renderOrder = 1;
      group.add(panel);
    }
    return group;
  }

  private loadFurnish(): Promise<THREE.Object3D> {
    if (this.furnish) return Promise.resolve(this.furnish);
    if (!this.furnishRequest) {
      this.furnishRequest = this.loader
        .loadAsync(ASSETS.furnish, (event) => {
          if (event.lengthComputable) this.callbacks.onFurnishProgress(event.loaded / event.total);
        })
        .then((gltf) => {
          applyBakedMaterials(gltf.scene, { lightmap: null, reflections: this.reflections, room: this.room }, this.roomGlass ?? undefined);
          gltf.scene.visible = false;
          this.furnish = gltf.scene;
          this.callbacks.onFurnishProgress(1);
          this.renderer.compile(gltf.scene, this.camera);
          return gltf.scene;
        })
        .catch((error) => {
          this.furnishRequest = null;
          this.callbacks.onError('The furniture could not be loaded. Check your connection and try again.');
          throw error;
        });
    }
    return this.furnishRequest;
  }

  // ------------------------------------------------------------------ helpers

  private setMode(mode: Mode, level: number | null): void {
    this.mode = mode;
    this.renderer.domElement.dataset.mode = mode;
    this.callbacks.onMode(mode, level);
  }

  private setHover(level: number | null): void {
    if (level === this.hovered) return;
    this.hovered = level;
    this.renderer.domElement.style.cursor = level ? 'pointer' : '';
    this.callbacks.onHover(level);
  }

  private setTowerLimits(): void {
    this.controls.minDistance = 55;
    this.controls.maxDistance = 230;
    this.controls.minPolarAngle = 0.25;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
  }

  private setFloorLimits(): void {
    this.controls.minDistance = 14;
    this.controls.maxDistance = 70;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = 1.35;
  }

  /** The facade axis (one of four) that points most directly at the camera. */
  private facadeTowardCamera(): THREE.Vector3 {
    const d = this.camera.position.clone().sub(TOWER_TARGET).setY(0);
    // The long faces are north and south; bias toward them so drawers clear the tower faster.
    return Math.abs(d.x) > Math.abs(d.z) * 1.25
      ? new THREE.Vector3(Math.sign(d.x), 0, 0)
      : new THREE.Vector3(0, 0, Math.sign(d.z) || -1);
  }

  private plateCentreWorld(floor: Floor, slide: number): THREE.Vector3 {
    return new THREE.Vector3(PLATE_CENTRE.x, floorBase(floor.level) + 0.8, PLATE_CENTRE.z).addScaledVector(floor.axis, slide);
  }

  private planToWorld(floor: Floor, x: number, y: number, height: number, slide: number): THREE.Vector3 {
    return new THREE.Vector3(x, floorBase(floor.level) + height, -y).addScaledVector(floor.axis, slide);
  }

  private fly(position: THREE.Vector3, target: THREE.Vector3, seconds: number, via: THREE.Vector3 | null = null): Promise<void> {
    return new Promise((resolve) => {
      this.flight?.done();
      this.flight = {
        fromPosition: this.camera.position.clone(),
        fromQuaternion: this.camera.quaternion.clone(),
        toPosition: position.clone(),
        toQuaternion: lookRotation(position, target),
        via,
        duration: this.reducedMotion ? 0.01 : seconds,
        elapsed: 0,
        done: resolve,
      };
      this.controls.enabled = false;
      this.controlsTarget = target.clone();
    });
  }

  /**
   * The tower file carries hundreds of thousands of triangles of detailed trees across the whole site. The
   * neighbourhood supplies trees beyond the plot, so only the ones close to the building keep their detail.
   */
  private thinNearTrees(root: THREE.Object3D): void {
    const keep = 70;
    const world = new THREE.Vector3();
    root.updateMatrixWorld(true);
    root.traverse((object) => {
      if (!/_near/.test(object.name)) return;
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.getWorldPosition(world);
      if (Math.hypot(world.x - PLATE_CENTRE.x, world.z - PLATE_CENTRE.z) > keep) mesh.visible = false;
    });
  }

  /** Draw-call and triangle counts for the last frame, for performance checks. */
  stats(): { calls: number; triangles: number; geometries: number; textures: number; pixelRatio: number; gpu: string } {
    const { render, memory } = this.renderer.info;
    return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, pixelRatio: this.renderer.getPixelRatio(), gpu: this.gpuName() };
  }

  private gpuName(): string {
    const gl = this.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  }

  /** Lowers the render resolution when frames run slow, and raises it again when there is headroom. */
  private adaptQuality(delta: number): void {
    this.frameAverage += (delta - this.frameAverage) * 0.06;
    this.sinceAdapt += delta;
    if (this.sinceAdapt < 1.0) return;
    const ratio = this.renderer.getPixelRatio();
    let next = ratio;
    if (this.frameAverage > 0.034 && ratio > 0.5) next = Math.max(0.5, ratio * 0.8);
    else if (this.frameAverage < 0.015 && ratio < Math.min(window.devicePixelRatio, 1.75)) next = Math.min(window.devicePixelRatio, 1.75, ratio * 1.08);
    this.sinceAdapt = 0;
    if (Math.abs(next - ratio) < 0.01) return;
    this.renderer.setPixelRatio(next);
    this.resize();
  }

  private resize(): void {
    const width = Math.max(this.host.clientWidth, 1);
    const height = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.bloom.resolution.set(width / 2, height / 2);
    this.camera.aspect = width / height;
    // Portrait screens need a wider lens to fit the tower.
    this.camera.fov = this.camera.aspect < 0.8 ? 58 : this.camera.aspect < 1.2 ? 46 : 38;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ frame loop

  private readonly tick = (now: number): void => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.tick);
    const delta = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;

    this.updateFlight(delta);
    this.updateFloors(delta);
    this.locality?.update(delta);
    if (!this.flight) this.controls.update(delta);

    if (this.mode === 'tower' && !this.flight) {
      this.idle += delta;
      if (this.idle > 8 && !this.reducedMotion) this.controls.autoRotate = true;
      this.updateHover();
    }
    if (this.furnish?.visible && this.reveal < 1) {
      this.reveal = Math.min(this.reveal + delta / 1.4, 1);
      this.furnish.scale.y = Math.max(easeInOut(this.reveal), 0.001);
    }
    this.adaptQuality(delta);
    this.renderer.info.reset();
    this.composer.render(delta);
    this.updateOverlay();
  };

  private updateFlight(delta: number): void {
    const flight = this.flight;
    if (!flight) return;
    flight.elapsed += delta;
    const t = Math.min(flight.elapsed / flight.duration, 1);
    const e = easeInOut(t);
    if (flight.via) {
      // Quadratic curve through `via`, so the camera passes through the terrace opening.
      const a = flight.fromPosition.clone().lerp(flight.via, e);
      const b = flight.via.clone().lerp(flight.toPosition, e);
      this.camera.position.copy(a.lerp(b, e));
    } else {
      this.camera.position.lerpVectors(flight.fromPosition, flight.toPosition, e);
    }
    this.camera.quaternion.slerpQuaternions(flight.fromQuaternion, flight.toQuaternion, e);
    if (t >= 1) {
      this.flight = null;
      this.controls.target.copy(this.controlsTarget);
      this.controls.enabled = true;
      flight.done();
    }
  }

  private updateFloors(delta: number): void {
    const stiffness = 26;
    const damping = 2 * Math.sqrt(stiffness);
    for (const floor of this.floors) {
      const hover = this.mode === 'tower' && this.hovered === floor.level ? HOVER_SLIDE : 0;
      if (this.mode === 'tower' && floor !== this.selected) {
        floor.axis.copy(this.facadeTowardCamera());
        floor.slideTarget = hover;
      }
      const acceleration = stiffness * (floor.slideTarget - floor.slide) - damping * floor.slideVelocity;
      floor.slideVelocity += acceleration * delta;
      floor.slide += floor.slideVelocity * delta;
      if (Math.abs(floor.slideTarget - floor.slide) < 0.001 && Math.abs(floor.slideVelocity) < 0.001) {
        floor.slide = floor.slideTarget;
        floor.slideVelocity = 0;
      }
      floor.slider.position.copy(floor.axis).multiplyScalar(floor.slide);
      const glowTarget = hover > 0 ? 1 : floor === this.selected ? 0.6 : 0;
      floor.glow.opacity += (glowTarget - floor.glow.opacity) * Math.min(delta * 8, 1);
    }
  }

  private updateHover(): void {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.floors.map((f) => f.hitbox), false)[0];
    this.setHover(hit ? (hit.object.userData.level as number) : this.pinned);
  }

  private project(point: THREE.Vector3, element: HTMLElement, visible: boolean): void {
    const p = point.clone().project(this.camera);
    const onScreen = visible && p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05;
    element.dataset.visible = String(onScreen);
    if (!onScreen) return;
    let x = (p.x * 0.5 + 0.5) * this.host.clientWidth;
    let y = (-p.y * 0.5 + 0.5) * this.host.clientHeight;
    if (element === this.overlay.hoverTag) {
      // Keep the floor's tag fully on screen, even on narrow phones.
      x = Math.min(x, this.host.clientWidth - element.offsetWidth - 26);
      y = THREE.MathUtils.clamp(y, 96, this.host.clientHeight - element.offsetHeight - 150);
    }
    element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  }

  private updateOverlay(): void {
    const { hoverTag, rooms } = this.overlay;
    if (hoverTag) {
      const floor = this.hovered ? this.floors[this.hovered - 1] : null;
      if (floor) {
        // Anchor the tag to the floor's corner nearest the right of the screen.
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).setY(0).normalize();
        const corner = this.plateCentreWorld(floor, floor.slide).addScaledVector(right, PLATE_SIZE.x / 2 + 1).add(new THREE.Vector3(0, 0.9, 0));
        this.project(corner, hoverTag, this.mode === 'tower');
      } else hoverTag.dataset.visible = 'false';
    }
    const floor = this.selected;
    for (const room of ROOM_LABELS) {
      const element = rooms.get(room.name);
      if (!element) continue;
      if (!floor || this.mode !== 'floor') {
        element.dataset.visible = 'false';
        continue;
      }
      this.project(this.planToWorld(floor, room.at[0], room.at[1], 1.1, floor.slide), element, true);
    }
  }

  // ------------------------------------------------------------------ input

  private readonly onPointerMove = (event: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  };

  private readonly onPointerLeave = (): void => {
    this.pointer.set(10, 10);
    if (this.mode === 'tower') this.setHover(null);
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    this.pointerDown = { x: event.clientX, y: event.clientY, at: performance.now() };
    this.onPointerMove(event);
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const moved = Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y);
    if (moved > 6 || this.mode !== 'tower' || this.flight) return;
    this.onPointerMove(event);
    this.updateHover();
    // On touch screens a tap selects the floor and the page offers to open it; a mouse click opens it.
    if (event.pointerType === 'touch') {
      this.pinned = this.hovered;
      this.callbacks.onHover(this.hovered);
      return;
    }
    if (this.hovered) void this.openFloor(this.hovered);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    if (this.mode === 'floor') void this.closeFloor();
  };

  /** Hover state for touch screens, where there is no pointer to hover with. */
  previewLevel(level: number | null): void {
    this.pinned = level;
    if (this.mode === 'tower') this.setHover(level);
  }
}

const averageColour = (() => {
  const cache = new Map<THREE.Texture, THREE.Color>();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  return (texture: THREE.Texture | null): THREE.Color => {
    if (!texture) return new THREE.Color(1, 1, 1);
    let found = cache.get(texture);
    if (!found) {
      found = new THREE.Color(0.55, 0.52, 0.48);
      try {
        context.clearRect(0, 0, 1, 1);
        context.drawImage(texture.image as CanvasImageSource, 0, 0, 1, 1);
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
        found.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
      } catch {
        /* keep the neutral fallback */
      }
      cache.set(texture, found);
    }
    return found;
  };
})();

/**
 * The furnished-floor preview is only ever seen through glass from far away, so textures cannot be told apart.
 * Every plain piece is therefore fused into one vertex-coloured mesh (a single draw call per floor instead of
 * about a hundred). Pieces with cut-outs, transparency, glow or reflections keep their own material.
 */
function mergeByMaterial(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const plain = Object.getPrototypeOf(new THREE.MeshBasicMaterial()).onBeforeCompile ?? THREE.Material.prototype.onBeforeCompile;
  const pieces: THREE.BufferGeometry[] = [];
  const sources: THREE.Mesh[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || Array.isArray(mesh.material)) return;
    const material = mesh.material as THREE.MeshBasicMaterial;
    const position = mesh.geometry.getAttribute('position');
    const light = mesh.geometry.getAttribute('color');
    if (!material.isMeshBasicMaterial || !light || !position || !material.vertexColors) return;
    if (material.transparent || material.alphaTest > 0 || material.onBeforeCompile !== plain) return;
    const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const tint = averageColour(material.map).clone().multiply(material.color);
    const count = source.getAttribute('position').count;
    const colour = new Float32Array(count * 3);
    const baked = source.getAttribute('color');
    for (let i = 0; i < count; i += 1) {
      colour[i * 3] = baked.getX(i) * tint.r;
      colour[i * 3 + 1] = baked.getY(i) * tint.g;
      colour[i * 3 + 2] = baked.getZ(i) * tint.b;
    }
    const piece = new THREE.BufferGeometry();
    piece.setAttribute('position', source.getAttribute('position'));
    piece.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    piece.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
    pieces.push(piece);
    sources.push(mesh);
  });
  if (pieces.length < 2) return;
  const merged = mergeGeometries(pieces);
  if (!merged) return;
  sources.forEach((mesh) => {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  });
  const fused = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ name: 'FurnitureLod', vertexColors: true, side: THREE.DoubleSide }));
  fused.name = 'VB_FurnitureLod';
  root.add(fused);
}
