// Flow 4: concurrency on one account: never overdrawn, retried requests stay idempotent, parallel guesses count once each.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { balanceOf, boot, buyPack, call, createTree, expectLedgerInvariants, internalLedger, seedQuestions, signup, uid, type Flows } from './harness.ts';

let f: Flows;
beforeAll(async () => { f = await boot(); await seedQuestions(f); });
afterAll(async () => { await f.close(); });

const img = (token: string, key: string) => call(f, 'POST', '/v1/jobs', { token, body: { kind: 'ai_image', params: { prompt: 'x' }, idempotencyKey: key } });

describe('parallel spends', () => {
  it('10 parallel purchases with points for only one: exactly one wins, the rest are 409, the balance never goes negative', async () => {
    const u = await signup(f, uid());
    await buyPack(f, u.id, 'pack_10');
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => img(u.token, `par-${u.id}-${String(i).padStart(2, '0')}`)));
    expect(rs.filter((r) => r.status === 202)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409).every((r) => r.json.error === 'INSUFFICIENT_POINTS')).toBe(true);
    expect(rs.filter((r) => r.status !== 202 && r.status !== 409).map((r) => r.status)).toEqual([]);
    expect(await balanceOf(f, u.id)).toBe(4);
    expect(await f.admin`select 1 from jobs.jobs where user_id = ${u.id}`).toHaveLength(1);
    expect(await f.admin`select 1 from ledger.spend_log where user_id = ${u.id}`).toHaveLength(1);
    await expectLedgerInvariants(f, [u.id]);
  });

  it('the same request retried 12 times in parallel is charged once and answers with one job', async () => {
    const u = await signup(f, uid());
    await buyPack(f, u.id, 'pack_25');
    const key = `retry-${u.id}-zz`;
    const rs = await Promise.all(Array.from({ length: 12 }, () => img(u.token, key)));
    expect(rs.map((r) => r.status)).toEqual(Array(12).fill(202));
    expect(new Set(rs.map((r) => r.json.jobId)).size).toBe(1);
    expect(rs.filter((r) => r.json.charged === 6)).toHaveLength(1);
    expect(await balanceOf(f, u.id)).toBe(19);
    expect(await f.admin`select 1 from jobs.jobs where user_id = ${u.id}`).toHaveLength(1);
    await expectLedgerInvariants(f, [u.id]);
  });

  it('a spend key reused for another item is refused, not silently priced twice', async () => {
    const u = await signup(f, uid());
    await buyPack(f, u.id, 'pack_50');
    const key = `job:${u.id}:reuse-key-1`;
    expect((await internalLedger(f, 'POST', '/v1/spend', { userId: u.id, itemId: 'ai_image', idempotencyKey: key })).status).toBe(200);
    const other = await internalLedger(f, 'POST', '/v1/spend', { userId: u.id, itemId: 'ai_video', idempotencyKey: key });
    expect([other.status, other.json['error']]).toEqual([409, 'KEY_REUSED']);
    expect(await balanceOf(f, u.id)).toBe(44);
  });

  it('parallel transfers from one account cannot overdraw it and a retried transfer moves points once', async () => {
    const a = await signup(f, uid());
    const b = await signup(f, uid());
    await buyPack(f, a.id, 'pack_10');
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => call(f, 'POST', '/v1/me/transfers', { token: a.token, body: { toUserId: b.id, amount: 4, key: `tr-${a.id}-${i}-xxxx` } })));
    const ok = rs.filter((r) => r.status === 200).length;
    expect(ok).toBe(2);                                       // 10 points = two transfers of 4
    expect(await balanceOf(f, a.id)).toBe(2);
    expect(await balanceOf(f, b.id)).toBe(8);
    const key = `tr-${a.id}-retry-xx`;
    const t1 = await call(f, 'POST', '/v1/me/transfers', { token: a.token, body: { toUserId: b.id, amount: 1, key } });
    const t2 = await call(f, 'POST', '/v1/me/transfers', { token: a.token, body: { toUserId: b.id, amount: 1, key } });
    expect([t1.json.duplicate, t2.json.duplicate]).toEqual([false, true]);
    expect(await balanceOf(f, a.id) + await balanceOf(f, b.id)).toBe(10);   // points only move, never appear or vanish
    await expectLedgerInvariants(f, [a.id, b.id]);
  });

  it('a Stars refund racing a spend and a duplicate payment delivery: whatever the order, the books balance and nothing goes negative', async () => {
    for (let round = 0; round < 5; round++) {
      const u = await signup(f, uid());
      const { charge, payload } = await buyPack(f, u.id, 'pack_10');
      await Promise.all([
        img(u.token, `race-${u.id}-${round}-a1`),
        internalLedger(f, 'POST', '/v1/stars/refund', { telegramChargeId: charge }),
        internalLedger(f, 'POST', '/v1/stars/paid', { userId: u.id, telegramChargeId: charge, invoicePayload: payload, totalAmount: 35 }),
        img(u.token, `race-${u.id}-${round}-a2`),
      ]);
      expect(await balanceOf(f, u.id)).toBeGreaterThanOrEqual(0);
      await expectLedgerInvariants(f, [u.id]);
      expect(f.bot.of('refundStarPayment').filter((c) => c.body['telegram_payment_charge_id'] === charge)).toHaveLength(1);
    }
  });

  it('two people racing to be the referrer of the same newcomer: the first wins, the other gets nothing', async () => {
    const [r1, r2, n] = [uid(), uid(), uid()];
    const rs = await Promise.all([r1, r2].map((r) => internalLedger(f, 'POST', '/v1/referrals', { referrerId: r, newUserId: n })));
    expect(rs.filter((r) => r.json['credited'] === true)).toHaveLength(1);
    expect((await balanceOf(f, r1)) + (await balanceOf(f, r2))).toBe(1);
    await expectLedgerInvariants(f, [r1, r2].filter(Boolean));
  });
});

