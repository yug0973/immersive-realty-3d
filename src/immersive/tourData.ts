/**
 * Tour content. Positions are metres in the apartment model: x runs west to east, y runs from the
 * entrance toward the balconies (the same axes the render scripts in tools/render use).
 *
 * To reuse the tour for another project, edit PROJECT and ROOMS, then re-render the panoramas.
 */
export const PROJECT = {
  name: 'Aarohan Residences',
  locality: 'Sevasi–Bhayli corridor, Vadodara',
  residence: '12th floor sky residence',
  tagline: 'Walk through your home before it is built.',
  disclaimer: 'Concept demonstration. Computer-generated visualisation. RERA DEMO-RERA-0000.',
} as const;

export const EYE_HEIGHT = 1.55;

export type TimeKey = 'sunset' | 'night';
export type RoomId =
  | 'foyer' | 'gallery' | 'dining' | 'lounge' | 'balcony' | 'kitchen'
  | 'family' | 'bedroom' | 'master' | 'ensuite' | 'terrace';

export type Point = readonly [x: number, y: number];

export interface Room {
  id: RoomId;
  name: string;
  /** Camera position, identical to the position the panorama was rendered from. */
  position: Point;
  /** Point the visitor faces on arrival. */
  lookAt: Point;
  /** Approximate area measured from the model, in square feet. */
  areaSqFt?: number;
  outdoor: boolean;
  caption: string;
  features: readonly string[];
}

export const ROOMS: readonly Room[] = [
  {
    id: 'foyer', name: 'Entrance Foyer', position: [0.0, 4.6], lookAt: [0.0, 12.0], areaSqFt: 90, outdoor: false,
    caption: 'The door opens straight onto the evening sky.',
    features: ['Full-height walnut storage', 'Ivory stone flooring', 'Private lift lobby access'],
  },
  {
    id: 'gallery', name: 'Gallery', position: [-0.6, 7.2], lookAt: [0.1, 12.0], outdoor: false,
    caption: 'One quiet spine connects every room.',
    features: ['Oak plank flooring', 'Concealed cove lighting', 'Direct access to all bedrooms'],
  },
  {
    id: 'dining', name: 'Living & Dining', position: [6.7, 8.2], lookAt: [7.2, 13.0], areaSqFt: 720, outdoor: false,
    caption: 'Eight at the table, with the whole city for a backdrop.',
    features: ['Floor-to-ceiling curved glazing', 'Eight-seat timber dining', 'Layered warm lighting'],
  },
  {
    id: 'lounge', name: 'Sunset Lounge', position: [6.75, 12.7], lookAt: [10.2, 10.0], outdoor: false,
    caption: 'Sink into the sofa. The fireplace wall does the rest.',
    features: ['L-shaped sectional seating', 'Linear fireplace wall', 'Built-in display shelving'],
  },
  {
    id: 'balcony', name: 'East Sky Deck', position: [7.8, 16.9], lookAt: [6.0, 40.0], areaSqFt: 380, outdoor: true,
    caption: 'Twelve floors up, the green belt rolls to the horizon.',
    features: ['Timber deck', 'Frameless glass balustrade', 'Open skyline views'],
  },
  {
    id: 'kitchen', name: 'Island Kitchen', position: [7.0, 3.7], lookAt: [10.8, 2.4], areaSqFt: 430, outdoor: false,
    caption: 'A kitchen built around conversation.',
    features: ['Central island counter', 'Built-in double oven', 'Full-height tall units'],
  },
  {
    id: 'family', name: 'Family Lounge', position: [1.2, 13.5], lookAt: [-0.8, 9.4], areaSqFt: 410, outdoor: false,
    caption: 'A second living room for slow weekends.',
    features: ['Stone coffee table', 'Sculpted brass chandelier', 'Wide city-facing glass'],
  },
  {
    id: 'bedroom', name: 'Second Bedroom', position: [-5.85, 13.0], lookAt: [-4.0, 10.6], areaSqFt: 230, outdoor: false,
    caption: 'Morning light, a wide bed and room to breathe.',
    features: ['Full-height wardrobe', 'Woven area rug', 'Private glazing'],
  },
  {
    id: 'master', name: 'Master Suite', position: [-10.5, 10.3], lookAt: [-7.6, 11.0], areaSqFt: 410, outdoor: false,
    caption: 'Wake up with the horizon at your bedside.',
    features: ['Curved corner glazing', 'Walnut floating nightstands', 'Opens to the private terrace'],
  },
  {
    id: 'ensuite', name: 'Master Bath', position: [-9.9, 5.1], lookAt: [-11.8, 4.7], areaSqFt: 130, outdoor: false,
    caption: 'Soak in the tub while the city lights come on.',
    features: ['Freestanding oval bath', 'Twin vanity basins', 'Picture window'],
  },
  {
    id: 'terrace', name: 'Master Terrace', position: [-9.0, 17.0], lookAt: [-6.0, 40.0], areaSqFt: 380, outdoor: true,
    caption: 'Your own deck above the pool gardens.',
    features: ['Lounge seating', 'Potted olive trees', 'Pool and garden views'],
  },
];

