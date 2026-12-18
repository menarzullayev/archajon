import { existsSync } from 'node:fs';
import { LANGS, t } from '@archajon/shared';
import { describe, expect, it } from 'vitest';
import { BOT_URL, dirOf, renderPage, TOKENS } from './page.ts';
import { LANDING_LANGS, TEXTS, type Texts } from './texts.ts';

const page = (lang: (typeof LANDING_LANGS)[number]): string => renderPage({ lang, qrPath: 'M0 0h1v1h-1z', qrSize: 21, assets: { js: '/l/assets/main-x.js', css: ['/l/assets/main-x.css'] } });

describe('the landing languages', () => {
  it('are exactly the product languages', () => {
    expect([...LANDING_LANGS].sort()).toEqual([...LANGS].sort());
  });

  it('every language has every text, none empty, with the placeholders the page fills in', () => {
    for (const l of LANDING_LANGS) {
      const x = TEXTS[l];
      for (const [k, v] of Object.entries(x) as [keyof Texts, Texts[keyof Texts]][]) {
        const flat = Array.isArray(v) ? v.flat() : [v];
        expect(flat.length, `${l}.${k}`).toBeGreaterThan(0);
        for (const s of flat) expect(String(s).trim(), `${l}.${k}`).not.toBe('');
      }
      expect(x.steps, l).toHaveLength(3);
      expect(x.trust, l).toHaveLength(4);
      expect(x.names, l).toHaveLength(4);
      expect(x.players, l).toContain('{n}');
      expect(x.days, l).toContain('{n}');
      expect(x.resultBody, l).toContain('{score}');
    }
  });

  it('the headline is the product tagline of the bot and the Mini App in the same language', () => {
    for (const l of LANDING_LANGS) expect(TEXTS[l].h1, l).toBe(t(l, 'uiTagline'));
  });

  it('the product term for the sealed letters is the one of the Mini App navigation (Maktub, Письма, ...)', () => {
    expect(TEXTS.uz.lettersTitle).toContain(t('uz', 'uiNavLetters'));
    expect(TEXTS.ru.lettersTitle).toContain(t('ru', 'uiNavLetters'));
    expect(TEXTS.kk.lettersTitle).toContain(t('kk', 'uiNavLetters'));
    expect(TEXTS.tg.lettersTitle).toContain(t('tg', 'uiNavLetters'));
    expect(TEXTS.ar.lettersTitle).toContain(t('ar', 'uiNavLetters'));
  });
});

describe('the rendered page', () => {
  it('carries no inline style, inline script or event handler (the page is served under a strict CSP)', () => {
    for (const l of LANDING_LANGS) {
      const h = page(l);
      expect(h, l).not.toMatch(/\sstyle=/i);
      expect(h, l).not.toMatch(/<script(?![^>]*\ssrc=)/i);
      expect(h, l).not.toMatch(/\son[a-z]+=/i);
      expect(h, l).not.toMatch(/javascript:/i);
    }
  });

  it('every call to action opens the bot with the web source, and says the same words', () => {
    expect(BOT_URL).toBe('https://t.me/archajon_game?start=src_web');
    for (const l of LANDING_LANGS) {
      const h = page(l);
      const ctas = [...h.matchAll(/<a class="btn[^"]*" href="([^"]+)"[^>]*>([^<]*)</g)];
      expect(ctas.length, l).toBe(3);   // header, hero, closing block
      for (const [, href, label] of ctas) { expect(href, l).toBe(BOT_URL); expect(label, l).toBe(TEXTS[l].cta); }
    }
  });

  it('is in the right language and direction, with all seven alternates and the share card', () => {
    for (const l of LANDING_LANGS) {
      const h = page(l);
      expect(h).toContain(`<html lang="${l}" dir="${l === 'ar' ? 'rtl' : 'ltr'}">`);
      expect(h).toContain(`<title>${TEXTS[l].title}</title>`);   // no title carries & < > or a double quote
      for (const o of LANDING_LANGS) expect(h).toContain(`hreflang="${o}" href="${TOKENS.base}/?lang=${o}"`);
      expect(h).toContain(`property="og:image" content="${TOKENS.base}/l/og.jpg?v=1"`);
    }
    expect(dirOf('ar')).toBe('rtl');
    expect(dirOf('uz')).toBe('ltr');
  });

  it('leaves each placeholder for the API exactly where it belongs', () => {
    const h = page('uz');
    expect(h).toContain(`<li class="chip" ${TOKENS.playersHidden}>`);
    expect(h).toContain(`<b>${TOKENS.players}</b> kishi o'ynadi`);
    expect(h).toContain(`<b>${TOKENS.days}</b> kun`);
    expect(h).toContain(`<li class="chip" ${TOKENS.daysHidden}>`);
  });

  it('escapes text, links the legal pages in the language, and offers the tree with a label', () => {
    const h = page('ru');
    expect(h).toContain('href="/privacy?lang=ru"');
    expect(h).toContain('href="/terms?lang=ru"');
    expect(h).toContain('id="tree3d"');
    expect(h).toContain(`<img class="tree-art" src="/l/tree-fallback.jpg" width="768" height="768" alt="${TEXTS.ru.treeAlt}"`);
    expect(h).not.toContain('<svg class="tree-art"');   // the flat SVG tree is gone: the picture is the fallback, the 3D tree the real thing
  });
});

describe('the files the page links', () => {
  it('every /l/ picture it names exists in apps/landing/public (the share card, the how-it-works art, the favicon, the fallback tree)', () => {
    const names = new Set<string>();
    for (const l of LANDING_LANGS) for (const m of page(l).matchAll(/(?:src|content)="(?:@@BASE@@)?\/l\/([^"?]+\.(?:jpg|png))/g)) names.add(m[1]!);
    expect([...names].sort()).toEqual(['favicon.png', 'how-it-works.jpg', 'og.jpg', 'tree-fallback.jpg']);
    for (const n of names) expect(existsSync(new URL(`../public/${n}`, import.meta.url)), n).toBe(true);
  });
});
