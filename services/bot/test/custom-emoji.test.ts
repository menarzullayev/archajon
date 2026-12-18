import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GrammyError } from 'grammy';
import { describe, expect, it } from 'vitest';
import { LANG_FLAGS, LANGS } from '@archajon/shared';
import { loadEnv } from '../src/config.js';
import { customEmojiEntities, EMOJI_IDS, splitLeadingEmoji } from '../src/emoji.js';
import { grammyTelegram } from '../src/http-ports.js';
import type { Button } from '../src/ports.js';

const TREE = EMOJI_IDS.get('🎄')!;
const WARN = EMOJI_IDS.get('⚠')!;

/** Emoji deliberately left as plain Unicode (not in the pack). Keep empty unless the owner decides otherwise. */
const INTENTIONALLY_PLAIN: string[] = ['📢', '🎮', '⚙', '🆘', '🔗', '🛍', '🏁', '📖', '🔄', '🃏', '🎨', '🔁', '🖼', '🎥', '👤', '👇', '📊', '📬', '✖', '🙋', '🔓', '🚫', '🗑', '📨', '🕶', '🚩', '📥', '⌛', '📄'];   // ARCHA.63: the letters box buttons (inbox, cancel, to myself, open, block, delete) have no pack emoji;   // ARCHA.62: the points screens use these; the pack has no picture for them (Telegram shows the Unicode ones), adding them to archajon_emoji is the owner's call
void 0;   // ARCHA.57: the news button; the pack has no loudspeaker, Telegram shows the Unicode one

describe('custom emoji entities', () => {
  it('the pack map has the 71 emoji, ids are digit strings, keys carry no variation selector', () => {
    expect(EMOJI_IDS.size).toBe(71);
    for (const [k, id] of EMOJI_IDS) { expect(id).toMatch(/^\d+$/); expect(k).not.toContain('️'); }
  });
  it('surrogate pairs count as 2 UTF-16 units and later offsets shift accordingly', () => {
    const e = customEmojiEntities('🎄 salom 🎅!');
    expect(e).toEqual([
      { type: 'custom_emoji', offset: 0, length: 2, custom_emoji_id: TREE },
      { type: 'custom_emoji', offset: 9, length: 2, custom_emoji_id: EMOJI_IDS.get('🎅') },
    ]);
    const text = '🎄 salom 🎅!';
    expect(text.slice(e[1]!.offset, e[1]!.offset + e[1]!.length)).toBe('🎅');
  });
  it('a variation selector is covered by the entity whether or not the text carries it', () => {
    expect(customEmojiEntities('a⚠️b')).toEqual([{ type: 'custom_emoji', offset: 1, length: 2, custom_emoji_id: WARN }]);
    expect(customEmojiEntities('a⚠b')).toEqual([{ type: 'custom_emoji', offset: 1, length: 1, custom_emoji_id: WARN }]);
  });
  it('unknown emoji and plain text are left alone; entities never overlap and stay in order', () => {
    expect(customEmojiEntities('hello 🦄 world 123 #*')).toEqual([]);
    const e = customEmojiEntities('🎄🎄⚠️🦄✨');
    expect(e.map((x) => [x.offset, x.length])).toEqual([[0, 2], [2, 2], [4, 2], [8, 1]]);
    for (let i = 1; i < e.length; i++) expect(e[i]!.offset).toBeGreaterThanOrEqual(e[i - 1]!.offset + e[i - 1]!.length);
  });
  it('every emoji used by the bot source is in the pack map or listed as intentionally plain', () => {
    const used = new Set<string>();
    // the texts live in packages/shared/src/i18n (the bot's i18n.ts only re-exports them)
    const files = ['notifier.ts', 'bot.ts', 'support.ts', 'app.ts', 'http-ports.ts'].map((f) => join(import.meta.dirname, '../src', f));
    for (const lang of ['uz', 'ru', 'en']) files.push(join(import.meta.dirname, '../../../packages/shared/src/i18n', lang + '.ts'));
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\p{Extended_Pictographic}/gu)) used.add(m[0]);
    }
    expect(used.size).toBeGreaterThanOrEqual(20);
    const missing = [...used].filter((c) => !EMOJI_IDS.has(c) && !INTENTIONALLY_PLAIN.includes(c));
    expect(missing).toEqual([]);
  });
});

