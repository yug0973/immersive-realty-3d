import { LEVELS, RESIDENCES, formatPrice } from '../tower/config';

/** Each name is a file the owner drops into public/photos. See PHOTOS.md for the prompts. */
export const photo = (name: string, ext = 'jpg'): string => `${import.meta.env.BASE_URL}photos/${name}.${ext}`;

export const SITE = {
  name: 'Aarohan Residences',
  locality: 'Sevasi–Bhayli corridor, Vadodara',
  from: formatPrice(RESIDENCES[0].priceCr),
  floors: LEVELS,
  disclaimer:
    'This is a concept demonstration. Pictures are illustrations, not photographs of a built project. Names, areas, prices, distances and availability are invented for the demo. RERA DEMO-RERA-0000.',
} as const;

export type Light = 'Day' | 'Night';

export interface Space {
  name: string;
  line: string;
  shots: Partial<Record<Light, string>>;
}

export const SPACES: readonly Space[] = [
  { name: 'Living and dining', line: 'The long room faces the green belt through a full wall of sliding glass.', shots: { Day: 'anime-living', Night: 'anime-living-night' } },
  { name: 'Kitchen', line: 'A stone island seats two, with the tall units kept to one wall.', shots: { Day: 'anime-kitchen' } },
  { name: 'Master bedroom', line: 'Cove light, a timber floor and its own door to the terrace.', shots: { Day: 'anime-bedroom' } },
  { name: 'Sky deck', line: 'Deep enough for chairs, a table and the whole western sky.', shots: { Day: 'anime-deck', Night: 'anime-deck-night' } },
];

export const DETAILS: readonly { title: string; items: readonly [string, string][] }[] = [
  {
    title: 'The home',
    items: [
      ['Plan', '3 bedrooms and a family lounge, one home per floor'],
      ['Carpet area', '3,180 sq ft, plus 520 sq ft of terraces'],
      ['Flooring', 'Ivory stone in living areas, oak plank in bedrooms'],
      ['Parking', 'Two covered bays with charging points'],
    ],
  },
  {
    title: 'The building',
    items: [
      ['Height', `A double height lobby and ${LEVELS} residential floors`],
      ['Wellness', '25 m lap pool, gym, squash court'],
      ['Together', 'Banquet salon, rooftop deck, children’s studio'],
      ['Green', '1.2 acre native grove and water court'],
    ],
  },
  {
    title: 'Paying for it',
    items: [
      ['On booking', '10% of the agreement value'],
      ['During construction', '70%, linked to completed stages'],
      ['On finishing', '15%'],
      ['On possession', '5%'],
    ],
  },
];
