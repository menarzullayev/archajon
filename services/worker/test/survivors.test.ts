// Rules the first mutation run showed were not protected (each test below killed a surviving mutation).
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { handle } from '../src/handlers.js';
import { scanJobInput, scanPendingInputs } from '../src/scan.js';
import { createRunner } from '../src/runner.js';
import { JPEG, config, enqueue, fakePorts, getJob, mediaDir } from './helpers.js';

const sql = postgres(inject('jobsUrl'), { max: 8, onnotice: () => {} });
afterAll(async () => { await sql`delete from jobs.jobs where state in ('queued','running')`; await sql.end(); });
beforeEach(async () => { await sql`delete from jobs.job_inputs`; await sql`delete from jobs.jobs`; });

describe('handlers', () => {
  it('an output file name is only ever built from a uuid job id', async () => {
    const dir = mediaDir();
    await expect(handle({ id: '../../evil', kind: 'greeting_video', params: { name: 'Ali', recipientKind: 'friend', language: 'uz' } }, { ports: fakePorts().ports, mediaDir: dir })).rejects.toThrow('bad job id');
    await expect(handle({ id: 'not-a-uuid', kind: 'ai_image', params: { prompt: 'x' } }, { ports: fakePorts().ports, mediaDir: dir })).rejects.toThrow('bad job id');
  });
  it('a poem that comes back empty or blank is a failure, not a success', async () => {
    const ports = fakePorts().ports;
    for (const text of ['', '   \n ']) {
      ports.llm = { generate: async () => ({ text }) };
      await expect(handle({ id: crypto.randomUUID(), kind: 'poem', params: { prompt: 'x', language: 'uz' } }, { ports, mediaDir: mediaDir() })).rejects.toThrow('empty completion');
    }
  });
});

describe('a stale worker with a failing job', () => {
  it('cannot put a job back in the queue after another worker took it over and finished it', async () => {
    const id = await enqueue(sql, 'poem', { prompt: 'x', language: 'en' }, { maxAttempts: 3 });
    const dir = mediaDir();
    const stale = createRunner({ sql, ports: fakePorts({ fail: 'provider down' }).ports, config: config(dir, 'stale-w') });
    const [row] = await sql<Parameters<typeof stale.process>[0][]>`select * from jobs.claim('stale-w', 1, 600)`;
    await sql`update jobs.jobs set state = 'done', locked_by = 'other-w', finished_at = now() where id = ${id}`;
    await stale.process(row!);   // fails -> wants to re-queue
    const j = await getJob(sql, id);
    expect([j.state, j.locked_by]).toEqual(['done', 'other-w']);
  });
});

describe('input scan records', () => {
  it('a blocked record is final: a later clean file at the same path cannot turn it clean', async () => {
    const dir = mediaDir();
    const id = await enqueue(sql, 'ai_image', { prompt: 'x', inputPath: 'f.jpg' });
    writeFileSync(join(dir, 'inputs', 'f.jpg'), Buffer.concat([JPEG, Buffer.from('<script>x</script>')]));
    await expect(scanJobInput(sql, { jobId: id, relPath: 'f.jpg', mediaDir: dir })).rejects.toThrow(/input rejected/);
    writeFileSync(join(dir, 'inputs', 'f.jpg'), Buffer.concat([JPEG, Buffer.from('different clean body')]));
    await scanJobInput(sql, { jobId: id, relPath: 'f.jpg', mediaDir: dir });
    expect((await sql`select scan_status from jobs.job_inputs where job_id = ${id} and path = 'f.jpg'`)[0]!.scan_status).toBe('blocked');
  });

  it('a scanner never waits for a row another scanner is holding: it skips it and decides the others', async () => {
    const dir = mediaDir();
    const id = await enqueue(sql, 'ai_image', { prompt: 'x' });
    for (const n of ['held.jpg', 'free.jpg']) {
      writeFileSync(join(dir, 'inputs', n), JPEG);
      await sql`insert into jobs.job_inputs(job_id, path, expires_at) values (${id}, ${n}, now() + interval '1 hour')`;
    }
    const holder = postgres(inject('jobsUrl'), { max: 1, onnotice: () => {} });
    let release!: () => void; const released = new Promise<void>((r) => { release = r; });
    let locked!: () => void; const gotLock = new Promise<void>((r) => { locked = r; });
    const tx = holder.begin(async (t) => { await t`select id from jobs.job_inputs where path = 'held.jpg' for update`; locked(); await released; });
    await gotLock;
    try {
      const n = await Promise.race([scanPendingInputs(sql, { mediaDir: dir }), new Promise<string>((r) => setTimeout(() => r('WAITED'), 3000))]);
      expect(n).toBe(1);
      expect((await sql`select scan_status from jobs.job_inputs where path = 'free.jpg'`)[0]!.scan_status).toBe('clean');
      expect((await sql`select scan_status from jobs.job_inputs where path = 'held.jpg'`)[0]!.scan_status).toBe('pending');
      expect(existsSync(join(dir, 'inputs', 'held.jpg'))).toBe(true);
    } finally { release(); await tx; await holder.end(); }
  });
});
