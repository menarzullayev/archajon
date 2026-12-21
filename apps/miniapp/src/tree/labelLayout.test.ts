import { describe, expect, it } from 'vitest';
import { layoutLabels, type BallLabel, type LabelPlacement, type Rect } from './labelLayout.ts';

const FRAME: Rect = { x: 0, y: 0, w: 360, h: 640 };
const RIBBON: Rect = { x: 116, y: 42, w: 128, h: 24 };
const MARGIN = 8;

/** Deterministic pseudo-random generator so the dense fixtures are the same on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0x100000000; };
}

/** A dense cluster of `n` balls in the middle of the tree with tier-dependent ball radii and label sizes. */
function denseBalls(n: number, seed = 7): BallLabel[] {
  const r = rng(seed);
  const w = n >= 40 ? 44 : n >= 25 ? 56 : 72;
  const h = n >= 40 ? 14 : n >= 25 ? 16 : 18;
  const radius = n >= 40 ? 14 : n >= 25 ? 16 : 19;
  const out: BallLabel[] = [];
  for (let i = 0; i < n; i++) {
    // a tight cluster: 70..290 x 110..520, with some balls nearly on top of each other
    const clusterX = i % 3 === 0 ? 150 + r() * 60 : 70 + r() * 220;
    const clusterY = i % 4 === 0 ? 280 + r() * 60 : 110 + r() * 410;
    out.push({ id: `f${i}`, x: clusterX, y: clusterY, w: w + (i % 5) * 2, h, r: radius });
  }
  return out;
}

function overlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function overlapsDisc(a: Rect, ball: BallLabel): boolean {
  const cx = Math.max(a.x, Math.min(ball.x, a.x + a.w));
  const cy = Math.max(a.y, Math.min(ball.y, a.y + a.h));
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const r = ball.r ?? 0;
  return dx * dx + dy * dy < r * r;
}

function check(placements: LabelPlacement[], balls: BallLabel[], ribbon: Rect | null) {
  expect(placements).toHaveLength(balls.length);
  expect(new Set(placements.map((p) => p.id)).size).toBe(balls.length);
  for (const p of placements) {
    expect(p.conflict, `${p.id} had no free place`).toBe(false);
    expect(p.x).toBeGreaterThanOrEqual(FRAME.x + MARGIN);
    expect(p.y).toBeGreaterThanOrEqual(FRAME.y + MARGIN);
    expect(p.x + p.w).toBeLessThanOrEqual(FRAME.x + FRAME.w - MARGIN);
    expect(p.y + p.h).toBeLessThanOrEqual(FRAME.y + FRAME.h - MARGIN);
    if (ribbon) expect(overlap(p, ribbon), `${p.id} covers the ribbon`).toBe(false);
    for (const b of balls) expect(overlapsDisc(p, b), `${p.id} covers ball ${b.id}`).toBe(false);
  }
  for (let i = 0; i < placements.length; i++) {
    for (let j = i + 1; j < placements.length; j++) {
      expect(overlap(placements[i]!, placements[j]!), `${placements[i]!.id} overlaps ${placements[j]!.id}`).toBe(false);
    }
  }
}

