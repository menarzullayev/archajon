// decision 97: the Mini App writes a letter by link (POST /v1/link-letters) and reads its lists (GET /v1/link-letters).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LINK_LETTER } from '@archajon/shared';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env; let writer: string; let other: string;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); writer = await mkUser(env, 1, 'Writer'); other = await mkUser(env, 2, 'Other'); });

const TEXT = "Yangi yilingiz muborak bo'lsin, do'stim!";
const post = (body: unknown, token = writer) => call(env, 'POST', '/v1/link-letters', { token, body });

describe('write a letter by link (Mini App, decision 97)', () => {
  it('a valid letter is created: 201 with a 16-character code, and it is listed as sent', async () => {
    const r = await post({ body: TEXT, anonymous: false });
    expect(r.status).toBe(201);
    expect(r.json.code).toMatch(/^[A-Za-z0-9_-]{16}$/);
    expect(r.json.duplicate).toBe(false);
    const list = await call(env, 'GET', '/v1/link-letters', { token: writer });
    expect(list.json.sent).toEqual([expect.objectContaining({ id: r.json.id, code: r.json.code, body: TEXT, anonymous: false })]);
  });

  it('the anonymous choice is kept', async () => {
    await post({ body: TEXT, anonymous: true });
    expect((await call(env, 'GET', '/v1/link-letters', { token: writer })).json.sent[0]).toMatchObject({ anonymous: true });
  });

  it('too short, too long and a link are refused with the bot\'s own words (422)', async () => {
    expect((await post({ body: '123456789', anonymous: false })).json).toEqual({ error: 'TOO_SHORT' });
    expect((await post({ body: 'x'.repeat(LINK_LETTER.maxChars + 1), anonymous: false })).json).toEqual({ error: 'TOO_LONG' });
    expect((await post({ body: 'qarang https://example.org/a', anonymous: false })).json).toEqual({ error: 'HAS_LINK' });
    expect((await post({ body: 'bitta do\'stim uchun kichkina @username maktub', anonymous: false })).status).toBe(201);   // a plain @name is text, not a link
  });

  it('the limits of the bot: the same length counts (exactly 10 and exactly 500 characters are fine)', async () => {
    expect((await post({ body: 'a'.repeat(LINK_LETTER.minChars), anonymous: false })).status).toBe(201);
    expect((await post({ body: 'b'.repeat(LINK_LETTER.maxChars), anonymous: false })).status).toBe(201);
  });

  it('too many open letters by link: the sixth one waits until one is taken or expires (429 LINK_PENDING_LIMIT)', async () => {
    for (let i = 0; i < LINK_LETTER.maxPending; i++) expect((await post({ body: `${TEXT} ${i}`, anonymous: false })).status).toBe(201);
    expect((await post({ body: `${TEXT} last`, anonymous: false })).json).toEqual({ error: 'LINK_PENDING_LIMIT' });
  });

  it('a double press is one letter: the same text within 30 seconds gives the same code, flagged as duplicate', async () => {
    const a = await post({ body: TEXT, anonymous: false });
    const b = await post({ body: TEXT, anonymous: false });
    expect(b.status).toBe(200);
    expect(b.json).toMatchObject({ id: a.json.id, code: a.json.code, duplicate: true });
    expect((await env.admin`select count(*)::int as n from core.link_letters where author_id = 1`)[0]!.n).toBe(1);
  });

  it('the same text with the other anonymity choice is another letter', async () => {
    await post({ body: TEXT, anonymous: false });
    expect((await post({ body: TEXT, anonymous: true })).status).toBe(201);
  });

  it('a body that is not a text or lacks the choice is refused (400); no token is 401; another person sees none of my letters', async () => {
    expect((await post({ body: 12, anonymous: false })).status).toBe(400);
    expect((await post({ body: TEXT })).status).toBe(400);
    expect((await call(env, 'POST', '/v1/link-letters', { body: { body: TEXT, anonymous: false } })).status).toBe(401);
    await post({ body: TEXT, anonymous: false });
    expect((await call(env, 'GET', '/v1/link-letters', { token: other })).json.sent).toEqual([]);
  });
});
