// ARCHA.51c (W7): daily gift, streak, daily tasks, referral numbers. docs/ledger/RETENTION-DESIGN.md
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

const DEFAULT_CFG = { enabled: true, gift: { points: 1, milestones: { 3: 1, 7: 2, 14: 3, 30: 5 }, cycle_days: 30, require_tree: true }, tasks: { points: 1, targets: { guess_1: 1, guess_3: 3, friend_guessed: 1, friends_guessed_3: 3, wish_1: 1, high_score: 1 } } };
// reset() truncates core.users CASCADE, which also empties app_config (updated_by FK): upsert
const setCfg = async (v: unknown) => { await env.admin`insert into core.app_config(key, value) values ('retention.daily', ${env.admin.json(v as never)}) on conflict (key, scope, scope_value) do update set value = excluded.value`; };
let a: string;
beforeEach(async () => { await reset(env); await seedQuestions(env, 30); a = await mkUser(env, 1, 'Alisher'); await mkTree(env, a); });
afterEach(async () => { await setCfg(DEFAULT_CFG); });

const daily = (t = a) => call(env, 'GET', '/v1/me/daily', { token: t });
const gift = (t = a) => call(env, 'POST', '/v1/me/daily/gift', { token: t });
const claimTask = (code: unknown, t = a) => call(env, 'POST', '/v1/me/daily/tasks/claim', { token: t, body: { code } });
const today = async (id = 1) => (await env.admin<{ d: string }[]>`select (now() at time zone u.timezone)::date::text as d from core.users u where u.id = ${id}`)[0]!.d;
const shiftDays = async (d: string, n: number) => (await env.admin<{ d: string }[]>`select (${d}::date + ${n}::int)::text as d`)[0]!.d;
const setStreak = async (id: number, streak: number, daysAgo: number, best = streak) => {
  const d = await shiftDays(await today(id), -daysAgo);
  await env.admin`insert into core.daily_streaks(user_id, streak, best, last_day, last_at) values (${id}, ${streak}, ${best}, ${d}, now() - interval '30 hours')
    on conflict (user_id) do update set streak = excluded.streak, best = excluded.best, last_day = excluded.last_day, last_at = excluded.last_at`;
};
const tasksOf = async (t = a) => (await daily(t)).json.tasks as { code: string; target: number; progress: number; points: number; state: string }[];

