// Parallel scenarios against the real app and a real PostgreSQL. Each one states the invariant that must hold after the storm.
// The ledger is a fake here (its own concurrency is proven in services/ledger/test/load-race.test.ts); what is proven here is what the API does
// around it: one idempotency key per purchase, one row per fact, exact limits.
import { LEGAL_VERSION } from '@archajon/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { levelFor } from '../src/domain.ts';
import { CORRECT, call, grantGate, guessBody, initDataFor, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); await env.admin`delete from core.rate_limit_counters`; await seedQuestions(env, 30); });

const all = <T>(n: number, f: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));
const fan = <T>(n: number, f: (i: number) => Promise<T>) => Array.from({ length: n }, (_, i) => f(i));
const tally = (rs: { status: number }[]) => rs.reduce<Record<number, number>>((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {});
const one = async <T>(q: Promise<T[]>) => (await q)[0]!;

/** The rate limit window is fixed (60 s, database clock): start a counting test right after a boundary so the window cannot flip mid-test. */
async function freshWindow(e: Env, needSeconds = 8) {
  for (;;) {
    const [r] = await e.admin<{ left: number }[]>`select (60 - extract(epoch from now())::numeric % 60)::float8 as left`;
    if (r!.left > needSeconds) return;
    await new Promise((res) => setTimeout(res, (r!.left + 0.3) * 1000));
  }
}

describe('registration', () => {
  it('scenario 1: concurrent first logins of one new user and of many new users', async () => {
    const same = initDataFor(env, { id: 5000, first_name: 'Same' });
    const rs = await all(30, () => call(env, 'POST', '/v1/auth', { body: { initData: same } }));
    expect(tally(rs)).toEqual({ 200: 30 });
    expect(rs.filter((r) => r.json.user.isNew)).toHaveLength(1);                       // exactly one request created the account
    expect(await one(env.admin`select count(*)::int as n from core.users where id = 5000`)).toEqual({ n: 1 });
    expect(await one(env.admin`select count(*)::int as n from core.outbox where topic = 'user.registered.v1'`)).toEqual({ n: 1 });
    const many = await all(60, (i) => call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, { id: 6000 + i, first_name: `U${i}` }) } }));
    expect(tally(many)).toEqual({ 200: 60 });
    expect(many.every((r) => r.json.user.isNew)).toBe(true);
    expect(await one(env.admin`select count(*)::int as n from core.outbox where topic = 'user.registered.v1'`)).toEqual({ n: 61 });
    expect(new Set(many.map((r) => r.json.token)).size).toBe(60);                      // every account has its own session
  });

  it('scenario 2: parallel newcomers through one tree link are credited once each, and only when they guess (ARCHA.62 B5)', async () => {
    const owner = await mkUser(env, 1, 'Owner'); const treeId = await mkTree(env, owner);
    const link = `tree_${treeId}`;
    const rs = await all(25, (i) => call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, { id: 7000 + i, first_name: `R${i}` }), startParam: link } }));
    expect(tally(rs)).toEqual({ 200: 25 });
    expect(await one(env.admin`select count(*)::int as n from core.users where referrer_id = 1`)).toEqual({ n: 25 });
    expect(env.ledger.calls).toHaveLength(0);                                  // opening the app is not enough
    for (let i = 0; i < 25; i++) await grantGate(env, 7000 + i);
    const tokens = rs.map((r) => r.json.token as string);
    await all(25, (i) => call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: tokens[i]!, body: guessBody(CORRECT, `R${i}`) }));
    expect(env.ledger.calls).toHaveLength(25);
    expect(new Set(env.ledger.calls.map((c) => c.newUserId)).size).toBe(25);
    expect(env.ledger.calls.every((c) => c.referrerId === 1)).toBe(true);
    // the same newcomer guessing 15 times at once is accepted once, so the ledger is asked once
    env.ledger.calls = [];
    const dup = (await call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, { id: 7100, first_name: 'Dup' }, { startParam: link }) } })).json.token as string;
    await grantGate(env, 7100);
    await all(15, () => call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: dup, body: guessBody(CORRECT, 'Dup') }));
    expect(env.ledger.calls).toEqual([{ referrerId: 1, newUserId: 7100 }]);
  });
});

