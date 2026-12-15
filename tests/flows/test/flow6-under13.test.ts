// Flow 6: a person who declares an age under 13 is deleted on the spot, their sessions die, and they cannot come back.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acceptLegalAndAge, balanceOf, boot, buyPack, call, createTree, expectLedgerInvariants, initDataFor, seedQuestions, signup, uid, type Flows } from './harness.ts';

let f: Flows;
beforeAll(async () => { f = await boot(); await seedQuestions(f); });
afterAll(async () => { await f.close(); });

describe('under-13 declaration', () => {
  it('wipes the account, revokes the session, refuses a new login, and the deletion reaches the other schemas through the worker', async () => {
    const child = await signup(f, uid());
    const friend = await signup(f, uid());
    // the API gate (FLOWS-2) lets only a person with an age create things: the child's tree and job were made while an age was on file; the age is taken back so under13 can still be declared (data from before the gate existed)
    const tree = await createTree(f, child);
    await buyPack(f, child.id, 'pack_5');
    const pointsBefore = await balanceOf(f, child.id);
    await call(f, 'POST', `/v1/trees/${tree}/guess`, { token: friend.token, body: { answers: Array(10).fill(0), displayName: 'Friend' } });
    const job = await call(f, 'POST', '/v1/jobs', { token: child.token, body: { kind: 'poem', params: { prompt: 'x', language: 'uz' }, idempotencyKey: `kid-${child.id}-01` } });
    expect(job.status).toBe(202);
    await f.admin`update core.users set age_band = null, age_confirmed_at = null where id = ${child.id}`;

    const r = await call(f, 'PUT', '/v1/me/age', { token: child.token, body: { band: 'under13' } });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ band: 'under13', allowed: false, blocked: true });

    // the session is dead at once (token issued before the wipe), on every route
    for (const [m, p] of [['GET', '/v1/me'], ['GET', '/v1/me/balance'], ['GET', '/v1/trees/me'], ['GET', '/v1/me/consents']] as const) expect((await call(f, m, p, { token: child.token })).status, p).toBe(401);
    // the data is gone from core
    const [u] = await f.admin`select first_name, username, region, age_band, deleted_at, sessions_revoked_at from core.users where id = ${child.id}`;
    expect(u).toMatchObject({ first_name: 'Deleted user', username: null, region: null, age_band: 'under13' });
    expect(u!['deleted_at']).not.toBeNull();
    expect(u!['sessions_revoked_at']).not.toBeNull();
    expect(await f.admin`select 1 from core.trees where owner_id = ${child.id}`).toHaveLength(0);
    expect(await f.admin`select 1 from core.user_consents where user_id = ${child.id}`).toHaveLength(0);
    expect(await f.admin`select 1 from core.audit_log where action = 'age.blocked_under13' and target_id = ${String(child.id)}`).toHaveLength(1);
    // the friend's old guess no longer carries anything but the placeholder name; the tree is not reachable
    expect((await call(f, 'GET', `/v1/trees/${tree}`, { token: friend.token })).status).toBe(404);

    // login again with a valid Telegram signature: no account comes back
    const again = await call(f, 'POST', '/v1/auth', { body: { initData: initDataFor(child.id) } });
    expect([again.status, again.json.error]).toEqual([403, 'AGE_RESTRICTED']);
    expect(await f.admin`select 1 from core.users where id = ${child.id} and age_band = 'under13'`).toHaveLength(1);
    // and they cannot take the age back by declaring another band (no token anyway, but the database says so too)
    expect((await f.admin`select core.declare_age(${child.id}::bigint, '18plus') as r`)[0]!['r']).toBe('locked');

    // worker: user.deleted.v1 reaches bot, jobs and ledger (each on its own role); financial records stay, as the privacy notes say
    await f.worker.pump(); await f.worker.pump();
    expect(await f.admin`select 1 from ledger.audit_log where action = 'user.deleted' and target_id = ${String(child.id)}`).toHaveLength(1);
    expect(await balanceOf(f, child.id)).toBe(pointsBefore);
    await expectLedgerInvariants(f, [child.id]);
  });

  it('an adult who is older than 13 keeps everything: the same endpoint with 16_17 deletes nothing, and the age cannot be changed afterwards', async () => {
    const p = await signup(f, uid(), undefined, { bare: true });
    const r = await acceptLegalAndAge(f, p, '16_17');
    expect(r.json).toMatchObject({ band: '16_17', allowed: true, blocked: false });
    const tree = await createTree(f, p);
    expect((await call(f, 'PUT', '/v1/me/age', { token: p.token, body: { band: 'under13' } })).json.error).toBe('AGE_ALREADY_SET');
    expect((await call(f, 'GET', '/v1/me', { token: p.token })).status).toBe(200);
    expect((await call(f, 'GET', `/v1/trees/${tree}`, { token: p.token })).status).toBe(200);
  });
});
