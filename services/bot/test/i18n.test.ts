import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DICTS, LANGS, pickLang, t } from '../src/i18n.js';
import { render, type QueuedNotification } from '../src/notifier.js';

const SRC = join(import.meta.dirname, '../src');
const keys = Object.keys(DICTS.uz) as Parameters<typeof t>[1][];

describe('languages', () => {
  it('uz, ru, en, kk, tg, tr and ar are all offered', () => {
    expect([...LANGS]).toEqual(['uz', 'ru', 'en', 'kk', 'tg', 'tr', 'ar']);
  });
  it('every language answers every key with a non-empty string', () => {
    for (const l of LANGS) for (const k of keys) expect(typeof t(l, k) === 'string' && t(l, k).trim().length > 0, `${l}.${k}`).toBe(true);
  });
  it('ru and en are real translations: a key is never silently the Uzbek text (except emoji-only/identical-by-nature)', () => {
    for (const l of ['ru', 'en'] as const) {
      const same = keys.filter((k) => k !== 'btnVideo' /* the word is "Video" in uz and en */ && k !== 'uiShareTelegram' /* the brand name */ && k !== 'uiRegion_namangan' /* a place name: the same in Uzbek, English and Turkish */ && t(l, k) === t('uz', k) && /\p{L}{4,}/u.test(t(l, k)));
      expect(same, `${l} falls back to uz for`).toEqual([]);
    }
  });
  it('/help lists every command the bot registers, in every language', () => {
    const src = readFileSync(join(SRC, 'bot.ts'), 'utf8');
    const cmds = new Set([...src.matchAll(/bot\.command\('([a-z]+)'/g)].map((m) => m[1]!));
    for (const m of src.matchAll(/simple\('([a-z]+)'/g)) cmds.add(m[1]!);
    expect(cmds.size).toBeGreaterThanOrEqual(12);
    cmds.delete('help'); cmds.delete('cancel');   // only meaningful inside the support step
    cmds.delete('sir');      // a group command, shown to people in groups
    for (const l of LANGS) for (const c of cmds) expect(t(l, 'help'), `${l} help lacks /${c}`).toContain(`/${c}`);
  });
  it('every notification kind renders in every language and an unknown language falls back to uz', () => {
    const src = readFileSync(join(SRC, 'notifier.ts'), 'utf8');
    const kinds = [...src.matchAll(/case '([a-z_]+)':/g)].map((m) => m[1]!).filter((k) => k !== 'unban' && k !== 'restore');
    expect(kinds.length).toBeGreaterThanOrEqual(9);
    const n = (kind: string, lang: string): QueuedNotification => ({ id: 1, userId: 1, kind, payload: { lang, actionId: 1, kind: 'ban', accepted: true, text: 'hello', code: 'limit_hit', action: 'users.ban', actor: 1, limit: '50/h' } });
    for (const k of kinds) {
      for (const l of LANGS) expect(render(n(k, l), 'https://example.test')?.text, `${k}/${l}`).toBeTruthy();
      expect(render(n(k, 'xx'), 'https://example.test')!.text).toBe(render(n(k, 'uz'), 'https://example.test')!.text);
    }
  });
  it('pickLang handles regional and odd codes', () => {
    expect([pickLang('ru-RU'), pickLang('EN'), pickLang('tg'), pickLang(''), pickLang(undefined), pickLang('zz-ZZ')]).toEqual(['ru', 'en', 'tg', 'uz', 'uz', 'uz']);
  });
});