describe('one tree under load', () => {
  it('scenario 3: 120 parallel guessers and parallel readers on one tree stay consistent', async () => {
    const owner = await mkUser(env, 1, 'Owner'); const treeId = await mkTree(env, owner);
    const tokens = await all(120, (i) => mkUser(env, 100 + i, `G${i}`));
    const mixed = await Promise.all([
      ...tokens.map((t, i) => call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: t, body: guessBody(CORRECT.map((c, k) => (k < i % 11 ? c : (c + 1) % 4)), `G${i}`) })),
      ...tokens.map((t) => call(env, 'POST', `/v1/trees/${treeId}/letters`, { token: t, body: { body: 'a wish' } })),
      ...fan(60, () => call(env, 'GET', `/v1/trees/${treeId}`, { token: owner })),
      ...fan(60, () => call(env, 'GET', `/v1/trees/${treeId}/ornaments?limit=50`, { token: tokens[0]! })),
      ...fan(30, () => call(env, 'GET', '/v1/trees/me/letters', { token: owner })),
      ...fan(30, () => call(env, 'GET', '/v1/leaderboard?scope=day', { token: tokens[1]! })),
    ]);
    expect(mixed.filter((r) => r.status >= 500)).toEqual([]);
    expect(tally(mixed.slice(0, 120))).toEqual({ 201: 120 });
    expect(tally(mixed.slice(120, 240))).toEqual({ 201: 120 });
    expect(await one(env.admin`select count(*)::int as n from core.guesses where tree_id = ${treeId}`)).toEqual({ n: 120 });
    expect(await one(env.admin`select level from core.trees where id = ${treeId}`)).toEqual({ level: levelFor(120) });
    const view = await call(env, 'GET', `/v1/trees/${treeId}`, { token: owner });
    expect(view.json.guessCount).toBe(120);
    expect(view.json.ornaments).toHaveLength(100);                                        // the view is capped, the count is not
    // pages of 50 give 120 distinct slots 0..119, best score first
    const pages = await all(3, (p) => call(env, 'GET', `/v1/trees/${treeId}/ornaments?limit=50&offset=${p * 50}`, { token: owner }));
    const flat = pages.flatMap((p) => p.json.ornaments as { slot: number; score: number }[]);
    expect(flat.map((o) => o.slot)).toEqual(Array.from({ length: 120 }, (_, i) => i));
    expect(flat.map((o) => o.score)).toEqual([...flat.map((o) => o.score)].sort((a, b) => b - a));
    // the answers that were scored are the ones sent: scores 0..10 appear as built
    expect(new Set(flat.map((o) => o.score))).toEqual(new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    expect(await one(env.admin`select count(*)::int as n from core.letters where tree_id = ${treeId}`)).toEqual({ n: 120 });
  });

  it('scenario 11: 150 users run the whole flow in parallel and the data stays consistent', async () => {
    const N = 150;
    const logins = await all(N, (i) => call(env, 'POST', '/v1/auth', { body: { initData: initDataFor(env, { id: 20_000 + i, first_name: `P${i}` }) } }));
    expect(tally(logins)).toEqual({ 200: N });
    const tokens = logins.map((r) => r.json.token as string);
    // FLOWS-2: the whole flow now starts with the gate, through the real routes
    for (const kind of ['terms', 'privacy']) expect(tally(await all(N, (i) => call(env, 'POST', '/v1/me/consents', { token: tokens[i]!, body: { kind, version: LEGAL_VERSION, granted: true } })))).toEqual({ 201: N });
    expect(tally(await all(N, (i) => call(env, 'PUT', '/v1/me/age', { token: tokens[i]!, body: { band: '18plus' } })))).toEqual({ 200: N });
    const made = await all(N, (i) => call(env, 'POST', '/v1/trees', { token: tokens[i]!, body: { title: `T${i}`, topic: 'friends', questions: CORRECT.map((c, k) => ({ questionId: k + 1, correct: c })) } }));
    expect(tally(made)).toEqual({ 201: N });
    const ids = made.map((r) => r.json.id as string);
    // everyone guesses 4 neighbours' trees, some twice (the second must be 409), and writes one letter to the first
    const results = await Promise.all(tokens.flatMap((t, i) => [1, 2, 3, 4, 1].map((d) => call(env, 'POST', `/v1/trees/${ids[(i + d) % N]}/guess`, { token: t, body: guessBody([...CORRECT], `P${i}`) }))));
    expect(tally(results)).toEqual({ 201: N * 4, 409: N });
    expect(tally(await all(N, (i) => call(env, 'POST', `/v1/trees/${ids[(i + 1) % N]}/letters`, { token: tokens[i]!, body: { body: 'happy new year' } })))).toEqual({ 201: N });
    expect(await one(env.admin`select count(*)::int as n from core.guesses`)).toEqual({ n: N * 4 });
    const rows = await env.admin<{ id: string; level: string; n: number }[]>`select t.id, t.level, (select count(*)::int from core.guesses g where g.tree_id = t.id) as n from core.trees t`;
    expect(rows.filter((r) => r.level !== levelFor(r.n))).toEqual([]);
    const board = await call(env, 'GET', '/v1/leaderboard?scope=day&limit=50', { token: tokens[0]! });
    expect(board.status).toBe(200);
    expect(board.json.entries.every((e: { guessCount: number }) => e.guessCount === 4)).toBe(true);
  }, 120_000);
});

