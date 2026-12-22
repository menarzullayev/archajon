import { escapeXml } from './share-card.js';
import { CARD_MARK } from './card.js';
import { DICTS, LANGS, type Lang } from './i18n/index.js';
import { treeArtSvg, type TreeBall } from './tree-art.js';
const t = (l: Lang, key: 'resultCount' | 'resultEmpty') => (DICTS[l] as Record<string, string>)[key]!;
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
export interface PicturePalette { bgTop: string; bgBottom: string; title: string; accent: string; ornamentTop: string; ornamentRest: string; ornamentText: string; name: string; leaf: string; leafShade: string; trunk: string; star: string }
export const PICTURE_PALETTES: Record<GreetingLook, PicturePalette> = {
  night: { bgTop: '#0b2a4a', bgBottom: '#1b5e3b', title: '#ffffff', accent: '#fdd835', ornamentTop: '#fdd835', ornamentRest: '#ffffff', ornamentText: '#1b5e3b', name: '#ffffff', leaf: '#1f7a4d', leafShade: '#14583a', trunk: '#6b4a2b', star: '#fdd835' },
  real: { bgTop: '#eef6fc', bgBottom: '#c9e0f1', title: '#0b2a4a', accent: '#7a5a00', ornamentTop: '#f0b400', ornamentRest: '#ffffff', ornamentText: '#0b2a4a', name: '#0b2a4a', leaf: '#2e8b57', leafShade: '#1f6b43', trunk: '#8a5a2b', star: '#f0b400' },
  aurora: { bgTop: '#05101f', bgBottom: '#2a1f5c', title: '#e6f7ff', accent: '#6ee7b7', ornamentTop: '#6ee7b7', ornamentRest: '#c4b5fd', ornamentText: '#05101f', name: '#e6f7ff', leaf: '#0f766e', leafShade: '#0b4f4a', trunk: '#3b2a5c', star: '#6ee7b7' },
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
  const lang = (LANGS as readonly string[]).includes(p.lang) ? (p.lang as Lang) : 'uz';
  const sorted = [...p.ornaments].sort((a, b) => b.score - a.score).slice(0, RESULT_PICTURE_MAX);
  const n = sorted.length;
  const labels = n > 0 && n <= 12;
  const balls: TreeBall[] = sorted.map((o, i) => {
    const score = Math.max(0, Math.min(10, Math.trunc(o.score)));
    return { text: String(score), ...(labels ? { label: escapeXml(o.name.slice(0, 16)) } : {}), top: i === 0 || score >= 8 };
  });
  const tree = treeArtSvg({
    cx: w / 2, top: 430, bottom: 1120, halfWidth: 330, labels, snow: true, fontFamily: "'Noto Sans', 'Noto Sans Arabic', sans-serif",
    palette: { leaf: pal.leaf, leafShade: pal.leafShade, trunk: pal.trunk, star: pal.star, ballTop: pal.ornamentTop, ballRest: pal.ornamentRest, ballText: pal.ornamentText, label: pal.name },
    balls,
  });
  const title = escapeXml(p.title.slice(0, 60));
  const head = n === 0 ? t(lang, 'resultEmpty') : t(lang, 'resultCount').replace('{n}', String(n));
  const rtl = lang === 'ar' ? 'rtl' : 'ltr';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" lang="${escapeXml(lang)}" direction="${rtl}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal.bgTop}"/><stop offset="1" stop-color="${pal.bgBottom}"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/>
<text x="${w / 2}" y="170" text-anchor="middle" font-family="sans-serif" font-size="72" font-weight="bold" fill="${pal.title}">${title}</text>
<text x="${w / 2}" y="240" text-anchor="middle" font-family="sans-serif" font-size="40" fill="${pal.accent}">${escapeXml(head)}</text>
${tree.svg}
<text x="${w / 2}" y="1270" text-anchor="middle" font-family="sans-serif" font-size="38" font-weight="bold" fill="${pal.title}">Archajon · ${escapeXml(CARD_MARK)}</text>
</svg>`;
}
