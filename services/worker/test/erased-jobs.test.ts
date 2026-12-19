// FLOWS-3: the worker never runs, and never keeps the result of, an AI job of an erased person (migration 0030).
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { createRunner } from '../src/runner.js';
import { config, enqueue, fakePorts, getJob, mediaDir, outbox } from './helpers.js';

const sql = postgres(inject('jobsUrl'), { max: 10 });
const admin = postgres(inject('adminUrl'), { max: 3, onnotice: () => {} });
afterAll(async () => { await sql.end(); await admin.end(); });

let dir: string;
beforeEach(async () => {
  dir = mediaDir();
  await admin`delete from jobs.outbox`;
  await admin`delete from jobs.jobs`;
  await admin`delete from jobs.erased_users`;
});
const mk = (o = {}) => { const p = fakePorts(o); return { ...p, runner: createRunner({ sql, ports: p.ports, config: config(dir, 'w1') }) }; };

describe('erased users', () => {
  it('a queued job of an erased user is stopped before any provider is called', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'child-secret', language: 'uz' }, { userId: 501 });
    await sql`select jobs.erase_user_jobs(501, true)`;
    const { runner, calls } = mk();
    expect(await runner.runOnce()).toBe(0);
    expect(calls.llm).toHaveLength(0);
    const j = await getJob(sql, id);
    expect([j.state, j.error, j.params, j.result]).toEqual(['failed', 'erased', {}, null]);
    expect(await outbox(sql)).toHaveLength(0);
  });

  it('a job that appears after the erasure is never claimed; another user\'s job is', async () => {
    await sql`select jobs.erase_user_jobs(502, true)`;
    const late = await enqueue(sql, 'poem', { prompt: 'late', language: 'uz' }, { userId: 502 });
    const other = await enqueue(sql, 'poem', { prompt: 'fine', language: 'uz' }, { userId: 503 });
    const { runner, calls } = mk();
    expect(await runner.runOnce()).toBe(1);
    expect(calls.llm).toHaveLength(1);
    expect((await getJob(sql, late)).state).toBe('queued');
    expect((await getJob(sql, other)).state).toBe('done');
  });

  it('a job already running when the person is erased keeps neither its result nor a finished event', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'child-secret', language: 'uz' }, { userId: 504 });
    const { runner, calls } = mk({ llmDelayMs: 400 });
    const run = runner.runOnce();
    for (let i = 0; i < 100 && calls.llm.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(calls.llm).toHaveLength(1);                      // the provider call is already out: nothing can take that back
    await sql`select jobs.erase_user_jobs(504, true)`;
    await run;
    const j = await getJob(sql, id);
    expect([j.state, j.error, j.params, j.result]).toEqual(['failed', 'erased', {}, null]);
    expect(await outbox(sql)).toHaveLength(0);
  });

  it('an ordinary deletion empties and stops jobs but is not permanent: the same id may run jobs again', async () => {
    const done = await enqueue(sql, 'poem', { prompt: 'old', language: 'uz' }, { userId: 505 });
    await sql`update jobs.jobs set state = 'done', result = '{"text":"old text"}', finished_at = now() where id = ${done}`;
    await sql`select jobs.erase_user_files(505)`;
    expect(await getJob(sql, done)).toMatchObject({ params: {}, result: null });
    const again = await enqueue(sql, 'poem', { prompt: 'again', language: 'uz' }, { userId: 505 });
    expect(await mk().runner.runOnce()).toBe(1);
    expect((await getJob(sql, again)).state).toBe('done');
  });
});
