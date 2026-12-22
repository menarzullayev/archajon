// Idea 12: the owner's prepared Telegram share. The Telegram call is stubbed here; the route refuses any link but the tree's own.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { preparedArticle, treeLinkPattern } from '../src/routes/prepared-share.ts';

let env: Env; let owner: string; let other: string; let tree: string;
const link = () => `https://t.me/archajon_game?startapp=tree_${tree}`;
const share = (token = owner, body: unknown = { link: link() }) => call(env, 'POST', `/v1/trees/${tree}/prepared-share`, { token, body });

// the Telegram answer: the request body is kept so the tests can read what was prepared
let sent: { url: string; body: Record<string, unknown> }[] = [];
let answer: () => Response = () => new Response(JSON.stringify({ ok: true, result: { id: 'prepared-1', expiration_date: 1700000000 } }), { headers: { 'content-type': 'application/json' } });
const realFetch = globalThis.fetch;
// the bot's stored card video (idea 23): the test keeps it here
const videos = new Map<number, string>();
beforeAll(async () => { env = await makeEnv({}, { botVideo: { get: async (u: number) => videos.get(u) ?? null } }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env);
  owner = await mkUser(env, 1, 'Owner');
  other = await mkUser(env, 2, 'Seeker');
  tree = await mkTree(env, owner);
  sent = [];
  answer = () => new Response(JSON.stringify({ ok: true, result: { id: 'prepared-1', expiration_date: 1700000000 } }), { headers: { 'content-type': 'application/json' } });
  globalThis.fetch = ((u: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    if (!String(u).includes('savePreparedInlineMessage')) return realFetch(u, init);
    sent.push({ url: String(u), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return Promise.resolve(answer());
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; vi.restoreAllMocks(); });

describe('prepared share of the tree (idea 12)', () => {
  it('the owner gets an id; the message is the tree link with an Open button, for that person only', async () => {
    const r = await share();
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ id: 'prepared-1', expirationDate: 1700000000 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toMatch(/\/savePreparedInlineMessage$/);
    const body = sent[0]!.body as { user_id: number; allow_bot_chats: boolean; result: { type: string; id: string; input_message_content: { message_text: string }; reply_markup: { inline_keyboard: { url: string }[][] } } };
    expect(body.user_id).toBe(1);
    expect(body.allow_bot_chats).toBe(false);
    expect(body.result.type).toBe('article');
    expect(body.result.id).toBe(`tree-${tree}`);
    expect(body.result.input_message_content.message_text.endsWith(link())).toBe(true);
    expect(body.result.reply_markup.inline_keyboard[0]![0]!.url).toBe(link());
  });

  it('refuses another person (403), a missing tree (404) and any link but the tree\'s own (400)', async () => {
    expect((await share(other)).status).toBe(403);
    const gone = crypto.randomUUID();
    expect((await call(env, 'POST', `/v1/trees/${gone}/prepared-share`, { token: owner, body: { link: `https://t.me/archajon_game?startapp=tree_${gone}` } })).status).toBe(404);
    expect((await share(owner, { link: 'https://evil.example/x' })).status).toBe(400);
    expect((await share(owner, { link: `https://t.me/archajon_game?startapp=tree_${crypto.randomUUID()}` })).status).toBe(400);
    expect((await share(owner, { link: link(), extra: 1 })).status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('Telegram refuses or fails: 503 SHARE_UNAVAILABLE, so the Mini App falls back to the chat share', async () => {
    answer = () => new Response(JSON.stringify({ ok: false, error_code: 403 }), { status: 403 });
    const r = await share();
    expect(r.status).toBe(503);
    expect(r.json).toMatchObject({ error: 'SHARE_UNAVAILABLE' });
  });

  it('the link pattern accepts only the tree\'s own Mini App link', () => {
    const id = crypto.randomUUID();
    expect(treeLinkPattern(id).test(`https://t.me/archajon_game?startapp=tree_${id}`)).toBe(true);
    expect(treeLinkPattern(id).test(`https://t.me/archajon_game?startapp=tree_${crypto.randomUUID()}`)).toBe(false);
    expect(treeLinkPattern(id).test(`http://t.me/archajon_game?startapp=tree_${id}`)).toBe(false);
  });

  it('the article text uses the owner\'s name only when it is shown; otherwise the anonymous line', () => {
    const id = crypto.randomUUID();
    const named = preparedArticle(id, 'uz', 'Ali', link());
    expect(named.input_message_content.message_text).toContain('Ali');
    const anon = preparedArticle(id, 'uz', null, link());
    expect(anon.input_message_content.message_text).not.toContain('{name}');
    expect(anon.input_message_content.message_text.endsWith(link())).toBe(true);
  });
});

// idea 23: the stored card video (bot.user_state data.video) is shared as a cached video result; without one, 404 NO_VIDEO
describe('prepared share of the stored card video (idea 23)', () => {
  it('kind video sends the stored file as a cached video result, with the same link and button', async () => {
    videos.set(1, 'FILE-1');
    const r = await call(env, 'POST', `/v1/trees/${tree}/prepared-share`, { token: owner, body: { link: link(), kind: 'video' } });
    expect(r.status).toBe(200);
    const body = sent.at(-1)!.body as { result: { type: string; video_file_id: string; caption: string; reply_markup: { inline_keyboard: { url: string }[][] } } };
    expect(body.result.type).toBe('video');
    expect(body.result.video_file_id).toBe('FILE-1');
    expect(body.result.caption.endsWith(link())).toBe(true);
    expect(body.result.reply_markup.inline_keyboard[0]![0]!.url).toBe(link());
  });
  it('no stored video: 404 NO_VIDEO and nothing is sent to Telegram', async () => {
    videos.delete(1);
    const before = sent.length;
    const r = await call(env, 'POST', `/v1/trees/${tree}/prepared-share`, { token: owner, body: { link: link(), kind: 'video' } });
    expect(r.status).toBe(404);
    expect(r.json).toMatchObject({ error: 'NO_VIDEO' });
    expect(sent.length).toBe(before);
  });
});
