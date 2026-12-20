import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BOT_PROFILE, CARD_TEXT, CARD_TEXT64, CARD_WISHES, COMMAND_MENU, DEFAULT_MENU_BUTTON, DICTS, LANGS, LANG_FLAGS, LANG_NAMES, PLURALS, pickLang, type Key, type Lang,
} from '../src/index.js';
import { ROOT } from './helpers.js';

// Machine-checked product rules (owner decision 50: only what a machine can check becomes a test, each one linked to its decision).
// Ids: a plain number = MUHOKAMA-2026-12-19.md decision; Q-… = QARORLAR-2026-12-18.md; T1.4 = TOPILMALAR-2026-12-20.md "1-ekran qarorlari" item 4. Index: docs/RULES.md.
// Already tested elsewhere and NOT repeated here: 7 languages + every key in every language (i18n.test.ts), "Maktublar" term (i18n.test.ts), bot profile length limits (commands.test.ts).

/** Every string inside a (nested) object. */
const strs = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strs) : []);
const keys = Object.keys(DICTS.uz) as Key[];

describe('41: Kyrgyz is not needed now', () => {
  it('41: no Kyrgyz dictionary, no ky entry in any per-language table, no Kyrgyz name in the language picker; ky falls back to uz', () => {
    const files = readdirSync(join(ROOT, 'packages/shared/src/i18n'));
    expect(files.filter((f) => /^(ky|kg|kir)\b/i.test(f)), 'i18n files').toEqual([]);
    const tables = { DICTS, COMMAND_MENU, BOT_PROFILE, CARD_TEXT, CARD_TEXT64, CARD_WISHES, LANG_NAMES, LANG_FLAGS };
    for (const [name, table] of Object.entries(tables)) expect(Object.keys(table).sort(), name).toEqual([...LANGS].sort());
    expect(Object.values(LANG_NAMES).join(' ')).not.toMatch(/Кыргыз|Qirg['ʻ’]?iz|Kyrgyz|Kırgız|Қирғиз|قيرغيز/i);
    expect(Object.values(LANG_FLAGS)).not.toContain('🇰🇬');
    for (const code of ['ky', 'ky-KG', 'KY', 'kg']) expect(pickLang(code), code).toBe('uz');
  });
});

describe('T1.4 / Q-L3: no "free" promise on the first screens', () => {
  // owner 2026-12-20: "Bepul yozuvi kerakmas!!!"; Q-L3: "Bepul" removed, Pro and points are paid
  const FREE: Record<Lang, RegExp> = { uz: /bepul/i, ru: /бесплатн/i, en: /\bfree\b/i, kk: /тегін/i, tg: /ройгон/i, tr: /ücretsiz/i, ar: /مجان/ };
  const ANY_FREE = new RegExp([...Object.values(FREE).map((r) => r.source), '🆓'].join('|'), 'i');
  // the /start text, the Mini App first-screen promise row and CTA, the bot menu button, and "how it works" (what the first message links to)
  const firstScreen = keys.filter((k) => /^(start|uiPromise|uiHome|menuButton)/.test(k) || ['btnMakeTree', 'btnOpenMyTree', 'btnHow', 'howText'].includes(k));

  it('T1.4: the guard is not vacuous (the keys of the /start pitch and of the promise row are in the list)', () => {
    for (const k of ['startPitch', 'startHello', 'startPlayers', 'uiPromiseTime', 'uiPromiseAnon', 'menuButton', 'menuButtonNew', 'uiHomeCreate'] as Key[]) expect(firstScreen, k).toContain(k);
  });
  it.each(LANGS)('T1.4: %s /start pitch, hello, promise row and CTA carry no "free" word', (lang) => {
    for (const k of firstScreen) {
      const texts = [DICTS[lang][k], ...strs(PLURALS[lang]?.[k])];
      for (const text of texts) {
        expect(text, `${lang}.${k}`).not.toMatch(FREE[lang]);
        expect(text, `${lang}.${k} (any language's word)`).not.toMatch(ANY_FREE);
      }
    }
  });
  it.each(LANGS)('T1.4: %s bot description, short description and default menu button carry no "free" word', (lang) => {
    for (const text of [BOT_PROFILE[lang].description, BOT_PROFILE[lang].short, DEFAULT_MENU_BUTTON]) expect(text, lang).not.toMatch(ANY_FREE);
  });
});

describe('44: Arabic market uses neutral wording', () => {
  // Arabic says "New Year tree / friendship tree"; no Christmas words or symbols (the 🎄 tree emoji is the product's New Year tree in every language and is not checked)
  const CHRISTMAS = /الميلاد|ميلاد المسيح|المسيحي|كريسماس|الكريسماس|كرسمس|سانتا|بابا نويل|Christmas|Xmas|Santa|🎅|🤶|⛪|✝/i;
  it('44: no Christmas word or symbol in the Arabic UI, plurals, bot profile, command descriptions, card texts and card wishes', () => {
    const where: Record<string, string[]> = {
      dictionary: strs(DICTS.ar), plurals: strs(PLURALS.ar), botProfile: strs(BOT_PROFILE.ar), commandDescriptions: Object.values(COMMAND_MENU.ar).map((e) => e[1]),
      cardTexts: strs(CARD_TEXT.ar), cardTexts64: strs(CARD_TEXT64.ar), cardWishes: strs(CARD_WISHES.ar),
    };
    for (const [name, list] of Object.entries(where)) {
      expect(list.length, `${name} is not empty`).toBeGreaterThan(0);
      for (const s of list) expect(s, name).not.toMatch(CHRISTMAS);
    }
  });
  // OPEN QUESTION for the owner (see REPORT.md): the Arabic group-game command is /santa (commands.ts), a Santa name in the Arabic command menu.
  // Skipped, not hidden: decision 44 talks about names and decoration, and a Telegram command name is neither; the owner decides whether it counts.
  it.skip('44: no Christmas word in the Arabic command NAMES (the group game is /santa today)', () => {
    for (const [name] of Object.values(COMMAND_MENU.ar)) expect(name).not.toMatch(/santa|noel|xmas|christmas/i);
  });
});

describe('Q-sen: "Hamma joyda sen" (QARORLAR 2026-12-18, PR #89 uz, PR #97 ru)', () => {
  // Exceptions by decision: card wishes (CARD_WISHES) keep "siz", the admin staff panel keeps "siz"; neither is in the dictionaries checked here.
  const UZ_SIZ = /(?<![\p{L}'ʻ’])[Ss]iz(?:ning|ga|ni|dan|lar\p{L}*|day|ca)?(?![\p{L}'ʻ’])|\p{L}+ngiz(?![\p{L}])/u;   // "Siz …", "sizga" … and the polite possessive/verb ending "-ngiz" (balansingiz). "-siz" inside a word means "without" and is fine.
  it('Q-sen: uz UI, card texts and bot profile address a person as "sen", never "siz"', () => {
    const where: Record<string, string[]> = { dictionary: strs(DICTS.uz), botProfile: strs(BOT_PROFILE.uz), cardTexts: strs(CARD_TEXT.uz), cardTexts64: strs(CARD_TEXT64.uz) };
    const hits: string[] = [];
    for (const [name, list] of Object.entries(where)) for (const s of list) if (UZ_SIZ.test(s)) hits.push(`${name}: ${s}`);
    for (const k of keys) if (UZ_SIZ.test(DICTS.uz[k])) hits.push(`uz.${k}`);
    expect([...new Set(hits)]).toEqual([]);
  });
  // ru: "вы/вас/ваш…" is the formal form. Imperatives in -ите/-йте/-ьте are NOT checked: they cannot be told from nouns by a regex.
  const RU_VY = /(?<![\p{L}])(?:[Вв]ы|[Вв]ас|[Вв]ам|[Вв]ами|[Вв]аш\p{L}*)(?![\p{L}])/u;
  it('Q-sen: ru UI, card texts and bot profile address a person as "ты", never "вы"', () => {
    const where: Record<string, string[]> = { dictionary: strs(DICTS.ru), botProfile: strs(BOT_PROFILE.ru), cardTexts: strs(CARD_TEXT.ru), cardTexts64: strs(CARD_TEXT64.ru) };
    const hits: string[] = [];
    for (const [name, list] of Object.entries(where)) for (const s of list) if (RU_VY.test(s)) hits.push(`${name}: ${s}`);
    expect([...new Set(hits)]).toEqual([]);
  });
});

describe('50: Telegram limits of the button texts', () => {
  // Telegram shows an inline-button text of up to 64 characters (the bot refuses longer ones in /internal/notify too); every placeholder is counted as 6 characters
  const grow = (s: string) => s.replace(/\{\w+\}/g, '000000');
  const buttonKeys = keys.filter((k) => /^btn/.test(k) || /^menuButton/.test(k));
  it('50: the button keys exist (the check is not vacuous)', () => {
    expect(buttonKeys.length).toBeGreaterThan(60);
    expect(buttonKeys).toContain('btnMakeTree');
    expect(buttonKeys).toContain('menuButton');
  });
  it.each(LANGS)('50: %s every btn*/menuButton text is not empty and at most 64 characters', (lang) => {
    for (const k of buttonKeys) {
      const text = grow(DICTS[lang][k]);
      expect(text.trim().length, `${lang}.${k} is empty`).toBeGreaterThan(0);
      expect([...text].length, `${lang}.${k}: ${text}`).toBeLessThanOrEqual(64);
    }
    expect([...DEFAULT_MENU_BUTTON].length).toBeLessThanOrEqual(64);
  });
});
