import { rm } from 'node:fs/promises';
import type postgres from 'postgres';
import { EventSchemas } from '@archajon/shared';
import { recordError } from '@archajon/shared/error-digest';
import type { WorkerConfig } from './config.js';
import { costFor } from './costs.js';
import { handle, selfiePath } from './handlers.js';
import { PermanentError, type JobKind } from './params.js';
import { DEFAULT_INPUT_OPTIONS, scanJobInput } from './scan.js';
import type { Ports } from './ports.js';

export type JobRow = {
  id: string;
  user_id: string | number; // bigint arrives as string from postgres.js
  kind: JobKind;
  params: unknown;
  attempts: number;
  max_attempts: number;
};

type Deps = { sql: postgres.Sql; ports: Ports; config: WorkerConfig; log?: (msg: string) => void };

const MAX_BACKOFF_SECONDS = 3600;
const safeMessage = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

export function createRunner({ sql, ports, config, log = () => {} }: Deps) {
  const inflight = new Set<Promise<void>>();
  let stopping = false;
  let loop: Promise<void> | undefined;
  let wake: (() => void) | undefined;

  const finishedEvent = (job: JobRow, ok: boolean) =>
    EventSchemas['job.finished.v1'].parse({ jobId: job.id, userId: Number(job.user_id), ok });

  async function deleteSelfie(job: JobRow) {
    const p = selfiePath(config.mediaDir, job.kind, job.params);
    if (p) await rm(p, { force: true });
  }

  /** Marks done + writes the outbox event in one transaction; a no-op if we no longer own the running lock. */
  async function finishOk(job: JobRow, result: Record<string, unknown>) {
    const payload = finishedEvent(job, true);
    const moved = await sql.begin(async (tx) => {
      const rows = await tx`
        update jobs.jobs set state = 'done', result = ${tx.json(result as postgres.JSONValue)}, error = null,
               finished_at = now(), cost_micro_usd = ${costFor(job.kind)}
        where id = ${job.id} and state = 'running' and locked_by = ${config.workerId} returning id`;
      if (rows.length === 0) return false;
      await tx`insert into jobs.outbox (topic, payload) values ('job.finished.v1', ${tx.json(payload)})`;
      return true;
    });
    if (moved) await deleteSelfie(job);
  }

  async function finishErr(job: JobRow, e: unknown) {
    // Decision 47: a PermanentError is the expected "this job can never work" (bad params, rejected input); anything else is unexpected and goes to the owner's grouped summary (place = the job kind, never its params).
    if (!(e instanceof PermanentError)) recordError('worker', e, `job:${job.kind}`);
    const message = safeMessage(e);
    const final = e instanceof PermanentError || job.attempts >= job.max_attempts;
    if (!final) {
      const delay = Math.min(config.backoffBaseSeconds * 2 ** (job.attempts - 1), MAX_BACKOFF_SECONDS);
      await sql`
        update jobs.jobs set state = 'queued', error = ${message}, run_after = now() + make_interval(secs => ${delay})
        where id = ${job.id} and state = 'running' and locked_by = ${config.workerId}`;
      return;
    }
    const payload = finishedEvent(job, false);
    const moved = await sql.begin(async (tx) => {
      const rows = await tx`
        update jobs.jobs set state = 'failed', error = ${message}, finished_at = now()
        where id = ${job.id} and state = 'running' and locked_by = ${config.workerId} returning id`;
      if (rows.length === 0) return false;
      await tx`insert into jobs.outbox (topic, payload) values ('job.finished.v1', ${tx.json(payload)})`;
      return true;
    });
    if (moved) await deleteSelfie(job);
  }

  async function process(job: JobRow): Promise<void> {
    let outcome: { ok: true; result: Record<string, unknown> } | { ok: false; error: unknown };
    try {
      // jobs.claim also re-claims expired running jobs and bumps attempts: stop a job that keeps killing workers.
      if (job.attempts > job.max_attempts) throw new PermanentError('attempts exhausted (worker lock expired repeatedly)');
      outcome = { ok: true, result: (await handle(job, { ports, mediaDir: config.mediaDir, scanInput: (jobId, relPath) => scanJobInput(sql, { jobId, relPath, mediaDir: config.mediaDir, options: { ...DEFAULT_INPUT_OPTIONS, ...(config.engine ? { engine: config.engine } : {}) } }) })).result };
    } catch (e) {
      outcome = { ok: false, error: e };
    }
    try {
      if (outcome.ok) await finishOk(job, outcome.result);
      else await finishErr(job, outcome.error);
    } catch (e) {
      // Job stays 'running'; its lock expires and jobs.claim hands it out again.
      log(`job ${job.id}: could not record outcome: ${safeMessage(e)}`);
      recordError('worker', e, 'job:record-outcome');
    }
  }

  function track(job: JobRow): Promise<void> {
    const p: Promise<void> = process(job).finally(() => {
      inflight.delete(p);
      wake?.();
    });
    inflight.add(p);
    return p;
  }

  async function claimAndStart(): Promise<Promise<void>[]> {
    const free = config.concurrency - inflight.size;
    if (free <= 0 || stopping) return [];
    const jobs = await sql<JobRow[]>`select * from jobs.claim(${config.workerId}, ${free}, ${config.lockSeconds})`;
    return jobs.map(track);
  }

  async function runLoop() {
    while (!stopping) {
      let started = 0;
      try {
        started = (await claimAndStart()).length;
      } catch (e) {
        log(`claim failed: ${safeMessage(e)}`);
        recordError('worker', e, 'job:claim');
      }
      if (stopping || (started > 0 && inflight.size < config.concurrency)) continue;
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, config.pollMs);
        wake = () => { clearTimeout(t); resolve(); };
      });
      wake = undefined;
    }
  }

  return {
    /** One claim cycle; resolves when every claimed job has been recorded. Used by tests. */
    async runOnce(): Promise<number> {
      const ps = await claimAndStart();
      await Promise.all(ps);
      return ps.length;
    },
    process,
    start() { loop ??= runLoop(); },
    /** Graceful: stop claiming, let running jobs finish. */
    async stop() {
      stopping = true;
      wake?.();
      await loop;
      await Promise.all(inflight);
    },
    get inflight() { return inflight.size; },
  };
}
export type Runner = ReturnType<typeof createRunner>;
