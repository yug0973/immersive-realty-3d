import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

/** Live values the film writes every frame and the sky reads, so React never re-renders for motion. */
export interface SkyState {
  rise: number;
  night: number;
  mx: number;
  my: number;
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// The painted sky is moved with slow domain-warped noise so the clouds breathe, light rays turn around the sun,
// and the whole picture is graded from golden hour to night.
const FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uRes;
uniform vec2 uImg;
uniform float uTime;
uniform float uNight;
uniform float uRise;
uniform vec2 uMouse;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main() {
  // Cover-fit the painting, with a little room to drift.
  float screen = uRes.x / uRes.y, image = uImg.x / uImg.y;
  vec2 scale = screen > image ? vec2(1.0, image / screen) : vec2(screen / image, 1.0);
  scale *= 0.9;
  vec2 uv = (vUv - 0.5) * scale + 0.5;
  uv += vec2(-uMouse.x * 0.012, uMouse.y * 0.01 + uRise * 0.05);

  float t = uTime * 0.035;
  vec2 warp = vec2(fbm(uv * 3.2 + vec2(t, -t * 0.6)), fbm(uv * 3.2 + vec2(5.2 - t * 0.7, 1.3 + t))) - 0.5;
  float cloudBand = smoothstep(0.05, 0.45, uv.y);
  vec3 col = texture2D(uTex, uv + warp * 0.014 * cloudBand).rgb;

  // Light rays from the low sun.
  vec2 sun = vec2(0.26, 0.06 - uNight * 0.25);
  vec2 d = (uv - sun) * vec2(screen, 1.0);
  float ang = atan(d.y, d.x);
  float rays = fbm(vec2(ang * 7.0, uTime * 0.05)) * fbm(vec2(ang * 13.0 - uTime * 0.03, 2.0));
  float fall = exp(-length(d) * 1.4);
  float day = 1.0 - uNight;
  col += vec3(1.0, 0.8, 0.74) * pow(rays, 1.6) * fall * 0.75 * day;
  col += vec3(1.0, 0.75, 0.45) * exp(-length(d) * 5.0) * 0.35 * day;

  // Golden hour to night: darken, cool and soften, keeping a little warmth at the horizon.
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 night = mix(vec3(lum), col, 0.55) * vec3(0.46, 0.30, 0.66);
  night += vec3(0.34, 0.12, 0.26) * smoothstep(0.35, 0.0, uv.y) * 0.5;
  col = mix(col, night, uNight * 0.9);

  // Soft vignette.
  vec2 v = vUv - 0.5;
  col *= 1.0 - dot(v, v) * 0.55;
  gl_FragColor = vec4(col, 1.0);
}`;

/**
 * The opening sky, painted by ChatGPT and brought to life in a shader.
 * Returns false through onFail when WebGL is missing, so the film can keep its still picture.
 */
export const SkyGL: React.FC<{ src: string; state: React.MutableRefObject<SkyState>; onFail: () => void }> = ({ src, state, onFail }) => {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
    } catch {
      onFail();
      return undefined;
    }
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.Camera();
    const uniforms = {
      uTex: { value: null as THREE.Texture | null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uImg: { value: new THREE.Vector2(16, 9) },
      uTime: { value: 0 },
      uNight: { value: 0 },
      uRise: { value: 0 },
      uMouse: { value: new THREE.Vector2() },
    };
    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms });
    scene.add(new THREE.Mesh(geometry, material));

    let texture: THREE.Texture | null = null;
    new THREE.TextureLoader().load(
      src,
      (tex) => {
        tex.colorSpace = THREE.NoColorSpace; // sample the painting as stored, since the shader writes straight to the screen
        tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
        tex.minFilter = THREE.LinearFilter;
        texture = tex;
        uniforms.uTex.value = tex;
        const img = tex.image as HTMLImageElement;
        uniforms.uImg.value.set(img.width, img.height);
        el.classList.add('is-live');
      },
      undefined,
      onFail,
    );

    const resize = () => {
      renderer.setSize(el.clientWidth, el.clientHeight, false);
      uniforms.uRes.value.set(el.clientWidth, el.clientHeight);
    };
    const sizes = new ResizeObserver(resize);
    sizes.observe(el);
    resize();

    let visible = true;
    const watch = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    watch.observe(el);

    let frame = 0;
    const mouse = new THREE.Vector2();
    const start = performance.now();
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (!visible || !texture) return;
      const s = state.current;
      mouse.lerp(new THREE.Vector2(s.mx, s.my), 0.06);
      uniforms.uMouse.value.copy(mouse);
      uniforms.uTime.value = still ? 0 : (now - start) / 1000;
      uniforms.uNight.value = s.night;
      uniforms.uRise.value = s.rise;
      renderer.render(scene, camera);
    };
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      watch.disconnect();
      geometry.dispose();
      material.dispose();
      texture?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [src, state, onFail]);

  return <div ref={host} className="layer sky-gl" aria-hidden="true" />;
};
