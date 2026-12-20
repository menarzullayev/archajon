// Where the name of a city goes next to its dot: the first side whose box stays inside the globe's canvas and touches no other label and no other dot.
import type { Side } from './places.ts';

export interface Rect { x0: number; y0: number; x1: number; y1: number }
export interface Pt { x: number; y: number }

/** The box of a w x h label on `side` of a dot at (x, y), `gap` px away from the dot's centre. */
export function labelRect(side: Side, x: number, y: number, w: number, h: number, gap: number): Rect {
  switch (side) {
    case 'n': return { x0: x - w / 2, y0: y - gap - h, x1: x + w / 2, y1: y - gap };
    case 's': return { x0: x - w / 2, y0: y + gap, x1: x + w / 2, y1: y + gap + h };
    case 'e': return { x0: x + gap, y0: y - h / 2, x1: x + gap + w, y1: y + h / 2 };
    default: return { x0: x - gap - w, y0: y - h / 2, x1: x - gap, y1: y + h / 2 };
  }
}

export function rectsOverlap(a: Rect, b: Rect, pad = 2): boolean {
  return a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
}

/** Does a dot of radius `r` at `p` touch the box? */
export function rectHitsDot(rc: Rect, p: Pt, r: number): boolean {
  const dx = Math.max(rc.x0 - p.x, 0, p.x - rc.x1);
  const dy = Math.max(rc.y0 - p.y, 0, p.y - rc.y1);
  return dx * dx + dy * dy < r * r;
}

/** The first of `order` whose box is inside the canvas (`w` x `h`, 4 px margin), clear of the `placed` boxes and of the other `dots`; null when none fits. */
export function chooseSide(order: readonly Side[], rectOf: (s: Side) => Rect, placed: readonly Rect[], dots: readonly Pt[], w: number, h: number, dotRadius: number): Side | null {
  for (const s of order) {
    const r = rectOf(s);
    if (r.x0 < 4 || r.y0 < 4 || r.x1 > w - 4 || r.y1 > h - 4) continue;
    if (placed.some((p) => rectsOverlap(r, p))) continue;
    if (dots.some((d) => rectHitsDot(r, d, dotRadius))) continue;
    return s;
  }
  return null;
}
