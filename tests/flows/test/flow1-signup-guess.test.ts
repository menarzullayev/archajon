// Flow 1: signup via initData -> consent + age -> tree (10 answers) -> a friend guesses -> points in the ledger exactly once -> leaderboard.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptLegalAndAge, balanceOf, boot, call, createTree, expectLedgerInvariants, internalLedger, seedQuestions, signup, uid, CORRECT, type Flows } from './harness.ts';

let f: Flows;
beforeAll(async () => { f = await boot(); await seedQuestions(f); });
afterAll(async () => { await f.close(); });

describe('signup -> tree -> friend guess -> points -> leaderboard', () => {
  it('runs end to end and every point lands in the ledger exactly once', async () => {
    const owner = await signup(f, uid(), undefined, { bare: true });
    expect(owner.isNew).toBe(true);
    const consent = await call(f, 'GET', '/v1/me/consents', { token: owner.token });
    expect(consent.json).toMatchObject({ accepted: false, age: { band: null, allowed: false } });
    expect((await acceptLegalAndAge(f, owner)).json).toMatchObject({ band: '18plus', allowed: true, blocked: false });
    expect((await call(f, 'GET', '/v1/me/consents', { token: owner.token })).json).toMatchObject({ accepted: true, age: { band: '18plus', allowed: true } });

    const treeId = await createTree(f, owner);
    expect((await call(f, 'GET', '/v1/me', { token: owner.token })).json).toMatchObject({ id: owner.id, hasTree: true });
    expect((await call(f, 'POST', '/v1/trees', { token: owner.token, body: { title: 'again', topic: 'friends', questions: CORRECT.map((c, i) => ({ questionId: i + 1, correct: c })) } })).json.error).toBe('TREE_EXISTS');
    expect(await balanceOf(f, owner.id)).toBe(0);

    // the friend opens the owner's shared link: signup with start_param = tree_<id>. ARCHA.62 B5: opening the app pays nothing yet ...
    const friend = await signup(f, uid(), `tree_${treeId}`);
    expect(friend.isNew).toBe(true);
    await acceptLegalAndAge(f, friend);
    expect(await balanceOf(f, owner.id)).toBe(0);

    const quiz = await call(f, 'GET', `/v1/trees/${treeId}/quiz`, { token: friend.token });
    expect(quiz.json.questions).toHaveLength(10);
    expect(JSON.stringify(quiz.json)).not.toContain('correct');   // the answers never leave the server
    const guess = await call(f, 'POST', `/v1/trees/${treeId}/guess`, { token: friend.token, body: { answers: [0, 1, 2, 3, 0, 1, 2, 3, 3, 3], displayName: 'Do\'st' } });
    expect(guess.status).toBe(201);
    expect(guess.json).toMatchObject({ score: 8, guessCount: 1 });
    expect((await call(f, 'POST', `/v1/trees/${treeId}/guess`, { token: friend.token, body: { answers: CORRECT, displayName: 'Do\'st' } })).json.error).toBe('ALREADY_GUESSED');
    // ... the friend's first guess on the inviter's tree pays the referral point through the REAL signed ledger call
    expect(await balanceOf(f, owner.id)).toBe(1);

    // the same friend opening the link again (re-login, replayed referral) must not pay the owner twice
    expect((await signup(f, friend.id, `tree_${treeId}`)).isNew).toBe(false);
    const replay = await internalLedger(f, 'POST', '/v1/referrals', { referrerId: owner.id, newUserId: friend.id });
    expect(replay.json).toMatchObject({ credited: true, duplicate: true });
    expect(await balanceOf(f, owner.id)).toBe(1);
    expect((await call(f, 'GET', '/v1/me/balance', { token: owner.token })).json).toMatchObject({ balance: 1 });
    const entries = await f.admin`select reason, delta, idempotency_key from ledger.entries where user_id = ${owner.id}`;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ reason: 'referral', delta: '1', idempotency_key: `ref:${owner.id}:${friend.id}` });

    // worker: the guess event becomes ONE notification for the owner, however many times the outbox is pumped
    await f.worker.pump(); await f.worker.pump();
    const notes = await f.admin`select kind, payload from core.notifications where user_id = ${owner.id} and kind = 'guess_received'`;
    expect(notes).toHaveLength(1);
    expect(notes[0]!['payload']).toMatchObject({ treeId, score: 8 });

    // leaderboard: the owner's tree is on the day board with one guess, and the friend's ornament is on the tree
    const board = await call(f, 'GET', '/v1/leaderboard?scope=day', { token: friend.token });
    expect(board.status).toBe(200);
    const row = (board.json.entries ?? board.json.trees ?? board.json.board ?? []).find((r: any) => r.id === treeId || r.treeId === treeId);
    expect(row, JSON.stringify(board.json)).toBeTruthy();
    expect(row.guessCount ?? row.guess_count).toBe(1);
    const orn = await call(f, 'GET', `/v1/trees/${treeId}/ornaments`, { token: owner.token });
    expect(orn.json.ornaments).toEqual([expect.objectContaining({ displayName: 'Do\'st', score: 8 })]);
    await expectLedgerInvariants(f, [owner.id, friend.id]);
  });

  it('an achievement prize is paid by the worker through the ledger exactly once (even when the job runs twice or in parallel)', async () => {
    const u = await signup(f, uid());
    await f.admin`insert into core.user_achievements(user_id, code) values (${u.id}, 'gold_tree')`;   // reward_points = 3
    await Promise.all([f.worker.payRewards(), f.worker.payRewards()]);
    await f.worker.payRewards();
    expect(await balanceOf(f, u.id)).toBe(3);
    expect(await f.admin`select 1 from ledger.entries where user_id = ${u.id} and reason = 'achievement'`).toHaveLength(1);
    expect((await f.admin`select paid_at from core.user_achievements where user_id = ${u.id}`)[0]!['paid_at']).not.toBeNull();
    await expectLedgerInvariants(f, [u.id]);
  });

  it('a request to /v1/entries with a forged signature is refused by the ledger (the HMAC is really checked between the services)', async () => {
    const res = await f.ledger.request('/v1/entries', { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-timestamp': String(Math.floor(Date.now() / 1000)), 'x-internal-signature': 'a'.repeat(64) }, body: JSON.stringify({ userId: 1, delta: 5, reason: 'admin_adjust', idempotencyKey: 'forged-key-1' }) });
    expect(res.status).toBe(401);
  });
});
