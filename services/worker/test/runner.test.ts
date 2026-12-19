import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { EventSchemas } from '@archajon/shared';
import { COST_MICRO_USD } from '../src/costs.js';
import { startHealth } from '../src/health.js';
import { sweep } from '../src/janitor.js';
import { createRunner } from '../src/runner.js';
import { JPEG, config, enqueue, fakePorts, getJob, mediaDir, outbox } from './helpers.js';

const sql = postgres(inject('jobsUrl'), { max: 20 });
afterAll(() => sql.end());

let dir: string;
beforeEach(async () => {
  dir = mediaDir();
  await sql`delete from jobs.outbox`;
  await sql`delete from jobs.jobs`;
});
const mk = (ports = fakePorts(), id = 'w1', o = {}) => ({ ...ports, runner: createRunner({ sql, ports: ports.ports, config: config(dir, id, o) }) });
const files = (sub: string) => readdirSync(join(dir, sub));
const greet = { name: 'Aziza', recipientKind: 'friend', language: 'uz' };

describe('success path', () => {
  it('poem: done, result, cost, finished_at, one valid outbox event', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'qor', language: 'uz' }, { userId: 77 });
    const { runner } = mk();
    expect(await runner.runOnce()).toBe(1);
    const j = await getJob(sql, id);
    expect(j.state).toBe('done');
    expect(j.result.text).toBe('poem for qor');
    expect(typeof j.result.renderMs).toBe('number');
    expect(Number(j.cost_micro_usd)).toBe(COST_MICRO_USD.poem);
    expect(j.finished_at).not.toBeNull();
    const ob = await outbox(sql);
    expect(ob).toHaveLength(1);
    expect(ob[0]!.topic).toBe('job.finished.v1');
    expect(EventSchemas['job.finished.v1'].parse(ob[0]!.payload)).toEqual({ jobId: id, userId: 77, ok: true });
  });

  it('greeting_video: output named by job id, render stats recorded, no temp files', async () => {
    const id = await enqueue(sql, 'greeting_video', greet);
    const { runner, calls } = mk();
    await runner.runOnce();
    const j = await getJob(sql, id);
    expect(j.state).toBe('done');
    expect(j.result).toMatchObject({ file: `out/${id}.mp4`, frames: 180, videoFps: 30 });
    expect(j.result.renderFps).toBeGreaterThan(0);
    expect(Number(j.cost_micro_usd)).toBe(COST_MICRO_USD.greeting_video);
    expect(files('out')).toEqual([`${id}.mp4`]);
    expect(calls.greeting).toHaveLength(1);
  });

  it('ai_video with selfie: done and selfie deleted', async () => {
    writeFileSync(join(dir, 'inputs', 's.jpg'), JPEG);
    const id = await enqueue(sql, 'ai_video', { prompt: 'dance', inputPath: 's.jpg' });
    const { runner } = mk();
    await runner.runOnce();
    expect((await getJob(sql, id)).state).toBe('done');
    expect(files('out')).toEqual([`${id}.mp4`]);
    expect(files('inputs')).toEqual([]);
  });
});

