// Flow 5: manual points adjustment: two-step confirmation -> ledger entry + ledger audit + core audit rows, all consistent.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminAct, balanceOf, boot, call, expectLedgerInvariants, makeStaff, signup, uid, buyPack, type Flows } from './harness.ts';

let f: Flows;
beforeAll(async () => { f = await boot(); });
afterAll(async () => { await f.close(); });

const coreAudit = (action: string, target?: string) => f.admin<{ actor_id: string; details: Record<string, any>; target_id: string | null }[]>`
  select actor_id, details, target_id from core.audit_log where action = ${action} ${target ? f.admin`and target_id = ${target}` : f.admin``} order by id`;

describe('finance.points_adjust', () => {
  it('step one moves nothing; step two writes one ledger entry, one ledger audit row and one core audit row that agree', async () => {
    const owner = await makeStaff(f, 'owner');
    const user = await signup(f, uid());
    const prep = await adminAct(f, owner, { name: 'finance.points_adjust', input: { userId: user.id, amount: 7 }, reason: 'compensation for the failed video' });
    expect(prep.json).toMatchObject({ status: 'pending', risk: 'high', preview: { userId: user.id, amount: 7 } });
    expect(await balanceOf(f, user.id)).toBe(0);
    expect(await f.admin`select 1 from ledger.entries where user_id = ${user.id}`).toHaveLength(0);
    expect((await coreAudit('admin.prepare', prep.json.token))).toHaveLength(1);
    expect(await coreAudit('admin.finance.points_adjust', String(user.id))).toHaveLength(0);   // no effect, no effect row

    const done = await adminAct(f, owner, { confirm: prep.json.token });
    expect(done.json).toMatchObject({ status: 'done', result: { balance: 7, duplicate: false } });
    expect(await balanceOf(f, user.id)).toBe(7);
    expect((await call(f, 'GET', '/v1/me/balance', { token: user.token })).json).toMatchObject({ balance: 7 });

    const entries = await f.admin`select delta, reason, ref, idempotency_key from ledger.entries where user_id = ${user.id}`;
    expect(entries).toEqual([expect.objectContaining({ delta: '7', reason: 'admin_adjust', idempotency_key: `adminadj:${prep.json.token}` })]);
    expect(entries[0]!['ref']).toContain(`admin:${owner.id}:compensation for the failed video`);
    const lAudit = await f.admin`select details from ledger.audit_log where action = 'admin_adjust' and target_id = ${String(user.id)}`;
    expect(lAudit).toHaveLength(1);
    expect(lAudit[0]!['details']).toMatchObject({ delta: 7, key: `adminadj:${prep.json.token}` });
    const cAudit = await coreAudit('admin.finance.points_adjust', String(user.id));
    expect(cAudit).toHaveLength(1);
    expect(Number(cAudit[0]!.actor_id)).toBe(owner.id);
    expect(cAudit[0]!.details).toMatchObject({ amount: 7, balance: 7, confirmed: true, via: 'session', reason: 'compensation for the failed video' });
    // the two ledgers of record say the same thing
    const sum = Number((await f.admin`select coalesce(sum(delta), 0) as s from ledger.entries where user_id = ${user.id} and reason = 'admin_adjust'`)[0]!['s']);
    expect(sum).toBe(cAudit.reduce((n, a) => n + Number(a.details['amount']), 0));

    // replays: the used token is dead, nothing is doubled
    expect((await adminAct(f, owner, { confirm: prep.json.token })).json.error).toBe('CONFIRM_INVALID');
    expect(await balanceOf(f, user.id)).toBe(7);
    expect(await coreAudit('admin.finance.points_adjust', String(user.id))).toHaveLength(1);
    await expectLedgerInvariants(f, [user.id]);
  });

  it('a token is bound to the person who prepared it; another staff member (even an owner) cannot release it; ten parallel confirmations act once', async () => {
    const owner = await makeStaff(f, 'owner');
    const second = await makeStaff(f, 'owner');
    const user = await signup(f, uid());
    const prep = await adminAct(f, owner, { name: 'finance.points_adjust', input: { userId: user.id, amount: 2 }, reason: 'goodwill gesture' });
    expect((await adminAct(f, second, { confirm: prep.json.token })).json.error).toBe('CONFIRM_INVALID');
    expect(await balanceOf(f, user.id)).toBe(0);
    const rs = await Promise.all(Array.from({ length: 10 }, () => adminAct(f, owner, { confirm: prep.json.token })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.status !== 200).every((r) => r.json.error === 'CONFIRM_INVALID')).toBe(true);
    expect(await balanceOf(f, user.id)).toBe(2);
    expect(await f.admin`select 1 from ledger.entries where user_id = ${user.id} and reason = 'admin_adjust'`).toHaveLength(1);
    expect(await coreAudit('admin.finance.points_adjust', String(user.id))).toHaveLength(1);
  });

  it('a take-back larger than the balance is refused by the ledger: no entry, no negative balance, the failure is audited and the token cannot be reused', async () => {
    const owner = await makeStaff(f, 'owner');
    const user = await signup(f, uid());
    await buyPack(f, user.id, 'pack_5');
    const prep = await adminAct(f, owner, { name: 'finance.points_adjust', input: { userId: user.id, amount: -9 }, reason: 'reverse a mistaken grant' });
    const done = await adminAct(f, owner, { confirm: prep.json.token });
    expect(done.status).toBeGreaterThanOrEqual(400);
    expect(await balanceOf(f, user.id)).toBe(5);
    expect(await f.admin`select 1 from ledger.entries where user_id = ${user.id} and reason = 'admin_adjust'`).toHaveLength(0);
    expect(await coreAudit('admin.finance.points_adjust', String(user.id))).toHaveLength(0);   // no effect row for an effect that did not happen
    expect((await f.admin`select 1 from core.audit_log where action = 'admin.failed' and actor_id = ${owner.id}`).length).toBeGreaterThanOrEqual(1);
    expect((await adminAct(f, owner, { confirm: prep.json.token })).json.error).toBe('CONFIRM_INVALID');
    await expectLedgerInvariants(f, [user.id]);
  });

  it('only the owner role may adjust points; a finance member is denied and the denial is audited', async () => {
    const finance = await makeStaff(f, 'finance');
    const user = await signup(f, uid());
    const r = await adminAct(f, finance, { name: 'finance.points_adjust', input: { userId: user.id, amount: 1 }, reason: 'let me try this' });
    expect(r.status).toBe(403);
    expect(await f.admin`select 1 from core.audit_log where action = 'admin.denied' and actor_id = ${finance.id}`).toHaveLength(1);
    expect(await balanceOf(f, user.id)).toBe(0);
  });
});
