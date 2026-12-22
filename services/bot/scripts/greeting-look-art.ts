// The greeting look pictures (ARCHA.64): a festive tree in each look: needle-green tiers with snow on their edges, baubles that stay
// inside the tier they hang on, a trunk that meets the bottom tier, ground snow, snow and a brand mark. No names, no scores, no text but
// the brand mark, so one picture serves every language. Run from the repo root:
//   node node_modules/.pnpm/tsx@4.23.16/node_modules/tsx/dist/cli.mjs services/bot/scripts/greeting-look-art.ts
// The PNGs are rendered with headless Chrome (CHROME_EXECUTABLE) into services/bot/assets/greeting-looks.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const W = 1080, H = 1350;
const CX = W / 2;
const TOP = 330, BOTTOM = 1120, TIERS = 5, HALF = 330;
const TIER_H = (BOTTOM - TOP) / TIERS;
const OUT = resolve(import.meta.dirname, '../assets/greeting-looks');
const CHROME = process.env.CHROME_EXECUTABLE ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

interface Look {
  id: string;
  bgTop: string; bgBottom: string;
  needleLight: string; needleDark: string;
  trunk: string; star: string; brand: string;
  ornaments: string[];
  ground: string;            // the ground snow
  aurora?: [string, string]; // a soft band: green to violet
}
const LOOKS: Look[] = [
  { id: 'night', bgTop: '#0b2a4a', bgBottom: '#1b5e3b', needleLight: '#2a8a58', needleDark: '#165c39', trunk: '#5b3a1e', star: '#fdd835', brand: '#fdd835',
    ornaments: ['#fdd835', '#d9434e', '#fdd835', '#d9434e', '#ffffff'], ground: '#e8f3f5' },
  { id: 'real', bgTop: '#eaf4fb', bgBottom: '#cfe3f2', needleLight: '#3f9a5f', needleDark: '#1f6b40', trunk: '#6b4426', star: '#f0b400', brand: '#0b2a4a',
    ornaments: ['#f0b400', '#d9434e', '#e8862a', '#f0b400', '#ffffff'], ground: '#ffffff' },
  { id: 'aurora', bgTop: '#05101f', bgBottom: '#2a1f5c', needleLight: '#1f9a80', needleDark: '#0e5c4c', trunk: '#8a6bb0', star: '#6ee7b7', brand: '#6ee7b7',
    ornaments: ['#6ee7b7', '#c4b5fd', '#6ee7b7', '#c4b5fd', '#ffffff'], ground: '#dbe9f2', aurora: ['#6ee7b7', '#a78bfa'] },
];

/** Deterministic random (the same picture every render). */
function rng(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** The tier triangle: the top of tier t, its bottom edge, and the half-width at a height. Tiers overlap a little, as a real tree does. */
function tier(t: number) {
  const y0 = TOP + TIER_H * t;
  const y1 = TOP + TIER_H * (t + 1) + TIER_H * 0.25;
  const wBot = HALF * ((t + 1) / TIERS);
  const wTop = t === 0 ? 0 : HALF * (t / TIERS) * 0.85;
  const halfAt = (y: number) => wTop + (wBot - wTop) * ((y - y0) / (y1 - y0));
  return { y0, y1, wBot, wTop, halfAt };
}

/** ~16 baubles on the lower half, each placed so its whole circle is inside its tier (checked against the triangle at its own
 *  lowest point); no two closer than two radii; white at most twice, in the whole picture. Throws if a bauble would leave its tier. */
function baubles(look: Look, seed: number): string {
  const rnd = rng(seed);
  const plan: [number, number][] = [[1, 2], [2, 3], [3, 3], [4, 4]];   // [tier, count]; the bottom tier gets the most
  const out: string[] = [];
  const placed: [number, number, number][] = [];
  let white = 0;
  for (const [t, count] of plan) {
    const g = tier(t);
    const y = g.y0 + (g.y1 - g.y0) * 0.6;
    const r = 21 + rnd() * 4;
    const room = g.halfAt(y + r) - r - 6;
    const fracs = count === 2 ? [-0.5, 0.5] : count === 3 ? [-0.6, 0, 0.6] : [-0.75, -0.25, 0.25, 0.75];
    for (const k of fracs) {
      const x = CX + room * k;
      if (Math.abs(x - CX) + r + 6 > g.halfAt(y + r)) throw new Error(`bauble leaves tier ${t}`);
      for (const [px, py, pr] of placed) if (Math.hypot(px - x, py - y) < pr + r + 14) throw new Error('baubles touch');
      placed.push([x, y, r]);
      let colour = look.ornaments[Math.floor(rnd() * look.ornaments.length)]!;
      if (colour === '#ffffff') { if (white >= 2) colour = look.ornaments[0]!; else white++; }
      out.push(
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${colour}"/>`
        + `<circle cx="${(x - r * 0.32).toFixed(1)}" cy="${(y - r * 0.32).toFixed(1)}" r="${(r * 0.27).toFixed(1)}" fill="#ffffff" opacity="0.55"/>`,
      );
    }
  }
  return out.join('\n');
}

/** Snow dots (deterministic). */
function snow(color: string, n: number, seed: number): string {
  const rnd = rng(seed);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = rnd() * W, y = rnd() * H, r = 2 + rnd() * 5;
    out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${color}" opacity="${(0.5 + rnd() * 0.5).toFixed(2)}"/>`);
  }
  return out.join('');
}

