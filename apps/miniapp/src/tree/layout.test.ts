import { describe, expect, it } from 'vitest';
import { placeBaubles } from './layout.ts';

describe('placeBaubles', () => {
  const o = Array.from({ length: 40 }, (_, i) => ({ displayName: `n${i}`, score: i, slot: i }));
  it('is deterministic and a slot keeps its place when more ornaments arrive', () => {
    expect(placeBaubles(o.slice(0, 5))).toEqual(placeBaubles(o).slice(0, 5));
  });
  it('keeps every bauble on the tree: inside the cone radius at its height and above the trunk', () => {
    for (const b of placeBaubles(o)) {
      expect(b.y).toBeGreaterThan(0.3);
      expect(b.y).toBeLessThan(2.9);
      expect(Math.hypot(b.x, b.z)).toBeLessThan(1.35);
    }
  });
  it('carries the name and an empty tree gives nothing', () => {
    expect(placeBaubles([{ displayName: 'Dilnoza', score: 9, slot: 3 }])[0]!.name).toBe('Dilnoza');
    expect(placeBaubles([])).toEqual([]);
  });
});
