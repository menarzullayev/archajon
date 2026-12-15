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