describe('failure and retry', () => {
  it('provider failure: queued with exponential backoff, then failed + outbox ok:false once', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'x', language: 'en' }, { maxAttempts: 3 });
    const { runner } = mk(fakePorts({ fail: 'provider down' }));
    const delaySec = async () => Number((await sql`select extract(epoch from run_after - now()) as s from jobs.jobs where id = ${id}`)[0]!.s);

    await runner.runOnce();
    let j = await getJob(sql, id);
    expect([j.state, j.attempts, j.error]).toEqual(['queued', 1, 'provider down']);
    expect(await delaySec()).toBeGreaterThan(25); // 30 s base
    expect(await delaySec()).toBeLessThanOrEqual(30);
    expect(await runner.runOnce()).toBe(0); // still backing off
    expect(await outbox(sql)).toHaveLength(0);

    await sql`update jobs.jobs set run_after = now() where id = ${id}`;
    await runner.runOnce();
    j = await getJob(sql, id);
    expect([j.state, j.attempts]).toEqual(['queued', 2]);
    expect(await delaySec()).toBeGreaterThan(55); // doubled: 60 s

    await sql`update jobs.jobs set run_after = now() where id = ${id}`;
    await runner.runOnce();
    j = await getJob(sql, id);
    expect([j.state, j.attempts, j.error]).toEqual(['failed', 3, 'provider down']);
    expect(j.finished_at).not.toBeNull();
    expect(Number(j.cost_micro_usd)).toBe(0);
    const ob = await outbox(sql);
    expect(ob).toHaveLength(1);
    expect(EventSchemas['job.finished.v1'].parse(ob[0]!.payload)).toMatchObject({ jobId: id, ok: false });
  });

  it.each([
    ['poem', { prompt: '', language: 'uz' }],
    ['poem', { prompt: 'x', language: 'de' }],
    ['ai_image', { prompt: 'x', extra: true }],
    ['ai_video', { inputPath: 'a.jpg' }],
    ['greeting_video', { ...greet, name: '' }],
    ['greeting_video', { ...greet, name: '../../etc/passwd' }],
    ['greeting_video', { ...greet, name: 'a/b' }],
    ['greeting_video', { ...greet, recipientKind: 'x' }],
  ])('invalid params for %s fail at once without calling a provider: %j', async (kind, params) => {
    const id = await enqueue(sql, kind, params, { maxAttempts: 5 });
    const { runner, calls } = mk();
    await runner.runOnce();
    const j = await getJob(sql, id);
    expect([j.state, j.attempts]).toEqual(['failed', 1]);
    expect(j.error).toMatch(/^invalid params/);
    expect(Object.values(calls).flat()).toHaveLength(0);
    expect(((await outbox(sql))[0]!.payload as { ok: boolean }).ok).toBe(false);
  });

  it.each(['../secret.txt', '../../secret.txt', 'sub/../../secret.txt', join('..', 'secret.txt')])(
    'selfie path traversal %j fails and never touches the outside file',
    async (inputPath) => {
      writeFileSync(join(dir, 'secret.txt'), 'keep me');
      const outside = join(dir, '..', 'secret.txt');
      writeFileSync(outside, 'keep me');
      const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath });
      const { runner, calls } = mk();
      await runner.runOnce();
      const j = await getJob(sql, id);
      expect([j.state, j.error]).toEqual(['failed', 'path escapes allowed directory']);
      expect(calls.image).toHaveLength(0);
      expect(existsSync(join(dir, 'secret.txt'))).toBe(true);
      expect(existsSync(outside)).toBe(true);
    },
  );

  it('absolute selfie path outside inputs fails', async () => {
    const outside = join(dir, 'out', 'victim.mp4'); // inside MEDIA_DIR but not inside inputs
    writeFileSync(outside, 'v');
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: outside });
    const { runner } = mk();
    await runner.runOnce();
    expect((await getJob(sql, id)).state).toBe('failed');
    expect(existsSync(outside)).toBe(true);
  });

  it('missing selfie file is a permanent failure', async () => {
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'nope.jpg' });
    await mk().runner.runOnce();
    expect(await getJob(sql, id)).toMatchObject({ state: 'failed', error: 'input file missing' });
  });
});

describe('selfie scan gate', () => {
  it('an input that is not a picture never reaches the provider: job fails, file is deleted, verdict is recorded', async () => {
    writeFileSync(join(dir, 'inputs', 'evil.jpg'), Buffer.concat([JPEG, Buffer.from('<script>alert(1)</script>')]));
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'evil.jpg' });
    const { runner, calls } = mk();
    await runner.runOnce();
    expect(await getJob(sql, id)).toMatchObject({ state: 'failed', error: 'input rejected: embedded script markers' });
    expect(calls.image).toHaveLength(0);
    expect(files('inputs')).toEqual([]);
    expect((await sql`select scan_status from jobs.job_inputs where job_id = ${id}`)[0]!.scan_status).toBe('blocked');
  });
  it('a clean input is scanned once and recorded as clean before the provider sees it', async () => {
    writeFileSync(join(dir, 'inputs', 'ok.jpg'), JPEG);
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'ok.jpg' });
    const { runner, calls } = mk();
    await runner.runOnce();
    expect((await getJob(sql, id)).state).toBe('done');
    expect(calls.image).toHaveLength(1);
    expect((await sql`select scan_status, mime from jobs.job_inputs where job_id = ${id}`)[0]).toMatchObject({ scan_status: 'clean', mime: 'image/jpeg' });
  });
});

