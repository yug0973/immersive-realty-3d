import * as THREE from 'three';
import { Pano, PanoLibrary } from './panoAssets';
import { Point, Room, RoomId, TimeKey, findRoute, getRoom, neighboursOf } from './tourData';
import { angleDelta, directionFromAngles, headingBetween, sampleDepth, toWorld } from './projection';

const compositeVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** Cross-fades the photograph being left into the one being entered. */
const compositeFragment = /* glsl */ `
  uniform sampler2D uFrom;
  uniform sampler2D uTo;
  uniform float uMix;
  varying vec2 vUv;
  void main() {
    gl_FragColor = vec4(mix(texture2D(uFrom, vUv).rgb, texture2D(uTo, vUv).rgb, uMix), 1.0);
  }
`;

export interface Marker {
  id: RoomId;
  /** Screen position in CSS pixels. */
  x: number;
  y: number;
  visible: boolean;
  /** True when the marker sits on the floor of the destination, false when it marks a doorway. */
  onFloor: boolean;
  distance: number;
}

export interface FrameInfo {
  room: RoomId;
  position: Point;
  heading: number;
  moving: boolean;
  markers: Marker[];
}

export interface EngineCallbacks {
  onFrame: (info: FrameInfo) => void;
  onRoomChange: (room: RoomId) => void;
  onBusyChange: (busy: boolean) => void;
  onUserLook: () => void;
  onError: (message: string) => void;
}

/** A short push out of one photograph and into the next, cross-fading between them. */
interface Motion {
  from: Pano;
  to: Pano;
  origin: Room;
  target: Room;
  /** Camera offsets: where the old view drifts to, and where the new view starts from. */
  push: THREE.Vector3;
  pull: THREE.Vector3;
  duration: number;
  elapsed: number;
  startYaw: number;
  travelYaw: number;
  endYaw: number;
  moving: boolean;
  done: () => void;
}

