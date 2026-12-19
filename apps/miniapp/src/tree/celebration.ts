import { store } from '../state/storage.ts';
import { tierFor, tierToCelebrate, type CelebrateTier } from './tiers.ts';

/** Per-tree last seen decoration tier (owner decision 33): a tier moment plays once when the tree crosses it. */
export const seenTierKey = (treeId: string): string => `archajon.tierSeen.${treeId}`;
export const readSeenTier = (treeId: string, storage: Pick<typeof store, 'get'> = store): number | null => {
  const raw = storage.get(seenTierKey(treeId));
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
/**
 * Records the current count for `treeId` and returns the tier to celebrate, if any.
 * First ever visit stores the tier already reached without a moment (7 friends counts as seen for 5).
 * The seen tier only goes up: crossing a tier writes it at once, so a reload never repeats the moment,
 * and a later drop (a deleted guess) does not lower it.
 */
export function noteSeenTier(treeId: string, count: number, storage: Pick<typeof store, 'get' | 'set'> = store): CelebrateTier | null {
  const key = seenTierKey(treeId);
  const last = readSeenTier(treeId, storage);
  if (last == null) {
    storage.set(key, String(tierFor(count)));
    return null;
  }
  const tier = tierToCelebrate(last, count);
  if (tier != null) storage.set(key, String(tier));
  return tier;
}
