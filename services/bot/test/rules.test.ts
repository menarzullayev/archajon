import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Bot } from 'grammy';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LANGS, type Lang } from '@archajon/shared';
import { grammyTelegram } from '../src/http-ports.js';
import type { Button } from '../src/ports.js';
import { SCENARIOS } from '../smoke/scenarios.js';
import { FakePoints, U, msg, newTreeId, setup, uid } from './helpers.js';

// Machine-checked bot rules (owner decision 50): what the bot SENDS must obey Telegram's limits and the product rules; each test title starts with the decision id.
// Index: docs/RULES.md. Decision 55a ("every bot reply has a button") is built by another worker and is NOT here.
// Already tested elsewhere and not repeated: the longest /start text fits the 1 024-character animation caption in all 7 languages (first-start.test.ts), the notify body refuses a button text over 64.

/** What one Telegram message carries, whichever layer it was seen on. */
interface Seen { where: string; text: string; buttons: Button[][]; caption?: boolean }

/** The rules every inline keyboard must obey (the same list runs on the port layer and on the wire). */
function checkButtons(where: string, buttons: Button[][]) {
  expect(buttons.length, `${where}: rows`).toBeLessThanOrEqual(100);
  for (const row of buttons) {
    expect(row.length, `${where}: a row is not empty and has at most 8 buttons`).toBeGreaterThan(0);
    expect(row.length, `${where}: at most 8 buttons in a row`).toBeLessThanOrEqual(8);
    for (const b of row) {
      expect(b.text.trim().length, `${where}: a button text is empty`).toBeGreaterThan(0);
      expect([...b.text].length, `${where}: button text "${b.text}" is over 64 characters`).toBeLessThanOrEqual(64);
      expect(b.text, `${where}: unfilled placeholder in "${b.text}"`).not.toMatch(/\{\w+\}/);
      const actions = ['url', 'webApp', 'callbackData', 'switchInline'].filter((k) => k in b);
      expect(actions, `${where}: "${b.text}" has exactly one action`).toHaveLength(1);
      if ('callbackData' in b) {
        expect(b.callbackData.length, `${where}: empty callback_data`).toBeGreaterThan(0);
        expect(Buffer.byteLength(b.callbackData, 'utf8'), `${where}: callback_data "${b.callbackData}" is over 64 bytes`).toBeLessThanOrEqual(64);
      }
      if ('url' in b) expect(b.url, where).toMatch(/^https?:\/\/|^tg:\/\//);
      if ('webApp' in b) expect(b.webApp, `${where}: a web_app button needs https`).toMatch(/^https:\/\//);
    }
  }
}

describe('50: the bot never sets parse_mode', () => {
  it('50: no source file of the bot passes parse_mode / parseMode (formatting goes through entities)', () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const d of readdirSync(dir, { withFileTypes: true })) { const p = join(dir, d.name); if (d.isDirectory()) walk(p); else if (d.name.endsWith('.ts')) files.push(p); } };
    walk(join(import.meta.dirname, '../src'));
    expect(files.length).toBeGreaterThan(10);
    const offenders = files.filter((f) => {
      const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');   // comments may explain the rule
      return /parse_mode|parseMode/.test(code);
    });
    expect(offenders).toEqual([]);
  });
});

