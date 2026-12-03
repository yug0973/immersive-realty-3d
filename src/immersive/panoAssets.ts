import * as THREE from 'three';
import { RoomId, TimeKey, getRoom } from './tourData';
import { buildDepthGeometry, toWorld } from './projection';

const vertexShader = /* glsl */ `
  uniform vec3 uOrigin;
  varying vec3 vDirection;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vDirection = world.xyz - uOrigin;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * The panorama is projected per pixel from the capture point, so surfaces stay straight however the
 * mesh is tessellated. Mip-mapping is off, which also avoids a seam where longitude wraps around.
 */
const fragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uTexel;
  uniform float uSharpen;
  varying vec3 vDirection;
  const float PI = 3.141592653589793;
  // Catmull-Rom filtering: noticeably crisper than bilinear when the photograph is magnified on screen.
  vec3 photo(vec2 uv) {
    vec2 pos = uv / uTexel;
    vec2 base = floor(pos - 0.5) + 0.5;
    vec2 f = pos - base;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    vec2 w3 = f * f * (-0.5 + 0.5 * f);
    vec2 w12 = w1 + w2;
    vec2 a = (base - 1.0) * uTexel;
    vec2 b = (base + w2 / w12) * uTexel;
    vec2 c = (base + 2.0) * uTexel;
    vec3 sum = texture2D(uMap, vec2(a.x, a.y)).rgb * w0.x * w0.y
      + texture2D(uMap, vec2(b.x, a.y)).rgb * w12.x * w0.y
      + texture2D(uMap, vec2(c.x, a.y)).rgb * w3.x * w0.y
      + texture2D(uMap, vec2(a.x, b.y)).rgb * w0.x * w12.y
      + texture2D(uMap, vec2(b.x, b.y)).rgb * w12.x * w12.y
      + texture2D(uMap, vec2(c.x, b.y)).rgb * w3.x * w12.y
      + texture2D(uMap, vec2(a.x, c.y)).rgb * w0.x * w3.y
      + texture2D(uMap, vec2(b.x, c.y)).rgb * w12.x * w3.y
      + texture2D(uMap, vec2(c.x, c.y)).rgb * w3.x * w3.y;
    return clamp(sum, 0.0, 1.0);
  }
  void main() {
    vec3 d = normalize(vDirection);
    vec2 uv = vec2(atan(d.x, -d.z) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5);
    vec3 colour = photo(uv);
    // Frames from before the high resolution render are small; an unsharp mask restores some edge contrast.
    if (uSharpen > 0.0) {
      vec3 around = texture2D(uMap, uv + vec2(uTexel.x, 0.0)).rgb + texture2D(uMap, uv - vec2(uTexel.x, 0.0)).rgb
        + texture2D(uMap, uv + vec2(0.0, uTexel.y)).rgb + texture2D(uMap, uv - vec2(0.0, uTexel.y)).rgb;
      colour = clamp(colour + (colour - around * 0.25) * uSharpen, 0.0, 1.0);
    }
    gl_FragColor = vec4(colour, 1.0);
  }
`;

export interface Pano {
  key: string;
  scene: THREE.Scene;
  depth: Uint16Array;
  dispose: () => void;
}

export const panoKey = (room: RoomId, time: TimeKey): string => `${room}_${time}`;

/** Loads and caches panoramas, keeping only the most recently used ones in GPU memory. */
export class PanoLibrary {
  private readonly cache = new Map<string, Pano>();
  private readonly pending = new Map<string, Promise<Pano>>();
  private readonly depths = new Map<RoomId, Promise<Uint16Array>>();
  private readonly loader = new THREE.TextureLoader();
  private pinned = new Set<string>();
  private disposed = false;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly capacity: number,
  ) {}

  /** Panoramas that are on screen and must survive eviction. */
  pin(keys: readonly string[]): void {
    this.pinned = new Set(keys);
  }

  load(room: RoomId, time: TimeKey): Promise<Pano> {
    const key = panoKey(room, time);
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return Promise.resolve(cached);
    }
    const inFlight = this.pending.get(key);
    if (inFlight) return inFlight;

    const request = this.create(room, key).finally(() => this.pending.delete(key));
    this.pending.set(key, request);
    return request;
  }

  dispose(): void {
    this.disposed = true;
    this.cache.forEach((pano) => pano.dispose());
    this.cache.clear();
  }

  private loadDepth(room: RoomId): Promise<Uint16Array> {
    let request = this.depths.get(room);
    if (!request) {
      request = fetch(`/tour/depth/${room}.bin`)
        .then((response) => {
          if (!response.ok) throw new Error(`Depth map for ${room} failed (${response.status})`);
          return response.arrayBuffer();
        })
        .then((buffer) => new Uint16Array(buffer));
      request.catch(() => this.depths.delete(room));
      this.depths.set(room, request);
    }
    return request;
  }

  private async create(room: RoomId, key: string): Promise<Pano> {
    const [texture, depth] = await Promise.all([
      this.loader.loadAsync(`/tour/pano/${key}.jpg`),
      this.loadDepth(room),
    ]);
    if (this.disposed) {
      texture.dispose();
      throw new Error('Panorama library was disposed');
    }

    // The renders are already display-referred sRGB, so they are passed through untouched.
    texture.colorSpace = THREE.NoColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.wrapS = THREE.RepeatWrapping;
    this.renderer.initTexture(texture);

    const origin = toWorld(getRoom(room).position);
    const geometry = buildDepthGeometry(depth, origin);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: texture },
        uOrigin: { value: origin },
        uTexel: { value: new THREE.Vector2(1 / texture.image.width, 1 / texture.image.height) },
        // Only frames below the full 3072 px width are sharpened, so a higher resolution re-render is left alone.
        uSharpen: { value: texture.image.width < 3072 ? 0.7 : 0 },
      },
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);

    const pano: Pano = {
      key,
      scene,
      depth,
      dispose: () => {
        geometry.dispose();
        material.dispose();
        texture.dispose();
      },
    };
    this.cache.set(key, pano);
    this.evict();
    return pano;
  }

  private evict(): void {
    for (const [key, pano] of this.cache) {
      if (this.cache.size <= this.capacity) return;
      if (this.pinned.has(key)) continue;
      pano.dispose();
      this.cache.delete(key);
    }
  }
}
