// decision 84 (the bot's rule, decision 73): the saving per point against the smallest pack, shown on the Ballar tab.
import { describe, expect, it } from 'vitest';
import { packSavings, POINT_PACKS } from '../src/prices.js';

describe('packSavings', () => {
  it('gives 0% for the 5-point pack and the current percentages for the others', () => {
    expect(packSavings()).toEqual([
      { id: 'pack_5', pct: 0 }, { id: 'pack_10', pct: 8 }, { id: 'pack_25', pct: 14 }, { id: 'pack_50', pct: 18 }, { id: 'pack_100', pct: 23 },
    ]);
  });
  it('the biggest pack has the biggest saving', () => {
    const best = packSavings().reduce((a, s) => (s.pct > a.pct ? s : a));
    expect(best.id).toBe(POINT_PACKS[POINT_PACKS.length - 1]!.id);
  });
  it('never negative: a pack that costs more per point shows 0', () => {
    expect(packSavings([{ id: 'a', points: 5, stars: 10 }, { id: 'b', points: 10, stars: 30 }])).toEqual([{ id: 'a', pct: 0 }, { id: 'b', pct: 0 }]);
  });
});
