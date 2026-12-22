/**
 * The tree drawing shared by the result picture (idea 2+3) and the greeting looks: tiers, a trunk that touches the lowest tier,
 * a star, a soft snow ground with snowflakes, and balls (ornaments) on the tiers, the first ball at the top. Pure SVG; the caller
 * chooses the colours and passes balls only when it wants them. No scores or names are known here.
 */
export interface TreePalette { leaf: string; leafShade: string; trunk: string; star: string; ballTop: string; ballRest: string; ballText: string; label: string }
export interface TreeBall { text?: string; label?: string; top?: boolean }
export interface TreeGeometry { cx: number; top: number; bottom: number; halfWidth: number }
export interface TreeArtOptions extends TreeGeometry {
  palette: TreePalette;
  balls?: TreeBall[];
  /** show each ball's label under it (only when the balls are few enough to read) */
  labels?: boolean;
  /** a font stack for the SVG text (the caller loads the house fonts) */
  fontFamily?: string;
  /** snow ground and snowflakes under the tree */
  snow?: boolean;
}
export interface TreeSlot { x: number; y: number; r: number }

/** Tiers needed for n balls: tier t (1-based) holds t balls, so n balls need the smallest T with T(T+1)/2 >= n. At least 3 tiers. */
export function tiersFor(n: number): number {
  let t = 1;
  while (t * (t + 1) / 2 < n) t++;
  return Math.max(3, t);
}

/** Where the balls go, top first: tier by tier (tier t holds t+1 balls, centred on the tier). */
export function ballSlots(n: number, g: TreeGeometry): TreeSlot[] {
  if (n <= 0) return [];
  const tiers = tiersFor(n);
  const tierH = (g.bottom - g.top) / tiers;
  const slots: TreeSlot[] = [];
  for (let t = 0; t < tiers && slots.length < n; t++) {
    const k = Math.min(t + 1, n - slots.length);
    const y = g.top + tierH * (t + 0.55);
    const half = g.halfWidth * ((t + 1) / tiers) * 0.8;
    for (let j = 0; j < k; j++) {
      const f = k === 1 ? 0 : -1 + (2 * j) / (k - 1);
      const r = Math.max(16, Math.min(44, tierH * 0.34, (half / Math.max(k, 1)) * 0.9));
      slots.push({ x: g.cx + f * half, y, r });
    }
  }
  return slots;
}

const SNOWFLAKES: Array<[number, number, number]> = [[90, 60, 6], [980, 110, 5], [150, 260, 4], [930, 330, 7], [60, 520, 5], [1010, 560, 4], [200, 700, 6], [880, 760, 5]];

/** The tree and its balls. Returns the SVG fragment and the ball slots, so the caller can place text around them. */
export function treeArtSvg(o: TreeArtOptions): { svg: string; slots: TreeSlot[] } {
  const p = o.palette;
  const f = o.fontFamily ?? 'sans-serif';
  const n = o.balls?.length ?? 0;
  const tiers = tiersFor(n);
  const tierH = (o.bottom - o.top) / tiers;
  const lowestBottom = o.top + tierH * tiers + tierH * 0.25;
  const parts: string[] = [];
  if (o.snow) {
    parts.push(`<defs><filter id="tree-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`);
    parts.push(`<ellipse cx="${o.cx}" cy="${lowestBottom + 8}" rx="${o.halfWidth * 1.25}" ry="34" fill="#ffffff" opacity="0.9"/>`);
    for (const [x, y, r] of SNOWFLAKES) parts.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" opacity="0.7"/>`);
  }
  // trunk: from inside the lowest tier down, so it touches the tree in every count
  parts.push(`<rect x="${o.cx - 22}" y="${lowestBottom - 14}" width="44" height="70" rx="6" fill="${p.trunk}"/>`);
  for (let t = 0; t < tiers; t++) {
    const y0 = o.top + tierH * t, y1 = o.top + tierH * (t + 1) + tierH * 0.25;
    const wBot = o.halfWidth * ((t + 1) / tiers);
    parts.push(`<polygon points="${o.cx},${y0} ${o.cx + wBot},${y1} ${o.cx - wBot},${y1}" fill="${t % 2 ? p.leafShade : p.leaf}"/>`);
  }
  // star: sized to the top tier, with room above the tree (the caller keeps the top clear)
  const s = Math.min(70, Math.max(26, tierH * 0.3));
  const y = o.top - s * 0.4;
  const star = [[0, -1], [0.27, -0.37], [0.95, -0.31], [0.44, 0.14], [0.59, 0.81], [0, 0.45], [-0.59, 0.81], [-0.44, 0.14], [-0.95, -0.31], [-0.27, -0.37]]
    .map(([dx, dy]) => `${o.cx + dx! * s},${y + dy! * s}`).join(' ');
  parts.push(`<polygon points="${star}" fill="${p.star}"/>`);
  const balls = o.balls ?? [];
  const slots = ballSlots(balls.length, o);
  balls.forEach((b, i) => {
    const sl = slots[i]!;
    const gold = !!b.top;
    parts.push(`<circle cx="${sl.x}" cy="${sl.y}" r="${sl.r}" fill="${gold ? p.ballTop : p.ballRest}"${gold ? ' filter="url(#tree-glow)"' : ''}/>`);
    if (b.text !== undefined) parts.push(`<text x="${sl.x}" y="${sl.y + sl.r * 0.35}" text-anchor="middle" font-family="${f}" font-size="${Math.round(sl.r * 0.9)}" font-weight="700" fill="${p.ballText}">${esc(b.text)}</text>`);
    if (o.labels && b.label) parts.push(`<text x="${sl.x}" y="${sl.y + sl.r + 24}" text-anchor="middle" font-family="${f}" font-size="22" fill="${p.label}">${esc(b.label)}</text>`);
  });
  return { svg: parts.join('\n'), slots };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