describe('money paths around the ledger', () => {
  it('scenario 4: parallel unlocks of one letter use one idempotency key and leave one unlock row', async () => {
    const owner = await mkUser(env, 1); const friend = await mkUser(env, 2); const treeId = await mkTree(env, owner);
    const letter = (await call(env, 'POST', `/v1/trees/${treeId}/letters`, { token: friend, body: { body: 'wish' } })).json.id as number;
    const rs = await all(20, () => call(env, 'POST', `/v1/letters/${letter}/unlock`, { token: owner }));
    expect(tally(rs)).toEqual({ 200: 20 });
    expect(rs.every((r) => r.json.opened === true)).toBe(true);
    // however many requests reached the ledger, they all carried the same key, so the ledger charges once
    expect(env.ledger.spends.length).toBeGreaterThanOrEqual(1);
    expect(new Set(env.ledger.spends.map((s) => s.idempotencyKey))).toEqual(new Set([`unlock:1:${letter}`]));
    expect(await one(env.admin`select count(*)::int as n from core.letter_unlocks where letter_id = ${letter}`)).toEqual({ n: 1 });
  });

  it('scenario 10: twenty parallel transfers with one key all reach the ledger with the same sender-scoped key', async () => {
    const a = await mkUser(env, 2); const b = await mkUser(env, 4); await mkUser(env, 3);
    const body = { toUserId: 3, amount: 5, key: 'transfer-key-1' };
    const rs = await all(20, () => call(env, 'POST', '/v1/me/transfers', { token: a, body }));
    expect(tally(rs)).toEqual({ 200: 20 });
    expect(new Set(env.ledger.transfers.map((t) => t.idempotencyKey))).toEqual(new Set(['tr:2:transfer-key-1']));
    // the same key typed by another user is a different transfer
    await call(env, 'POST', '/v1/me/transfers', { token: b, body });
    expect(env.ledger.transfers.at(-1)!.idempotencyKey).toBe('tr:4:transfer-key-1');
  });
});

describe('limits', () => {
  it('scenario 5: a rate limit holds exactly under parallel requests', async () => {
    const tight = await makeEnv({}, { limits: { perUser: 50, writesPerUser: 20, authPerIp: 30 } });
    try {
      await reset(tight); await tight.admin`delete from core.rate_limit_counters`;
      await freshWindow(tight);
      const reader = await mkUser(tight, 1); const writer = await mkUser(tight, 2); const bystander = await mkUser(tight, 3);
      // reads: exactly 50 of 200 parallel calls pass
      const reads = await all(200, () => call(tight, 'GET', '/v1/me', { token: reader }));
      expect(tally(reads)).toEqual({ 200: 50, 429: 150 });
      // writes: exactly 20 of 40 parallel writes pass (and they are all inside the read limit)
      const writes = await all(40, (i) => call(tight, 'PUT', '/v1/me', { token: writer, body: { languageCode: i % 2 ? 'ru' : 'en' } }));
      expect(tally(writes)).toEqual({ 200: 20, 429: 20 });
      // login per address: exactly 30 of 100 pass; another address and another user are not affected
      const init = initDataFor(tight, { id: 8, first_name: 'Net' });
      const logins = await all(100, () => call(tight, 'POST', '/v1/auth', { body: { initData: init }, headers: { 'cf-connecting-ip': '198.51.100.9' } }));
      expect(tally(logins)).toEqual({ 200: 30, 429: 70 });
      expect((await call(tight, 'POST', '/v1/auth', { body: { initData: init }, headers: { 'cf-connecting-ip': '198.51.100.10' } })).status).toBe(200);
      expect((await call(tight, 'GET', '/v1/me', { token: bystander })).status).toBe(200);
      // the refusal always tells the client when to come back
      const refused = await tight.app.request('/v1/me', { headers: { authorization: `Bearer ${reader}` } });
      expect([refused.status, refused.headers.get('retry-after')]).toEqual([429, '60']);
    } finally { await tight.close(); }
  }, 60_000);
});

