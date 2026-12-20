import { describe, expect, it } from 'vitest';
import { t, LANGS, type Lang } from '@archajon/shared';
import { createBot } from '../src/bot.js';
import { DEMO_NOTES, DEMO_SECTIONS, DEMO_TREE } from '../src/demo.js';
import { NOTIFICATION_KINDS, render } from '../src/notifier.js';
import { memoryState } from '../src/state.js';
import type { AdminPort } from '../src/admin-port.js';
import type { Button } from '../src/ports.js';
import { BASE, FakeApi, FakeLedger, FakeTelegram, SUMMER, USERNAME, msg, uid } from './helpers.js';

// decision 49: the admin's /demo: a menu of sections; a section sends every reply state of it, each after a "▫️ <Section> · <state>" header, with the real buttons.
const OWNER = 5551;
const owner = { id: OWNER, is_bot: false, first_name: 'Owner', language_code: 'uz' };

function boot(o: { lang?: Lang } = {}) {
  const tg = new FakeTelegram(); const api = new FakeApi(); const ledger = new FakeLedger(); const state = memoryState();
  const adminCalls: unknown[] = [];
  const admin: AdminPort = { call: async (r) => { adminCalls.push(r); throw new Error('the demo must never call the admin API'); } };
  const bot = createBot({ token: '123:test-token', username: USERNAME, baseUrl: BASE, ledger, api, tg, state, admin: { ownerId: OWNER, port: admin }, demoPauseMs: 0, now: () => SUMMER });
  const ready = o.lang ? state.setLang(OWNER, o.lang) : Promise.resolve();
  const say = async (text: string, from = owner, chat: 'private' | 'group' = 'private') => { await ready; await bot.handleUpdate(msg(text, { from, chat }) as never); };
  const press = async (data: string, from = owner, inPrivate = true) => {
    await ready;
    await bot.handleUpdate({ update_id: uid(), callback_query: { id: `cb${uid()}`, from, chat_instance: 'x', data, message: { message_id: 1, date: 1, chat: inPrivate ? { id: from.id, type: 'private', first_name: 'x' } : { id: -100, type: 'group', title: 'g' }, from: { id: 1, is_bot: true, first_name: 'b' }, text: 'x' } } } as never);
  };
  return { tg, api, ledger, state, adminCalls, say, press, stranger: { ...owner, id: uid() } };
}
const bytes = (s: string) => Buffer.byteLength(s, 'utf8');
const buttonsOf = (rows: Button[][] | undefined) => (rows ?? []).flat();

describe('decision 49: /demo is only for the admin', () => {
  it('anybody else gets the ordinary unknown-command answer, and the button of a demo menu does nothing for them', async () => {
    const b = boot();
    await b.say('/demo', b.stranger);
    expect(b.tg.sent.at(-1)!.text).toBe(t('uz', 'unknown'));
    const n = b.tg.sent.length;
    await b.press('demo:start', b.stranger);
    expect(b.tg.sent.length).toBe(n);
    expect(b.tg.callbacks.length).toBe(1);   // still answered: the client spinner stops
  });
  it('the admin in a group gets nothing', async () => {
    const b = boot();
    await b.say('/demo', owner, 'group');
    await b.press('demo:start', owner, false);
    expect(b.tg.sent.length).toBe(0);
  });
  it('the admin gets the menu: one button per section, in the admin\'s language', async () => {
    for (const lang of ['uz', 'ru', 'ar'] as const) {
      const b = boot({ lang });
      await b.say('/demo');
      const m = b.tg.sent.at(-1)!;
      expect(m.chatId).toBe(OWNER);
      expect(m.text).toBe(t(lang, 'demoMenu'));
      const cbs = buttonsOf(m.buttons).map((x) => ('callbackData' in x ? x.callbackData : ''));
      expect(cbs).toEqual(DEMO_SECTIONS.map((s) => `demo:${s}`));
      expect(buttonsOf(m.buttons).map((x) => x.text)).toEqual(['demoSecStart', 'demoSecHow', 'demoSecLang', 'demoSecLetters', 'demoSecPoints', 'demoSecGroup', 'demoSecCard', 'demoSecNotify', 'demoSecAdmin', 'demoSecErrors'].map((k) => t(lang, k as never)));
    }
  });
});

