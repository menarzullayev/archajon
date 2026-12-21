// Flow 3: AI job: points spent in the ledger -> job enqueued -> worker runs it (fake provider) -> only the owner can read it; a failed job refunds.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { balanceOf, boot, buyPack, call, expectLedgerInvariants, signup, uid, type Flows, type Person } from './harness.ts';

let f: Flows;
beforeAll(async () => { f = await boot(); });
afterAll(async () => { await f.close(); });

const job = (p: Person, key: string, kind = 'ai_image', params: Record<string, unknown> = { prompt: 'a fox in the snow' }) =>
  call(f, 'POST', '/v1/jobs', { token: p.token, body: { kind, params, idempotencyKey: key } });
/** runs the worker until the job is no longer queued/running (a retry waits for its backoff, which the test skips) */
async function finish(jobId: string) {
  for (let i = 0; i < 6; i++) {
    await f.admin`update jobs.jobs set run_after = now() where id = ${jobId} and state = 'queued'`;
    await f.worker.runJobs();
    const s = (await f.admin`select state from jobs.jobs where id = ${jobId}`)[0]!['state'];
    if (s === 'done' || s === 'failed') return s as string;
  }
  throw new Error('job never finished');
}

describe('AI job with points', () => {
  it('spend -> enqueue -> worker -> result; a retried request is free and returns the same job', async () => {
    const u = await signup(f, uid());
    await buyPack(f, u.id, 'pack_10');
    const key = `img-${u.id}-aaa1`;
    const a = await job(u, key);
    expect(a.status).toBe(202);
    expect(a.json).toMatchObject({ created: true, charged: 6 });
    expect(await balanceOf(f, u.id)).toBe(4);
    const again = await job(u, key);
    expect(again.json).toMatchObject({ jobId: a.json.jobId, created: false, charged: 0 });
    expect(await balanceOf(f, u.id)).toBe(4);
    expect(await f.admin`select 1 from ledger.spend_log where user_id = ${u.id}`).toHaveLength(1);
    expect(await f.admin`select 1 from jobs.jobs where user_id = ${u.id}`).toHaveLength(1);

    expect((await call(f, 'GET', `/v1/jobs/${a.json.jobId}`, { token: u.token })).json).toMatchObject({ state: 'queued', refunded: false });
    expect(await finish(a.json.jobId)).toBe('done');
    const st = await call(f, 'GET', `/v1/jobs/${a.json.jobId}`, { token: u.token });
    expect(st.json).toMatchObject({ id: a.json.jobId, kind: 'ai_image', state: 'done', hasFile: true, refunded: false });
    expect(JSON.stringify(st.json)).not.toMatch(/params|prompt|fox|path|error|cost/);   // nothing internal reaches the client
    await f.worker.pump(); await f.worker.pump();
    expect(await f.admin`select 1 from core.notifications where user_id = ${u.id} and kind = 'job_done'`).toHaveLength(1);
    expect(await balanceOf(f, u.id)).toBe(4);   // a finished job is never refunded
    await expectLedgerInvariants(f, [u.id]);
  });

  it('the result can only be read by its owner; to anybody else the job does not exist', async () => {
    const owner = await signup(f, uid());
    const other = await signup(f, uid());
    const p = await job(owner, `poem-${owner.id}-aaa1`, 'poem', { prompt: 'about winter', language: 'en' });   // a poem is free: no spend
    expect(p.status).toBe(202);
    expect(p.json.charged).toBe(0);
    expect(await finish(p.json.jobId)).toBe('done');
    expect(f.providers.llm.at(-1)).toMatchObject({ prompt: 'about winter', language: 'en' });
    expect((await call(f, 'GET', `/v1/jobs/${p.json.jobId}`, { token: owner.token })).json).toMatchObject({ state: 'done', text: 'poem about about winter' });
    const theirs = await call(f, 'GET', `/v1/jobs/${p.json.jobId}`, { token: other.token });
    expect(theirs.status).toBe(404);
    expect(theirs.text).not.toContain('poem about');
    expect((await call(f, 'GET', `/v1/jobs/${p.json.jobId}`)).status).toBe(401);
  });

  it('a failed job gives the points back exactly once, tells the user once, and the owner is alerted', async () => {
    const u = await signup(f, uid());
    await buyPack(f, u.id, 'pack_10');
    const j = await job(u, `img-${u.id}-bbb2`);
    expect(await balanceOf(f, u.id)).toBe(4);
    f.providers.fail = 'provider down';
    try { expect(await finish(j.json.jobId)).toBe('failed'); } finally { f.providers.fail = null; }
    // nothing is refunded before the worker's outbox consumer runs; then exactly once, however often it runs
    expect(await balanceOf(f, u.id)).toBe(4);
    const before = f.bot.of('sendMessage').length;
    await Promise.all([f.worker.pump(), f.worker.pump()]);
    await f.worker.pump();
    expect(await balanceOf(f, u.id)).toBe(10);
    expect(await f.admin`select 1 from ledger.entries where user_id = ${u.id} and reason = 'refund'`).toHaveLength(1);
    expect((await call(f, 'GET', `/v1/jobs/${j.json.jobId}`, { token: u.token })).json).toMatchObject({ state: 'failed', refunded: true, hasFile: false });
    const notes = await f.admin`select kind, payload from core.notifications where user_id = ${u.id} and kind like 'job_%'`;
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ kind: 'job_failed_refunded', payload: { jobId: j.json.jobId, points: 6 } });
    const alerts = await f.admin`select title, severity from ops.incidents where fingerprint = ${'job_failed:ai_image'}`;
    expect(alerts).toEqual([{ title: 'AI ish xato bilan tugadi: ai_image', severity: 'degraded' }]);   // the owner's alert is recorded; the bot sends it
    expect(f.bot.of('sendMessage').length).toBe(before);
    await expectLedgerInvariants(f, [u.id]);
  });

  it('too few points: 409, nothing charged, no job row', async () => {
    const u = await signup(f, uid());
    await buyPack(f, u.id, 'pack_5');
    const r = await job(u, `vid-${u.id}-ccc3`, 'ai_video', { prompt: 'northern lights' });   // costs 35
    expect(r.status).toBe(409);
    expect(r.json.error).toBe('INSUFFICIENT_POINTS');
    expect(await balanceOf(f, u.id)).toBe(5);
    expect(await f.admin`select 1 from jobs.jobs where user_id = ${u.id}`).toHaveLength(0);
    await expectLedgerInvariants(f, [u.id]);
  });
});
