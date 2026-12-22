/**
 * The tree drawing shared by the result picture (idea 2+3) and the greeting looks: a triangle of tiers with a trunk and a star,
 * and balls (ornaments) placed on the tiers, the first ball at the top. Pure SVG, no names unless the caller passes them.
 * One renderer, many palettes: the caller chooses the colours; nothing here knows about scores or people.
 */
export interface TreePalette { leaf: string; leafShade: string; trunk: string; star: string; ballTop: string; ballRest: string; ballText: string; label: string }
export interface TreeBall { text?: string; label?: string; top?: boolean }
export interface TreeArtOptions {
  cx: number; top: number; bottom: number; halfWidth: number;
  palette: TreePalette;
  balls?: TreeBall[];
  /** show each ball's label under it (only when the balls are few enough to read) */
  labels?: boolean;
  fontFamily?: string;
}
export interface TreeSlot { x: number; y: number; r: number }

/** Tiers needed to hold n balls: tier t (1-based) takes t balls, so the top tiers are small and the picture grows downward. */
export function tiersFor(n: number): number {
  let t = 2, held = 0;
  while (held < n) { t++; held += t - 1; }
  return Math.max(3, Math.min(t, 10));
}

/** Where the balls go, top first: tier by tier, each tier spread across its width. */
export function ballSlots(n: number, o: Pick<TreeArtOptions, 'cx' | 'top' | 'bottom' | 'halfWidth'>): TreeSlot[] {
  if (n <= 0) return [];
  const tiers = tiersFor(n);
  const tierH = (o.bottom - o.top) / tiers;
  const slots: TreeSlot[] = [];
  let left = n;
  for (let t = 0; t < tiers && left > 0; t++) {
    const yMid = o.top + tierH * (t + 0.6);
    const halfHere = o.halfWidth * ((t + 1) / tiers) * 0.85;
    const want = Math.min(t + 1 + (t === tiers - 1 ? 2 : 0), left);
    const cap = Math.min(want, n - slots.length);
    for (let k = 0; k < cap; k++) {
      const f = cap === 1 ? 0 : -1 + (2 * k) / (cap - 1);
      slots.push({ x: o.cx + f * halfHere, y: yMid, r: Math.max(16, Math.min(44, tierH * 0.34, halfHere / Math.max(cap, 1) * 0.9)) });
    }
    left -= cap;
  }
  // any leftovers (very large n) go on the bottom tier
  while (slots.length < n) { const s = slots.at(-1)!; slots.push({ ...s, x: s.x + s.r * 2.2 }); }
  return slots.slice(0, n);
}

/** The tree itself and its balls. Returns the SVG fragment and the slots, so the caller can place text around the balls. */
export function treeArtSvg(o: TreeArtOptions): { svg: string; slots: TreeSlot[] } {
  const p = o.palette;
  const f = o.fontFamily ?? 'sans-serif';
  const tiers = tiersFor(o.balls?.length ?? 0);
  const tierH = (o.bottom - o.top) / tiers;
  const parts: string[] = [];
  // trunk
  parts.push(`<rect x="${o.cx - 22}" y="${o.bottom - 6}" width="44" height="${Math.round(tierH * 0.5)}" rx="6" fill="${p.trunk}"/>`);
  // tiers: each a triangle, the lower ones wider
  for (let t = 0; t < tiers; t++) {
    const y0 = o.top + tierH * t, y1 = o.top + tierH * (t + 1) + tierH * 0.25;
    const wBot = o.halfWidth * ((t + 1) / tiers);
    const wTop = t === 0 ? 0 : o.halfWidth * (t / tiers) * 0.85;
    parts.push(`<polygon points="${o.cx},${y0} ${o.cx + wBot},${y1} ${o.cx - wBot},${y1}" fill="${t % 2 ? p.leafShade : p.leaf}"/>`);
    if (t > 0) parts.push(`<polygon points="${o.cx},${y0} ${o.cx + wTop},${y0 + 4} ${o.cx - wTop},${y0 + 4}" fill="${p.leafShade}" opacity="0.5"/>`);
  }
  // star at the top
  const s = Math.max(18, tierH * 0.42);
  parts.push(`<polygon points="${o.cx},${o.top - s} ${o.cx + s * 0.28},${o.top - s * 0.38} ${o.cx + s},${o.top - s * 0.3} ${o.cx + s * 0.45},${o.top + s * 0.1} ${o.cx + s * 0.6},${o.top + s * 0.7} ${o.cx},${o.top + s * 0.35} ${o.cx - s * 0.6},${o.top + s * 0.7} ${o.cx - s * 0.45},${o.top + s * 0.1} ${o.cx - s},${o.top - s * 0.3} ${o.cx - s * 0.28},${o.top - s * 0.38}" fill="${p.star}"/>`);
  const balls = o.balls ?? [];
  const slots = ballSlots(balls.length, o);
  balls.forEach((b, i) => {
    const sl = slots[i]!;
    parts.push(`<circle cx="${sl.x}" cy="${sl.y}" r="${sl.r}" fill="${b.top ? p.ballTop : p.ballRest}"/>`);
    if (b.text !== undefined) parts.push(`<text x="${sl.x}" y="${sl.y + sl.r * 0.35}" text-anchor="middle" font-family="${f}" font-size="${Math.round(sl.r * 0.9)}" font-weight="700" fill="${p.ballText}">${esc(b.text)}</text>`);
    if (o.labels && b.label) parts.push(`<text x="${sl.x}" y="${sl.y + sl.r + 24}" text-anchor="middle" font-family="${f}" font-size="22" fill="${p.label}">${esc(b.label)}</text>`);
  });
  return { svg: parts.join('\n'), slots };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
