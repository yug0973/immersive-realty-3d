import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { Locality } from './Locality';
import { asset } from './config';

export type TimeOfDay = 'day' | 'evening' | 'night';

export const TIMES_OF_DAY: readonly TimeOfDay[] = ['day', 'evening', 'night'];

interface Look {
  sky: string;
  /** Multiplies the sky picture; also drives the fog so the horizon blends into the ground. */
  skyIntensity: number;
  horizon: [number, number, number];
  fogDensity: number;
  sun: { dir: [number, number, number]; colour: [number, number, number]; intensity: number };
  hemi: { sky: [number, number, number]; ground: [number, number, number]; intensity: number };
  /** Colour grade of the whole frame: the baked tower was lit for the evening, so day and night re-balance it. */
  gain: [number, number, number];
  /** Pixels brighter than this keep their value, so lit windows and street lights still glow at night. */
  keep: [number, number];
  exposure: number;
  night: number;
  bloom: number;
  reflection: number;
}

const LOOKS: Record<TimeOfDay, Look> = {
  day: {
    sky: 'sky_day.jpg',
    skyIntensity: 1.35,
    horizon: [0.6, 0.67, 0.75],
    fogDensity: 0.00034,
    sun: { dir: [0.5206, 0.7652, 0.3788], colour: [1, 0.95, 0.86], intensity: 3.4 },
    hemi: { sky: [0.62, 0.74, 0.95], ground: [0.45, 0.4, 0.32], intensity: 0.85 },
    gain: [0.9, 1.02, 1.2],
    keep: [9, 10],
    exposure: 1.18,
    night: 0,
    bloom: 0.2,
    reflection: 1.1,
  },
  evening: {
    sky: 'sky_evening.jpg',
    skyIntensity: 1.25,
    horizon: [0.65, 0.56, 0.43],
    fogDensity: 0.00034,
    sun: { dir: [0.8058, 0.1072, 0.5824], colour: [1, 0.64, 0.38], intensity: 4.2 },
    hemi: { sky: [0.5, 0.56, 0.75], ground: [0.42, 0.34, 0.26], intensity: 0.55 },
    gain: [1, 0.98, 0.97],
    keep: [9, 10],
    exposure: 1.08,
    night: 0.18,
    bloom: 0.32,
    reflection: 1,
  },
  night: {
    sky: 'sky_night.jpg',
    skyIntensity: 0.32,
    horizon: [0.25, 0.29, 0.29],
    fogDensity: 0.0006,
    sun: { dir: [-0.35, 0.72, -0.5], colour: [0.55, 0.65, 1], intensity: 0.55 },
    hemi: { sky: [0.16, 0.22, 0.42], ground: [0.1, 0.1, 0.14], intensity: 0.8 },
    gain: [0.2, 0.27, 0.46],
    keep: [1.8, 3.6],
    exposure: 1.35,
    night: 1,
    bloom: 0.7,
    reflection: 0.3,
  },
};

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uKeep: { value: new THREE.Vector2(9, 10) },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec3 uGain; uniform vec2 uKeep; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      // Drop any invalid (NaN or infinite) pixel before bloom can smear it across the screen.
      if (!(c.r >= 0.0 && c.r < 6.0e4 && c.g >= 0.0 && c.g < 6.0e4 && c.b >= 0.0 && c.b < 6.0e4)) c = vec4(0.0, 0.0, 0.0, 1.0);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      vec3 g = mix(uGain, vec3(1.0), smoothstep(uKeep.x, uKeep.y, l));
      gl_FragColor = vec4(c.rgb * g, c.a);
    }`,
};

/**
 * Time of day for the whole scene: sky, sun, fog, reflections, window glow and a colour grade.
 * Sky pictures are fetched on first use; the evening look the model was baked in loads with the scene.
 */
export class Atmosphere {
  readonly grade = new ShaderPass(GRADE_SHADER);
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
  private readonly skies = new Map<TimeOfDay, THREE.Texture>();
  private readonly reflections = new Map<TimeOfDay, THREE.Texture>();
  private current: TimeOfDay | null = null;
  private request = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly bloom: { strength: number },
    private readonly locality: () => Locality | null,
    /** Called with the previous and new reflection maps so every material that holds one can be updated. */
    private readonly onReflections: (previous: THREE.Texture | null, next: THREE.Texture, intensity: number) => void,
  ) {
    this.sun.castShadow = true;
    const shadowSize = Math.min(4096, renderer.capabilities.maxTextureSize);
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -140;
    cam.right = cam.top = 140;
    cam.near = 1;
    cam.far = 1100;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.12;
    this.sun.shadow.radius = 2.5;
    this.sun.target.position.set(0, 0, -9);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Shadows are drawn once per look rather than every frame; only the small traffic and people move.
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.scene.fog = new THREE.FogExp2(0xffffff, 0.001);
  }

  /** 0 in daylight, 1 in full night. */
  get night(): number {
    return this.current ? LOOKS[this.current].night : 0;
  }

  get time(): TimeOfDay | null {
    return this.current;
  }

  private async sky(time: TimeOfDay): Promise<THREE.Texture> {
    let texture = this.skies.get(time);
    if (!texture) {
      texture = await new THREE.TextureLoader().loadAsync(asset(LOOKS[time].sky));
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.mapping = THREE.EquirectangularReflectionMapping;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      this.skies.set(time, texture);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.reflections.set(time, pmrem.fromEquirectangular(texture).texture);
      pmrem.dispose();
    }
    return texture;
  }

  /** Resolves false if a newer request replaced this one before the sky arrived. */
  async set(time: TimeOfDay): Promise<boolean> {
    const ticket = (this.request += 1);
    const texture = await this.sky(time);
    if (ticket !== this.request) return false;
    const look = LOOKS[time];
    this.scene.background = texture;
    this.scene.backgroundIntensity = look.skyIntensity;
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.setRGB(...look.horizon).multiplyScalar(look.skyIntensity);
    fog.density = look.fogDensity;
    this.sun.color.setRGB(...look.sun.colour);
    this.sun.intensity = look.sun.intensity;
    // A very low sun would throw shadows far beyond the shadow map, so the light never drops below ~16 degrees.
    const dir = new THREE.Vector3(...look.sun.dir);
    dir.y = Math.max(dir.y, 0.28);
    this.sun.position.copy(dir.normalize().multiplyScalar(500)).add(this.sun.target.position);
    this.renderer.shadowMap.needsUpdate = true;
    this.hemi.color.setRGB(...look.hemi.sky);
    this.hemi.groundColor.setRGB(...look.hemi.ground);
    this.hemi.intensity = look.hemi.intensity;
    this.grade.uniforms.uGain.value.set(...look.gain);
    this.grade.uniforms.uKeep.value.set(...look.keep);
    this.renderer.toneMappingExposure = look.exposure;
    this.bloom.strength = look.bloom;
    this.locality()?.setNight({ night: look.night });
    const next = this.reflections.get(time) as THREE.Texture;
    this.onReflections(this.current ? (this.reflections.get(this.current) ?? null) : null, next, look.reflection);
    this.current = time;
    return true;
  }

  /** Re-applies the current look, used once the neighbourhood exists. */
  refresh(): void {
    if (this.current) this.locality()?.setNight({ night: LOOKS[this.current].night });
  }

  dispose(): void {
    this.skies.forEach((t) => t.dispose());
    this.reflections.forEach((t) => t.dispose());
    this.grade.dispose();
  }
}