// ---- on the wire: every smoke scenario against a local fake Bot API server ----
describe('50: what the smoke scenarios put on the wire', () => {
  const TOKEN = '123456:fake-token-for-the-rules-test';
  const CHAT = 515151;
  let server: Server; let root = '';
  const wire: { method: string; body: Record<string, unknown> }[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const method = (req.url ?? '').split('/').pop()!;
        wire.push({ method, body: raw ? (JSON.parse(raw) as Record<string, unknown>) : {} });
        res.setHeader('content-type', 'application/json');
        res.end(method === 'answerCallbackQuery' ? '{"ok":true,"result":true}' : JSON.stringify({ ok: true, result: { message_id: 1, date: 1, chat: { id: CHAT, type: 'private' } } }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const ctx = { tg: grammyTelegram(new Bot(TOKEN, { client: { apiRoot: root } }).api), chatId: CHAT, baseUrl: 'https://example.test', animation: 'https://example.test/a.gif' };
    for (const sc of SCENARIOS) expect(await sc.run(ctx), sc.name).toBeUndefined();   // a "NOT TESTED" note would mean the rules below saw fewer messages
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const sends = () => wire.filter((w) => ['sendMessage', 'sendAnimation', 'editMessageText', 'editMessageCaption'].includes(w.method));
  it('50: the scenarios sent messages, animations and edits (the rules below are not vacuous)', () => {
    const methods = new Set(wire.map((w) => w.method));
    for (const m of ['sendMessage', 'sendAnimation', 'answerCallbackQuery']) expect(methods.has(m), m).toBe(true);
    expect(sends().length).toBeGreaterThanOrEqual(6);   // 7 today: 5 scenarios that send + the animation + the language switch edit
  });
  it('50: no request carries parse_mode', () => {
    for (const w of wire) expect(JSON.stringify(w.body), w.method).not.toContain('parse_mode');
  });
  it('50: every inline button on the wire has text, one action and callback_data of at most 64 bytes', () => {
    let buttons = 0;
    for (const w of sends()) {
      const kb = (w.body['reply_markup'] as { inline_keyboard?: Record<string, unknown>[][] } | undefined)?.inline_keyboard ?? [];
      for (const row of kb) for (const b of row) {
        buttons++;
        expect(String(b['text'] ?? '').trim().length, `${w.method}: empty button text`).toBeGreaterThan(0);
        expect([...String(b['text'])].length, `${w.method}: button text over 64`).toBeLessThanOrEqual(64);
        const actions = ['url', 'web_app', 'callback_data', 'switch_inline_query', 'switch_inline_query_current_chat'].filter((k) => k in b);
        expect(actions, `${w.method}: "${String(b['text'])}"`).toHaveLength(1);
        if (typeof b['callback_data'] === 'string') expect(Buffer.byteLength(b['callback_data'], 'utf8'), `${w.method}: ${String(b['callback_data'])}`).toBeLessThanOrEqual(64);
      }
    }
    expect(buttons).toBeGreaterThan(10);
  });
  it('50: Telegram text limits on the wire: message text <= 4096, animation caption <= 1024, never empty', () => {
    for (const w of sends()) {
      const text = String(w.body['text'] ?? w.body['caption'] ?? '');
      expect(text.length, w.method).toBeGreaterThan(0);
      expect(text.length, w.method).toBeLessThanOrEqual(w.method === 'sendAnimation' || w.method === 'editMessageCaption' ? 1024 : 4096);
    }
  });
});

// ---- through the real handlers: /start in every state, the commands and the main buttons, in all 7 languages ----
describe('50: every message the handlers send in 7 languages', () => {
  const h = setup({ lang: null, startAnimation: 'AgACrules-file-id', points: new FakePoints(), now: new Date('2026-12-20T07:00:00Z') });
  afterAll(async () => { await h.sql.end(); });
  const seen: Seen[] = [];
  const callback = (from: typeof U, data: string) => ({ update_id: uid(), callback_query: { id: `cb${uid()}`, from, chat_instance: 'x', data, message: msg('/start', { from }).message } });
  const COMMANDS = ['/start', '/help', '/lang', '/privacy', '/stop', '/archa', '/maktub', '/ballar', '/top', '/paysupport', '/qorbobo', '/sir', '/start sir_-1001234567890'];
  const CALLBACKS = ['how', 'how:back', 'how:help', 'how:helpback', 'lang:menu', 'lang:back', 'lang:close', 'group', 'lt:home', 'pts:home', 'notif:on', 'gm:digest', 'gm:each'];

  beforeAll(async () => {
    h.api.playersN = 25_000;   // the players line is part of the first message
    const treeId = newTreeId();
    h.api.byId.set(treeId, { treeId, title: null, guessCount: 0, ownerId: 1, ownerName: 'W'.repeat(32) });
    for (const lang of LANGS) {
      // one person per state of the first message: new, opened the Mini App only, tree without answers, tree with answers
      const states = [uid(), uid(), uid(), uid()].map((id) => ({ ...U, id, first_name: 'W'.repeat(32), language_code: lang }));
      await Promise.all(states.map((p) => h.state!.setLang(p.id, lang as Lang)));
      h.api.status.set(states[1]!.id, { exists: true, banned: false, language: lang, notificationsOn: true });
      h.api.trees.set(states[2]!.id, { treeId: newTreeId(), title: 'T', guessCount: 0 });
      h.api.trees.set(states[3]!.id, { treeId: newTreeId(), title: 'T', guessCount: 7 });
      for (const p of states) {
        await h.deliver(msg('/start', { from: p }));
        await h.deliver(callback(p, 'how'));
        await h.deliver(callback(p, 'lang:menu'));
      }
      const p = states[0]!;
      for (const c of COMMANDS) await h.deliver(msg(c, { from: p }));
      await h.deliver(msg(`/start tree_${treeId}`, { from: p }));
      for (const c of CALLBACKS) await h.deliver(callback(p, c));
      for (const l of LANGS) await h.deliver(callback(p, `lang:${l}`));   // the language list buttons themselves
      await h.deliver(callback(p, `lang:${lang}:s`));
    }
    const take = (where: string, text: string, buttons: Button[][] | undefined, caption = false) => seen.push({ where, text, buttons: buttons ?? [], caption });
    h.tg.sent.forEach((m, i) => take(`sendMessage#${i}`, m.text, m.buttons));
    h.tg.animations.forEach((m, i) => take(`sendAnimation#${i}`, m.caption, m.buttons, true));
    h.tg.textEdits.forEach((m, i) => take(`editMessage#${i}`, m.text, m.buttons, m.media));
    h.tg.edits.forEach((m, i) => take(`editButtons#${i}`, 'x', m.buttons));
  }, 120_000);

  it('50: the sweep reached the first message in every state, the commands and the callbacks (not vacuous)', () => {
    expect(h.tg.animations.length).toBeGreaterThanOrEqual(LANGS.length * 4);
    expect(h.tg.sent.length).toBeGreaterThan(LANGS.length * 8);
    expect(h.tg.textEdits.length).toBeGreaterThan(LANGS.length * 8);
    expect(seen.flatMap((s) => s.buttons).flat().length).toBeGreaterThan(500);
    const all = JSON.stringify(seen);
    for (const lang of LANGS) expect(all, lang).toContain(`lang:${lang}`);
  });
  it('50: every button the bot shows has a text of 1..64 characters, exactly one action and callback_data of at most 64 bytes', () => {
    for (const s of seen) checkButtons(s.where, s.buttons);
  });
  it('50: every message is non-empty and inside Telegram limits (text <= 4096, animation caption <= 1024)', () => {
    for (const s of seen.filter((x) => x.text !== 'x')) {
      expect(s.text.trim().length, s.where).toBeGreaterThan(0);
      expect(s.text.length, s.where).toBeLessThanOrEqual(s.caption ? 1024 : 4096);
    }
  });
  it('50: the menu button text set on every /start is 1..64 characters', () => {
    expect(h.tg.menus.length).toBeGreaterThan(LANGS.length);
    for (const m of h.tg.menus) { expect(m.text.trim().length).toBeGreaterThan(0); expect([...m.text].length, m.text).toBeLessThanOrEqual(64); }
  });
});
