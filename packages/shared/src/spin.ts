// Idea 19 (daily spin). The prize table and the draw are pure: the server passes in the random numbers, so the draw is testable.
// Rarity weights out of 100 for a normal spin; the pity rule: after SPIN_PITY_N - 1 spins without a rare-or-better prize, the next
// spin is rare or better (its weights inside that group are the rare+ part of the table).

export const SPIN_RARITIES = ['common', 'rare', 'epic', 'legendary'] as const;
export type SpinRarity = (typeof SPIN_RARITIES)[number];

export const SPIN_PRIZES: readonly { id: string; rarity: SpinRarity; glyph: string }[] = [
  { id: 'bauble_red', rarity: 'common', glyph: '🔴' },
  { id: 'bauble_blue', rarity: 'common', glyph: '🔵' },
  { id: 'bell_silver', rarity: 'rare', glyph: '🔔' },
  { id: 'star_gold', rarity: 'rare', glyph: '⭐' },
  { id: 'snow_crystal', rarity: 'epic', glyph: '❄️' },
  { id: 'angel_glow', rarity: 'epic', glyph: '👼' },
  { id: 'golden_crown', rarity: 'legendary', glyph: '👑' },
];

/** A rare-or-better spin is guaranteed on the SPIN_PITY_N-th spin without one. */
export const SPIN_PITY_N = 10;

const WEIGHTS: Record<SpinRarity, number> = { common: 70, rare: 22, epic: 7, legendary: 1 };
const RARE_PLUS: SpinRarity[] = ['rare', 'epic', 'legendary'];

/** The rarity for one spin. `sinceRare` = spins since the last rare-or-better prize; `unit` gives numbers in [0, 1). */
export function drawRarity(sinceRare: number, unit: number): SpinRarity {
  const pool: SpinRarity[] = sinceRare >= SPIN_PITY_N - 1 ? RARE_PLUS : [...SPIN_RARITIES];
  const total = pool.reduce((n, r) => n + WEIGHTS[r], 0);
  let x = unit * total;
  for (const r of pool) {
    x -= WEIGHTS[r];
    if (x < 0) return r;
  }
  return pool[pool.length - 1]!;
}

/** The prize for one spin: its rarity, then one of that rarity's prizes (`pick` in [0, 1)). */
export function drawPrize(sinceRare: number, unit: number, pick: number): { rarity: SpinRarity; prize: string } {
  const rarity = drawRarity(sinceRare, unit);
  const options = SPIN_PRIZES.filter((p) => p.rarity === rarity);
  return { rarity, prize: options[Math.min(options.length - 1, Math.floor(pick * options.length))]!.id };
}

/** The pity counter after a spin: back to 0 on a rare-or-better prize, else one more. */
export function nextPity(sinceRare: number, rarity: SpinRarity): number {
  return RARE_PLUS.includes(rarity) ? 0 : sinceRare + 1;
}

export const prizeOf = (id: string) => SPIN_PRIZES.find((p) => p.id === id);
