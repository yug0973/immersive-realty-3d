import * as THREE from 'three';
import { LIGHTMAP_SCALE, VERTEX_LIGHT_SCALE } from './config';

/**
 * The light in these models was path traced in Blender and stored with the geometry, so the browser
 * shows it without computing any lighting. Walls, floors and ceilings carry it in one lightmap texture
 * (colour included). Everything else carries light per vertex, multiplied by its own sharp textures.
 * Glass is the exception: it reflects the real sky in real time.
 */

export interface BakedContext {
  lightmap: THREE.Texture | null;
  /** Pre-filtered environment for reflections (from PMREMGenerator). */
  reflections: THREE.Texture | null;
  /** Pre-filtered photoreal render of the living room, reflected by polished interior surfaces. */
  room?: THREE.Texture | null;
}

/** Stored environment = real light / this, so reflections are scaled back up. */
const ENVIRONMENT_SCALE = 4;

/**
 * Architectural glass: a strong Fresnel reflection of the sky added over the room behind it. Blending
 * adds the reflection and lets `seeThrough` decide how much of the room shows.
 */
/**
 * Low-iron glass with a neutral low-E coating: dark where it reflects ground, a cool blue-grey sheen
 * where it reflects sky, and the room behind showing through by `seeThrough`.
 */
export const createGlass = (reflections: THREE.Texture | null, seeThrough: number): THREE.MeshPhysicalMaterial =>
  new THREE.MeshPhysicalMaterial({
    name: 'ArchitecturalGlass',
    color: 0x000000,
    roughness: 0.03,
    metalness: 0,
    specularColor: new THREE.Color(0.62, 0.74, 0.82),
    specularIntensity: 1,
    envMap: reflections,
    envMapIntensity: ENVIRONMENT_SCALE * 0.34,
    transparent: true,
    opacity: 1 - seeThrough,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

/**
 * Adds a real reflection to a baked surface: the photoreal room render is reflected with a Fresnel
 * falloff, so polished floors and stone pick up the windows and lamps the way they do in a photograph.
 * `floorsOnly` limits it to upward-facing surfaces (floors and counters), leaving matte walls matte.
 */
export const addReflections = (material: THREE.MeshBasicMaterial, room: THREE.Texture, strength: number, floorsOnly: boolean): void => {
  // A plain equirectangular texture: three.js turns it into a cube map, which this material can sample.
  material.envMap = room;
  // The room render faces north (browser -z) at its centre; three.js expects +x there.
  material.envMapRotation.set(0, -Math.PI / 2, 0);
  material.combine = THREE.AddOperation;
  material.reflectivity = 1;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGloss = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace('#include <envmap_vertex>', '#include <envmap_vertex>\n vUp = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vUp;\nuniform float uGloss;')
      .replace(
        '#include <envmap_fragment>',
        `#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE )
          vec3 R = normalize(vReflect);
          float cosTheta = clamp(${floorsOnly ? 'R.y' : '0.4'}, 0.0, 1.0);
          float fresnel = 0.04 + 0.96 * pow(1.0 - cosTheta, 5.0);
          float mask = ${floorsOnly ? 'smoothstep(0.8, 0.95, vUp)' : '1.0'};
          vec3 dir = envMapRotation * vec3(flipEnvMap * R.x, R.yz);
          vec3 reflected = textureCube(envMap, dir, 2.5).rgb;
          outgoingLight = mix(outgoingLight, reflected, clamp(fresnel * uGloss * mask, 0.0, 0.8));
        #endif`,
      );
  };
  material.customProgramCacheKey = () => `reflect-${floorsOnly}-${strength}`;
};

const GLOSSY = /marble|travertine|stone|lacquer|brass|bronze|chrome|steel|metal|gold|glass|mirror|ceramic|porcelain|quartz|granite/i;

const isFoliage = (name: string): boolean => /leaves|leaf|shrub|grass|bush|hedge/i.test(name);

/**
 * Baked light under a canopy falls close to black, but real leaves glow with light passing through
 * them and bounced from the sky. Plants get a soft floor on their stored light so trees read as green.
 */
const PLANT_LIGHT_FLOOR = 0.075;
const PLANT = /VB_(Tree|Avenue|Hedge|Bush)/;

const liftPlantLight = (material: THREE.MeshBasicMaterial): void => {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>',
      `#include <color_vertex>
      #ifdef USE_COLOR
        vColor.rgb = max(vColor.rgb, vec3(${PLANT_LIGHT_FLOOR}, ${(PLANT_LIGHT_FLOOR * 1.05).toFixed(4)}, ${(PLANT_LIGHT_FLOOR * 0.9).toFixed(4)}));
      #endif`,
    );
  };
  material.customProgramCacheKey = () => 'plant-light-floor';
};