export interface Link {
  a: RoomId;
  b: RoomId;
  /** Doorway points the visitor walks through, ordered from a to b. */
  via: readonly Point[];
}

export const LINKS: readonly Link[] = [
  { a: 'foyer', b: 'gallery', via: [[-0.1, 6.3]] },
  { a: 'gallery', b: 'dining', via: [[3.4, 6.9]] },
  { a: 'gallery', b: 'family', via: [[-0.2, 8.3]] },
  { a: 'gallery', b: 'bedroom', via: [[-5.96, 7.35], [-5.96, 8.7]] },
  { a: 'gallery', b: 'master', via: [[-6.0, 7.35], [-7.4, 7.35]] },
  { a: 'dining', b: 'lounge', via: [] },
  { a: 'dining', b: 'kitchen', via: [[5.95, 6.9], [5.95, 5.8]] },
  { a: 'lounge', b: 'balcony', via: [[6.9, 14.2]] },
  { a: 'master', b: 'ensuite', via: [[-9.6, 7.0], [-9.6, 5.8]] },
  { a: 'master', b: 'terrace', via: [[-10.0, 13.8]] },
];

/** Order of the hands-free guided tour. Consecutive stops need not be neighbours. */
export const GUIDED_TOUR: readonly RoomId[] = [
  'foyer', 'dining', 'lounge', 'balcony', 'kitchen', 'family', 'bedroom', 'master', 'ensuite', 'terrace',
];

export const START_ROOM: RoomId = 'balcony';

/** The floor plan is an orthographic render: this maps model metres onto the image. */
export const PLAN = {
  url: '/tour/plan.webp',
  width: 1600,
  height: 1100,
  pixelsPerMetre: 1600 / 28.8,
  centre: [0, 9] as Point,
} as const;

export const planPercent = ([x, y]: Point): { left: number; top: number } => ({
  left: ((PLAN.width / 2 + (x - PLAN.centre[0]) * PLAN.pixelsPerMetre) / PLAN.width) * 100,
  top: ((PLAN.height / 2 - (y - PLAN.centre[1]) * PLAN.pixelsPerMetre) / PLAN.height) * 100,
});

const ROOM_INDEX = new Map<RoomId, Room>(ROOMS.map((room) => [room.id, room]));

export const getRoom = (id: RoomId): Room => {
  const room = ROOM_INDEX.get(id);
  if (!room) throw new Error(`Unknown room: ${id}`);
  return room;
};

export interface Neighbour {
  id: RoomId;
  /** Doorway points ordered from the current room toward the neighbour. */
  via: readonly Point[];
}

export const neighboursOf = (id: RoomId): Neighbour[] =>
  LINKS.flatMap((link): Neighbour[] => {
    if (link.a === id) return [{ id: link.b, via: link.via }];
    if (link.b === id) return [{ id: link.a, via: [...link.via].reverse() }];
    return [];
  });

/** Shortest walk between two rooms as a list of hops, excluding the starting room. */
export const findRoute = (from: RoomId, to: RoomId): Neighbour[] => {
  if (from === to) return [];
  const cameFrom = new Map<RoomId, { prev: RoomId; hop: Neighbour }>();
  const queue: RoomId[] = [from];
  while (queue.length > 0) {
    const current = queue.shift() as RoomId;
    for (const hop of neighboursOf(current)) {
      if (hop.id === from || cameFrom.has(hop.id)) continue;
      cameFrom.set(hop.id, { prev: current, hop });
      queue.push(hop.id);
    }
  }
  const route: Neighbour[] = [];
  let cursor: RoomId = to;
  while (cursor !== from) {
    const step = cameFrom.get(cursor);
    if (!step) return [];
    route.unshift(step.hop);
    cursor = step.prev;
  }
  return route;
};
