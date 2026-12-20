import { afterAll, describe, expect, it } from 'vitest';
import { COMMAND_ALIASES, COMMAND_MENU, LANGS, links } from '@archajon/shared';
import { rewriteAlias } from '../src/commands.js';
import { apply, plan, verifyOf } from '../scripts/apply-profile.js';
import { BASE, U, USERNAME, msg, newTreeId, setup, uid } from './helpers.js';

const h = setup({ memoryState: true });
afterAll(() => h.sql.end());
const last = () => h.tg.sent.at(-1)!;

describe('ARCHA.65 localized command names', () => {
  it('rewrites a localized command to its canonical name and shifts the other entities', () => {
    const m = { text: '/yolka@archajon_game hi @x', entities: [{ type: 'bot_command', offset: 0, length: 20 }, { type: 'mention', offset: 24, length: 2 }] };
    expect(rewriteAlias(m)).toBe(true);
    expect(m.text).toBe('/archa@archajon_game hi @x');
    expect(m.entities).toEqual([{ type: 'bot_command', offset: 0, length: 20 }, { type: 'mention', offset: 24, length: 2 }]);
    const n = { text: '/agac now', entities: [{ type: 'bot_command', offset: 0, length: 5 }, { type: 'bold', offset: 6, length: 3 }] };
    expect(rewriteAlias(n)).toBe(true);
    expect(n.text).toBe('/archa now');
    expect(n.entities[0]).toEqual({ type: 'bot_command', offset: 0, length: 6 });
    expect(n.entities[1]).toEqual({ type: 'bold', offset: 7, length: 3 });
  });

  it('leaves canonical, unknown, non-leading and plain-text commands alone', () => {
    for (const text of ['/archa', '/unknowncmd', 'hello /yolka']) {
      const m = { text, entities: [{ type: 'bot_command', offset: text.indexOf('/'), length: text.length - text.indexOf('/') }] };
      expect(rewriteAlias(m)).toBe(false);
      expect(m.text).toBe(text);
    }
    expect(rewriteAlias({ text: '/yolka' })).toBe(false);   // no entity: Telegram did not mark it as a command
    expect(rewriteAlias(undefined)).toBe(false);
    const upper = { text: '/YOLKA', entities: [{ type: 'bot_command', offset: 0, length: 6 }] };
    expect(rewriteAlias(upper)).toBe(true);
    expect(upper.text).toBe('/archa');
  });

  it.each([['/tree', 'en'], ['/yolka', 'ru'], ['/agac', 'tr'], ['/shajara', 'ar'], ['/shyrsha', 'kk']])('%s (%s) answers like /archa', async (cmd) => {
    const me = { ...U, id: uid() };
    h.api.trees.set(me.id, { treeId: newTreeId(), title: null, guessCount: 1 });
    await h.deliver(msg(cmd, { from: me }));
    expect(JSON.stringify(last().buttons)).toContain('switchInline');
  });

  it.each([['/letters'], ['/mektup'], ['/rasail']])('%s opens the letters box in the chat, like /maktub (ARCHA.63)', async (cmd) => {
    await h.deliver(msg(cmd));
    expect(last().buttons![0]![0]).toMatchObject({ callbackData: 'lt:in:0' });
  });

  it.each([['/otkrytka', 'card']])('%s opens the same section as the canonical command', async (cmd, param) => {
    await h.deliver(msg(cmd));
    expect(last().buttons![0]![0]).toMatchObject({ webApp: `${links.miniApp(BASE)}?startapp=${param}` });
  });

  it('a group alias (/santa) reaches the group game handler', async () => {
    await h.deliver(msg('/santa', { chat: 'group' }));
    expect(JSON.stringify(last().buttons)).toContain(`t.me/${USERNAME}?start=qorbobo`);
  });

  it('every menu name is a valid Telegram command and maps back to its canonical command', () => {
    for (const lang of LANGS) {
      for (const [canonical, [name, description]] of Object.entries(COMMAND_MENU[lang])) {
        expect(name).toMatch(/^[a-z0-9_]{1,32}$/);
        expect(description.length).toBeGreaterThan(0);
        expect(description.length).toBeLessThanOrEqual(24);
        expect(COMMAND_ALIASES.get(name)).toBe(canonical);
      }
    }
  });
});

