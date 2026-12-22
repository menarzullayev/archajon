import { describe, expect, it } from 'vitest';
import { SPIN_PITY_N, SPIN_PRIZES, drawPrize, drawRarity, nextPity } from '../src/spin.js';

// Idea 19: the draw. The pity rule: the SPIN_PITY_N-th spin without a rare-or-better prize is rare or better, whatever the random numbers say.
const UNITS = [0, 0.01, 0.3, 0.5, 0.7, 0.85, 0.93, 0.99, 0.999999];
describe('daily spin draw (idea 19)', () => {
  it('the weights: low numbers give common, the top of the range gives legendary', () => {
    expect(drawRarity(0, 0)).toBe('common');
    expect(drawRarity(0, 0.999)).toBe('legendary');
  });
  it('the pity guarantee: from SPIN_PITY_N - 1 spins without a rare, every draw is rare or better', () => {
    for (const u of UNITS) {
      expect(['rare', 'epic', 'legendary']).toContain(drawRarity(SPIN_PITY_N - 1, u));
      expect(['rare', 'epic', 'legendary']).toContain(drawRarity(SPIN_PITY_N + 5, u));
    }
  });
  it('one spin before the guarantee can still be common', () => {
    expect(drawRarity(SPIN_PITY_N - 2, 0)).toBe('common');
  });
  it('the counter: a rare-or-better prize resets it, any other prize adds one', () => {
    expect(nextPity(4, 'common')).toBe(5);
    expect(nextPity(9, 'rare')).toBe(0);
    expect(nextPity(9, 'legendary')).toBe(0);
  });
  it('every rarity has at least one prize, and the prize comes from its rarity', () => {
    for (const r of ['common', 'rare', 'epic', 'legendary'] as const) expect(SPIN_PRIZES.some((p) => p.rarity === r)).toBe(true);
    for (const u of UNITS) for (const pick of [0, 0.5, 0.999]) {
      const d = drawPrize(0, u, pick);
      expect(SPIN_PRIZES.find((p) => p.id === d.prize)!.rarity).toBe(d.rarity);
    }
  });
});