describe('selfie lifecycle', () => {
  const selfie = () => join(dir, 'inputs', 'me.jpg');
  it('deleted after success', async () => {
    writeFileSync(selfie(), JPEG);
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'me.jpg' });
    const { runner, calls } = mk();
    await runner.runOnce();
    expect((await getJob(sql, id)).state).toBe('done');
    expect(files('inputs')).toEqual([]);
    expect((calls.image[0] as { inputPath: string }).inputPath).toBe(selfie()); // provider got the validated local path
  });
  it('deleted after final failure', async () => {
    writeFileSync(selfie(), JPEG);
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'me.jpg' }, { maxAttempts: 1 });
    await mk(fakePorts({ fail: 'boom' })).runner.runOnce();
    expect((await getJob(sql, id)).state).toBe('failed');
    expect(files('inputs')).toEqual([]);
  });
  it('kept while a retry is still pending', async () => {
    writeFileSync(selfie(), JPEG);
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'me.jpg' }, { maxAttempts: 3 });
    await mk(fakePorts({ fail: 'boom' })).runner.runOnce();
    expect((await getJob(sql, id)).state).toBe('queued');
    expect(files('inputs')).toEqual(['me.jpg']);
  });
});

describe('janitor', () => {
  it('removes selfies and abandoned temp files older than 24h, keeps fresh files and finished outputs', async () => {
    const old = new Date(Date.now() - 25 * 3600_000);
    for (const f of ['inputs/old.jpg', 'inputs/fresh.jpg', 'out/a.mp4.1.2.tmp', 'out/final-old.mp4']) writeFileSync(join(dir, f), 'x');
    for (const f of ['inputs/old.jpg', 'out/a.mp4.1.2.tmp', 'out/final-old.mp4']) utimesSync(join(dir, f), old, old);
    const removed = await sweep(dir, 24 * 3600_000);
    expect(removed.sort()).toEqual(['inputs/old.jpg', 'out/a.mp4.1.2.tmp']);
    expect(files('inputs')).toEqual(['fresh.jpg']);
    expect(files('out')).toEqual(['final-old.mp4']);
  });
  it('tolerates a missing media dir', async () => {
    expect(await sweep(join(dir, 'nope'), 1)).toEqual([]);
  });
});

