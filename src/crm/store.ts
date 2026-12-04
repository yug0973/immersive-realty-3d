import { create } from 'zustand';
import { LEVELS, RESIDENCES } from '../tower/config';

export const STAGES = ['New', 'Contacted', 'Visit booked', 'Negotiation', 'Booked', 'Lost'] as const;
export type Stage = (typeof STAGES)[number];

export const SOURCES = ['Website', '3D tower', 'Walk-in', 'WhatsApp', 'Referral', 'Property portal'] as const;
export type Source = (typeof SOURCES)[number];

export interface Activity {
  at: string;
  text: string;
}

export interface Lead {
  id: string;
  name: string;
  phone: string;
  email: string;
  floor: number;
  stage: Stage;
  source: Source;
  createdAt: string;
  /** Local date, yyyy-mm-dd. Empty when nothing is scheduled. */
  followUp: string;
  activity: Activity[];
}

export type NewLead = Pick<Lead, 'name' | 'phone' | 'email' | 'floor' | 'source'> & { note?: string; followUp?: string };

const KEY = 'residences_crm_v1';

export const isoDay = (offset = 0): string => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const ago = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString();

/** Invented people with reserved-looking numbers, so nobody real is ever shown or called. */
const seed = (): Lead[] =>
  (
    [
      ['Demo Buyer Asha', 12, 'Negotiation', 'Referral', 9, 0, 'Asked for a payment schedule linked to construction stages.'],
      ['Demo Buyer Rohan', 9, 'Visit booked', '3D tower', 4, 1, 'Wants to see the east deck at sunset.'],
      ['Demo Buyer Meera', 14, 'New', 'Website', 0, 0, 'Enquired about the top floor.'],
      ['Demo Buyer Imran', 5, 'Contacted', 'Property portal', 3, -1, 'Comparing with a villa plot. Call back with total cost.'],
      ['Demo Buyer Nisha', 11, 'New', 'WhatsApp', 1, 2, 'Sent the brochure.'],
      ['Demo Buyer Dev', 3, 'Booked', 'Walk-in', 21, null, 'Token received.'],
      ['Demo Buyer Farah', 8, 'Contacted', 'Website', 6, 3, 'Needs a home loan introduction.'],
      ['Demo Buyer Kunal', 2, 'Lost', 'Property portal', 15, null, 'Budget did not fit.'],
    ] as const
  ).map(([name, floor, stage, source, age, follow, note], i) => ({
    id: `demo-${i}`,
    name,
    phone: `90000000${10 + i}`,
    email: `buyer${i + 1}@example.com`, // taste-skill-ignore: reserved domain, so demo leads can never reach a real inbox
    floor,
    stage,
    source,
    createdAt: ago(age),
    followUp: follow === null ? '' : isoDay(follow),
    activity: [{ at: ago(age), text: note }],
  }));

const isLead = (v: unknown): v is Lead => {
  const l = v as Partial<Lead> | null;
  return !!l && typeof l.id === 'string' && typeof l.name === 'string' && STAGES.includes(l.stage as Stage) && Array.isArray(l.activity);
};

const load = (): Lead[] => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.every(isLead)) return parsed;
    }
  } catch {
    // Storage can be blocked or hold stale data; the demo set is the safe fallback.
  }
  return seed();
};

const save = (leads: Lead[]): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(leads));
  } catch {
    // Private windows may refuse writes; the in-memory list still works.
  }
};

interface CrmState {
  leads: Lead[];
  add: (lead: NewLead) => string;
  move: (id: string, stage: Stage) => void;
  note: (id: string, text: string) => void;
  schedule: (id: string, followUp: string) => void;
  reset: () => void;
}

export const useCrm = create<CrmState>((set, get) => {
  const commit = (leads: Lead[]) => {
    save(leads);
    set({ leads });
  };
  const patch = (id: string, change: (lead: Lead) => Lead) => commit(get().leads.map((l) => (l.id === id ? change(l) : l)));
  const log = (lead: Lead, text: string): Activity[] => [{ at: new Date().toISOString(), text }, ...lead.activity];

  return {
    leads: load(),
    add: ({ note, followUp, ...lead }) => {
      const id = `lead-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      commit([
        {
          ...lead,
          id,
          stage: 'New',
          createdAt: new Date().toISOString(),
          followUp: followUp ?? isoDay(1),
          activity: [{ at: new Date().toISOString(), text: note?.trim() || `Enquiry from ${lead.source}.` }],
        },
        ...get().leads,
      ]);
      return id;
    },
    move: (id, stage) => patch(id, (l) => (l.stage === stage ? l : { ...l, stage, activity: log(l, `Moved from ${l.stage} to ${stage}.`) })),
    note: (id, text) => patch(id, (l) => ({ ...l, activity: log(l, text) })),
    schedule: (id, followUp) => patch(id, (l) => ({ ...l, followUp, activity: log(l, followUp ? `Follow-up set for ${followUp}.` : 'Follow-up cleared.') })),
    reset: () => commit(seed()),
  };
});

// Another tab (the website) may add an enquiry while the CRM is open.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) useCrm.setState({ leads: load() });
  });
}

export type UnitState = 'available' | 'reserved' | 'sold';

/** Floor status starts from the project's inventory and follows the pipeline. */
export const unitStates = (leads: Lead[]): { level: number; state: UnitState; priceCr: number; interested: number }[] =>
  Array.from({ length: LEVELS }, (_, i) => {
    const base = RESIDENCES[i];
    const mine = leads.filter((l) => l.floor === base.level && l.stage !== 'Lost');
    const state: UnitState = mine.some((l) => l.stage === 'Booked')
      ? 'sold'
      : base.availability === 'available' && mine.some((l) => l.stage === 'Negotiation')
        ? 'reserved'
        : base.availability;
    return { level: base.level, state, priceCr: base.priceCr, interested: mine.length };
  });