describe('decision 49: a section sends every state with a header and the real buttons', () => {
  it.each(DEMO_SECTIONS)('%s: header, state, header, state ...; every state has buttons; no data changes; only the admin\'s own chat', async (section) => {
    const b = boot();
    await b.press(`demo:${section}`);
    const sent = b.tg.sent;
    expect(sent.length).toBeGreaterThanOrEqual(4);
    expect(sent.length % 2).toBe(0);   // header + state, N times
    const title = t('uz', `demoSec${section[0]!.toUpperCase()}${section.slice(1)}` as never);
    for (let i = 0; i < sent.length; i += 2) {
      expect(sent[i]!.text).toMatch(new RegExp(`^▫️ ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · [a-z0-9-]+$`));
      expect(sent[i]!.buttons).toEqual([[{ text: t('uz', 'demoBack'), callbackData: 'demo:menu' }]]);
      expect(sent[i + 1]!.text.length).toBeGreaterThan(0);
      expect(buttonsOf(sent[i + 1]!.buttons).length, `${sent[i]!.text}: the state has a button`).toBeGreaterThanOrEqual(1);
    }
    for (const m of sent) {
      expect(m.chatId).toBe(OWNER);
      expect(m.text.length).toBeLessThanOrEqual(4096);
      for (const x of buttonsOf(m.buttons)) if ('callbackData' in x) expect(bytes(x.callbackData)).toBeLessThanOrEqual(64);
    }
    // nothing is written or paid anywhere
    expect(b.adminCalls).toEqual([]);
    expect(b.api.lettersCalls).toEqual([]);
    expect(b.api.events).toEqual([]);
    expect(b.api.languages).toEqual([]);
    expect(b.api.switches).toEqual([]);
    expect(b.ledger.paidCalls).toEqual([]);
    expect(b.tg.callbacks.length).toBe(1);   // the press is answered once
  });
  it('the headers follow the admin\'s language (Russian here) and the section\'s state count is stable', async () => {
    const b = boot({ lang: 'ru' });
    await b.press('demo:start');
    expect(b.tg.sent[0]!.text.startsWith(`▫️ ${t('ru', 'demoSecStart')} · new-person`)).toBe(true);
    expect(b.tg.sent[1]!.text).toContain(t('ru', 'startPitch'));
    const a = b.tg.sent.length;
    const c = boot({ lang: 'ru' });
    await c.press('demo:start');
    expect(c.tg.sent.length).toBe(a);
  });
  it('"‹ Demo menu" on a header sends the menu again', async () => {
    const b = boot();
    await b.press('demo:menu');
    expect(b.tg.sent.at(-1)!.text).toBe(t('uz', 'demoMenu'));
  });
  it('an unknown section does nothing but is answered', async () => {
    const b = boot();
    await b.press('demo:nope');
    expect(b.tg.sent.length).toBe(0);
    expect(b.tg.callbacks.length).toBe(1);
  });
  it('in all 7 languages every section builds (no state falls over)', async () => {
    for (const lang of LANGS) {
      const b = boot({ lang });
      for (const s of DEMO_SECTIONS) await b.press(`demo:${s}`);
      const i = b.tg.sent.findIndex((m) => m.text === t(lang, 'tempError') && b.tg.sent[b.tg.sent.indexOf(m) - 1]?.text.startsWith('▫️') && !/temporary-error|support|api-down/.test(b.tg.sent[b.tg.sent.indexOf(m) - 1]!.text));
      expect(i < 0 ? 'ok' : b.tg.sent[i - 1]!.text, lang).toBe('ok');
      expect(b.tg.sent.every((m) => buttonsOf(m.buttons).length >= 1), lang).toBe(true);
    }
  });
});

