import { escapeXml } from './share-card.js';
import type { GreetingLook } from './greeting-look.js';

/**
 * Idea 2+3: the result picture. A tree drawn as a triangle of ornaments, one per answer, the best score at the top.
 * Pure SVG from numbers and resolved names; rasterising to PNG for Telegram is a separate step (see the PR).
 * The caller passes the name already resolved for the viewer ("Anonim" when the guesser hid it), so no hidden name can reach the picture.
 */
export const RESULT_PICTURE_MAX = 60;

export interface PictureOrnament { name: string; score: number }
export interface ResultPictureInput {
  title: string;
  lang: string;
  total: number;
  ornaments: PictureOrnament[];
  url: string;
  /** the look (palette) of the picture; absent = night, the picture every tree has had */
  look?: GreetingLook | undefined;
}

/** The colours of one look: the background gradient, the title and text colour, the accent, and the ornament fills (top-scored gold / others). */
export interface PicturePalette { bgTop: string; bgBottom: string; title: string; accent: string; ornamentTop: string; ornamentRest: string; ornamentText: string; name: string }
export const PICTURE_PALETTES: Record<GreetingLook, PicturePalette> = {
  night: { bgTop: '#0b2a4a', bgBottom: '#1b5e3b', title: '#ffffff', accent: '#fdd835', ornamentTop: '#fdd835', ornamentRest: '#ffffff', ornamentText: '#1b5e3b', name: '#ffffff' },
  real: { bgTop: '#eef6fc', bgBottom: '#c9e0f1', title: '#0b2a4a', accent: '#7a5a00', ornamentTop: '#f0b400', ornamentRest: '#ffffff', ornamentText: '#0b2a4a', name: '#0b2a4a' },
  aurora: { bgTop: '#05101f', bgBottom: '#2a1f5c', title: '#e6f7ff', accent: '#6ee7b7', ornamentTop: '#6ee7b7', ornamentRest: '#c4b5fd', ornamentText: '#05101f', name: '#e6f7ff' },
};

/** Rows of a triangle: 1, 2, 3, ... ornaments; the last row takes the rest. Best first, so row 0 (the top) holds the best. */
export function rowsOf(n: number): number[] {
  const rows: number[] = [];
  let left = n;
  for (let r = 1; left > 0; r++) { const k = Math.min(r, left); rows.push(k); left -= k; }
  return rows;
}

export function renderResultPicture(p: ResultPictureInput): string {
  const w = 1080, h = 1350;
  const pal = PICTURE_PALETTES[p.look ?? 'night'];
  const sorted = [...p.ornaments].sort((a, b) => b.score - a.score).slice(0, RESULT_PICTURE_MAX);
  const rows = rowsOf(sorted.length);
  const rowH = Math.min(120, 780 / Math.max(rows.length, 1));
  const top = 360;
  const dots: string[] = [];
  let idx = 0;
  rows.forEach((k, r) => {
    const y = top + r * rowH;
    const gap = Math.min(170, 760 / k);
    for (let j = 0; j < k; j++) {
      const o = sorted[idx++]!;
      const x = w / 2 + (j - (k - 1) / 2) * gap;
      const radius = Math.max(20, Math.min(46, rowH * 0.36));
      const score = Math.max(0, Math.min(10, Math.trunc(o.score)));
      dots.push(`<circle cx="${x}" cy="${y}" r="${radius}" fill="${score >= 8 ? pal.ornamentTop : pal.ornamentRest}"/>`
        + `<text x="${x}" y="${y + 6}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(radius * 0.7)}" fill="${pal.ornamentText}">${score}</text>`
        + `<text x="${x}" y="${y + radius + 22}" text-anchor="middle" font-family="sans-serif" font-size="22" fill="${pal.name}">${escapeXml(o.name.slice(0, 16))}</text>`);
    }
  });
  const title = escapeXml(p.title.slice(0, 60));
  const count = escapeXml(`${p.total}`);
  const url = escapeXml(p.url.slice(0, 120));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" lang="${escapeXml(p.lang)}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal.bgTop}"/><stop offset="1" stop-color="${pal.bgBottom}"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/>
<text x="${w / 2}" y="150" text-anchor="middle" font-family="sans-serif" font-size="72" font-weight="bold" fill="${pal.title}">${title}</text>
<text x="${w / 2}" y="230" text-anchor="middle" font-family="sans-serif" font-size="40" fill="${pal.accent}">${count}</text>
${dots.join('\n')}
<text x="${w / 2}" y="1290" text-anchor="middle" font-family="monospace" font-size="34" fill="${pal.accent}">${url}</text>
</svg>`;
}
