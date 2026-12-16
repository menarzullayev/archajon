import { describe, expect, it } from 'vitest';
import { CARD_DESIGNS, CARD_KINDS, CARD_NAME_MAX, CARD_STYLES, CARD_TEXT, CARD_WISHES, CARD_WISH_MAX, LANGS, cardName, designItem, isPremiumDesign, nextWish } from '../src/index.js';

const tokens = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

describe('ARCHA.61 card: definitions', () => {
  it('8 designs: 6 free and 2 premium; the premium ones are gold and atlas', () => {
    expect(CARD_DESIGNS.filter((d) => !d.premium)).toHaveLength(6);
    expect(CARD_DESIGNS.filter((d) => d.premium).map((d) => d.id)).toEqual(['gold', 'atlas']);
    expect(isPremiumDesign('gold')).toBe(true);
    expect(isPremiumDesign('classic')).toBe(false);
    expect(isPremiumDesign('nope')).toBe(false);
    expect(designItem('gold')).toBe('card_design_gold');
  });
  it('7 kinds and 3 styles', () => {
    expect([...CARD_KINDS]).toEqual(['friend', 'mother', 'father', 'teacher', 'colleague', 'beloved', 'family']);
    expect([...CARD_STYLES]).toEqual(['classic', 'script', 'bold']);
  });
});

describe('ARCHA.61 card: the name typed in the chat is plain text', () => {
  it('accepts letters in every script, with apostrophes and hyphen', () => {
    for (const n of ['Aziza', "G'ayrat", 'Анна-Мария', 'Ғуломҷон', 'Müge', 'ليلى', 'Ali Vali']) expect(cardName(n), n).toEqual({ ok: true, name: n });
  });
  it('collapses spaces and control characters', () => {
    expect(cardName('  Ali \n\t  Vali  ')).toEqual({ ok: true, name: 'Ali Vali' });
  });
  it('refuses empty, too long (by characters, not UTF-16 halves), links, handles, digits first, punctuation', () => {
    expect(cardName('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(cardName('a'.repeat(CARD_NAME_MAX + 1))).toEqual({ ok: false, reason: 'long' });
    expect(cardName('😀'.repeat(CARD_NAME_MAX))).toEqual({ ok: false, reason: 'chars' });
    expect(cardName('a'.repeat(CARD_NAME_MAX))).toEqual({ ok: true, name: 'a'.repeat(CARD_NAME_MAX) });
    for (const bad of ['t.me/x', 'https://x.io', '@archajon', 'Ali.', 'Ali/Vali', '1Ali', 'Ali<b>', 'Ali:', '-Ali', '"Ali"', 'a_b']) expect(cardName(bad), bad).toMatchObject({ ok: false, reason: 'chars' });
  });
});

describe('ARCHA.61 card: wishes', () => {
  it('every language has every kind with 5 to 8 distinct wishes that fit the picture', () => {
    for (const l of LANGS) for (const k of CARD_KINDS) {
      const list = CARD_WISHES[l][k];
      expect(list.length, `${l}.${k}`).toBeGreaterThanOrEqual(5);
      expect(list.length, `${l}.${k}`).toBeLessThanOrEqual(8);
      expect(new Set(list).size, `${l}.${k} duplicates`).toBe(list.length);
      for (const w of list) {
        expect(w.trim().length, `${l}.${k}`).toBeGreaterThan(20);
        expect([...w].length, `${l}.${k}: ${w}`).toBeLessThanOrEqual(CARD_WISH_MAX);
        expect(w, `${l}.${k}`).not.toMatch(/https?:|@|\{|\}/);
      }
    }
  });
  it('kk and tg are Cyrillic, ar is Arabic, uz is Latin with no Cyrillic letter inside', () => {
    for (const l of ['kk', 'tg', 'ru'] as const) for (const k of CARD_KINDS) for (const w of CARD_WISHES[l][k]) expect(w, `${l}.${k}`).not.toMatch(/[A-Za-z]{3,}/);
    for (const k of CARD_KINDS) for (const w of CARD_WISHES.ar[k]) expect(w, `ar.${k}`).toMatch(/[\u0600-\u06FF]/);
    for (const k of CARD_KINDS) for (const w of [...CARD_WISHES.uz[k], ...CARD_WISHES.en[k], ...CARD_WISHES.tr[k]]) expect(w).not.toMatch(/[\u0400-\u04FF\u0600-\u06FF]/);
  });
  it('"another wish" steps forward and wraps around', () => {
    const n = CARD_WISHES.uz.friend.length;
    expect(nextWish('uz', 'friend', 0)).toEqual({ index: 1, text: CARD_WISHES.uz.friend[1] });
    expect(nextWish('uz', 'friend', n - 1).index).toBe(0);
    expect(nextWish('uz', 'friend', -1).index).toBe(0);
    expect(nextWish('uz', 'friend', 99).index).toBe((100) % n);
  });
});

describe('ARCHA.61 card: texts of the flow', () => {
  const uz = CARD_TEXT.uz;
  it('every language has every key, non-empty, with the same {placeholders} as uz', () => {
    for (const l of LANGS) {
      const t = CARD_TEXT[l];
      expect(Object.keys(t).sort(), l).toEqual(Object.keys(uz).sort());
      for (const [k, v] of Object.entries(t)) {
        if (typeof v === 'string') {
          expect(v.trim().length, `${l}.${k}`).toBeGreaterThan(0);
          expect(tokens(v), `${l}.${k}`).toEqual(tokens((uz as unknown as Record<string, string>)[k]!));
        } else {
          expect(Object.keys(v).sort(), `${l}.${k}`).toEqual(Object.keys((uz as unknown as Record<string, object>)[k]!).sort());
          for (const [kk, vv] of Object.entries(v)) expect((vv as string).trim().length, `${l}.${k}.${kk}`).toBeGreaterThan(0);
        }
      }
    }
  });
  it('Telegram button text stays under 64 characters', () => {
    for (const l of LANGS) {
      const t = CARD_TEXT[l];
      for (const s of [t.btnShare, t.btnOtherWish, t.btnAiWish, t.btnRename, t.btnDesign, t.btnAnimate, t.btnCancel, t.btnContinue, t.btnWallet, t.markOn, t.markOff, t.btnUnlock.replace('{stars}', '15'), ...Object.values(t.kinds), ...Object.values(t.styles)])
        expect([...s].length, `${l}: ${s}`).toBeLessThanOrEqual(40);
    }
  });
  it('kk and tg have no Latin word of 4+ letters (Cyrillic scripts) outside placeholders and the brand', () => {
    for (const l of ['kk', 'tg'] as const) {
      const flat = JSON.stringify(Object.values(CARD_TEXT[l]).flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v)))).replace(/\{\w+\}|\/\w+|Archajon|Telegram|Stars/g, '');
      expect(flat, l).not.toMatch(/[A-Za-z]{4,}/);
    }
  });
});

describe('ARCHA.61 card: the numbers of the decision', () => {
  it('3 free AI wishes a day, a premium design costs 15 Stars, the AI wish 1 point and the animation 2 points', async () => {
    const m = await import('../src/index.js');
    expect(m.CARD_AI_FREE_PER_DAY).toBe(3);
    expect(m.CARD_DESIGN_STARS).toBe(15);
    expect(m.POINT_COSTS.card_ai_wish).toBe(1);
    expect(m.POINT_COSTS.card_video).toBe(2);
    expect(m.CARD_MARK).toBe('@archajon_game');
    expect(m.CARD_START_LINK).toBe('https://t.me/archajon_game?start=src_card');
  });
});
