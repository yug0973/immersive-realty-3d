/**
 * Tower facts and scene constants. Distances are metres. The apartment model uses Blender axes
 * (x east, y north, z up); three.js receives it as (x, z, -y), so north faces -z in the browser.
 */
export const PROJECT = {
  name: 'Aarohan Residences',
  locality: 'Sevasi–Bhayli corridor, Vadodara',
  tagline: 'One residence per floor. Fourteen floors above the green belt.',
  disclaimer: 'Concept demonstration. Computer-generated visualisation. Areas, prices and availability are illustrative. RERA DEMO-RERA-0000.',
  /** Required by the CC-BY licence of the velvet sofa; the other assets are CC0. */
  credits: 'Sofa model “GlamVelvetSofa” by Eric Chadwick, © Wayfair LLC, CC BY 4.0. Trees, plants, skies, textures and other furniture: Poly Haven and Khronos (CC0). Road network © OpenStreetMap contributors (ODbL); surrounding buildings are illustrative.',
} as const;

/**
 * Hosts that cannot serve every file type from the site folder (some artifact hosts refuse .glb)
 * can map file names to other URLs at build time: VITE_TOWER_ASSET_URLS='{"tower.glb":"/_blob/…"}'.
 */
const ASSET_OVERRIDES: Record<string, string> = (() => {
  const raw = import.meta.env.VITE_TOWER_ASSET_URLS as string | undefined;
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    throw new Error('VITE_TOWER_ASSET_URLS must be a JSON object of file name to URL');
  }
})();

/** Resolved against Vite's base so the site works at a domain root or under any sub-path. */
export const asset = (file: string): string => ASSET_OVERRIDES[file] ?? `${import.meta.env.BASE_URL}tower/${file}`;

export const ASSETS = {
  locality: asset('locality.json'),
  ground: asset('ground.jpg'),
  plaza: asset('plaza.jpg'),
  tower: asset('tower.glb'),
  floor: asset('floor.glb'),
  furnish: asset('furnish.glb'),
  lightmap: asset('lightmap.webp'),
  /** Light version of the furniture shown behind every floor's glass. */
  furnishLod: asset('furnish_lod.glb'),
  facade: asset('facade.json'),
  /** Photoreal render of the living room, used for reflections on polished floors and stone. */
  room: asset('room.jpg'),
} as const;

/** Stored light is divided by these so it fits 8-bit textures and normalised vertex colours. */
export const LIGHTMAP_SCALE = 4;
export const VERTEX_LIGHT_SCALE = 8;
/** Matches the exposure the scene was rendered with in Blender (2 ^ 0.35). */
export const EXPOSURE = 1.27;

export const STOREY = 3.69;
/** Height of the double-height entrance lobby that the residences sit on. */
export const PODIUM_HEIGHT = 7.4;
export const LEVELS = 14;
/** Height above ground at which the surroundings panorama was captured. */
export const ENVIRONMENT_HEIGHT = 38;
/** Floor plate centre in browser coordinates. */
export const PLATE_CENTRE = { x: 0, z: -9 } as const;
export const PLATE_SIZE = { x: 27.6, z: 18.2 } as const;
export const EYE_HEIGHT = 1.6;

export const floorBase = (level: number): number => PODIUM_HEIGHT + (level - 1) * STOREY;

export type Availability = 'available' | 'reserved' | 'sold';

export interface Residence {
  level: number;
  availability: Availability;
  /** Indicative all-inclusive price in crore rupees. */
  priceCr: number;
}

/** Carpet area measured from the model, excluding the two terraces. */
export const CARPET_SQFT = 3180;
export const TERRACE_SQFT = 520;

const SOLD = new Set([3, 6, 7, 10]);
const RESERVED = new Set([4, 12]);

export const RESIDENCES: readonly Residence[] = Array.from({ length: LEVELS }, (_, i) => {
  const level = i + 1;
  return {
    level,
    availability: SOLD.has(level) ? 'sold' : RESERVED.has(level) ? 'reserved' : 'available',
    // Higher floors carry a floor-rise premium.
    priceCr: Math.round((3.6 + level * 0.045) * 100) / 100,
  };
});

export const getResidence = (level: number): Residence => RESIDENCES[level - 1];

export const formatPrice = (crore: number): string => `₹${crore.toFixed(2)} Cr`;

export interface RoomLabel {
  name: string;
  /** Position in Blender plan coordinates (x east, y north). */
  at: readonly [number, number];
}

/** Room names shown in the dollhouse view; positions match the rendered plan. */
export const ROOM_LABELS: readonly RoomLabel[] = [
  { name: 'Living & Dining', at: [6.7, 9.6] },
  { name: 'Sunset Lounge', at: [9.4, 12.8] },
  { name: 'Island Kitchen', at: [8.0, 3.2] },
  { name: 'Family Lounge', at: [0.6, 12.6] },
  { name: 'Master Suite', at: [-9.6, 11.0] },
  { name: 'Second Bedroom', at: [-5.2, 12.6] },
  { name: 'Master Bath', at: [-10.4, 4.6] },
  { name: 'East Sky Deck', at: [8.6, 16.6] },
  { name: 'Master Terrace', at: [-9.4, 16.8] },
  { name: 'Entrance Foyer', at: [0.0, 3.6] },
];

/** Blender plan point to browser coordinates relative to the floor plate group. */
export const planToLocal = (x: number, y: number): { x: number; z: number } => ({ x, z: -y });
