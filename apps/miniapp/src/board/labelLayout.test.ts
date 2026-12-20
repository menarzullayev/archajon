import { describe, expect, it } from 'vitest';
import { chooseSide, labelRect, rectHitsDot, rectsOverlap } from './labelLayout.ts';

describe('label layout', () => {
  it('puts the box on the asked side of the dot, gap px away', () => {
    expect(labelRect('n', 100, 100, 60, 12, 14)).toEqual({ x0: 70, y0: 74, x1: 130, y1: 86 });
    expect(labelRect('s', 100, 100, 60, 12, 14)).toEqual({ x0: 70, y0: 114, x1: 130, y1: 126 });
    expect(labelRect('e', 100, 100, 60, 12, 14)).toEqual({ x0: 114, y0: 94, x1: 174, y1: 106 });
    expect(labelRect('w', 100, 100, 60, 12, 14)).toEqual({ x0: 26, y0: 94, x1: 86, y1: 106 });
  });

  it('knows overlapping boxes and dots touching a box', () => {
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 5, y0: 5, x1: 20, y1: 20 })).toBe(true);
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 30, y0: 0, x1: 40, y1: 10 })).toBe(false);
    expect(rectHitsDot({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x: 14, y: 5 }, 6)).toBe(true);
    expect(rectHitsDot({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x: 30, y: 5 }, 6)).toBe(false);
  });

  it('takes the first side that is free: not off the canvas, not over a label, not over another dot', () => {
    const at = { x: 100, y: 100 };
    const rectOf = (s: 'n' | 's' | 'e' | 'w') => labelRect(s, at.x, at.y, 60, 12, 14);
    expect(chooseSide(['n', 's'], rectOf, [], [], 300, 300, 7)).toBe('n');
    // a label already sits north: go south
    expect(chooseSide(['n', 's'], rectOf, [rectOf('n')], [], 300, 300, 7)).toBe('s');
    // another dot sits where the east box would be
    expect(chooseSide(['e', 'w'], rectOf, [], [{ x: 150, y: 100 }], 300, 300, 7)).toBe('w');
    // north would leave the canvas
    expect(chooseSide(['n', 's'], (s) => labelRect(s, 100, 10, 60, 12, 14), [], [], 300, 300, 7)).toBe('s');
    // nothing fits
    expect(chooseSide(['n'], rectOf, [rectOf('n')], [], 300, 300, 7)).toBeNull();
  });
});