function tierShapes(look: Look): { defs: string; body: string } {
  const defs: string[] = [];
  const body: string[] = [];
  for (let t = 0; t < TIERS; t++) {
    const g = tier(t);
    const pts = `${CX},${g.y0} ${CX + g.wBot},${g.y1} ${CX - g.wBot},${g.y1}`;
    defs.push(
      `<linearGradient id="n${look.id}${t}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${look.needleLight}"/><stop offset="1" stop-color="${look.needleDark}"/></linearGradient>`,
      `<clipPath id="c${look.id}${t}"><polygon points="${pts}"/></clipPath>`,
    );
    body.push(`<polygon points="${pts}" fill="url(#n${look.id}${t})"/>`);
    // a thin wavy snow cap along the tier's lower edge, clipped to the tier so it never leaves the silhouette
    const pts2 = [];
    for (let x = -g.wBot; x <= g.wBot; x += 12) pts2.push(`${(CX + x).toFixed(1)},${(g.y1 - 9 + 2.5 * Math.sin(x / 13)).toFixed(1)}`);
    for (let x = g.wBot; x >= -g.wBot; x -= 12) pts2.push(`${(CX + x).toFixed(1)},${(g.y1 - 2 + 2.5 * Math.sin(x / 13)).toFixed(1)}`);
    body.push(`<polygon points="${pts2.join(' ')}" fill="#ffffff" opacity="0.92" clip-path="url(#c${look.id}${t})"/>`);
  }
  return { defs: defs.join('\n'), body: body.join('\n') };
}

function svgFor(look: Look): string {
  const shapes = tierShapes(look);
  const bottom = tier(TIERS - 1);
  // trunk: its top sits inside the bottom tier, its foot below the tree (it meets the tier, not a tab under it)
  const trunk = `<rect x="${CX - 24}" y="${bottom.y1 - 40}" width="48" height="100" rx="8" fill="${look.trunk}"/>`;
  // star: a five-point star at the top
  const s = 58, cx = CX, cy = TOP - 18;
  const star: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? s * 0.46 : s;
    star.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
  }
  const aurora = look.aurora
    ? `<defs><linearGradient id="aur" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${look.aurora[0]}"/><stop offset="1" stop-color="${look.aurora[1]}"/></linearGradient>`
      + `<filter id="soft" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="22"/></filter></defs>`
      + `<path d="M-40 230 Q 270 130 540 250 T 1120 200 L 1120 360 Q 810 300 540 380 T -40 340 Z" fill="url(#aur)" opacity="0.42" filter="url(#soft)"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${look.bgTop}"/><stop offset="1" stop-color="${look.bgBottom}"/></linearGradient>
${shapes.defs}</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
${aurora}
${snow('#ffffff', 130, 7)}
${trunk}
${shapes.body}
${baubles(look, 11)}
<polygon points="${star.join(' ')}" fill="${look.star}"/>
<ellipse cx="${CX}" cy="1250" rx="${HALF * 1.15}" ry="26" fill="${look.ground}"/>
<text x="${CX}" y="1334" text-anchor="middle" font-family="monospace" font-size="40" letter-spacing="10" fill="${look.brand}">ARCHAJON</text>
</svg>`;
}

function main() {
  mkdirSync(OUT, { recursive: true });
  const tmp = resolve(tmpdir(), 'archa-look-art');
  mkdirSync(tmp, { recursive: true });
  for (const look of LOOKS) {
    const html = resolve(tmp, `${look.id}.html`);
    writeFileSync(html, `<!doctype html><html><body style="margin:0;background:#000">${svgFor(look)}</body></html>`);
    const png = resolve(OUT, `${look.id}.png`);
    execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${W},${H}`, `--screenshot=${png}`, `file:///${html.replace(/\\/g, '/')}`], { stdio: 'ignore' });
    console.log('rendered', look.id, png);
  }
}
main();
