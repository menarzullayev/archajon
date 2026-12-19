// Races and chaos on a real database: the database decides who owns a job, a schedule or an event; the worker only follows.
import { rmSync } from 'node:fs';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { pumpOutboxes } from '../src/outbox-consumer.js';
import { createRunner } from '../src/runner.js';
import type { MaintenancePort } from '../src/scheduler.js';
import { config, enqueue, fakePorts, getJob, mediaDir, quiet, realPort, uid } from './helpers.js';

const sql = quiet(inject('jobsUrl'), 40);
const admin = quiet(inject('adminUrl'), 5);
const port = realPort({ core: inject('coreUrl'), ledger: inject('ledgerUrl') }, sql);
afterAll(async () => { await sql`delete from jobs.jobs where state = 'queued'`; await port.close(); await sql.end(); await admin.end(); });
beforeEach(async () => { await sql`delete from jobs.jobs where state in ('queued', 'running')`; });

describe('claiming jobs', () => {
  it('40 parallel claims by 8 workers over 30 queued jobs: every job is handed out exactly once', async () => {
    for (let i = 0; i < 30; i++) await enqueue(sql, 'poem', { prompt: `p${i}`, language: 'uz' });
    const got = await Promise.all(Array.from({ length: 40 }, (_, i) => sql<{ id: string }[]>`select id from jobs.claim(${'w' + (i % 8)}, 2, 600)`));
    const ids = got.flat().map((r) => r.id);
    expect(ids).toHaveLength(30);
    expect(new Set(ids).size).toBe(30);
    // only these jobs: an earlier file on the same database copy may have left finished jobs with more attempts
    expect((await sql`select max(attempts) as a from jobs.jobs where id = any(${ids})`)[0]!.a).toBe(1);
  });

  it('a job whose lock expired is taken over by exactly one of 12 racing workers, and its attempt counter goes up once', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'p', language: 'uz' });
    await sql`update jobs.jobs set state = 'running', locked_by = 'dead', locked_at = now() - interval '2 hours', attempts = 1 where id = ${id}`;
    const got = await Promise.all(Array.from({ length: 12 }, (_, i) => sql<{ id: string }[]>`select id from jobs.claim(${'t' + i}, 5, 600)`));
    expect(got.flat()).toHaveLength(1);
    const j = await getJob(sql, id);
    expect([j.attempts, j.state]).toEqual([2, 'running']);
  });

  it('a lock that has NOT expired is never taken over', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'p', language: 'uz' });
    await sql`update jobs.jobs set state = 'running', locked_by = 'alive', locked_at = now() - interval '5 seconds', attempts = 1 where id = ${id}`;
    const got = await Promise.all(Array.from({ length: 6 }, (_, i) => sql`select id from jobs.claim(${'u' + i}, 5, 600)`));
    expect(got.flat()).toHaveLength(0);
    expect((await getJob(sql, id)).locked_by).toBe('alive');
  });
});