describe('decision 49: the demo message is the real reply (same text, same buttons)', () => {
  /** the demo message that follows the header of `state` in a section */
  const demoState = async (b: ReturnType<typeof boot>, section: string, state: string) => {
    await b.press(`demo:${section}`);
    const i = b.tg.sent.findIndex((m) => m.text.endsWith(` · ${state}`));
    expect(i, `${section}/${state} exists`).toBeGreaterThanOrEqual(0);
    return b.tg.sent[i + 1]!;
  };
  it('the first-message states (decisions 56-58) equal what /start sends for that person', async () => {
    const cases: [string, (b: ReturnType<typeof boot>) => void][] = [
      ['new-person', () => {}],
      ['has-account-no-tree', (b) => { b.api.status.set(OWNER, { exists: true, banned: false, language: null, notificationsOn: true }); }],
      ['has-account-draft', (b) => { b.api.status.set(OWNER, { exists: true, banned: false, language: null, notificationsOn: true, draftAnswered: 6 }); }],
      ['tree-no-answers', (b) => { b.api.trees.set(OWNER, { treeId: 'tree-1', title: null, guessCount: 0 }); }],
      ['tree-with-answers', (b) => { b.api.trees.set(OWNER, { treeId: 'tree-1', title: null, ...DEMO_TREE }); }],
      ['tree-top-level-anonymous', (b) => { b.api.trees.set(OWNER, { treeId: 'tree-1', title: null, guessCount: 30, top: { name: null, score: 9 }, next: null }); }],
    ];
    for (const [state, arrange] of cases) {
      const real = boot(); arrange(real);
      await real.say('/start');
      const r = real.tg.sent.at(-1)!;
      const demo = await demoState(boot(), 'start', state);
      expect({ text: demo.text, buttons: demo.buttons }, state).toEqual({ text: r.text, buttons: r.buttons });
    }
  });
  it('how it works (first-message state) equals the real "how" screen', async () => {
    const real = boot();
    await real.press('how');
    const edit = real.tg.textEdits.at(-1)!;
    const demo = await demoState(boot(), 'how', 'new-person');
    expect({ text: demo.text, buttons: demo.buttons }).toEqual({ text: edit.text, buttons: edit.buttons });
  });
  it.each([
    ['/help', 'how', 'help-private'],
    ['/lang', 'lang', 'lang-command'],
    ['/stop', 'notify', 'stop-notifications'],
    ['/privacy', 'how', 'privacy-private'],
    ['/archa', 'start', 'archa-command-no-tree'],
    ['/qorbobo', 'group', 'game-in-private-chat'],
  ] as const)('%s equals demo %s/%s', async (command, section, state) => {
    const real = boot();
    await real.say(command);
    const r = real.tg.sent.at(-1)!;
    const demo = await demoState(boot(), section, state);
    expect({ text: demo.text, buttons: demo.buttons }).toEqual({ text: r.text, buttons: r.buttons });
  });
  it('every notification kind has a sample, and each sample is the real push (render)', async () => {
    expect([...new Set(DEMO_NOTES.map((n) => n.kind))].sort()).toEqual([...NOTIFICATION_KINDS].sort());
    const b = boot();
    await b.press('demo:notify');
    for (const n of DEMO_NOTES) {
      const real = render({ id: 0, userId: 0, kind: n.kind, payload: { lang: 'uz', ...n.payload } }, BASE, 'uz')!;
      const demo = b.tg.sent[b.tg.sent.findIndex((m) => m.text.endsWith(` · ${n.id}`)) + 1]!;
      expect({ text: demo.text, buttons: demo.buttons }, n.id).toEqual({ text: real.text, buttons: real.buttons });
    }
  });
});
