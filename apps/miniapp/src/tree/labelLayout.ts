// Pure screen-space layout of the friends' name labels on the 3D tree (owner decision 32):
// every label stays visible and inside the frame, never covers any ball's disc (own or another friend's),
// the owner's ribbon or another label. Preferred place: centred directly under its own ball, touching with a
// 2 px gap; then right, left and above. Only when none of those fits does the label move outwards with a
// leader line back to its ball. Labels may sit on the sky left/right of the tree; they keep an 8 px frame margin.

export interface Rect { x: number; y: number; w: number; h: number }
/** One friend's ball on screen: centre (x, y), on-screen disc radius `r`, and the measured size of its label. */
export interface BallLabel { id: string; x: number; y: number; w: number; h: number; r?: number | undefined }

export interface LabelLayoutInput {
  balls: readonly BallLabel[];
  ribbon?: Rect | null | undefined;
  /** Buttons and counters drawn over the tree: a label under one of them could not be read. */
  blocked?: readonly Rect[] | undefined;
  /** The visible frame in the same screen coordinates (usually 0,0,width,height). */
  frame: Rect;
  /** Space between a ball's disc and an attached label (default 2 px). */
  gap?: number | undefined;
  /** Distance between successive outward steps of a leader label (default 14 px). */
  step?: number | undefined;
  /** Inset from the frame edge (default 8 px). */
  margin?: number | undefined;
  /** Minimum free space between two rectangles and around balls/ribbon (default 2 px). */
  pad?: number | undefined;
  /** Grid scan step of the last-resort fallback (default 6 px). */
  gridStep?: number | undefined;
}

