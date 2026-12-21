// Kim bu? (B2): members guess who wrote an anonymous group secret. The author is hidden for 24 hours; a guess is final and private;
// after the round the author is shown and each right guesser is told once. Strangers and other groups see and touch nothing.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing } from '@archajon/shared';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } }));
const PEPPER = 'p'.repeat(40);
const G = -5101;          // a group of three members (A, B, C)
const H = -5102;          // another group; D is a member of H only
const A = 9_000_000_300_001, B = 9_000_000_300_002, C = 9_000_000_300_003, D = 9_000_000_300_004, E = 9_000_000_300_005;
let ta = '', tb = '', tc = '', td = '', te = '';

beforeAll(async () => { env = await makeEnv({}, { secrets: { ring, pepper: PEPPER } }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`insert into core.groups(chat_id, title) values (${G}, 'G'), (${H}, 'H') on conflict do nothing`;
  ta = await mkUser(env, A, 'Ali'); tb = await mkUser(env, B, 'Bobur'); tc = await mkUser(env, C, 'Cho\'lpon');
  td = await mkUser(env, D, 'Dilshod'); te = await mkUser(env, E, 'Eldor');
  for (const u of [A, B, C]) await env.admin`insert into core.group_members(chat_id, user_id) values (${G}, ${u}) on conflict do nothing`;
  await env.admin`insert into core.group_members(chat_id, user_id) values (${H}, ${D}) on conflict do nothing`;
  await env.admin`delete from core.text_blocklist`;
});

async function post(token: string, chat: number, body: string): Promise<string> {
  const r = await call(env, 'POST', `/v1/groups/${chat}/secrets`, { token, body: { body } });
  expect(r.status).toBe(201);
  return r.json.id;
}
const list = (token: string, chat = G) => call(env, 'GET', `/v1/groups/${chat}/secrets`, { token });
const guess = (token: string, chat: number, id: string, guessedUserId: number) =>
  call(env, 'POST', `/v1/groups/${chat}/secrets/${id}/guess`, { token, body: { guessedUserId } });
/** closes the round of a secret: the 24 hours are over */
const closeRound = (id: string) => env.admin`update core.anon_secrets set created_at = now() - interval '25 hours' where id = ${id}`;

describe('GET /v1/groups/:chatId/members', () => {
  it('lists the members of my group with names and ids, not the other groups', async () => {
    const r = await call(env, 'GET', `/v1/groups/${G}/members`, { token: ta });
    expect(r.status).toBe(200);
    expect(r.json.members.map((m: { id: number }) => m.id).sort()).toEqual([A, B, C].sort());
    expect(r.json.members.find((m: { id: number }) => m.id === B).name).toBe('Bobur');
  });
  it('a stranger to the group gets 403 and no names', async () => {
    const r = await call(env, 'GET', `/v1/groups/${G}/members`, { token: td });
    expect(r.status).toBe(403);
    expect(r.text).not.toContain('Bobur');
  });
});

describe('posting and reading', () => {
  it('a member posts; the others read the text with no guess yet and no author', async () => {
    const id = await post(ta, G, 'Men hech qachon qoidalarni o\'qimayman');
    const r = await list(tb);
    expect(r.status).toBe(200);
    const s = r.json.secrets.find((x: { id: string }) => x.id === id);
    expect(s).toMatchObject({ body: 'Men hech qachon qoidalarni o\'qimayman', closed: false, guessCount: 0, isMine: false, mine: null, revealed: null });
    expect(r.text).not.toMatch(/[0-9a-f]{64}/);     // no author hash ever leaves the server
    expect(r.text).not.toContain('Ali');            // nor the author's name while the round is open
  });
  it('the author sees that it is theirs, and cannot guess it', async () => {
    const id = await post(ta, G, 'Men hech kimga aytmagan sirim bor');
    expect((await list(ta)).json.secrets[0]).toMatchObject({ isMine: true, mine: null });
    const r = await guess(ta, G, id, B);
    expect(r.status).toBe(409);
    expect(r.json.error ?? r.json.code).toBe('OWN_SECRET');
  });
  it('a blocked word is refused before anything is stored', async () => {
    await env.admin`insert into core.text_blocklist(pattern, kind, severity) values ('badword', 'word', 'block')`;
    const r = await call(env, 'POST', `/v1/groups/${G}/secrets`, { token: ta, body: { body: 'this is a badword here' } });
    expect(r.status).toBe(422);
    expect(r.json.error ?? r.json.code).toBe('TEXT_BLOCKED');
    expect((await env.admin`select count(*)::int as n from core.anon_secrets`)[0]!.n).toBe(0);
  });
});

describe('guessing', () => {
  it('a right guess says correct, a wrong one says not; each person guesses once, and the answer is final', async () => {
    const id = await post(ta, G, 'Yozuv sirini kim yozdi?');
    const right = await guess(tb, G, id, A);
    expect(right.status).toBe(201);
    expect(right.json).toEqual({ correct: true });
    const again = await guess(tb, G, id, C);
    expect(again.status).toBe(409);
    expect(again.json.error ?? again.json.code).toBe('ALREADY_GUESSED');
    expect((await guess(tc, G, id, B)).json).toEqual({ correct: false });
    const s = (await list(tb)).json.secrets[0];
    expect(s).toMatchObject({ guessCount: 2, mine: { guessedUserId: A, correct: true }, closed: false, revealed: null });
  });
  it('the guessed person must be a member of this group now', async () => {
    const id = await post(ta, G, 'Bu sirni boshqa guruh odami yozmagan');
    const r = await guess(tb, G, id, D);            // D is only in group H
    expect(r.status).toBe(422);
    expect(r.json.error ?? r.json.code).toBe('GUESS_NOT_MEMBER');
  });
  it('a stranger to the group cannot guess, and a guess sent to the wrong group finds nothing', async () => {
    const id = await post(ta, G, 'Sirli xabar uchun joy');
    expect((await guess(td, G, id, A)).status).toBe(403);     // D is not a member of G
    expect((await guess(td, H, id, A)).status).toBe(404);     // D is a member of H, but the secret is not in H
  });
  it('a guess with a bad body or a bad id is refused', async () => {
    const id = await post(ta, G, 'Yana bir sir');
    expect((await call(env, 'POST', `/v1/groups/${G}/secrets/${id}/guess`, { token: tb, body: { guessedUserId: 'x' } })).status).toBe(400);
    expect((await call(env, 'POST', `/v1/groups/${G}/secrets/not-a-uuid/guess`, { token: tb, body: { guessedUserId: A } })).status).toBe(400);
  });
});

describe('the round closes after 24 hours', () => {
  it('then the author is shown to the group and each right guesser is told once; no guess after that', async () => {
    const id = await post(ta, G, 'Yakuniy sir');
    await guess(tb, G, id, A);          // right
    await guess(tc, G, id, B);          // wrong
    await closeRound(id);

    const seenByC = (await list(tc)).json.secrets[0];
    expect(seenByC).toMatchObject({ closed: true, revealed: { id: A, name: 'Ali' }, mine: { guessedUserId: B, correct: false } });
    await list(tb); await list(tc);     // reading again changes nothing
    const told = await env.admin`select user_id, kind from core.notifications where kind = 'secret_revealed' order by user_id`;
    expect(told.map((r) => r.user_id)).toEqual([B]);          // only the one who guessed right

    await env.admin`insert into core.group_members(chat_id, user_id) values (${G}, ${E}) on conflict do nothing`;
    const late = await guess(te, G, id, A);                  // E is a member who has not guessed yet
    expect(late.status).toBe(410);
    expect(late.json.error ?? late.json.code).toBe('ROUND_OVER');
  });
  it('the author stays hidden while the round is open, even for their own list', async () => {
    const id = await post(ta, G, 'Hali ochilmagan');
    await guess(tb, G, id, C);
    const mine = (await list(ta)).json.secrets[0];
    expect(mine.revealed).toBeNull();
    expect(mine.isMine).toBe(true);
  });
});

describe('IDOR: nothing leaks to other groups or strangers', () => {
  it('a secret of group G is not listed in group H, and a stranger reads nothing', async () => {
    await post(ta, G, 'Faqat G uchun');
    expect((await list(td, H)).json.secrets).toEqual([]);
    const r = await list(td);
    expect(r.status).toBe(403);
    expect(r.text).not.toContain('Faqat G uchun');
  });
});