const MIN_FOV = 38;
const MAX_FOV = 96;
/** How far the camera travels inside each photograph. Short, so depth parallax never smears. */
const DOLLY_METRES = 0.6;
const smooth = (t: number) => t * t * (3 - 2 * t);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class PanoEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  private readonly library: PanoLibrary;
  private readonly targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly composite: THREE.ShaderMaterial;
  private readonly compositeScene = new THREE.Scene();
  private readonly compositeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.PlaneGeometry;
  private readonly resizeObserver: ResizeObserver;
  private readonly reducedMotion: boolean;

  private room: Room;
  private time: TimeKey;
  private current: Pano | null = null;
  private motion: Motion | null = null;
  private busy = false;
  private disposed = false;
  private frameHandle = 0;
  private lastFrame = 0;

  private yaw = 0;
  private pitch = -0.03;
  private yawVelocity = 0;
  private pitchVelocity = 0;
  private fov = 65;
  private targetFov = 65;
  private autoRotate = 0;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinchDistance = 0;
  private gyroOffset: number | null = null;
  private gyroQuaternion: THREE.Quaternion | null = null;
  private viewport = { width: 1, height: 1 };

  constructor(
    private readonly host: HTMLElement,
    start: RoomId,
    time: TimeKey,
    private readonly callbacks: EngineCallbacks,
  ) {
    this.room = getRoom(start);
    this.time = time;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    const canvas = this.renderer.domElement;
    canvas.className = 'tour-canvas';
    canvas.setAttribute('aria-label', 'Interactive 360 degree view of the residence. Drag to look around.');
    canvas.tabIndex = 0;
    host.appendChild(canvas);

    const compact = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.library = new PanoLibrary(this.renderer, compact ? 4 : 8);

    const options = { depthBuffer: true, samples: 4 };
    this.targets = [new THREE.WebGLRenderTarget(1, 1, options), new THREE.WebGLRenderTarget(1, 1, options)];
    this.composite = new THREE.ShaderMaterial({
      uniforms: {
        uFrom: { value: this.targets[0].texture },
        uTo: { value: this.targets[1].texture },
        uMix: { value: 0 },
      },
      vertexShader: compositeVertex,
      fragmentShader: compositeFragment,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.PlaneGeometry(2, 2);
    this.compositeScene.add(new THREE.Mesh(this.quad, this.composite));

    this.camera.rotation.order = 'YXZ';
    this.yaw = headingBetween(this.room.position, this.room.lookAt);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.fov = this.targetFov = this.restingFov();
  }

  /** Loads the first panorama and starts rendering. */
  async start(): Promise<void> {
    this.current = await this.library.load(this.room.id, this.time);
    if (this.disposed) return;
    this.library.pin([this.current.key]);
    this.lastFrame = performance.now();
    this.frameHandle = requestAnimationFrame(this.tick);
    this.callbacks.onRoomChange(this.room.id);
    this.preloadNeighbours();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.resizeObserver.disconnect();
    this.disableGyro();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerUp);
    canvas.removeEventListener('wheel', this.onWheel);
    this.library.dispose();
    this.targets.forEach((target) => target.dispose());
    this.composite.dispose();
    this.quad.dispose();
    this.renderer.dispose();
    canvas.remove();
  }

  /** Moves to another viewpoint, facing the way a visitor would arrive through the doorways. */
  async goTo(id: RoomId): Promise<void> {
    if (this.busy || !this.current || id === this.room.id) return;
    const route = findRoute(this.room.id, id);
    if (route.length === 0) return;
    this.setBusy(true);
    try {
      const next = getRoom(id);
      const pano = await this.library.load(next.id, this.time);
      if (this.disposed) return;
      const lastHop = route[route.length - 1];
      const firstStop: Point = route[0].via[0] ?? getRoom(route[0].id).position;
      const lastStop: Point =
        lastHop.via[lastHop.via.length - 1] ??
        (route.length > 1 ? getRoom(route[route.length - 2].id).position : this.room.position);
      await this.move(pano, next, {
        leaving: headingBetween(this.room.position, firstStop),
        arriving: headingBetween(lastStop, next.position),
      });
    } catch (error) {
      this.report(error);
    } finally {
      this.setBusy(false);
      this.preloadNeighbours();
    }
  }

  /** Cross-fades the current view to another time of day. Resolves true once the new view is showing. */
  async setTime(time: TimeKey): Promise<boolean> {
    if (this.busy || !this.current || time === this.time) return false;
    this.setBusy(true);
    try {
      const pano = await this.library.load(this.room.id, time);
      if (this.disposed) return false;
      this.time = time;
      await this.move(pano, this.room, null);
      return true;
    } catch (error) {
      this.report(error);
      return false;
    } finally {
      this.setBusy(false);
      this.preloadNeighbours();
    }
  }

  /** Slow cinematic pan, in radians per second. Zero stops it. */
  setAutoRotate(speed: number): void {
    this.autoRotate = this.reducedMotion ? 0 : speed;
  }

  zoomBy(degrees: number): void {
    this.targetFov = THREE.MathUtils.clamp(this.targetFov + degrees, MIN_FOV, MAX_FOV);
  }

  lookBy(yawRadians: number, pitchRadians = 0): void {
    this.yawVelocity += yawRadians * 6;
    this.pitchVelocity += pitchRadians * 6;
  }

  /** Moves to whichever connected room lies closest to the viewing direction (or behind, for -1). */
  step(direction: 1 | -1): void {
    const heading = direction === 1 ? this.yaw : this.yaw + Math.PI;
    let best: { id: RoomId; error: number } | null = null;
    for (const hop of neighboursOf(this.room.id)) {
      const first = hop.via[0] ?? getRoom(hop.id).position;
      const error = Math.abs(angleDelta(heading, headingBetween(this.room.position, first)));
      if (!best || error < best.error) best = { id: hop.id, error };
    }
    if (best && best.error < Math.PI * 0.45) void this.goTo(best.id);
  }

  /** Lets a phone's motion sensors steer the view. Resolves false if permission or sensors are missing. */
  async enableGyro(): Promise<boolean> {
    const Orientation = window.DeviceOrientationEvent as
      | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<PermissionState> })
      | undefined;
    if (!Orientation) return false;
    if (Orientation.requestPermission) {
      const state = await Orientation.requestPermission().catch(() => 'denied' as const);
      if (state !== 'granted') return false;
    }
    this.gyroOffset = null;
    window.addEventListener('deviceorientation', this.onOrientation);
    return true;
  }

  disableGyro(): void {
    window.removeEventListener('deviceorientation', this.onOrientation);
    if (this.gyroQuaternion) {
      const euler = new THREE.Euler().setFromQuaternion(this.gyroQuaternion, 'YXZ');
      this.yaw = -euler.y;
      this.pitch = THREE.MathUtils.clamp(euler.x, -1.35, 1.35);
    }
    this.gyroQuaternion = null;
  }

  private setBusy(busy: boolean): void {
    this.busy = busy;
    this.callbacks.onBusyChange(busy);
  }

  private report(error: unknown): void {
    if (this.disposed) return;
    console.error(error);
    this.callbacks.onError('That view could not be loaded. Check your connection and try again.');
  }

  private preloadNeighbours(): void {
    if (this.disposed) return;
    for (const hop of neighboursOf(this.room.id)) {
      void this.library.load(hop.id, this.time).catch(() => undefined);
    }
  }

  private move(to: Pano, target: Room, travel: { leaving: number; arriving: number } | null): Promise<void> {
    const from = this.current as Pano;
    this.library.pin([from.key, to.key]);
    this.yawVelocity = 0;
    this.pitchVelocity = 0;

    const reach = travel && !this.reducedMotion ? DOLLY_METRES : 0;
    const push = directionFromAngles(travel?.leaving ?? 0, 0).multiplyScalar(reach);
    const pull = directionFromAngles(travel?.arriving ?? 0, 0).multiplyScalar(-reach);
    if (travel) this.targetFov = this.restingFov();

    return new Promise((resolve) => {
      this.motion = {
        from,
        to,
        origin: this.room,
        target,
        push,
        pull,
        duration: this.reducedMotion ? 0.35 : travel ? 1.5 : 1.8,
        elapsed: 0,
        startYaw: this.yaw,
        travelYaw: travel?.leaving ?? this.yaw,
        endYaw: travel ? headingBetween(target.position, target.lookAt) : this.yaw,
        moving: travel !== null,
        done: resolve,
      };
    });
  }

  private readonly tick = (now: number): void => {
    if (this.disposed) return;
    this.frameHandle = requestAnimationFrame(this.tick);
    const delta = Math.min((now - this.lastFrame) / 1000, 0.1);
    this.lastFrame = now;
    if (!this.current) return;

    this.fov += (this.targetFov - this.fov) * Math.min(delta * 8, 1);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();

    if (this.motion) this.renderMotion(this.motion, delta);
    else this.renderStill(delta);

    this.emitFrame();
  };

  private applyOrientation(): void {
    if (this.gyroQuaternion) {
      this.camera.quaternion.copy(this.gyroQuaternion);
      const euler = new THREE.Euler().setFromQuaternion(this.gyroQuaternion, 'YXZ');
      this.yaw = -euler.y;
      this.pitch = euler.x;
    } else {
      this.camera.rotation.set(this.pitch, -this.yaw, 0);
    }
    this.camera.updateMatrixWorld();
  }

  private renderStill(delta: number): void {
    if (this.pointers.size === 0) {
      this.yaw += this.yawVelocity * delta + this.autoRotate * delta;
      this.pitch += this.pitchVelocity * delta;
      const damping = Math.exp(-delta * 5);
      this.yawVelocity *= damping;
      this.pitchVelocity *= damping;
    }
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.35, 1.35);
    this.camera.position.copy(toWorld(this.room.position));
    this.applyOrientation();

    this.renderer.setRenderTarget(null);
    this.renderer.render((this.current as Pano).scene, this.camera);
  }

  private renderMotion(motion: Motion, delta: number): void {
    motion.elapsed += delta;
    const t = Math.min(motion.elapsed / motion.duration, 1);
    const eased = easeInOut(t);

    if (motion.moving) {
      const turnIn = smooth(Math.min(t / 0.45, 1));
      const turnOut = smooth(THREE.MathUtils.clamp((t - 0.45) / 0.55, 0, 1));
      const heading = motion.startYaw + angleDelta(motion.startYaw, motion.travelYaw) * turnIn;
      this.yaw = heading + angleDelta(heading, motion.endYaw) * turnOut;
      this.pitch += (-0.03 - this.pitch) * Math.min(delta * 3, 1);
    }

    const mix = smooth(motion.moving ? THREE.MathUtils.clamp((t - 0.25) / 0.5, 0, 1) : t);
    const origin = toWorld(motion.origin.position);
    const destination = toWorld(motion.target.position);

    this.camera.position.copy(origin).addScaledVector(motion.push, eased);
    this.applyOrientation();
    this.renderer.setRenderTarget(this.targets[0]);
    this.renderer.render(motion.from.scene, this.camera);

    this.camera.position.copy(destination).addScaledVector(motion.pull, 1 - eased);
    this.camera.updateMatrixWorld();
    this.renderer.setRenderTarget(this.targets[1]);
    this.renderer.render(motion.to.scene, this.camera);

    this.composite.uniforms.uMix.value = mix;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.compositeScene, this.compositeCamera);

    // The floor-plan dot travels smoothly between the two viewpoints.
    this.camera.position.lerpVectors(origin, destination, eased);

    if (t >= 1) {
      this.motion = null;
      this.current = motion.to;
      this.room = motion.target;
      this.library.pin([motion.to.key]);
      this.callbacks.onRoomChange(this.room.id);
      motion.done();
    }
  }

  private emitFrame(): void {
    const markers: Marker[] = [];
    if (!this.motion && this.current) {
      const origin = toWorld(this.room.position);
      const probe = new THREE.Vector3();
      for (const hop of neighboursOf(this.room.id)) {
        const destination = getRoom(hop.id);
        let anchor = toWorld(destination.position, 0.05);
        probe.subVectors(anchor, origin);
        // If a wall hides the destination's floor, mark the doorway that leads there instead.
        let onFloor = sampleDepth(this.current.depth, probe) > probe.length() - 0.35;
        if (!onFloor) {
          anchor = toWorld(hop.via[0] ?? destination.position, 1.05);
          onFloor = false;
        }
        const distance = anchor.distanceTo(this.camera.position);
        const projected = anchor.clone().project(this.camera);
        const visible =
          projected.z < 1 && Math.abs(projected.x) < 0.96 && projected.y < 0.9 && projected.y > -1.15;
        markers.push({
          id: hop.id,
          x: (projected.x * 0.5 + 0.5) * this.viewport.width,
          // Rings for nearby floors would slide under the room bar, so they stop just above it.
          y: Math.min((-projected.y * 0.5 + 0.5) * this.viewport.height, this.viewport.height - 140),
          visible,
          onFloor,
          distance,
        });
      }
    }
    this.callbacks.onFrame({
      room: this.room.id,
      position: [this.camera.position.x, -this.camera.position.z],
      heading: this.yaw,
      moving: this.motion !== null,
      markers,
    });
  }

  private restingFov(): number {
    const aspect = this.viewport.width / this.viewport.height;
    return aspect >= 1.3 ? 65 : aspect >= 0.8 ? 74 : 88;
  }

  private resize(): void {
    const width = Math.max(this.host.clientWidth, 1);
    const height = Math.max(this.host.clientHeight, 1);
    this.viewport = { width, height };
    this.renderer.setSize(width, height, false);
    const ratio = this.renderer.getPixelRatio();
    this.targets.forEach((target) => target.setSize(Math.round(width * ratio), Math.round(height * ratio)));
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.yawVelocity = 0;
    this.pitchVelocity = 0;
    this.pinchDistance = 0;
    this.callbacks.onUserLook();
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;
    const next = { x: event.clientX, y: event.clientY };
    this.pointers.set(event.pointerId, next);

    if (this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchDistance > 0) this.zoomBy((this.pinchDistance - distance) * 0.12);
      this.pinchDistance = distance;
      return;
    }

    if (this.motion) return;
    const radiansPerPixel = THREE.MathUtils.degToRad(this.fov) / this.viewport.height;
    const yawStep = -(next.x - previous.x) * radiansPerPixel;
    const pitchStep = (next.y - previous.y) * radiansPerPixel;
    this.yaw += yawStep;
    this.pitch += pitchStep;
    this.yawVelocity = yawStep * 32;
    this.pitchVelocity = pitchStep * 32;
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    this.pinchDistance = 0;
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.zoomBy(event.deltaY * 0.03);
    this.callbacks.onUserLook();
  };

  private readonly onOrientation = (event: DeviceOrientationEvent): void => {
    if (event.alpha === null || event.beta === null || event.gamma === null) return;
    const { degToRad } = THREE.MathUtils;
    const screenAngle = degToRad(window.screen.orientation?.angle ?? 0);
    const euler = new THREE.Euler(degToRad(event.beta), degToRad(event.alpha), -degToRad(event.gamma), 'YXZ');
    const device = new THREE.Quaternion()
      .setFromEuler(euler)
      .multiply(new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -screenAngle));
    if (this.gyroOffset === null) {
      // Keep facing the same way at the moment motion control starts.
      const forward = directionFromAngles(0, 0).applyQuaternion(device);
      this.gyroOffset = this.yaw - Math.atan2(forward.x, -forward.z);
    }
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -this.gyroOffset);
    this.gyroQuaternion = turn.multiply(device);
  };
}