describe('ARCHA.65 profile script', () => {
  it('plans name, descriptions and two menus for every language plus the fallback and the default scope', () => {
    const calls = plan();
    expect(calls).toHaveLength((LANGS.length + 1) * 5 + 1);
    const ruPrivate = calls.find((c) => c.method === 'setMyCommands' && c.params['language_code'] === 'ru' && (c.params['scope'] as { type: string }).type === 'all_private_chats')!;
    expect((ruPrivate.params['commands'] as { command: string }[]).map((c) => c.command)).toEqual(['start', 'yolka', 'otkrytka', 'pisma', 'ochki', 'top', 'yazyk', 'help', 'paysupport', 'podarok']);
    const skipped = plan(['ballar']).find((c) => c.method === 'setMyCommands' && c.params['language_code'] === 'en' && (c.params['scope'] as { type: string }).type === 'all_private_chats')!;
    expect((skipped.params['commands'] as { command: string }[]).map((c) => c.command)).not.toContain('points');
  });

  it('reads every value back with the matching getter', () => {
    const c = { method: 'setMyCommands', params: { commands: [{ command: 'a', description: 'b' }], scope: { type: 'all_group_chats' }, language_code: 'tr' } };
    expect(verifyOf(c)).toEqual({ method: 'getMyCommands', params: { language_code: 'tr', scope: { type: 'all_group_chats' } }, expect: c.params.commands });
    expect(verifyOf({ method: 'setMyName', params: { name: 'Archajon' } })).toEqual({ method: 'getMyName', params: {}, expect: { name: 'Archajon' } });
  });

  it('applies through a fake Bot API, reports a value that did not stick, and never puts the token in an error', async () => {
    const store = new Map<string, unknown>();
    let menu: unknown = { type: 'web_app', text: "O'ynash", web_app: { url: 'https://x.test/app/' } };
    const key = (p: Record<string, unknown>) => JSON.stringify([p['language_code'] ?? null, p['scope'] ?? null]);
    const fake = (broken: string | null) => (async (url: string | URL | Request, init?: RequestInit) => {
      const method = String(url).split('/').at(-1)!;
      const p = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      let result: unknown = true;
      if (method.startsWith('set') && method !== 'setChatMenuButton') store.set(method + key(p), method === broken ? 'tampered' : p);
      else if (method === 'setChatMenuButton') menu = p['menu_button'];
      else if (method === 'getChatMenuButton') result = menu;
      else {
        const s = store.get(method.replace('get', 'set') + key(p)) as Record<string, unknown> | string;
        result = typeof s === 'string' ? { x: s } : method === 'getMyName' ? { name: s['name'] } : method === 'getMyDescription' ? { description: s['description'] }
          : method === 'getMyShortDescription' ? { short_description: s['short_description'] } : s['commands'];
      }
      return new Response(JSON.stringify({ ok: true, result }));
    }) as typeof fetch;
    const good = await apply({ token: '1:secret', fetchImpl: fake(null), log: () => {} });
    expect(good.mismatches).toEqual([]);
    expect(menu).toMatchObject({ text: 'Archa yasash', web_app: { url: 'https://x.test/app/' } });
    const bad = await apply({ token: '1:secret', fetchImpl: fake('setMyShortDescription'), log: () => {} });
    expect(bad.mismatches.length).toBe(LANGS.length + 1);
    const refused = (async () => new Response(JSON.stringify({ ok: false, description: 'Bad Request: bad things' }))) as typeof fetch;
    await expect(apply({ token: '1:secret', fetchImpl: refused, log: () => {} })).rejects.toThrow(/^setMyName failed: Bad Request/);
    await apply({ token: '1:secret', fetchImpl: refused, log: () => {} }).catch((e: Error) => expect(e.message).not.toContain('secret'));
  });

  it('a dry run calls nothing', async () => {
    let n = 0;
    const r = await apply({ token: '1:t', dryRun: true, fetchImpl: (async () => { n++; return new Response('{}'); }) as typeof fetch, log: () => {} });
    expect(n).toBe(0);
    expect(r.calls).toBe((LANGS.length + 1) * 5 + 1);
  });
});
