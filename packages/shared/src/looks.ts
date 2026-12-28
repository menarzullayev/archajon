import { LOOK_PRICES } from './prices.js';

/** Tree workshop looks (owner decisions 30, 31): people choose a look for their tree/app; some looks are paid. */
export const LOOK_CATEGORIES = ['theme', 'sky', 'star', 'icons'] as const;
export type LookCategory = (typeof LOOK_CATEGORIES)[number];
/** `friends`: never sold one by one: open once the person's tree has `friends` guessers (idea 50; the same counts as the tree levels); Pro and `look_all` keep their "everything" promise. */
export type LookTier = 'free' | 'regular' | 'rare' | 'friends';
export type PaidLookTier = 'regular' | 'rare';
export const isPaidLookTier = (tier: LookTier): tier is PaidLookTier => tier === 'regular' || tier === 'rare';

export interface LookItemDef {
  readonly id: string;
  readonly tier: LookTier;
  readonly default: boolean;
  /** tier `friends` only: the number of friends (distinct guessers of the person's tree) that opens it */
  readonly friends?: number;
}

export const LOOKS: Record<LookCategory, readonly LookItemDef[]> = {
  theme: [
    { id: 'night', tier: 'free', default: true },
    { id: 'glass', tier: 'free', default: false },
    { id: 'aurora', tier: 'regular', default: false },
    { id: 'bento', tier: 'regular', default: false },
    { id: 'clay', tier: 'rare', default: false },
    { id: 'light', tier: 'regular', default: false },
  ],
  sky: [
    { id: 'aurora', tier: 'free', default: true },
    { id: 'moon', tier: 'free', default: false },
    { id: 'realistic', tier: 'rare', default: false },
    { id: 'thin', tier: 'regular', default: false },
    { id: 'backlight', tier: 'regular', default: false },
    { id: 'none', tier: 'regular', default: false },
    // idea 50: the aurora in the colours of the tree levels, opened by friends (silver 3, gold 10, diamond 25)
    { id: 'silver', tier: 'friends', default: false, friends: 3 },
    { id: 'gold', tier: 'friends', default: false, friends: 10 },
    { id: 'diamond', tier: 'friends', default: false, friends: 25 },
  ],
  star: [
    { id: 'particles', tier: 'free', default: true },
    { id: 'classic', tier: 'free', default: false },
    { id: 'crystal', tier: 'rare', default: false },
    { id: 'beacon', tier: 'regular', default: false },
    { id: 'neon', tier: 'rare', default: false },
    { id: 'snowflake', tier: 'regular', default: false },
    { id: 'crescent', tier: 'regular', default: false },
  ],
  icons: [
    { id: 'duotone', tier: 'free', default: true },
    { id: 'line', tier: 'free', default: false },
    { id: 'material', tier: 'regular', default: false },
    { id: 'fluent', tier: 'regular', default: false },
    { id: 'phosphor', tier: 'regular', default: false },
  ],
};

/** `look_all` is the bundle that opens every look forever (entitlement and Stars/points item). */
export const LOOK_ALL_ITEM = 'look_all';
export type LookSelection = Record<LookCategory, string>;

export const LOOK_DEFAULTS = Object.fromEntries(
  LOOK_CATEGORIES.map((c) => [c, LOOKS[c].find((i) => i.default)!.id]),
) as LookSelection;

export function findLook(category: string, id: string): LookItemDef | undefined {
  if (!(LOOK_CATEGORIES as readonly string[]).includes(category)) return undefined;
  return LOOKS[category as LookCategory].find((i) => i.id === id);
}

/** The entitlement (and the Stars/points item) of one look. */
export function lookItemId(category: LookCategory, id: string): string {
  return `look_${category}_${id}`;
}

export interface ParsedLookItem { category: LookCategory; id: string; tier: LookTier; default: boolean; itemId: string }

/** Parses `look_<category>_<id>` (not `look_all`); null for anything unknown. */
export function parseLookItemId(itemId: string): ParsedLookItem | null {
  if (!itemId.startsWith('look_')) return null;
  const rest = itemId.slice(5);
  for (const category of LOOK_CATEGORIES) {
    const prefix = `${category}_`;
    if (!rest.startsWith(prefix)) continue;
    const id = rest.slice(prefix.length);
    const def = LOOKS[category].find((i) => i.id === id);
    if (def) return { category, id, tier: def.tier, default: def.default, itemId };
  }
  return null;
}

export const LOOK_PAID_ITEM_IDS: readonly string[] = [
  ...LOOK_CATEGORIES.flatMap((c) => LOOKS[c].filter((i) => isPaidLookTier(i.tier)).map((i) => lookItemId(c, i.id))),
  LOOK_ALL_ITEM,
];

/** Price of a catalogue entry: free items cost nothing, paid looks follow their tier. */
export function lookCatalogPrice(tier: LookTier): { stars: number; points: number } {
  if (!isPaidLookTier(tier)) return { stars: 0, points: 0 };
  return LOOK_PRICES[tier];
}

/** The price of a purchasable look item (`look_<category>_<id>` of a paid look, or `look_all`); null for free or unknown ids. */
export function lookProductPrice(itemId: string): { stars: number; points: number } | null {
  if (itemId === LOOK_ALL_ITEM) return LOOK_PRICES.all;
  const parsed = parseLookItemId(itemId);
  if (!parsed || !isPaidLookTier(parsed.tier)) return null;
  return LOOK_PRICES[parsed.tier];
}

/** Free looks belong to everyone, Pro unlocks every paid look while active, `look_all` opens every paid look forever, and a single look is owned by its own entitlement.
 *  A friends look (idea 50) is owned once `friends` reaches its count; it is never sold alone, but Pro and `look_all` ("everything") open it too. */
export function ownsLook(entitlements: string[], pro: boolean, category: LookCategory, id: string, friends = 0): boolean {
  const def = findLook(category, id);
  if (!def) return false;
  if (def.tier === 'free') return true;
  if (def.tier === 'friends' && friends >= (def.friends ?? Infinity)) return true;
  if (pro) return true;
  const have = new Set(entitlements);
  return have.has(LOOK_ALL_ITEM) || have.has(lookItemId(category, id));
}

/** The person's selection with defaults for anything missing, unknown or not owned (e.g. after Pro ends). */
export function resolveLook(saved: unknown, entitlements: string[], pro: boolean, friends = 0): LookSelection {
  const s = saved && typeof saved === 'object' && !Array.isArray(saved) ? (saved as Record<string, unknown>) : {};
  const out = {} as LookSelection;
  for (const category of LOOK_CATEGORIES) {
    const wanted = s[category];
    const fallback = LOOK_DEFAULTS[category];
    out[category] = typeof wanted === 'string' && ownsLook(entitlements, pro, category, wanted, friends) ? wanted : fallback;
  }
  return out;
}
