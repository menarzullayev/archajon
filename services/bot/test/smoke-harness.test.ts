import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Bot } from 'grammy';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { grammyTelegram } from '../src/http-ports.js';
import { SCENARIOS } from '../smoke/scenarios.js';

// The smoke scenarios against a local fake Bot API server (no real Telegram, no token): proves the harness and the wire format of what the bot sends.
const TOKEN = '123456:fake-token-for-the-local-server';
const CHAT = 424242;
let server: Server; let root = '';
const seen: { method: string; body: Record<string, unknown> }[] = [];
let refuse: { method: string; status: number } | null = null;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const method = (req.url ?? '').split('/').pop()!;
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      seen.push({ method, body });
      res.setHeader('content-type', 'application/json');
      if (!req.url?.includes(`/bot${TOKEN}/`)) { res.statusCode = 401; return void res.end('{"ok":false,"error_code":401,"description":"Unauthorized"}'); }
      if (refuse?.method === method) { res.statusCode = refuse.status; return void res.end(JSON.stringify({ ok: false, error_code: refuse.status, description: 'Forbidden: bot was blocked by the user' })); }
      if (method === 'answerCallbackQuery') return void res.end('{"ok":true,"result":true}');   // a real Telegram answers 400 for the made-up callback ids; the port tolerates that too
      res.end(JSON.stringify({ ok: true, result: { message_id: 1, date: 1, chat: { id: CHAT, type: 'private' } } }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const ctx = () => ({ tg: grammyTelegram(new Bot(TOKEN, { client: { apiRoot: root } }).api), chatId: CHAT, baseUrl: 'https://example.test', animation: 'https://example.test/a.gif' });

describe('smoke scenarios against a fake Bot API server', () => {
  for (const sc of SCENARIOS) {
    it(sc.name, async () => {
      seen.length = 0;
      expect(await sc.run(ctx())).toBeUndefined();   // the animation scenario is not skipped here: a note would mean NOT TESTED
      expect(seen.length).toBeGreaterThan(0);
      for (const s of seen) if (s.method === 'sendMessage' || s.method === 'sendAnimation') expect(s.body['chat_id']).toBe(CHAT);
      // decision 55a: no private-chat message without a button, no exceptions (what reaches the Bot API, whatever the scenario checks)
      for (const s of seen) {
        if (!['sendMessage', 'sendAnimation', 'editMessageText', 'editMessageCaption'].includes(s.method)) continue;
        const kb = (s.body['reply_markup'] as { inline_keyboard?: unknown[][] } | undefined)?.inline_keyboard ?? [];
        expect(kb.flat().length, `${sc.name}: ${s.method} "${String(s.body['text'] ?? s.body['caption'] ?? '').slice(0, 60)}" has no button`).toBeGreaterThanOrEqual(1);
      }
    });
  }
  it('the animation reaches the server as sendAnimation with a web_app button', () => {
    seen.length = 0;
    return SCENARIOS[1]!.run(ctx()).then(() => {
      const call = seen.find((s) => s.method === 'sendAnimation')!;
      expect(call.body['animation']).toBe('https://example.test/a.gif');
      expect(JSON.stringify(call.body['reply_markup'])).toContain('web_app');
    });
  });
  it('without an animation configured the animation scenario says NOT TESTED instead of passing', async () => {
    expect(await SCENARIOS[1]!.run({ ...ctx(), animation: undefined })).toMatch(/^NOT TESTED/);
  });
  it('when Telegram refuses the delivery the scenario FAILS (the harness cannot pass by accident)', async () => {
    refuse = { method: 'sendMessage', status: 403 };
    try { await expect(SCENARIOS[0]!.run(ctx())).rejects.toThrow(); } finally { refuse = null; }
  });
  it('when Telegram refuses the animation the bot falls back to text, and the animation scenario FAILS (a text message is not an animation)', async () => {
    refuse = { method: 'sendAnimation', status: 400 };
    try { await expect(SCENARIOS[1]!.run(ctx())).rejects.toThrow(/Telegram refused|fell back to text/); } finally { refuse = null; }
  });
  it('a wrong token fails and the error never contains the token', async () => {
    const bad = { ...ctx(), tg: grammyTelegram(new Bot('999:wrong-token-value', { client: { apiRoot: root } }).api) };
    const e = await SCENARIOS[0]!.run(bad).then(() => null, (x: unknown) => x);
    expect(e).toBeInstanceOf(Error);
    expect(String((e as Error).message) + String((e as Error).stack)).not.toContain('wrong-token-value');
  });
});
