// Bugs the flows found. Each is described in docs/flows/FINDINGS.md under the id in the test name.
// A finding that is still open is skipped by default (FLOWS_KNOWN=1 runs it and it FAILS until fixed); a fixed one is an ordinary test.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { balanceOf, boot, call, createTree, known, seedQuestions, signup, uid, CORRECT, type Flows } from './harness.ts';

let f: Flows;
beforeAll(async () => { f = await boot(); await seedQuestions(f); });
afterAll(async () => { await f.close(); });

describe('known findings', () => {
  known('FLOWS-1: creating a tree awards the first_tree achievement and the worker pays its point (today nothing ever awards an achievement)', async () => {
    const u = await signup(f, uid());
    await createTree(f, u);
    await f.worker.pump();
    await f.worker.payRewards();
    expect(await f.admin`select 1 from core.user_achievements where user_id = ${u.id} and code = 'first_tree'`).toHaveLength(1);
    expect(await balanceOf(f, u.id)).toBe(1);
  });

  it('FLOWS-2 (fixed): the API refuses to create a tree before terms+privacy are accepted and an age is declared', async () => {
    const u = await signup(f, uid(), undefined, { bare: true });   // no consent, no age
    const tree = { token: u.token, body: { title: 'x', topic: 'friends', questions: CORRECT.map((c, i) => ({ questionId: i + 1, correct: c })) } };
    expect([(await call(f, 'POST', '/v1/trees', tree)).status, (await call(f, 'POST', '/v1/trees', tree)).json.error]).toEqual([403, 'CONSENT_REQUIRED']);
    for (const kind of ['terms', 'privacy'] as const) await call(f, 'POST', '/v1/me/consents', { token: u.token, body: { kind, version: 'v1', granted: true } });
    expect((await call(f, 'POST', '/v1/trees', tree)).json.error).toBe('AGE_REQUIRED');
    await call(f, 'PUT', '/v1/me/age', { token: u.token, body: { band: '18plus' } });
    expect((await call(f, 'POST', '/v1/trees', tree)).status).toBe(201);
  });

  it('FLOWS-3 (fixed): after an under-13 wipe, a job that was already queued is not run and leaves nothing of the child\'s prompt behind', async () => {
    const c = await signup(f, uid());
    expect((await call(f, 'POST', '/v1/jobs', { token: c.token, body: { kind: 'poem', params: { prompt: 'child-secret-prompt', language: 'uz' }, idempotencyKey: `kid-${c.id}-77` } })).status).toBe(202);
    await f.admin`update core.users set age_band = null, age_confirmed_at = null where id = ${c.id}`;   // the job predates the gate: the age is taken back so under13 can be declared
    await call(f, 'PUT', '/v1/me/age', { token: c.token, body: { band: 'under13' } });
    await f.worker.runJobs();          // the worker is faster than the outbox: the deletion event has not been delivered yet
    await f.worker.pump();
    expect(f.providers.llm.filter((r: any) => String(r.prompt).includes('child-secret-prompt'))).toHaveLength(0);
    const rows = await f.admin`select state, error, params, result from jobs.jobs where user_id = ${c.id}`;
    expect(rows).toEqual([{ state: 'failed', error: 'erased', params: {}, result: null }]);
    expect(JSON.stringify(rows)).not.toContain('child-secret-prompt');
  });
});
