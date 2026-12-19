// Generates the night splash brand icon: src/ui/splash-icon.svg and the React component src/ui/SplashIcon.tsx.
// Deterministic (seeded PRNG): the same dots, colours and opacities every run.
// Run: node scripts/gen-splash-icon.mjs (also part of `pnpm --filter @archajon/miniapp gen`).
import { writeFileSync } from 'node:fs';

const SVG_OUT = new URL('../src/ui/splash-icon.svg', import.meta.url);
const TSX_OUT = new URL('../src/ui/SplashIcon.tsx', import.meta.url);

// mulberry32: tiny seeded PRNG, enough for a stable scatter.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(0x5eed1234);

const round = (n, d = 1) => Number(n.toFixed(d));
const lerp = (a, b, t) => a + (b - a) * t;
const mixHex = (a, b, t) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `#${pa.map((v, i) => Math.round(lerp(v, pb[i], t)).toString(16).padStart(2, '0')).join('')}`;
};

// Quantised palettes keep the generated component small in the main bundle and the picture deterministic.
const BODY_COLORS = Array.from({ length: 8 }, (_, i) => mixHex('#9ff5e3', '#e6fff9', i / 7));
const GARLAND_COLORS = Array.from({ length: 4 }, (_, i) => mixHex('#ffd27a', '#fff1c4', i / 3));
const STAR_COLORS = Array.from({ length: 4 }, (_, i) => mixHex('#ffe08a', '#fff6d6', i / 3));
const COLORS = [...BODY_COLORS, ...GARLAND_COLORS, ...STAR_COLORS];
const BODY_COLOR_BASE = 0;
const GARLAND_COLOR_BASE = BODY_COLORS.length;
const STAR_COLOR_BASE = GARLAND_COLOR_BASE + GARLAND_COLORS.length;
const BODY_OPACITY = [0.75, 0.83, 0.92, 1];
const GOLD_OPACITY = [0.9, 0.95, 1];
const OPACITY = [...BODY_OPACITY, ...GOLD_OPACITY];
// One style index per (colour, opacity): 8 body colours x 4 opacities, then 4 garland and 4 star colours x 3 opacities.
// Each dot packs into 30 bits (x 9, y 9, r 6, style 6) = 5 chars of a 64-char alphabet.
const PACK_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const CX = 256;
// Tree spans y 43..467 and x 77..435 (~84% height, ~70% width), centred on the 512 canvas.
const STAR_Y = 95;
const STAR_OUTER = 52;
const STAR_INNER = 22;
const CONE_TOP = 125;
const CONE_BOTTOM = 467;
const CONE_HALF = 178;

const dots = []; // { cx, cy, r, colorIndex, opacityIndex }

// Teal-mint tree body: 300 dots, denser along the centre line and the bottom edges.
for (let i = 0; i < 300; i++) {
  const mode = rand();
  let t;
  let u;
  if (mode < 0.45) {
    // centre-line spine, biased towards the lower half
    t = Math.pow(rand(), 0.7);
    u = (rand() < 0.5 ? -1 : 1) * Math.pow(rand(), 2) * 0.55;
  } else if (mode < 0.8) {
    // bottom edges
    t = 0.45 + rand() * 0.55;
    u = (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.5);
  } else {
    // uniform fill of the cone
    t = Math.sqrt(rand());
    u = rand() * 2 - 1;
  }
  const y = lerp(CONE_TOP, CONE_BOTTOM, t);
  const half = t * CONE_HALF;
  const x = CX + u * half;
  const color = Math.floor(rand() * BODY_COLORS.length);
  const opacity = Math.floor(rand() * BODY_OPACITY.length);
  dots.push({
    cx: Math.round(x), cy: Math.round(y),
    r: round(3.5 + rand() * 3.5, 1),
    colorIndex: BODY_COLOR_BASE + color,
    opacityIndex: opacity,
    style: color * 4 + opacity,
  });
}

// Four warm-gold spiral garland bands winding down the cone (4 x 28 = 112 dots).
for (let band = 0; band < 4; band++) {
  const phase = (band * Math.PI) / 2;
  for (let j = 0; j < 28; j++) {
    const f = j / 27;
    const t = 0.08 + f * 0.86;
    const y = lerp(CONE_TOP, CONE_BOTTOM, t);
    const half = t * CONE_HALF * 0.92;
    const angle = f * Math.PI * 2 + phase;
    const x = CX + Math.sin(angle) * half;
    const color = Math.floor(rand() * GARLAND_COLORS.length);
    const opacity = Math.floor(rand() * GOLD_OPACITY.length);
    dots.push({
      cx: Math.round(x), cy: Math.round(y),
      r: round(4.5 + rand() * 3.5, 1),
      colorIndex: GARLAND_COLOR_BASE + color,
      opacityIndex: 4 + opacity,
      style: 32 + color * 3 + opacity,
    });
  }
}

