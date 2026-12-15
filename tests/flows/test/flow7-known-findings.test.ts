// Bugs the flows found. Each is described in docs/flows/FINDINGS.md under the id in the test name.
// Skipped by default (service code is not changed by this package); FLOWS_KNOWN=1 runs them and they FAIL until the bug is fixed.
import { afterAll, beforeAll, describe, expect } from 'vitest';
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

  known('FLOWS-2: the API refuses to create a tree before terms+privacy are accepted and an age is declared (today the gate exists only in the client)', async () => {
    const u = await signup(f, uid());   // no consent, no age
    const r = await call(f, 'POST', '/v1/trees', { token: u.token, body: { title: 'x', topic: 'friends', questions: CORRECT.map((c, i) => ({ questionId: i + 1, correct: c })) } });
    expect(r.status).toBe(403);
  });

  known('FLOWS-3: after an under-13 wipe, a job that was already queued is not run and leaves nothing of the child\'s prompt behind', async () => {
    const c = await signup(f, uid());
    await call(f, 'POST', '/v1/jobs', { token: c.token, body: { kind: 'poem', params: { prompt: 'child-secret-prompt', language: 'uz' }, idempotencyKey: `kid-${c.id}-77` } });
    await call(f, 'PUT', '/v1/me/age', { token: c.token, body: { band: 'under13' } });
    await f.worker.runJobs();          // the worker is faster than the outbox: the deletion event has not been delivered yet
    await f.worker.pump();
    expect(f.providers.llm.filter((r: any) => String(r.prompt).includes('child-secret-prompt'))).toHaveLength(0);
    const rows = await f.admin`select result from jobs.jobs where user_id = ${c.id}`;
    expect(JSON.stringify(rows)).not.toContain('child-secret-prompt');
  });
});
