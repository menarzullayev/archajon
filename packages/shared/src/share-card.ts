import { t, type Lang } from './i18n/index.js';

/** B4 item 2 (2026-12-21): share cards are SVG images built from the tree's public numbers. story = phone, og = link preview, qr = the link as a card (no QR encoder yet). */
export const SHARE_CARD_KINDS = ['story', 'og', 'qr'] as const;
export type ShareCardKind = (typeof SHARE_CARD_KINDS)[number];

const SIZE: Record<ShareCardKind, [number, number]> = { story: [1080, 1920], og: [1200, 630], qr: [600, 600] };

/** XML-escapes text for an SVG element; every user-provided string goes through this. */
export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

export interface ShareCardInput {
  kind: ShareCardKind;
  lang: Lang;
  title: string;
  level: string;
  guessCount: number;
  url: string;
}

/** Deterministic: the same tree numbers always give the same bytes. Never shows a guesser's name. */
export function renderShareCard(p: ShareCardInput): string {
  const [w, h] = SIZE[p.kind];
  const title = escapeXml(p.title.slice(0, 60));
  const guesses = escapeXml(t(p.lang, 'shareCardGuesses').replace('{n}', String(p.guessCount)));
  const heading = escapeXml(t(p.lang, 'shareCardTitle'));
  const cta = escapeXml(t(p.lang, 'shareCardCta'));
  const url = escapeXml(p.url.slice(0, 120));
  const big = Math.round(w * 0.08);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b2a4a"/><stop offset="1" stop-color="#1b5e3b"/></linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#bg)"/>
<text x="${w / 2}" y="${h * 0.22}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(big * 0.6)}" fill="#fdd835">${heading}</text>
<text x="${w / 2}" y="${h * 0.42}" text-anchor="middle" font-family="sans-serif" font-size="${big}" font-weight="bold" fill="#ffffff">${title}</text>
<text x="${w / 2}" y="${h * 0.52}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(big * 0.7)}" fill="#e8f5e9">${escapeXml(p.level)} · ${guesses}</text>
<text x="${w / 2}" y="${h * 0.8}" text-anchor="middle" font-family="sans-serif" font-size="${Math.round(big * 0.5)}" fill="#ffffff">${cta}</text>
<text x="${w / 2}" y="${h * 0.87}" text-anchor="middle" font-family="monospace" font-size="${Math.round(big * 0.42)}" fill="#fdd835">${url}</text>
</svg>`;
}
