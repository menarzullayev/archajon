// Friends' baubles on the tree (owner decisions 2026-12-19, 12-17): a set of glass "?" places that grows 15 -> 25 -> 40,
// the best guesser hangs highest, and each tier adds a decoration to the tree.

/** The places on the tree for `n` friends: 15 until they are full, then 25, then 40 (the tree never shows more). */
export const TIER_CAPS = [15, 25, 40] as const;
export const MAX_PLACES = TIER_CAPS[TIER_CAPS.length - 1]!;
export function placesFor(n: number): number {
  return TIER_CAPS.find((c) => n < c) ?? MAX_PLACES;
}

/** Which of the `cap` places (highest first) the `m` friends take: spread evenly over the whole tree, the best guesser still
 *  in place 0 (owner 2026-12-20: 10 friends on 15 places all sat at the top in one gold lump, the "?" places below). */
export function friendSlots(m: number, cap: number): number[] {
  const n = Math.min(m, cap);
  return Array.from({ length: n }, (_, i) => Math.floor((i * cap) / n));
}

/** Decorations unlocked by the number of friends: 5 the garland lights, 15 the snow falls, 25 the star shines, 40 the tree is fully dressed. */
export interface Dress { garland: boolean; snow: boolean; starRays: boolean; full: boolean }
export function dressFor(n: number): Dress {
  return { garland: n >= 5, snow: n >= 15, starRays: n >= 25, full: n >= 40 };
}

/** A place on the front of the tree: `f` the height (0 the foot, 1 the top), `a` the angle to the side in radians. */
export interface Spot { f: number; a: number }
/** Where the person's ten own answers hang while they make the tree: a pyramid of 4, 3, 2 and 1, from the foot up, so no ball covers another. */
export const ANSWER_SPOTS: readonly Spot[] = ([[0.18, [-1.1, -0.36, 0.36, 1.1]], [0.37, [-0.95, 0, 0.95]], [0.55, [-0.5, 0.5]], [0.73, [0]]] as const).flatMap(([f, as]) => as.map((a) => ({ f, a })));

/** `glyph`: an emoji on the ball instead of the first letter; `spot`: a fixed place on the side the person sees instead of one by score (the tree then sways and does not turn); `quiet`: a ball without a name tag. */
export interface Friend { key: string; label: string; score: number; photo?: string | null; hidden?: boolean; glyph?: string | undefined; spot?: Spot | undefined; quiet?: boolean | undefined }
/** The friends in hanging order: highest score first (it hangs at the top, under the owner's ribbon); a tie keeps the given order. At most 40. */
export function hangingOrder<T extends { score: number }>(friends: readonly T[]): T[] {
  return friends.map((f, i) => ({ f, i })).sort((a, b) => b.f.score - a.f.score || a.i - b.i).slice(0, MAX_PLACES).map((x) => x.f);
}

/** The owner's tier moment (owner decision 33): the friend counts at which the tree gets a new decoration and the owner sees it once. */
export const FRIEND_TIERS = [5, 15, 25, 40] as const;
export type CelebrateTier = (typeof FRIEND_TIERS)[number];
/** The highest decoration tier reached with `count` friends (0 before the first tier). */
export function tierFor(count: number): 0 | CelebrateTier {
  let out: 0 | CelebrateTier = 0;
  for (const t of FRIEND_TIERS) if (count >= t) out = t;
  return out;
}
/**
 * The tier to celebrate when the owner last saw `lastSeen` (null = first ever visit for this tree: already seen, no moment)
 * and now has `count` friends: the highest newly reached tier, or null when nothing new was crossed. Never looks back down:
 * a deleted guess that drops the count does not make the same tier new again later.
 */
export function tierToCelebrate(lastSeen: number | null | undefined, count: number): CelebrateTier | null {
  if (lastSeen == null) return null;
  const reached = tierFor(count);
  return reached > lastSeen && reached !== 0 ? reached : null;
}
