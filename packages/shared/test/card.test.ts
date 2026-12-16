import { describe, expect, it } from 'vitest';
import { CARD_ALL_ITEM, CARD_DESIGNS, CARD_KINDS, CARD_NAME_MAX, CARD_OWN_WISH_MAX, CARD_SIGN_LINE, CARD_STYLES, CARD_TEXT, CARD_TEXT64, CARD_WISHES, CARD_WISH_MAX, LANGS, cardName, cardOwnWish, cardSignName, designItem, isPremiumDesign, nextWish, ownedPremiumDesigns, PORTRAIT_STYLES, SELFIE_MAX_BYTES, SELFIE_REF, portraitPrompt, selfieRef } from '../src/index.js';

const tokens = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

describe('ARCHA.61 card: definitions', () => {
  it('12 designs: 6 free and 6 premium (gold and atlas first: people own them from before)', () => {
    expect(CARD_DESIGNS.filter((d) => !d.premium)).toHaveLength(6);
    expect(CARD_DESIGNS.filter((d) => d.premium).map((d) => d.id)).toEqual(['gold', 'atlas', 'diamond', 'neon', 'aurora', 'suzani']);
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
      const flat = JSON.stringify([...Object.values(CARD_TEXT[l]), ...Object.values(CARD_TEXT64[l])].flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v)))).replace(/\{\w+\}|\/\w+|Archajon|Telegram|Stars|username/g, '');
      expect(flat, l).not.toMatch(/[A-Za-z]{4,}/);
    }
  });
});

describe('ARCHA.61 card: the numbers of the decision', () => {
  it('3 free AI wishes a day, every premium design costs 12 Stars (or 3 points), the AI wish 1 point and the animation 2 points', async () => {
    const m = await import('../src/index.js');
    expect(m.CARD_AI_FREE_PER_DAY).toBe(3);
    expect(m.CARD_DESIGN_STARS).toBe(12);
    expect(m.POINT_COSTS.all_card_designs).toBe(3);
    expect(m.POINT_COSTS.card_ai_wish).toBe(1);
    expect(m.POINT_COSTS.card_video).toBe(2);
    expect(m.CARD_MARK).toBe('@archajon_game');
    expect(m.CARD_START_LINK).toBe('https://t.me/archajon_game?start=src_card');
  });
});

describe('ARCHA.64: the texts of the second decision', () => {
  const uz = CARD_TEXT64.uz;
  it('every language has every key, non-empty, with the same {placeholders} as uz', () => {
    for (const l of LANGS) {
      expect(Object.keys(CARD_TEXT64[l]).sort(), l).toEqual(Object.keys(uz).sort());
      for (const [k, v] of Object.entries(CARD_TEXT64[l])) {
        expect(v.trim().length, `${l}.${k}`).toBeGreaterThan(0);
        expect(tokens(v), `${l}.${k}`).toEqual(tokens((uz as unknown as Record<string, string>)[k]!));
      }
    }
  });
  it('the sign-off line of every language with a long, apostrophe, Cyrillic or Arabic name is a legal line (the worker accepts it) and fits the card', () => {
    for (const l of LANGS) for (const n of ['Aziza', "G'ayrat Ğ", 'Анна-Мария', 'Ғуломҷон', 'ليلى', 'a'.repeat(24)]) {
      const line = CARD_TEXT64[l].signLine.replace('{name}', n);
      expect(line, `${l}: ${line}`).toMatch(CARD_SIGN_LINE);
    }
  });
  it('button texts stay short', () => {
    for (const l of LANGS) {
      const t = CARD_TEXT64[l];
      for (const s of [t.btnSignOther, t.btnSignOff, t.btnSignMine, t.btnEdit, t.btnEditName, t.btnEditSign, t.btnOwnWish, t.btnFont, t.btnUnlockPoints.replace('{points}', '3')]) expect([...s].length, `${l}: ${s}`).toBeLessThanOrEqual(40);
    }
  });
});

describe('ARCHA.64 K1: the sign-off name from a Telegram first name', () => {
  it('keeps letters, marks, digits, spaces, apostrophes and hyphens; at most 24 characters; starts with a letter', () => {
    expect(cardSignName('Sardor')).toBe('Sardor');
    expect(cardSignName("  G'ayrat   Karimov ")).toBe("G'ayrat Karimov");
    expect(cardSignName('🔥 Ali 🔥')).toBe('Ali');
    expect(cardSignName('Ali_t.me/x')).toBe('Ali t me x');
    expect(cardSignName('A'.repeat(40))).toBe('A'.repeat(24));
    for (const none of [undefined, null, '', '🔥🔥', '123', '@@@']) expect(cardSignName(none as never), String(none)).toBeNull();
  });
});