describe('button icons', () => {
  it('a leading pack emoji becomes the icon and is removed from the label', () => {
    expect(splitLeadingEmoji('🎄 Archam')).toEqual({ id: TREE, rest: 'Archam' });
    expect(splitLeadingEmoji('⚠️ Diqqat')).toEqual({ id: WARN, rest: 'Diqqat' });
  });
  it('no icon when the emoji is not first, unknown, or would leave an empty label', () => {
    expect(splitLeadingEmoji('Archam 🎄')).toBeNull();
    expect(splitLeadingEmoji('🦄 x')).toBeNull();
    expect(splitLeadingEmoji('🎄')).toBeNull();
    expect(splitLeadingEmoji('plain')).toBeNull();
  });
});

describe('grammyTelegram with CUSTOM_EMOJI', () => {
  const rows: Button[][] = [[{ text: '🎄 Ochish', callbackData: 'x', style: 'primary' }, { text: 'Oddiy', url: 'https://e.test' }]];
  const recorder = (failFirst = false) => {
    const calls: { text: string; o: any }[] = [];
    const api = { sendMessage: async (_c: number, text: string, o: unknown) => {
      calls.push({ text, o });
      if (failFirst && calls.length === 1) throw new GrammyError('x', { ok: false, error_code: 400, description: 'd' }, 'sendMessage', {});
    } } as never;
    return { calls, api };
  };

  it('off (default): no entities, no icons, labels untouched', async () => {
    const { calls, api } = recorder();
    await grammyTelegram(api).sendMessage(1, '🎄 salom', rows);
    expect(calls[0]!.o.entities).toBeUndefined();
    expect(calls[0]!.o.reply_markup.inline_keyboard[0][0]).toEqual({ text: '🎄 Ochish', callback_data: 'x', style: 'primary' });
  });
  it('on: text entities, button icon with the emoji stripped from the label, plain buttons unchanged', async () => {
    const { calls, api } = recorder();
    await grammyTelegram(api, { customEmoji: true }).sendMessage(1, '🎄 salom', rows);
    expect(calls[0]!.text).toBe('🎄 salom');
    expect(calls[0]!.o.entities).toEqual([{ type: 'custom_emoji', offset: 0, length: 2, custom_emoji_id: TREE }]);
    const [a, b] = calls[0]!.o.reply_markup.inline_keyboard[0];
    expect(a).toEqual({ text: 'Ochish', callback_data: 'x', style: 'primary', icon_custom_emoji_id: TREE });
    expect(b).toEqual({ text: 'Oddiy', url: 'https://e.test' });
  });
  it('on, no buttons: only entities; text without pack emoji sends no entities field', async () => {
    const { calls, api } = recorder();
    const tg = grammyTelegram(api, { customEmoji: true });
    await tg.sendMessage(1, '🎄');
    await tg.sendMessage(1, 'hech narsa');
    expect(calls[0]!.o.reply_markup).toBeUndefined();
    expect(calls[0]!.o.entities).toHaveLength(1);
    expect(calls[1]!.o).toEqual({});
  });
  it('Telegram rejects the rich request -> retried as plain Unicode text and plain labels', async () => {
    const { calls, api } = recorder(true);
    await grammyTelegram(api, { customEmoji: true }).sendMessage(1, '🎄 salom', rows);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.o.entities).toBeUndefined();
    expect(calls[1]!.o.reply_markup.inline_keyboard[0][0]).toEqual({ text: '🎄 Ochish', callback_data: 'x' });
  });
  it('a text-only message is retried too when only entities were rejected', async () => {
    const { calls, api } = recorder(true);
    await grammyTelegram(api, { customEmoji: true }).sendMessage(1, '🎄');
    expect(calls).toHaveLength(2);
    expect(calls[1]!.o).toEqual({});
  });
  it('inline results: entities in message_text content and icons in buttons; plain when off', async () => {
    const got: any[] = [];
    const api = { answerInlineQuery: async (_i: string, r: unknown) => { got.push(r); } } as never;
    const res = [{ id: '1', title: 't', text: '🎄 x', buttons: rows }];
    await grammyTelegram(api, { customEmoji: true }).answerInlineQuery('q', res, 1);
    await grammyTelegram(api).answerInlineQuery('q', res, 1);
    expect(got[0][0].input_message_content.entities).toEqual([{ type: 'custom_emoji', offset: 0, length: 2, custom_emoji_id: TREE }]);
    expect(got[0][0].reply_markup.inline_keyboard[0][0].icon_custom_emoji_id).toBe(TREE);
    expect(got[1][0].input_message_content.entities).toBeUndefined();
    expect(got[1][0].reply_markup.inline_keyboard[0][0].icon_custom_emoji_id).toBeUndefined();
  });
  it('inline results: rejected rich answer is retried plain', async () => {
    let n = 0; const got: any[] = [];
    const api = { answerInlineQuery: async (_i: string, r: unknown) => { got.push(r); if (n++ === 0) throw new GrammyError('x', { ok: false, error_code: 400, description: 'd' }, 'answerInlineQuery', {}); } } as never;
    await grammyTelegram(api, { customEmoji: true }).answerInlineQuery('q', [{ id: '1', title: 't', text: '🎄 x', buttons: rows }], 1);
    expect(got).toHaveLength(2);
    expect(got[1][0].input_message_content.entities).toBeUndefined();
    expect(got[1][0].reply_markup.inline_keyboard[0][0].icon_custom_emoji_id).toBeUndefined();
  });
});