describe('claiming, crash recovery, idempotency', () => {
  it('two runners never process the same job', async () => {
    const N = 30;
    for (let i = 0; i < N; i++) await enqueue(sql, 'poem', { prompt: `job-${i}`, language: 'en' });
    const a = mk(fakePorts({ llmDelayMs: 5 }), 'wA', { concurrency: 4 });
    const b = mk(fakePorts({ llmDelayMs: 5 }), 'wB', { concurrency: 4 });
    const drain = async (r: typeof a) => { let total = 0, n; while ((n = await r.runner.runOnce()) > 0 || total < 1) { total += n; if (n === 0) break; } return total; };
    const [na, nb] = await Promise.all([drain(a), drain(b)]);
    // leftovers claimed by whichever runner saw them empty-handed first
    while ((await a.runner.runOnce()) > 0);
    const seen = [...a.calls.llm, ...b.calls.llm].map((c) => (c as { prompt: string }).prompt);
    expect(na + nb).toBeGreaterThan(0);
    expect(seen).toHaveLength(N);
    expect(new Set(seen).size).toBe(N);
    expect((await sql`select count(*)::int as n from jobs.jobs where state = 'done' and attempts = 1`)[0]!.n).toBe(N);
    expect(await outbox(sql)).toHaveLength(N);
  });

  it('a job locked by a crashed worker is re-claimed after the lock expires, not before', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'x', language: 'en' });
    await sql`select * from jobs.claim('dead-worker', 1, 600)`;
    const { runner } = mk();
    expect(await runner.runOnce()).toBe(0);
    await sql`update jobs.jobs set locked_at = now() - interval '1 hour' where id = ${id}`;
    expect(await runner.runOnce()).toBe(1);
    expect(await getJob(sql, id)).toMatchObject({ state: 'done', attempts: 2, locked_by: 'w1' });
  });

  it('a job that keeps expiring its lock is failed once attempts are exhausted, without running', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'x', language: 'en' }, { maxAttempts: 2 });
    await sql`update jobs.jobs set state = 'running', attempts = 2, locked_by = 'dead', locked_at = now() - interval '1 hour' where id = ${id}`;
    const { runner, calls } = mk();
    await runner.runOnce();
    expect(await getJob(sql, id)).toMatchObject({ state: 'failed', attempts: 3 });
    expect(calls.llm).toHaveLength(0);
    expect(((await outbox(sql))[0]!.payload as { ok: boolean }).ok).toBe(false);
  });

  it('processing the same claimed job twice leaves one output file and one outbox row', async () => {
    const id = await enqueue(sql, 'greeting_video', greet);
    const { runner } = mk();
    const [row] = await sql<Parameters<typeof runner.process>[0][]>`select * from jobs.claim('w1', 1, 600)`;
    await runner.process(row!);
    await runner.process(row!);
    expect(files('out')).toEqual([`${id}.mp4`]);
    expect(await outbox(sql)).toHaveLength(1);
    expect((await getJob(sql, id)).state).toBe('done');
  });

  it('a stale worker finishing after another worker re-claimed and finished changes nothing', async () => {
    const id = await enqueue(sql, 'ai_image', { prompt: 'x' });
    const stale = mk(fakePorts(), 'stale');
    const fresh = mk(fakePorts(), 'fresh');
    const [row] = await sql<Parameters<typeof stale.runner.process>[0][]>`select * from jobs.claim('stale', 1, 600)`;
    await sql`update jobs.jobs set locked_at = now() - interval '1 hour' where id = ${id}`;
    await fresh.runner.runOnce();
    await stale.runner.process(row!);
    const j = await getJob(sql, id);
    expect([j.state, j.locked_by, j.attempts]).toEqual(['done', 'fresh', 2]);
    expect(files('out')).toEqual([`${id}.png`]);
    expect(await outbox(sql)).toHaveLength(1);
  });

  it('a stale worker cannot overwrite a re-queued retry state', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'x', language: 'en' });
    const stale = mk(fakePorts(), 'stale');
    const [row] = await sql<Parameters<typeof stale.runner.process>[0][]>`select * from jobs.claim('stale', 1, 600)`;
    await sql`update jobs.jobs set locked_by = 'other' where id = ${id}`;
    await stale.runner.process(row!);
    expect((await getJob(sql, id)).state).toBe('running');
    expect(await outbox(sql)).toHaveLength(0);
  });
});

describe('lifecycle', () => {
  it('graceful stop lets a running job finish and claims nothing afterwards', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'slow', language: 'en' });
    const f = fakePorts({ llmDelayMs: 300 });
    const { runner } = mk(f, 'w1', { pollMs: 50 });
    runner.start();
    while (f.calls.llm.length === 0) await new Promise((r) => setTimeout(r, 10));
    expect(runner.inflight).toBe(1);
    await runner.stop();
    expect((await getJob(sql, id)).state).toBe('done');
    const late = await enqueue(sql, 'poem', { prompt: 'late', language: 'en' });
    await new Promise((r) => setTimeout(r, 200));
    expect((await getJob(sql, late)).state).toBe('queued');
  });

  it('the loop picks up work by itself and respects the concurrency limit', async () => {
    for (let i = 0; i < 6; i++) await enqueue(sql, 'poem', { prompt: `j${i}`, language: 'en' });
    const f = fakePorts({ llmDelayMs: 50 });
    let peak = 0;
    const { runner } = mk(f, 'w1', { concurrency: 2, pollMs: 20 });
    const spy = setInterval(() => { peak = Math.max(peak, runner.inflight); }, 5);
    runner.start();
    for (let i = 0; i < 200 && (await sql`select 1 from jobs.jobs where state <> 'done'`).length > 0; i++) await new Promise((r) => setTimeout(r, 25));
    await runner.stop();
    clearInterval(spy);
    expect(f.calls.llm).toHaveLength(6);
    expect(peak).toBe(2);
  });

  it('GET /health answers on 127.0.0.1 and nothing else does', async () => {
    const server = await startHealth(0, async () => ({ inflight: 0 }));
    const { port } = server.address() as { port: number };
    expect(await (await fetch(`http://127.0.0.1:${port}/health`)).json()).toEqual({ ok: true, inflight: 0 });
    expect((await fetch(`http://127.0.0.1:${port}/other`)).status).toBe(404);
    expect((server.address() as { address: string }).address).toBe('127.0.0.1');
    server.close();
  });
});