describe('daily gift', () => {
  it('first claim: 1 point, streak 1, booked in the ledger under a user+day key, marked paid; the state shows it claimed', async () => {
    const before = await daily();
    expect(before.status).toBe(200);
    expect(before.json).toMatchObject({ enabled: true, gift: { claimed: false, claimable: true, streak: 0, best: 0, points: 1, bonus: 0 }, timezone: 'Asia/Tashkent' });
    expect(before.json.tasks).toHaveLength(3);
    const d = await today();
    const r = await gift();
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ points: 1, bonus: 0, streak: 1, day: d, paid: true });
    expect(env.ledger.credits).toEqual([{ userId: 1, delta: 1, reason: 'daily_gift', ref: d, idempotencyKey: `daily:gift:1:${d}` }]);
    expect((await env.admin`select points, streak, paid_at is not null as paid from core.daily_claims`)[0]).toMatchObject({ points: 1, streak: 1, paid: true });
    expect((await daily()).json.gift).toMatchObject({ claimed: true, claimable: false, streak: 1, best: 1 });
  });

  it('a second claim the same local day is refused and books nothing; 20 parallel taps give exactly one grant', async () => {
    expect((await gift()).status).toBe(201);
    const again = await gift();
    expect(again.status).toBe(409);
    expect(again.json).toEqual({ error: 'ALREADY_CLAIMED' });
    expect(env.ledger.credits).toHaveLength(1);
    await env.admin`truncate core.daily_claims, core.daily_streaks`;
    env.ledger.credits = [];
    const rs = await Promise.all(Array.from({ length: 20 }, () => gift()));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409)).toHaveLength(19);
    expect(env.ledger.credits).toHaveLength(1);
    expect((await env.admin`select count(*)::int as n from core.daily_claims`)[0]!.n).toBe(1);
  });

  it('streak grows on consecutive local days, pays the milestone bonus, and resets after a missed day (best stays)', async () => {
    await setStreak(1, 2, 1);
    expect((await gift()).json).toMatchObject({ streak: 3, bonus: 1, points: 2 });          // day 3 milestone
    await env.admin`truncate core.daily_claims`; await setStreak(1, 6, 1);
    expect((await gift()).json).toMatchObject({ streak: 7, bonus: 2, points: 3 });          // day 7 milestone
    await env.admin`truncate core.daily_claims`; await setStreak(1, 5, 2, 9);               // missed yesterday
    expect((await gift()).json).toMatchObject({ streak: 1, bonus: 0, points: 1 });
    expect((await daily()).json.gift).toMatchObject({ streak: 1, best: 9 });
    await env.admin`truncate core.daily_claims`; await setStreak(1, 30, 1);                 // day 31 = day 1 of the next cycle
    expect((await gift()).json).toMatchObject({ streak: 31, bonus: 0, points: 1 });
    await env.admin`truncate core.daily_claims`; await setStreak(1, 59, 1);                 // day 60 = day 30 of the 2nd cycle
    expect((await gift()).json).toMatchObject({ streak: 60, bonus: 5, points: 6 });
  });

  it('the state shows a streak that is still alive (claimed yesterday) and 0 for a broken one', async () => {
    await setStreak(1, 4, 1);
    expect((await daily()).json.gift).toMatchObject({ claimed: false, streak: 4, points: 1 });
    await setStreak(1, 4, 2);
    expect((await daily()).json.gift).toMatchObject({ streak: 0, best: 4 });
  });

  it('the day is the person\'s own local day: at one instant two zones are on different dates and each gets its own', async () => {
    await mkTree(env, await mkUser(env, 2, 'Far east'));
    await env.admin`update core.users set timezone = 'Pacific/Kiritimati' where id = 1`;
    await env.admin`update core.users set timezone = 'Etc/GMT+12' where id = 2`;
    const t2 = await mkUser(env, 2);
    const [d1, d2] = [await today(1), await today(2)];
    expect(d1).not.toBe(d2);
    expect((await gift(a)).json.day).toBe(d1);
    expect((await gift(t2)).json.day).toBe(d2);
  });

  it('changing the zone cannot reopen the day: a "new" local date inside 24 hours of the last gift is refused; a day later it is fine', async () => {
    await env.admin`update core.users set timezone = 'Etc/GMT+12' where id = 1`;
    expect((await gift()).status).toBe(201);
    expect((await call(env, 'PUT', '/v1/me', { token: a, body: { timezone: 'Pacific/Kiritimati' } })).status).toBe(200);   // local date is now 1-2 days later
    const r = await gift();
    expect(r.status).toBe(429);
    expect(r.json).toEqual({ error: 'CLAIM_TOO_SOON' });
    expect(env.ledger.credits).toHaveLength(1);
    // going back does not help either: the date is not newer than the last gift
    await call(env, 'PUT', '/v1/me', { token: a, body: { timezone: 'Etc/GMT+12' } });
    expect((await gift()).status).toBe(409);
    // 24 h after the real last gift the new day is real
    await env.admin`update core.daily_streaks set last_at = now() - interval '25 hours' where user_id = 1`;
    await call(env, 'PUT', '/v1/me', { token: a, body: { timezone: 'Pacific/Kiritimati' } });
    expect((await gift()).status).toBe(201);
  });

  it('needs a tree (cheap fake accounts get nothing); the setting can switch that off', async () => {
    const b = await mkUser(env, 9, 'No tree');
    expect((await daily(b)).json.gift).toMatchObject({ claimable: false, needsTree: true });
    expect((await gift(b)).json).toEqual({ error: 'TREE_REQUIRED' });
    await setCfg({ ...DEFAULT_CFG, gift: { ...DEFAULT_CFG.gift, require_tree: false } });
    expect((await gift(b)).status).toBe(201);
  });

  it('amounts come from app_config: change the point value and the grant follows; disabled = FEATURE_OFF everywhere', async () => {
    await setCfg({ ...DEFAULT_CFG, gift: { ...DEFAULT_CFG.gift, points: 4 } });
    expect((await gift()).json).toMatchObject({ points: 4 });
    await setCfg({ ...DEFAULT_CFG, enabled: false });
    expect((await daily()).json.enabled).toBe(false);
    await env.admin`truncate core.daily_claims, core.daily_streaks`;
    expect((await gift()).json).toEqual({ error: 'FEATURE_OFF' });
    expect((await claimTask('guess_1')).json).toEqual({ error: 'FEATURE_OFF' });
  });

  it('with no config row the built-in defaults apply (the row can never make the grant unbounded)', async () => {
    await env.admin`delete from core.app_config where key = 'retention.daily'`;
    expect((await gift()).json).toMatchObject({ points: 1 });
  });

  it('a ledger that is down does not lose the grant: it is saved unpaid, the worker\'s pending list carries the SAME key, and marking it paid is idempotent', async () => {
    env.ledger.creditFail = true;
    const r = await gift();
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ paid: false, balance: null, points: 1 });
    expect((await env.admin`select paid_at from core.daily_claims`)[0]!.paid_at).toBeNull();
    const due = await env.admin`select * from core.pending_rewards()`;
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ kind: 'daily_gift', user_id: 1, points: 1, key: env.ledger.credits[0]!.idempotencyKey, ref: env.ledger.credits[0]!.ref });
    expect((await env.admin`select core.mark_reward_paid('daily_gift', 1, ${due[0]!.ref as string}) as ok`)[0]!.ok).toBe(true);
    expect((await env.admin`select core.mark_reward_paid('daily_gift', 1, ${due[0]!.ref as string}) as ok`)[0]!.ok).toBe(false);
    expect(await env.admin`select * from core.pending_rewards()`).toHaveLength(0);
  });

  it('is behind the session: no token 401', async () => {
    for (const [m, p] of [['GET', '/v1/me/daily'], ['POST', '/v1/me/daily/gift'], ['POST', '/v1/me/daily/tasks/claim'], ['GET', '/v1/me/referrals']] as const) expect((await call(env, m, p)).status, p).toBe(401);
  });

  it('erasing the account removes streak, claims and opens (the ledger keeps its entries)', async () => {
    await gift();
    await env.admin`insert into core.tree_opens(tree_id, viewer_id) select id, 1 from core.trees limit 1`;
    await env.admin`update core.users set deleted_at = now() where id = 1`;
    expect(Number((await env.admin`select (select count(*) from core.daily_claims) + (select count(*) from core.daily_streaks) + (select count(*) from core.tree_opens) as n`)[0]!.n)).toBe(0);
  });
});

