// Onboarding v2: the bot's side of the shared language (internal, HMAC): the API asks it and tells it.
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createBot } from '../src/bot.js';
import { signedHeaders } from '../src/hmac.js';
import { pgState } from '../src/state.js';
import { BASE, FakeApi, FakeLedger, FakeTelegram, HMAC_KEY, PATH_SECRET, USERNAME, WEBHOOK_SECRET, connect, uid } from './helpers.js';

const sql = connect();
afterAll(async () => { await sql.end(); });
const tg = new FakeTelegram();
const state = pgState(sql);
const app = createApp({ sql, bot: createBot({ token: '123:test-token', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg, state }), tg, hmacKey: HMAC_KEY, webhookSecret: WEBHOOK_SECRET, webhookPathSecret: PATH_SECRET, state });
const call = (method: 'GET' | 'POST', path: string, body?: unknown, headers?: Record<string, string>) => {
  const raw = body === undefined ? '' : JSON.stringify(body);
  return app.request(path, { method, headers: headers ?? signedHeaders(HMAC_KEY, raw), ...(method === 'POST' ? { body: raw } : {}) });
};

describe('GET and POST /internal/users/:id/language', () => {
  it('every call needs a valid signature (none, wrong key, stale)', async () => {
    const user = uid();
    for (const [m, b] of [['GET', undefined], ['POST', { lang: 'ru' }]] as const) {
      const raw = b === undefined ? '' : JSON.stringify(b);
      expect((await call(m, `/internal/users/${user}/language`, b, {})).status, `${m} unsigned`).toBe(401);
      expect((await call(m, `/internal/users/${user}/language`, b, signedHeaders('another-key-another-key-another-key-xx', raw))).status, `${m} wrong key`).toBe(401);
      expect((await call(m, `/internal/users/${user}/language`, b, signedHeaders(HMAC_KEY, raw, Date.now() - 60_000))).status, `${m} stale`).toBe(401);
    }
  });

  it('a person who never chose in the bot has none (null); after the Mini App tells the bot, the bot speaks that language', async () => {
    const user = uid();
    expect(await (await call('GET', `/internal/users/${user}/language`)).json()).toEqual({ lang: null });
    expect(await (await call('POST', `/internal/users/${user}/language`, { lang: 'tr' })).json()).toEqual({ updated: true });
    expect(await (await call('GET', `/internal/users/${user}/language`)).json()).toEqual({ lang: 'tr' });
    expect((await state.get(user)).lang).toBe('tr');   // what the bot's own middleware reads for every update
  });

  it('a language the person picks in the Mini App also moves the chat menu button (decision 104), in that language', async () => {
    const user = uid();
    const seen: Array<[number, string]> = [];
    const withMenu = createApp({ sql, bot: createBot({ token: '123:test-token', username: USERNAME, baseUrl: BASE, ledger: new FakeLedger(), api: new FakeApi(), tg, state }), tg, hmacKey: HMAC_KEY, webhookSecret: WEBHOOK_SECRET, webhookPathSecret: PATH_SECRET, state, menuButton: async (id, lang) => { seen.push([id, lang]); } });
    const raw = JSON.stringify({ lang: 'ar' });
    const res = await withMenu.request(`/internal/users/${user}/language`, { method: 'POST', headers: signedHeaders(HMAC_KEY, raw), body: raw });
    expect(res.status).toBe(200);
    expect(seen).toEqual([[user, 'ar']]);
  });

  it('only the seven product languages and a real id are accepted', async () => {
    const user = uid();
    for (const bad of [{ lang: 'xx' }, { lang: '' }, { lang: 'ru', extra: 1 }, {}, { lang: 5 }]) expect((await call('POST', `/internal/users/${user}/language`, bad)).status).toBe(400);
    expect((await call('GET', '/internal/users/abc/language')).status).toBe(400);
    expect((await call('GET', '/internal/users/0/language')).status).toBe(400);
    expect((await state.get(user)).lang).toBeNull();
  });
});