describe('chaos: the database fails while a job is being recorded', () => {
  it('the outcome cannot be written: the job stays running, nothing half-done is visible, and after the lock expires another worker finishes it once', async () => {
    const dir = mediaDir(); const logs: string[] = [];
    try {
      const id = await enqueue(sql, 'poem', { prompt: 'moon', language: 'uz' });
      let failures = 1;
      // a connection that breaks exactly while the worker writes "done + outbox event"
      const flaky = new Proxy(sql, { get(t, p, r) { if (p === 'begin' && failures-- > 0) return async () => { throw new Error('connection terminated'); }; return Reflect.get(t, p, r); } }) as typeof sql;
      const w1 = createRunner({ sql: flaky, ports: fakePorts().ports, config: config(dir, 'chaos-1'), log: (m) => logs.push(m) });
      await w1.runOnce();
      expect(logs.join()).toContain('could not record outcome');
      const mid = await getJob(sql, id);
      expect([mid.state, mid.locked_by]).toEqual(['running', 'chaos-1']);
      expect((await sql`select count(*)::int as n from jobs.outbox where payload->>'jobId' = ${id}`)[0]!.n).toBe(0);
      await sql`update jobs.jobs set locked_at = now() - interval '2 hours' where id = ${id}`;
      await createRunner({ sql, ports: fakePorts().ports, config: config(dir, 'chaos-2') }).runOnce();
      const end = await getJob(sql, id);
      expect([end.state, end.attempts, end.locked_by]).toEqual(['done', 2, 'chaos-2']);
      expect((await sql`select count(*)::int as n from jobs.outbox where payload->>'jobId' = ${id}`)[0]!.n).toBe(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a worker that is slow past its lock finishes AFTER another worker did: its late write changes nothing and adds no second event', async () => {
    const dir = mediaDir();
    try {
      const id = await enqueue(sql, 'poem', { prompt: 'late', language: 'uz' });
      const slow = createRunner({ sql, ports: fakePorts({ llmDelayMs: 600 }).ports, config: config(dir, 'slow-w') });
      const running = slow.runOnce();
      await new Promise((r) => setTimeout(r, 200));
      await sql`update jobs.jobs set locked_at = now() - interval '2 hours' where id = ${id}`;   // its lock "expired"
      await createRunner({ sql, ports: fakePorts().ports, config: config(dir, 'fast-w') }).runOnce();
      await running;
      const j = await getJob(sql, id);
      expect([j.state, j.locked_by]).toEqual(['done', 'fast-w']);
      expect((await sql`select count(*)::int as n from jobs.outbox where payload->>'jobId' = ${id}`)[0]!.n).toBe(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('the outbox: several workers pumping at once', () => {
  it('6 parallel passes over 25 job events handle every event exactly once (one notification each)', async () => {
    await sql`delete from jobs.outbox`;
    const users = await Promise.all(Array.from({ length: 25 }, async () => { const u = uid(); await admin`insert into core.users(id, first_name) values (${u}, 'R')`; return u; }));
    for (const u of users) await sql`insert into jobs.outbox(topic, payload) values ('job.finished.v1', ${sql.json({ jobId: crypto.randomUUID(), userId: u, ok: true })})`;
    let handled = 0;
    const counting: MaintenancePort = { tx: (s, fn) => port.tx(s, fn), query: async (s, q, p) => { if (q.includes('enqueue_notification')) handled++; return port.query(s, q, p); } };
    const pump = () => pumpOutboxes({ port: counting, log: () => {}, sources: (schema) => (schema === 'jobs' ? { schema, tx: (fn) => counting.tx(schema, fn) } : null) });
    const rs = await Promise.all(Array.from({ length: 6 }, pump));
    for (let i = 0; i < 5; i++) await pump();   // whatever the first wave left behind (batches are 20)
    expect(rs.reduce((n, r) => n + r.failed + r.deadLettered, 0)).toBe(0);
    expect(handled).toBe(25);
    const n = await admin`select count(*)::int as n from core.notifications where user_id = any(${users}) and kind = 'job_done'`;
    expect(n[0]!.n).toBe(25);
    expect(await pump()).toEqual({ handled: 0, failed: 0, deadLettered: 0 });   // nothing is left for the next pass
  });
});

describe('schedules', () => {
  it('a schedule whose lease expired is taken over by exactly one of 10 racing workers', async () => {
    await sql`update jobs.schedules set next_run_at = now() + interval '1 day', locked_by = null, locked_at = null`;
    await sql`update jobs.schedules set next_run_at = now() - interval '1 minute', locked_by = 'dead', locked_at = now() - interval '2 hours' where name = 'core.purge_expired'`;
    const got = await Promise.all(Array.from({ length: 10 }, (_, i) => sql<{ name: string }[]>`select * from jobs.claim_schedule(${'s' + i}, 900)`));
    expect(got.flat().map((r) => r.name)).toEqual(['core.purge_expired']);
  });
  it('finishing a schedule after losing the lease is refused (AJ016) and does not move its next time', async () => {
    await sql`update jobs.schedules set next_run_at = now() - interval '1 minute', locked_by = 'owner-a', locked_at = now() where name = 'core.purge_expired'`;
    await expect(sql`select jobs.finish_schedule('core.purge_expired', 'someone-else', true, null, now() + interval '1 day')`).rejects.toMatchObject({ code: 'AJ016' });
    await expect(sql`select jobs.finish_schedule('core.purge_expired', 'owner-a', true, null, now() - interval '1 day')`).rejects.toMatchObject({ code: 'AJ016' });   // next time in the past
  });
});