describe('ARCHA.64 K2: the person\'s own wish', () => {
  it('accepts plain text up to 200 characters (any script) and collapses line breaks', () => {
    expect(cardOwnWish('  Yangi yil muborak!\nSog\'-salomat bo\'ling.  ')).toEqual({ ok: true, wish: "Yangi yil muborak! Sog'-salomat bo'ling." });
    expect(cardOwnWish('ا'.repeat(200))).toMatchObject({ ok: true });
    expect(cardOwnWish('a'.repeat(201))).toEqual({ ok: false, reason: 'long' });
    expect(CARD_OWN_WISH_MAX).toBe(200);
    expect(cardOwnWish('   ')).toEqual({ ok: false, reason: 'empty' });
  });
  it('refuses links and @username in any spelling that reaches the picture', () => {
    for (const bad of ['@archajon', 'write @ me', 'ＡＢ＠cd', 'https://x.io', 'http:x', 'www.x', 't.me/x', 'telegram.me/x', 'wa.me/123', 'example.com', 'ali.RU yozing', 'a.uz', 'x.io/y', '//evil'])
      expect(cardOwnWish(`Salom ${bad} salom`), bad).toEqual({ ok: false, reason: 'link' });
  });
  it('does not refuse ordinary sentences with dots and numbers', () => {
    for (const ok of ['Yangi yil.Sog\'lik bo\'lsin', '2027 yil baxt keltirsin. Rahmat!', 'С Новым годом... Счастья!', 'Happy 2027, dear.']) expect(cardOwnWish(ok), ok).toMatchObject({ ok: true });
  });
});

describe('ARCHA.64 K4: which premium designs a person owns', () => {
  it('the pack (points, Stars or Pro) opens all six; before that only the single designs bought earlier; a free item opens none', () => {
    const premium = CARD_DESIGNS.filter((d) => d.premium).map((d) => d.id);
    expect(ownedPremiumDesigns(['all_card_designs'])).toEqual(premium);
    expect(ownedPremiumDesigns([CARD_ALL_ITEM])).toEqual(premium);
    expect(ownedPremiumDesigns([designItem('atlas')])).toEqual(['atlas']);
    expect(ownedPremiumDesigns([designItem('classic'), 'all_tree_designs', 'card_video_free_used'])).toEqual([]);
    expect(ownedPremiumDesigns([])).toEqual([]);
  });
});

describe('ARCHA.64 K7: the AI portrait prompt and the selfie name', () => {
  it('a sample style makes a fixed prompt that keeps the face and fits the 500-character job limit; custom words go after the fixed frame and are cut to the limit', () => {
    for (const s of PORTRAIT_STYLES) {
      const p = portraitPrompt(s);
      expect(p.length, s).toBeLessThanOrEqual(500);
      expect(p).toContain('Keep the face clearly recognisable');
      expect(p).toContain('no text and no watermark');
    }
    expect(new Set(PORTRAIT_STYLES.map((s) => portraitPrompt(s))).size).toBe(4);
    expect(portraitPrompt('custom', '  as a knight ')).toMatch(/Keep the face clearly recognisable.*Style: as a knight$/);
    expect(portraitPrompt('custom', 'x'.repeat(1000))).toHaveLength(500);
  });
  it('the selfie name carries the person and an uuid; anything else is not a selfie name', () => {
    const ref = selfieRef(4242, '11111111-2222-4333-8444-555555555555', 'jpg');
    expect(ref).toBe('sf-4242-11111111-2222-4333-8444-555555555555.jpg');
    expect(SELFIE_REF.exec(ref)![1]).toBe('4242');
    for (const bad of ['sf-0-11111111-2222-4333-8444-555555555555.jpg', '../sf-1-11111111-2222-4333-8444-555555555555.jpg', 'sf-1-x.jpg', 'sf-1-11111111-2222-4333-8444-555555555555.gif', 'sf-1-11111111-2222-4333-8444-555555555555.jpg/..', 'sf--1-11111111-2222-4333-8444-555555555555.jpg']) expect(SELFIE_REF.test(bad), bad).toBe(false);
    expect(SELFIE_MAX_BYTES).toBe(3_000_000);
  });
});