const toBaked = (source: THREE.Material, emissive: boolean): THREE.MeshBasicMaterial => {
  const standard = source as THREE.MeshStandardMaterial;
  const foliage = isFoliage(source.name);
  const material = new THREE.MeshBasicMaterial({
    name: source.name,
    map: standard.map ?? null,
    vertexColors: !emissive,
    side: foliage ? THREE.DoubleSide : source.side,
    // Leaves are cut out rather than blended: no sorting artefacts and far cheaper to draw.
    transparent: foliage ? false : source.transparent,
    alphaTest: foliage ? 0.45 : source.alphaTest,
    opacity: foliage ? 1 : source.opacity,
    depthWrite: foliage ? true : source.depthWrite,
  });
  if (emissive) {
    const intensity = (standard as THREE.MeshStandardMaterial & { emissiveIntensity: number }).emissiveIntensity || 1;
    material.color.copy(standard.emissive ?? new THREE.Color(1, 0.8, 0.6)).multiplyScalar(Math.max(intensity, 1) * 2.2);
    if (material.color.r + material.color.g + material.color.b < 0.1) material.color.setRGB(4.4, 3.3, 2.2);
  } else {
    material.color.copy(standard.color ?? new THREE.Color(1, 1, 1)).multiplyScalar(VERTEX_LIGHT_SCALE);
  }
  if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
  return material;
};

/** Replaces every material under `root` with its baked equivalent. Materials are shared by source. */
export const applyBakedMaterials = (root: THREE.Object3D, context: BakedContext, glass?: THREE.Material): void => {
  const cache = new Map<THREE.Material, THREE.Material>();
  const lightmapped = context.lightmap
    ? new THREE.MeshBasicMaterial({ name: 'Lightmapped', map: context.lightmap, color: new THREE.Color().setScalar(LIGHTMAP_SCALE) })
    : new THREE.MeshBasicMaterial({ color: 0xd8cfc2 });
  if (context.room && context.lightmap) addReflections(lightmapped, context.room, 0.55, true);
  const glassMaterial = glass ?? createGlass(context.reflections, 0.4);

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = mesh.name + ' ' + (mesh.parent?.name ?? '');
    if (/LM_/.test(name)) {
      mesh.material = lightmapped;
      return;
    }
    if (/GL_/.test(name)) {
      mesh.material = glassMaterial;
      mesh.renderOrder = 2;
      return;
    }
    const emissive = /VB_Emit/.test(name);
    const convert = (material: THREE.Material): THREE.Material => {
      let baked = cache.get(material);
      if (!baked) {
        const fresh = toBaked(material, emissive);
        if (!emissive && PLANT.test(name)) liftPlantLight(fresh);
        if (context.room && !emissive && GLOSSY.test(material.name)) addReflections(fresh, context.room, 0.35, false);
        baked = fresh;
        cache.set(material, baked);
      }
      material.dispose();
      return baked;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(convert) : convert(mesh.material);
  });
};

/**
 * Gives one floor its own copies of the room materials so its lights can differ from its neighbours.
 * `level` 1 = as baked; above 1 = lamps on (warmer, brighter); below 1 = lights off.
 */
export const lightFloor = (root: THREE.Object3D, level: number, warmth: THREE.Color): void => {
  const copies = new Map<THREE.Material, THREE.Material>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const emissive = /VB_Emit/.test(mesh.name + ' ' + (mesh.parent?.name ?? ''));
    const swap = (material: THREE.Material): THREE.Material => {
      const basic = material as THREE.MeshBasicMaterial;
      if (!basic.isMeshBasicMaterial) return material;
      let copy = copies.get(material) as THREE.MeshBasicMaterial | undefined;
      if (!copy) {
        copy = basic.clone();
        copy.color.multiplyScalar(emissive ? (level > 1 ? 1.4 : 0.05) : level);
        if (level > 1 && !emissive) copy.color.multiply(warmth);
        copies.set(material, copy);
      }
      return copy;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
};

export const disposeTree = (root: THREE.Object3D): void => {
  const materials = new Set<THREE.Material>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => materials.add(m));
  });
  materials.forEach((material) => {
    const basic = material as THREE.MeshBasicMaterial;
    basic.map?.dispose();
    material.dispose();
  });
};