// Gold five-point star made of 45 dots (20 on the outline, 25 inside), centred above the cone.
const star = [];
for (let i = 0; i < 10; i++) {
  const radius = i % 2 === 0 ? STAR_OUTER : STAR_INNER;
  const angle = -Math.PI / 2 + (i * Math.PI) / 5;
  star.push({ x: CX + Math.cos(angle) * radius, y: STAR_Y + Math.sin(angle) * radius });
}
const inPolygon = (x, y, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};
const starDot = (x, y, rMin, rMax) => {
  const color = Math.floor(rand() * STAR_COLORS.length);
  const opacity = Math.floor(rand() * GOLD_OPACITY.length);
  return {
    cx: Math.round(x), cy: Math.round(y), r: round(rMin + rand() * (rMax - rMin), 1),
    colorIndex: STAR_COLOR_BASE + color, opacityIndex: 4 + opacity,
    style: 44 + color * 3 + opacity,
  };
};
for (let i = 0; i < 10; i++) {
  const a = star[i], b = star[(i + 1) % 10];
  dots.push(starDot(a.x, a.y, 4.5, 6.5));
  dots.push(starDot((a.x + b.x) / 2, (a.y + b.y) / 2, 4, 6));
}
let inside = 0;
while (inside < 25) {
  const x = CX + (rand() * 2 - 1) * STAR_OUTER;
  const y = STAR_Y + (rand() * 2 - 1) * STAR_OUTER;
  if (!inPolygon(x, y, star)) continue;
  dots.push(starDot(x, y, 4, 6));
  inside++;
}

// Compact encoding for the component: 5 chars per dot, 6 bits each (x 9, y 9, r10-35 6, style 6 = 30 bits).
const data = dots.map((d) => {
  const v = (d.cx << 21) | (d.cy << 12) | ((Math.round(d.r * 10) - 35) << 6) | d.style;
  let s = '';
  for (let k = 4; k >= 0; k--) s += PACK_CHARS[(v >>> (k * 6)) & 63];
  return s;
}).join('');

const defsSvg = `    <radialGradient id="splash-tree-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#2fd3b8" stop-opacity="0.45" />
      <stop offset="100%" stop-color="#2fd3b8" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="splash-star-glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#ffe8a8" stop-opacity="0.55" />
      <stop offset="40%" stop-color="#ffd27a" stop-opacity="0.22" />
      <stop offset="100%" stop-color="#ffd27a" stop-opacity="0" />
    </radialGradient>`;

const glowsSvg = `  <ellipse cx="${CX}" cy="296" rx="200" ry="190" fill="url(#splash-tree-glow)" />
  <circle cx="${CX}" cy="${STAR_Y}" r="70" fill="url(#splash-star-glow)" />`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
${defsSvg}
  </defs>
${glowsSvg}
${dots.map((d) => `  <circle cx="${d.cx}" cy="${d.cy}" r="${d.r}" fill="${COLORS[d.colorIndex]}" opacity="${OPACITY[d.opacityIndex]}" />`).join('\n')}
</svg>
`;

const defsTsx = `        <radialGradient id="splash-tree-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#2fd3b8" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#2fd3b8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="splash-star-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffe8a8" stopOpacity="0.55" />
          <stop offset="40%" stopColor="#ffd27a" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#ffd27a" stopOpacity="0" />
        </radialGradient>`;

const tsx = `/* GENERATED from scripts/gen-splash-icon.mjs. Do not edit. */
const COLORS = [${COLORS.map((c) => `'${c}'`).join(', ')}];
const OPACITY = [${OPACITY.join(', ')}];
const PACK = '${PACK_CHARS}';
const DOTS = '${data}';

export function SplashIcon({ className = '' }: { className?: string }) {
  const dots = Array.from({ length: DOTS.length / 5 }, (_, n) => {
    let v = 0;
    for (let k = 0; k < 5; k++) v = v * 64 + PACK.indexOf(DOTS[n * 5 + k]!);
    const x = v >>> 21, y = (v >>> 12) & 511, rc = (v >>> 6) & 63, s = v & 63;
    const body = s < 32;
    const g = body ? 0 : s < 44 ? 32 : 44;
    const ci = body ? s >> 2 : (s < 44 ? 8 : 12) + Math.floor((s - g) / 3);
    const oi = body ? s & 3 : 4 + ((s - g) % 3);
    return <circle key={n} cx={x} cy={y} r={(rc + 35) / 10} fill={COLORS[ci]!} opacity={OPACITY[oi]!} />;
  });
  return (
    <svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" className={className}>
      <defs>
${defsTsx}
      </defs>
      <ellipse cx="${CX}" cy="296" rx="200" ry="190" fill="url(#splash-tree-glow)" />
      <circle cx="${CX}" cy="${STAR_Y}" r="70" fill="url(#splash-star-glow)" />
      {dots}
    </svg>
  );
}
`;

writeFileSync(SVG_OUT, svg);
writeFileSync(TSX_OUT, tsx);
console.log(`gen-splash-icon: ${dots.length} dots -> splash-icon.svg, SplashIcon.tsx`);