describe('state changes that must happen once', () => {
  it('scenario 6: parallel deletes and restores of one tree leave a consistent state', async () => {
    const owner = await mkUser(env, 1); const treeId = await mkTree(env, owner);
    const del = await all(8, () => call(env, 'DELETE', `/v1/trees/${treeId}`, { token: owner }));
    expect(tally(del)).toEqual({ 200: 8 });
    expect(del.filter((r) => r.json.deleted === true)).toHaveLength(1);                  // the first one deleted; the rest saw "already deleted"
    const res = await all(8, () => call(env, 'POST', `/v1/trees/${treeId}/restore`, { token: owner }));
    expect(res.filter((r) => r.status >= 500)).toEqual([]);
    expect(res.filter((r) => r.json.restored === true)).toHaveLength(1);
    expect(await one(env.admin`select (deleted_at is null) as live from core.trees where id = ${treeId}`)).toEqual({ live: true });
    // storm of mixed deletes and restores: never an error, never two live personal trees, always a consistent row
    const storm = await all(30, (i) => call(env, i % 2 ? 'DELETE' : 'POST', `/v1/trees/${treeId}${i % 2 ? '' : '/restore'}`, { token: owner }));
    expect(storm.filter((r) => r.status >= 500)).toEqual([]);
    expect(await one(env.admin`select count(*)::int as n from core.trees where owner_id = 1 and kind = 'personal' and deleted_at is null`)).toSatisfy((r: { n: number }) => r.n <= 1);
  });

  it('scenario 7: ten parallel identical reports create one report', async () => {
    const owner = await mkUser(env, 1); const rs = await all(10, () => call(env, 'POST', '/v1/reports', { token: owner, body: { targetKind: 'user', targetId: '2', reason: 'spam' } }));
    expect(tally(rs)).toEqual({ 201: 1, 409: 9 });
    expect(await one(env.admin`select count(*)::int as n from core.user_reports`)).toEqual({ n: 1 });
  });

  it('scenario 8: parallel appeal decisions give exactly one decision', async () => {
    const guest = await mkUser(env, 2); const staff = await mkUser(env, 9);
    await env.admin`insert into core.admin_users(user_id, role) values (9, 'moderator')`;
    const act = await call(env, 'POST', '/v1/admin/moderation', { token: staff, body: { kind: 'warn', targetKind: 'user', targetId: '2', reason: 'a warning to appeal' } });
    const ap = await call(env, 'POST', `/v1/moderation/${act.json.id}/appeal`, { token: guest, body: { body: 'this warning was a mistake' } });
    expect(ap.status).toBe(201);
    const rs = await all(10, (i) => call(env, 'POST', `/v1/admin/appeals/${ap.json.id}/decision`, { token: staff, body: { accept: i % 2 === 0 } }));
    expect(tally(rs)).toEqual({ 200: 1, 409: 9 });
    const winner = rs.find((r) => r.status === 200)!;
    expect(await one(env.admin`select status from core.moderation_appeals where id = ${ap.json.id}`)).toEqual({ status: winner.json.status });
    const parallelAppeals = await all(6, () => call(env, 'POST', `/v1/moderation/${act.json.id}/appeal`, { token: guest, body: { body: 'one more appeal for the same action' } }));
    expect(parallelAppeals.filter((r) => r.status === 201)).toHaveLength(0);              // the first one was filed above and decided
  });

  it('scenario 9: parallel deletion requests and exports by one user leave one active request', async () => {
    const u = await mkUser(env, 2);
    const del = await all(10, () => call(env, 'POST', '/v1/me/deletion', { token: u }));
    expect(tally(del)).toEqual({ 202: 1, 409: 9 });
    expect(await one(env.admin`select count(*)::int as n from core.deletion_requests where user_id = 2`)).toEqual({ n: 1 });
    const ex = await all(10, () => call(env, 'POST', '/v1/me/export', { token: u }));
    expect(tally(ex)).toEqual({ 202: 1, 429: 9 });
    expect(await one(env.admin`select count(*)::int as n from core.data_exports where user_id = 2`)).toEqual({ n: 1 });
    expect(await one(env.admin`select count(*)::int as n from core.outbox where topic = 'user.deletion_requested.v1'`)).toEqual({ n: 1 });
  });
});