describe('layoutLabels', () => {
  for (const n of [8, 25, 40]) {
    it(`no label overlaps any ball disc, ribbon or label and stays in the 8 px margin for ${n} dense balls`, () => {
      const balls = denseBalls(n);
      const placements = layoutLabels({ balls, ribbon: RIBBON, frame: FRAME });
      check(placements, balls, RIBBON);
    });
  }

  it('is deterministic: the same input gives the same layout', () => {
    const balls = denseBalls(40, 99);
    const a = layoutLabels({ balls, ribbon: RIBBON, frame: FRAME });
    const b = layoutLabels({ balls: balls.map((x) => ({ ...x })), ribbon: { ...RIBBON }, frame: { ...FRAME } });
    expect(b).toEqual(a);
  });

  it('keeps labels inside the 8 px frame margin even when balls sit at its edges', () => {
    const balls: BallLabel[] = [
      { id: 'tl', x: 2, y: 2, w: 80, h: 18, r: 12 },
      { id: 'tr', x: 358, y: 2, w: 80, h: 18, r: 12 },
      { id: 'bl', x: 2, y: 638, w: 80, h: 18, r: 12 },
      { id: 'br', x: 358, y: 638, w: 80, h: 18, r: 12 },
      { id: 'top', x: 180, y: 10, w: 80, h: 18, r: 12 },
    ];
    const placements = layoutLabels({ balls, ribbon: RIBBON, frame: FRAME });
    check(placements, balls, RIBBON);
  });

  it('prefers directly under its own ball, centred, with a 2 px gap and no leader', () => {
    const balls: BallLabel[] = [{ id: 'a', x: 180, y: 300, w: 60, h: 18, r: 16 }];
    const [p] = layoutLabels({ balls, frame: FRAME });
    expect(p!.side).toBe('below');
    expect(p!.leader).toBe(false);
    expect(p!.x + p!.w / 2).toBeCloseTo(180);
    expect(p!.y).toBeCloseTo(300 + 16 + 2);
  });

  it('falls back to right, then left, then above the ball without a leader', () => {
    const own: BallLabel = { id: 'own', x: 180, y: 300, w: 60, h: 18, r: 10 };
    const blockBelow: BallLabel = { id: 'below', x: 180, y: 322, w: 60, h: 18, r: 10 };
    const blockRight: BallLabel = { id: 'right', x: 215, y: 300, w: 60, h: 18, r: 10 };
    const blockLeft: BallLabel = { id: 'left', x: 145, y: 300, w: 60, h: 18, r: 10 };

    const right = layoutLabels({ balls: [own, blockBelow], frame: FRAME }).find((p) => p.id === 'own')!;
    expect(right.side).toBe('right');
    expect(right.leader).toBe(false);
    expect(right.x).toBeCloseTo(180 + 10 + 2);
    expect(right.y + right.h / 2).toBeCloseTo(300);

    const left = layoutLabels({ balls: [own, blockBelow, blockRight], frame: FRAME }).find((p) => p.id === 'own')!;
    expect(left.side).toBe('left');
    expect(left.leader).toBe(false);
    expect(left.x + left.w).toBeCloseTo(180 - 10 - 2);

    const above = layoutLabels({ balls: [own, blockBelow, blockRight, blockLeft], frame: FRAME }).find((p) => p.id === 'own')!;
    expect(above.side).toBe('above');
    expect(above.leader).toBe(false);
    expect(above.y + above.h).toBeCloseTo(300 - 10 - 2);
  });

  it('moves outwards with a leader only after under, right, left and above are all blocked', () => {
    const own: BallLabel = { id: 'own', x: 180, y: 300, w: 60, h: 18, r: 10 };
    const blockers: BallLabel[] = [
      { id: 'b1', x: 180, y: 322, w: 60, h: 18, r: 10 },
      { id: 'b2', x: 215, y: 300, w: 60, h: 18, r: 10 },
      { id: 'b3', x: 145, y: 300, w: 60, h: 18, r: 10 },
      { id: 'b4', x: 180, y: 278, w: 60, h: 18, r: 10 },
    ];
    const ownPlacement = layoutLabels({ balls: [own, ...blockers], frame: FRAME }).find((p) => p.id === 'own')!;
    expect(ownPlacement.leader).toBe(true);
    expect(ownPlacement.conflict).toBe(false);
    expect(ownPlacement.side === 'grid' || ownPlacement.side === 'below' || ownPlacement.side === 'right' || ownPlacement.side === 'left' || ownPlacement.side === 'above').toBe(true);
  });

  it('never lets a label cover a ball disc that is not its own', () => {
    // one ball sits right where the default label under another ball would go
    const balls: BallLabel[] = [
      { id: 'a', x: 180, y: 300, w: 70, h: 18, r: 16 },
      { id: 'b', x: 180, y: 336, w: 70, h: 18, r: 16 },
    ];
    const placements = layoutLabels({ balls, frame: FRAME });
    check(placements, balls, null);
  });

  it('a label keeps clear of the buttons drawn over the tree', () => {
    const ball: BallLabel = { id: 'a', x: 200, y: 200, w: 112, h: 20, r: 15 };
    const buttons: Rect[] = [{ x: 300, y: 180, w: 44, h: 44 }, { x: 130, y: 212, w: 140, h: 30 }];
    const [free] = layoutLabels({ balls: [{ ...ball, w: 60 }], blocked: [buttons[0]!], frame: FRAME });
    expect(free!.side).toBe('below');
    const [moved] = layoutLabels({ balls: [ball], blocked: buttons, frame: FRAME });
    expect(moved!.conflict).toBe(false);
    for (const b of buttons) expect(overlap(moved!, b)).toBe(false);
  });
});