export type LabelSide = 'below' | 'right' | 'left' | 'above' | 'grid';
export interface LabelPlacement extends Rect {
  id: string;
  /** True when the label was moved away from its ball and needs a leader line. */
  leader: boolean;
  side: LabelSide;
  /** True when no free place was found (the label is still returned, visible, as a last resort). */
  conflict: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function overlaps(a: Rect, b: Rect, pad: number): boolean {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
}

function overlapsBall(a: Rect, ball: BallLabel, pad: number): boolean {
  const cx = clamp(ball.x, a.x, a.x + a.w);
  const cy = clamp(ball.y, a.y, a.y + a.h);
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const rr = (ball.r ?? 0) + pad;
  return dx * dx + dy * dy < rr * rr;
}

function inside(r: Rect, area: Rect): boolean {
  const e = 1e-6;
  return r.x >= area.x - e && r.y >= area.y - e && r.x + r.w <= area.x + area.w + e && r.y + r.h <= area.y + area.h + e;
}

function fits(r: Rect, placed: readonly Rect[], ribbon: Rect | null, balls: readonly BallLabel[], area: Rect, pad: number): boolean {
  if (!inside(r, area)) return false;
  if (ribbon && overlaps(r, ribbon, pad)) return false;
  for (const p of placed) if (overlaps(r, p, pad)) return false;
  for (const b of balls) if (overlapsBall(r, b, pad)) return false;
  return true;
}

/**
 * Deterministic: the same input always gives the same placements (balls are handled in input order).
 * For each ball the label tries, in order: centred under the ball (2 px gap), right, left, above — all touching
 * the ball and without a leader. If all four are blocked it steps outwards in the same order with a leader line,
 * and if even that fails a deterministic grid scan inside the frame finds a free place. Labels never overlap a
 * ball disc, the ribbon or another label; if no free place exists the placement is marked `conflict`.
 */
export function layoutLabels(input: LabelLayoutInput): LabelPlacement[] {
  const margin = input.margin ?? 8;
  const pad = input.pad ?? 2;
  const gap = input.gap ?? 2;
  const step = input.step ?? 14;
  const gridStep = input.gridStep ?? 6;
  const area: Rect = {
    x: input.frame.x + margin,
    y: input.frame.y + margin,
    w: Math.max(0, input.frame.w - 2 * margin),
    h: Math.max(0, input.frame.h - 2 * margin),
  };
  const ribbon = input.ribbon ?? null;
  const balls = input.balls;
  const placed: LabelPlacement[] = [];
  const rects: Rect[] = [...(input.blocked ?? [])];

  const accept = (ball: BallLabel, r: Rect, side: LabelSide, leader: boolean, conflict = false): void => {
    const p: LabelPlacement = { id: ball.id, x: r.x, y: r.y, w: r.w, h: r.h, leader, side, conflict };
    placed.push(p);
    rects.push(p);
  };

  for (const ball of balls) {
    const { w, h } = ball;
    const rad = ball.r ?? 0;

    // 1. touching the ball, no leader: under (centred), right, left, above
    const attached: [LabelSide, Rect][] = [
      ['below', { x: ball.x - w / 2, y: ball.y + rad + gap, w, h }],
      ['right', { x: ball.x + rad + gap, y: ball.y - h / 2, w, h }],
      ['left', { x: ball.x - rad - gap - w, y: ball.y - h / 2, w, h }],
      ['above', { x: ball.x - w / 2, y: ball.y - rad - gap - h, w, h }],
    ];
    let done = false;
    for (const [side, rect] of attached) {
      if (fits(rect, rects, ribbon, balls, area, pad)) { accept(ball, rect, side, false); done = true; break; }
    }
    if (done) continue;

    // 2. moved outwards from the ball, with a leader line: under, right, left, above at each step
    const maxK = Math.max(4, Math.ceil(Math.max(area.w, area.h) / step) + 2);
    for (let k = 1; k <= maxK && !done; k++) {
      const off = gap + k * step;
      const outward: [LabelSide, Rect][] = [
        ['below', { x: ball.x - w / 2, y: ball.y + rad + off, w, h }],
        ['right', { x: ball.x + rad + off, y: ball.y - h / 2, w, h }],
        ['left', { x: ball.x - rad - off - w, y: ball.y - h / 2, w, h }],
        ['above', { x: ball.x - w / 2, y: ball.y - rad - off - h, w, h }],
      ];
      for (const [side, rect] of outward) {
        if (fits(rect, rects, ribbon, balls, area, pad)) { accept(ball, rect, side, true); done = true; break; }
      }
    }
    if (done) continue;

    // 3. last resort: deterministic scan outward from the ball's preferred place in gridStep rings, so a
    //    label that had to leave its ball still stays as near to it as possible
    const maxY = area.y + area.h - h;
    const maxX = area.x + area.w - w;
    const gxMax = Math.max(0, Math.floor((maxX - area.x) / gridStep));
    const gyMax = Math.max(0, Math.floor((maxY - area.y) / gridStep));
    const gx0 = Math.min(gxMax, Math.max(0, Math.round((clamp(ball.x - w / 2, area.x, maxX) - area.x) / gridStep)));
    const gy0 = Math.min(gyMax, Math.max(0, Math.round((clamp(ball.y + rad + gap, area.y, maxY) - area.y) / gridStep)));
    const maxR = Math.max(gxMax, gyMax);
    const tryCell = (ix: number, iy: number): void => {
      if (done || ix < 0 || iy < 0 || ix > gxMax || iy > gyMax) return;
      const r2: Rect = { x: area.x + ix * gridStep, y: area.y + iy * gridStep, w, h };
      if (fits(r2, rects, ribbon, balls, area, pad)) { accept(ball, r2, 'grid', true); done = true; }
    };
    for (let r = 0; r <= maxR && !done; r++) {
      if (r === 0) { tryCell(gx0, gy0); continue; }
      for (let dx = -r; dx <= r && !done; dx++) { tryCell(gx0 + dx, gy0 - r); tryCell(gx0 + dx, gy0 + r); }
      for (let dy = -r + 1; dy <= r - 1 && !done; dy++) { tryCell(gx0 - r, gy0 + dy); tryCell(gx0 + r, gy0 + dy); }
    }
    if (!done) {
      // no free place exists: still deterministic, in frame if possible and visible (the caller may shorten it)
      const fallback: Rect = {
        x: clamp(ball.x - w / 2, area.x, Math.max(area.x, area.x + area.w - w)),
        y: clamp(ball.y + rad + gap, area.y, Math.max(area.y, area.y + area.h - h)),
        w, h,
      };
      accept(ball, fallback, 'below', true, true);
    }
  }
  return placed;
}