describe('parallel guesses', () => {
  it('20 friends guess one tree at once: every guess is stored once, the level follows the committed count', async () => {
    const owner = await signup(f, uid());
    const tree = await createTree(f, owner);
    const friends = await Promise.all(Array.from({ length: 20 }, () => signup(f, uid())));
    const rs = await Promise.all(friends.map((p, i) => call(f, 'POST', `/v1/trees/${tree}/guess`, { token: p.token, body: { answers: Array(10).fill(i % 4), displayName: `F${i}` } })));
    expect(rs.map((r) => r.status)).toEqual(Array(20).fill(201));
    expect(new Set(rs.map((r) => r.json.guessCount)).size).toBe(20);   // 1..20: the row lock serialised them
    expect((await f.admin`select count(*)::int as n from core.guesses where tree_id = ${tree}`)[0]!['n']).toBe(20);
    expect((await f.admin`select level from core.trees where id = ${tree}`)[0]!['level']).toBe(rs.find((r) => r.json.guessCount === 20)!.json.level);
  });

  it('one friend sending the same guess 8 times in parallel: one 201, seven 409, one stored guess, one notification', async () => {
    const owner = await signup(f, uid());
    const tree = await createTree(f, owner);
    const friend = await signup(f, uid());
    const rs = await Promise.all(Array.from({ length: 8 }, () => call(f, 'POST', `/v1/trees/${tree}/guess`, { token: friend.token, body: { answers: [0, 1, 2, 3, 0, 1, 2, 3, 0, 1], displayName: 'Do\'st' } })));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 409 && r.json.error === 'ALREADY_GUESSED')).toHaveLength(7);
    expect((await f.admin`select count(*)::int as n from core.guesses where tree_id = ${tree}`)[0]!['n']).toBe(1);
    await f.worker.pump(); await f.worker.pump();
    expect(await f.admin`select 1 from core.notifications where user_id = ${owner.id} and kind = 'guess_received'`).toHaveLength(1);
  });
});
