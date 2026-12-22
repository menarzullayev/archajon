// The greeting look pictures (ARCHA.64): a festive tree in each look, drawn with the shared tree art (packages/shared/src/tree-art.ts).
// No names, no scores, no text but the brand mark, so one picture serves every language. Run from the repo root:
//   node node_modules/.pnpm/tsx@4.23.16/node_modules/tsx/dist/cli.mjs services/bot/scripts/greeting-look-art.ts
// The PNGs are then rendered with headless Chrome (CHROME_EXECUTABLE) into services/bot/assets/greeting-looks.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { treeArtSvg, type TreePalette } from '../../../packages/shared/src/tree-art.ts';

const W = 1080, H = 1350;
const OUT = resolve(import.meta.dirname, '../assets/greeting-looks');
const CHROME = process.env.CHROME_EXECUTABLE ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

interface Look { id: string; bg: [string, string]; snow: string; aurora?: string; tree: TreePalette; brand: string }
const LOOKS: Look[] = [
  { // lights: the night sky over a green hill, warm baubles
    id: 'night', bg: ['#0b2a4a', '#1b5e3b'], snow: '#ffffff', brand: '#fdd835',
    tree: { leaf: '#1f7a4d', leafShade: '#165c39', trunk: '#5b3a1e', star: '#fdd835', ballTop: '#fdd835', ballRest: '#d9434e', ballText: '#1b5e3b', label: '#fdd835' },
  },
  { // realistic: a pale winter day, snow on the ground
    id: 'real', bg: ['#eef6fc', '#c9e0f1'], snow: '#ffffff', brand: '#0b2a4a',
    tree: { leaf: '#2e8b57', leafShade: '#1f6b40', trunk: '#7a4f2a', star: '#f0b400', ballTop: '#f0b400', ballRest: '#d9434e', ballText: '#0b2a4a', label: '#0b2a4a' },
  },
  { // aurora: a dark sky with a green-violet band
    id: 'aurora', bg: ['#05101f', '#2a1f5c'], snow: '#e6f7ff', aurora: '#6ee7b7', brand: '#6ee7b7',
    tree: { leaf: '#14806a', leafShade: '#0e5c4c', trunk: '#8a6bb0', star: '#6ee7b7', ballTop: '#6ee7b7', ballRest: '#c4b5fd', ballText: '#05101f', label: '#e6f7ff' },
  },
];

/** Deterministic snow (the same picture every render). */
function snow(color: string, n: number): string {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = rnd() * W, y = rnd() * H, r = 2 + rnd() * 5;
    out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${color}" opacity="${(0.5 + rnd() * 0.5).toFixed(2)}"/>`);
  }
  return out.join('');
}

/** The decorative baubles: no text, so no score or name can show. */
const BALLS = Array.from({ length: 18 }, (_, i) => ({ top: i % 5 === 0 }));

function svgFor(l: Look): string {
  const tree = treeArtSvg({ cx: W / 2, top: 330, bottom: 1120, halfWidth: 330, palette: l.tree, balls: BALLS, labels: false, fontFamily: 'sans-serif' });
  const aurora = l.aurora
    ? `<path d="M0 260 Q 270 180 540 260 T 1080 240 L 1080 330 Q 810 290 540 350 T 0 330 Z" fill="${l.aurora}" opacity="0.18"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${l.bg[0]}"/><stop offset="1" stop-color="${l.bg[1]}"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
${aurora}
${snow(l.snow, 140)}
${tree.svg}
<text x="${W / 2}" y="1275" text-anchor="middle" font-family="monospace" font-size="40" letter-spacing="10" fill="${l.brand}">ARCHAJON</text>
</svg>`;
}

function main() {
  mkdirSync(OUT, { recursive: true });
  const tmp = resolve(tmpdir(), 'archa-look-art');
  mkdirSync(tmp, { recursive: true });
  for (const l of LOOKS) {
    const html = resolve(tmp, `${l.id}.html`);
    writeFileSync(html, `<!doctype html><html><body style="margin:0;background:#000">${svgFor(l)}</body></html>`);
    const png = resolve(OUT, `${l.id}.png`);
    execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${W},${H}`, `--screenshot=${png}`, `file:///${html.replace(/\\/g, '/')}`], { stdio: 'ignore' });
    console.log('rendered', l.id, png);
  }
}
main();
