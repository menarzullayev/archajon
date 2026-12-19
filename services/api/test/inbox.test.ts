// Owner decision 20 (2026-12-19): the notifications centre, GET /v1/me/notifications and POST /v1/me/notifications/read.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string;
let treeId: string;
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Madina');
  treeId = await mkTree(env, owner);
});

const inbox = async (token = owner) => { const r = await call(env, 'GET', '/v1/me/notifications', { token }); expect(r.status).toBe(200); return r.json as { items: any[]; unread: number }; };
const stored = (j: { items: any[] }) => j.items.filter((i) => !['gift_ready', 'task_ready'].includes(i.kind));
async function friendGuesses(id: number, body: object = guessBody(CORRECT, `Do'st ${id}`)) {
  const t = await mkUser(env, id);
  const r = await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: t, body });
  expect(r.status).toBe(201);
  return t;
}

describe('notifications centre', () => {
  it('a friend who guesses shows with name and score; the guesser gets nothing about it', async () => {
    const t2 = await friendGuesses(2);
    const j = await inbox();
    expect(stored(j)).toEqual([expect.objectContaining({ kind: 'friend_guessed', name: "Do'st 2", score: 10, treeId, read: false })]);
    expect(stored(await inbox(t2))).toEqual([]);
  });

  it('a hidden name stays hidden: the anonymous label, never the real one', async () => {
    await friendGuesses(2, { answers: CORRECT, displayName: 'Sirli Ism', hideName: true });
    const j = await inbox();
    expect(j.items.find((i) => i.kind === 'friend_guessed').name).not.toBe('Sirli Ism');
    expect(JSON.stringify(j)).not.toContain('Sirli Ism');
    // the label is the owner's own word for "anonymous", never what the row holds
    await env.admin`update core.users set language_code = 'ru' where id = 1`;
    const [row] = await env.admin<{ display_name: string }[]>`select display_name from core.guesses`;
    const ru = (await inbox()).items.find((i) => i.kind === 'friend_guessed');
    expect(ru.name).toBe('Аноним');
    expect(ru.name).not.toBe(row!.display_name);
  });

  it('a guess the owner removed drops out of the list and the count', async () => {
    await friendGuesses(2);
    const before = await inbox();
    await env.admin`update core.guesses set deleted_at = now()`;
    const after = await inbox();
    expect(stored(after)).toEqual([]);
    const unreadStored = (j: { items: any[]; unread: number }) => j.unread - (j.items.length - stored(j).length);   // the waiting rewards follow the daily tasks
    expect(unreadStored(after)).toBe(unreadStored(before) - 1);
  });

  it('a letter to the tree is announced without the author; the 15th and 25th friend open the next places once', async () => {
    const t2 = await friendGuesses(2);
    expect((await call(env, 'POST', `/v1/trees/${treeId}/letters`, { token: t2, body: { body: 'Yangi yil bilan!' } })).status).toBe(201);
    const letter = stored(await inbox()).find((i) => i.kind === 'new_letter');
    expect(letter).toMatchObject({ kind: 'new_letter', treeId });
    expect(letter.name).toBeUndefined();
    for (let id = 3; id <= 16; id++) await env.admin`insert into core.users(id, first_name) values (${id}, ${'U' + id})`;
    for (let id = 3; id <= 16; id++) await env.admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${treeId}, ${id}, 'x', 5, '[]')`;
    const tiers = stored(await inbox()).filter((i) => i.kind === 'tier_up');
    expect(tiers).toEqual([expect.objectContaining({ value: 25 })]);
  });

  it('"read" marks everything up to now; new events after it are unread again', async () => {
    await friendGuesses(2);
    expect((await inbox()).unread).toBeGreaterThan(0);
    const r = await call(env, 'POST', '/v1/me/notifications/read', { token: owner });
    expect(r.status).toBe(200);
    const j = await inbox();
    expect(stored(j).every((i) => i.read)).toBe(true);
    expect(j.unread).toBe(j.items.filter((i) => ['gift_ready', 'task_ready'].includes(i.kind)).length);
    await new Promise((res) => setTimeout(res, 5));
    await friendGuesses(3);
    expect((await inbox()).items.find((i) => i.name === "Do'st 3").read).toBe(false);
  });

  it('a better rank is told once; the first rank is only remembered', async () => {
    await friendGuesses(2);
    await env.admin`insert into core.board_hist(category, period, scope_value, score, n) values ('points', 'all', '', 5, 3)`;   // three trees ahead
    await inbox();
    expect(stored(await inbox()).filter((i) => i.kind === 'rank_up')).toEqual([]);
    await env.admin`delete from core.board_hist`;
    await env.admin`insert into core.board_hist(category, period, scope_value, score, n) values ('points', 'all', '', 1, 3)`;   // now nobody is ahead
    const ups = stored(await inbox()).filter((i) => i.kind === 'rank_up');
    expect(ups).toEqual([expect.objectContaining({ value: 1 })]);
    expect(stored(await inbox()).filter((i) => i.kind === 'rank_up')).toHaveLength(1);
  });

  it('app news comes in the caller\'s language (Uzbek when missing) with its in-app link', async () => {
    await env.admin`insert into core.app_news(title, link) values (${env.admin.json({ uz: 'Yangi mavzular', ru: 'Новые темы' })}, '/store')`;
    await env.admin`update core.users set language_code = 'ru' where id = 1`;
    expect((await inbox()).items).toContainEqual(expect.objectContaining({ kind: 'news', title: 'Новые темы', link: '/store' }));
    await env.admin`update core.users set language_code = 'en' where id = 1`;
    expect((await inbox()).items).toContainEqual(expect.objectContaining({ kind: 'news', title: 'Yangi mavzular' }));
  });

  it('a daily gift waiting to be claimed is on top and counts as unread even after "read"', async () => {
    expect((await call(env, 'GET', '/v1/me/daily', { token: owner })).json.gift.claimable).toBe(true);
    const j = await inbox();
    expect(j.items[0]).toMatchObject({ id: 'gift', kind: 'gift_ready', read: false });
    await call(env, 'POST', '/v1/me/notifications/read', { token: owner });
    expect((await inbox()).unread).toBeGreaterThanOrEqual(1);
    expect((await call(env, 'POST', '/v1/me/daily/gift', { token: owner })).status).toBe(201);
    expect((await inbox()).items.some((i) => i.kind === 'gift_ready')).toBe(false);
  });

  it('a person without a tree and an empty ranking cache gets an empty list, nothing unread, no rank notice', async () => {
    const t = await mkUser(env, 50);
    const j = await inbox(t);
    expect(stored(j)).toEqual([]);
    expect(j.unread).toBe(j.items.length);
    expect((await env.admin`select count(*)::int as n from core.inbox_events where user_id = 50`)[0]!.n).toBe(0);
  });

  it('race: friends finishing at the same moment around the 15th tell the new places once', async () => {
    for (let id = 3; id <= 15; id++) await env.admin`insert into core.users(id, first_name) values (${id}, ${'U' + id})`;
    for (let id = 3; id <= 15; id++) await env.admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${treeId}, ${id}, 'x', 5, '[]')`;
    const tokens = await Promise.all([20, 21, 22, 23].map((id) => mkUser(env, id)));
    const rs = await Promise.all(tokens.map((token) => call(env, 'POST', `/v1/trees/${treeId}/guess`, { token, body: guessBody(CORRECT) })));
    expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect((await env.admin`select count(*)::int as n from core.inbox_events where kind = 'tier_up'`)[0]!.n).toBe(1);
  });

  it('race: two friends committing the 15th at the same moment, even without the tree lock, tell the new places once and both guesses stay', async () => {
    for (let id = 3; id <= 16; id++) await env.admin`insert into core.users(id, first_name) values (${id}, ${'U' + id})`;
    for (let id = 3; id <= 15; id++) await env.admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${treeId}, ${id}, 'x', 5, '[]')`;   // 13 + friend 2 below = 14
    await friendGuesses(2);
    let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    // both see 15 in their own snapshot; the second waits on the first one's notice and must not fail when it commits
    const first = env.admin.begin(async (tx) => { await tx`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${treeId}, 16, 'x', 5, '[]')`; await gate; });
    await new Promise((r) => setTimeout(r, 50));
    await env.admin`insert into core.users(id, first_name) values (17, 'U17')`;
    const second = env.admin.begin(async (tx) => { await tx`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${treeId}, 17, 'x', 5, '[]')`; });
    await new Promise((r) => setTimeout(r, 150));
    release();
    await Promise.all([first, second]);
    expect((await env.admin`select count(*)::int as n from core.guesses where tree_id = ${treeId}`)[0]!.n).toBe(16);
    expect((await env.admin`select count(*)::int as n from core.inbox_events where kind = 'tier_up'`)[0]!.n).toBe(1);
  });

  it('race: 20 parallel reads after a better rank tell it once', async () => {
    await friendGuesses(2);
    await env.admin`insert into core.board_hist(category, period, scope_value, score, n) values ('points', 'all', '', 5, 3)`;
    await inbox();
    await env.admin`delete from core.board_hist`;
    await env.admin`insert into core.board_hist(category, period, scope_value, score, n) values ('points', 'all', '', 1, 3)`;
    const rs = await Promise.all(Array.from({ length: 20 }, () => call(env, 'GET', '/v1/me/notifications', { token: owner })));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect((await env.admin`select count(*)::int as n from core.inbox_events where kind = 'rank_up'`)[0]!.n).toBe(1);
  });

  it('deleting the account erases the person\'s notifications', async () => {
    await friendGuesses(2);
    await call(env, 'POST', '/v1/me/notifications/read', { token: owner });
    await env.admin`update core.users set deleted_at = now() where id = 1`;
    expect((await env.admin`select count(*)::int as n from core.inbox_events where user_id = 1`)[0]!.n).toBe(0);
    expect((await env.admin`select count(*)::int as n from core.inbox_state where user_id = 1`)[0]!.n).toBe(0);
  });
});