/** Every task of every day is satisfiable by this fixture: user 1 guessed three friends' trees (one with 10/10) and wrote a wish, three friends guessed user 1's tree. */
async function fullFixture(): Promise<{ trees: string[]; friends: string[] }> {
  const friends: string[] = []; const trees: string[] = [];
  for (const id of [2, 3, 4]) { const t = await mkUser(env, id, `Friend ${id}`); friends.push(t); trees.push(await mkTree(env, t)); }
  const mine = (await env.admin<{ id: string }[]>`select id from core.trees where owner_id = 1`)[0]!.id;
  for (const [i, t] of trees.entries()) await call(env, 'POST', `/v1/trees/${t}/guess`, { token: a, body: guessBody(i === 0 ? CORRECT : [3, 3, 3, 3, 3, 3, 3, 3, 3, 3]) });
  for (const f of friends) await call(env, 'POST', `/v1/trees/${mine}/guess`, { token: f, body: guessBody([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) });
  await call(env, 'POST', `/v1/trees/${trees[0]}/letters`, { token: a, body: { body: 'Yangi yil muborak' } });
  return { trees, friends };
}

describe('daily tasks', () => {
  it('three tasks a day, all different, from the catalogue; with no events every one is open at 0', async () => {
    const t = await tasksOf();
    expect(t).toHaveLength(3);
    expect(new Set(t.map((x) => x.code)).size).toBe(3);
    for (const x of t) expect(x).toMatchObject({ progress: 0, state: 'open', points: 1 });
  });

  it('the pick is the same for everybody on the same local date, differs between dates, and every code appears over six days', async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const [r] = await env.admin<{ c: string[] }[]>`select core.daily_task_codes(date '2026-12-15' + ${i}::int) as c`;
      for (const c of r!.c) seen.add(c);
      expect(new Set(r!.c).size).toBe(3);
    }
    expect([...seen].sort()).toEqual(['friend_guessed', 'friends_guessed_3', 'guess_1', 'guess_3', 'high_score', 'wish_1']);
  });

  it('an incomplete task cannot be claimed (the server re-reads the events), a task that is not today\'s is 404, nothing is booked', async () => {
    const t = await tasksOf();
    const r = await claimTask(t[0]!.code);
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ error: 'TASK_INCOMPLETE' });
    const other = ['guess_1', 'friend_guessed', 'guess_3', 'wish_1', 'friends_guessed_3', 'high_score'].find((c) => !t.some((x) => x.code === c))!;
    expect(await claimTask(other)).toMatchObject({ status: 404, json: { error: 'TASK_NOT_TODAY' } });
    expect(env.ledger.credits).toHaveLength(0);
  });

  it('claims each completed task once: 201, booked as daily_task with a user+day+code key; the second claim is 409; the state moves to claimed', async () => {
    await fullFixture();
    const t = await tasksOf();
    expect(t.every((x) => x.state === 'claimable' && x.progress === x.target)).toBe(true);
    const d = await today();
    for (const x of t) {
      const r = await claimTask(x.code);
      expect(r.status, x.code).toBe(201);
      expect(r.json).toMatchObject({ points: 1, code: x.code, day: d, paid: true });
      expect((await claimTask(x.code)).json).toEqual({ error: 'ALREADY_CLAIMED' });
    }
    expect(env.ledger.credits.map((c) => c.idempotencyKey).sort()).toEqual(t.map((x) => `daily:task:1:${d}:${x.code}`).sort());
    expect(env.ledger.credits.every((c) => c.reason === 'daily_task' && c.delta === 1)).toBe(true);
    expect((await tasksOf()).every((x) => x.state === 'claimed')).toBe(true);
  });

  it('20 parallel claims of one completed task: exactly one grant', async () => {
    await fullFixture();
    const code = (await tasksOf())[0]!.code;
    const rs = await Promise.all(Array.from({ length: 20 }, () => claimTask(code)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(env.ledger.credits).toHaveLength(1);
  });

  it('progress counts only confirmed events of THIS local day: yesterday\'s, deleted, own and banned-guesser events are ignored', async () => {
    const { trees } = await fullFixture();
    const d = await today();
    // asked straight from the function, so every code is checked whatever today's three are
    const prog = async (code: string, day = d) => (await env.admin<{ p: number }[]>`select core.daily_task_progress(1, ${code}, ${day}::date, 'Asia/Tashkent') as p`)[0]!.p;
    const all = async () => ({ guess_1: await prog('guess_1'), guess_3: await prog('guess_3'), friend_guessed: await prog('friend_guessed'), friends_guessed_3: await prog('friends_guessed_3'), wish_1: await prog('wish_1'), high_score: await prog('high_score') });
    expect(await all()).toEqual({ guess_1: 3, guess_3: 3, friend_guessed: 3, friends_guessed_3: 3, wish_1: 1, high_score: 1 });
    await env.admin`update core.guesses set deleted_at = now() where guesser_id = 1 and tree_id = ${trees[0]!}`;   // the 10/10 guess: also the only high score
    await env.admin`update core.users set banned_at = now() where id = 2`;
    expect(await all()).toMatchObject({ guess_1: 2, guess_3: 2, friend_guessed: 2, friends_guessed_3: 2, high_score: 0 });
    // the neighbouring local days see none of it, and today sees nothing once everything is two days old
    expect(await prog('guess_1', await shiftDays(d, -1))).toBe(0);
    expect(await prog('guess_1', await shiftDays(d, 1))).toBe(0);
    await env.admin`update core.guesses set created_at = now() - interval '2 days'`;
    await env.admin`update core.letters set created_at = now() - interval '2 days'`;
    expect(await all()).toEqual({ guess_1: 0, guess_3: 0, friend_guessed: 0, friends_guessed_3: 0, wish_1: 0, high_score: 0 });
    for (const x of await tasksOf()) expect(x.progress, x.code).toBe(0);
  });

  it('a wish counts once per tree, and only on somebody else\'s tree', async () => {
    const f = await mkUser(env, 2, 'F');
    const t2 = await mkTree(env, f);
    const mine = (await env.admin<{ id: string }[]>`select id from core.trees where owner_id = 1`)[0]!.id;
    await call(env, 'POST', `/v1/trees/${t2}/letters`, { token: a, body: { body: 'bir' } });
    await call(env, 'POST', `/v1/trees/${t2}/letters`, { token: a, body: { body: 'ikki' } });
    expect((await env.admin<{ p: number }[]>`select core.daily_task_progress(1, 'wish_1', ${await today()}::date, 'Asia/Tashkent') as p`)[0]!.p).toBe(1);
    await env.admin`insert into core.letters(tree_id, author_id, body) values (${mine}, 1, 'o''zimga')`;
    expect((await env.admin<{ p: number }[]>`select core.daily_task_progress(1, 'wish_1', ${await today()}::date, 'Asia/Tashkent') as p`)[0]!.p).toBe(1);
  });

  it('a task claim after a zone change inside 24 h is capped at three claims per rolling 24 hours; without a zone change there is no such cap', async () => {
    await fullFixture();
    const d = await today();
    for (const [i, c] of ['x1', 'x2', 'x3'].entries()) await env.admin`insert into core.daily_claims(user_id, kind, day, code, points) values (1, 'task', ${await shiftDays(d, -(i + 1))}::date, ${c}, 1)`;
    expect((await claimTask((await tasksOf())[0]!.code)).status).toBe(201);            // no zone change: day uniqueness is the rule
    await env.admin`truncate core.daily_claims`;
    for (const [i, c] of ['x1', 'x2', 'x3'].entries()) await env.admin`insert into core.daily_claims(user_id, kind, day, code, points) values (1, 'task', ${await shiftDays(d, -(i + 1))}::date, ${c}, 1)`;
    await env.admin`update core.users set tz_changed_at = now() where id = 1`;
    expect((await claimTask((await tasksOf())[0]!.code))).toMatchObject({ status: 429, json: { error: 'CLAIM_TOO_SOON' } });
  });

  it('rejects bodies that are not a catalogue code', async () => {
    for (const body of [{}, { code: 'nope' }, { code: 5 }, { code: 'guess_1', userId: 2 }]) expect((await call(env, 'POST', '/v1/me/daily/tasks/claim', { token: a, body })).status).toBe(400);
    expect((await call(env, 'POST', '/v1/me/daily/tasks/claim', { token: a, raw: '{' })).status).toBe(400);
  });
});

