import type { Key } from '../i18n/translate.ts';

export type Level = 'plain' | 'silver' | 'gold' | 'diamond';
export const LEVEL_KEYS: Record<Level, Key> = { plain: 'uiLevelPlain', silver: 'uiLevelSilver', gold: 'uiLevelGold', diamond: 'uiLevelDiamond' };
/** Friends needed per level. Copy of services/api/src/domain.ts LEVEL_THRESHOLDS (the API does not publish them; API-GAPS.md #14). */
export const LEVEL_AT: Record<Exclude<Level, 'plain'>, number> = { silver: 3, gold: 10, diamond: 25 };
const ORDER: Level[] = ['plain', 'silver', 'gold', 'diamond'];

export const asLevel = (s: string): Level => (ORDER as string[]).includes(s) ? (s as Level) : 'plain';
/** The next level and how many more friends it needs; null at the top. */
export function nextLevel(guessCount: number): { level: Exclude<Level, 'plain'>; need: number } | null {
  for (const l of ['silver', 'gold', 'diamond'] as const) if (guessCount < LEVEL_AT[l]) return { level: l, need: LEVEL_AT[l] - guessCount };
  return null;
}

/** How alive the tree looks with `friends` guesses (idea 7): 0 pale and slim, 1 full colour and full size. It moves with every friend and fastest at the start. */
export function treeLife(friends: number): number {
  const steps = [[0, 0], [LEVEL_AT.silver, 0.45], [LEVEL_AT.gold, 0.8], [LEVEL_AT.diamond, 1]] as const;
  for (let i = 1; i < steps.length; i++) {
    const [n0, v0] = steps[i - 1]!; const [n1, v1] = steps[i]!;
    if (friends < n1) return v0 + ((v1 - v0) * Math.max(0, friends - n0)) / (n1 - n0);
  }
  return 1;
}
export const levelOf = (friends: number): Level => (friends >= LEVEL_AT.diamond ? 'diamond' : friends >= LEVEL_AT.gold ? 'gold' : friends >= LEVEL_AT.silver ? 'silver' : 'plain');