describe('language flags', () => {
  it('ARCHA.59: the 7 language flags are pack emoji with their own ids, and a flag-led label splits into icon + text', () => {
    const ids = LANGS.map((l) => EMOJI_IDS.get(LANG_FLAGS[l]));
    expect(ids.every((i) => i && /^\d+$/.test(i))).toBe(true);
    expect(new Set(ids).size).toBe(7);
    expect(Object.values(LANG_FLAGS)).toEqual(['🇺🇿', '🇷🇺', '🇬🇧', '🇰🇿', '🇹🇯', '🇹🇷', '🇸🇦']);
    expect(splitLeadingEmoji("🇺🇿 ✓ O'zbekcha")).toEqual({ id: EMOJI_IDS.get('🇺🇿'), rest: "✓ O'zbekcha" });
  });
});

describe('CUSTOM_EMOJI flag', () => {
  const ok = {
    PUBLIC_BASE_URL: 'https://example.test', BOT_TOKEN: '123456:abcdefghijklmnopqrstuvwxyz012345', BOT_USERNAME: 'archajon_test_bot',
    WEBHOOK_SECRET: 'w'.repeat(20), WEBHOOK_PATH_SECRET: 'p'.repeat(20), DATABASE_URL_BOT: 'postgres://u:pw@h/db', INTERNAL_HMAC_KEY: 'k'.repeat(32),
  };
  it('defaults to off, accepts 1, rejects anything else', () => {
    expect(loadEnv(ok).CUSTOM_EMOJI).toBe('0');
    expect(loadEnv({ ...ok, CUSTOM_EMOJI: '1' }).CUSTOM_EMOJI).toBe('1');
    expect(() => loadEnv({ ...ok, CUSTOM_EMOJI: 'yes' })).toThrow(/CUSTOM_EMOJI/);
  });
});
