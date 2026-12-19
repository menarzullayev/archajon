// Friends' baubles on the tree (owner decisions 2026-12-19, 12-17): a set of glass "?" places that grows 15 -> 25 -> 40,
// the best guesser hangs highest, and each tier adds a decoration to the tree.

/** The places on the tree for `n` friends: 15 until they are full, then 25, then 40 (the tree never shows more). */
export const TIER_CAPS = [15, 25, 40] as const;
export const MAX_PLACES = TIER_CAPS[TIER_CAPS.length - 1]!;
export function placesFor(n: number): number {
  return TIER_CAPS.find((c) => n < c) ?? MAX_PLACES;
}

/** Decorations unlocked by the number of friends: 5 the garland lights, 15 the snow falls, 25 the star shines, 40 the tree is fully dressed. */
export interface Dress { garland: boolean; snow: boolean; starRays: boolean; full: boolean }
export function dressFor(n: number): Dress {
  return { garland: n >= 5, snow: n >= 15, starRays: n >= 25, full: n >= 40 };
}

export interface Friend { key: string; label: string; score: number; photo?: string | null; hidden?: boolean }
/** The friends in hanging order: highest score first (it hangs at the top, under the owner's ribbon); a tie keeps the given order. At most 40. */
export function hangingOrder<T extends { score: number }>(friends: readonly T[]): T[] {
  return friends.map((f, i) => ({ f, i })).sort((a, b) => b.f.score - a.f.score || a.i - b.i).slice(0, MAX_PLACES).map((x) => x.f);
}