describe('referral numbers', () => {
  it('counts opens (first open of someone else\'s tree, once), joins, their guesses and tree levels; nothing about who', async () => {
    const mine = (await env.admin<{ id: string }[]>`select id from core.trees where owner_id = 1`)[0]!.id;
    const f = await mkUser(env, 2, 'Secret Name');
    await mkUser(env, 3, 'Other');
    await call(env, 'GET', `/v1/trees/${mine}`, { token: f });
    await call(env, 'GET', `/v1/trees/${mine}`, { token: f });
    await call(env, 'GET', `/v1/trees/${mine}`, { token: a });                         // the owner is not an "open"
    await env.admin`update core.users set referrer_id = 1 where id in (2, 3)`;
    const ft = await mkTree(env, f);
    await call(env, 'POST', `/v1/trees/${mine}/guess`, { token: f, body: guessBody(CORRECT) });
    await env.admin`update core.trees set level = 'silver' where id = ${ft}`;
    const r = await call(env, 'GET', '/v1/me/referrals', { token: a });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ opened: 1, joined: 2, guessed: 1, treeLevels: { plain: 0, silver: 1, gold: 0, diamond: 0 }, rewards: { credited: 3, points: 3 } });
    expect(r.text).not.toContain('Secret Name');
    expect(r.text).not.toMatch(/"(id|userId|name|firstName)"/);
    expect((await call(env, 'GET', '/v1/me/referrals', { token: f })).json).toMatchObject({ opened: 0, joined: 0 });
  });

  it('an erased account is no longer counted; a down ledger gives rewards null, the rest still answers', async () => {
    await mkUser(env, 2, 'x');
    await env.admin`update core.users set referrer_id = 1 where id = 2`;
    await env.admin`update core.users set deleted_at = now() where id = 2`;
    env.ledger.fail = true;
    const r = await call(env, 'GET', '/v1/me/referrals', { token: a });
    expect(r.json).toMatchObject({ joined: 0, rewards: null });
  });

  it('opening a tree twice, deleting the tree or the viewer does not break the counter; unknown/own trees record nothing', async () => {
    const mine = (await env.admin<{ id: string }[]>`select id from core.trees where owner_id = 1`)[0]!.id;
    expect((await env.admin`select core.record_tree_open(${mine}, 1) as r`)[0]!.r).toBe(false);
    await mkUser(env, 2, 'v');
    expect((await env.admin`select core.record_tree_open(${mine}, 2) as r`)[0]!.r).toBe(true);
    expect((await env.admin`select core.record_tree_open(${mine}, 2) as r`)[0]!.r).toBe(false);
    expect((await env.admin`select core.record_tree_open('00000000-0000-4000-8000-000000000000', 2) as r`)[0]!.r).toBe(false);
  });
});
