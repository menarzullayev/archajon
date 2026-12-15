import { randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import { treeIdParam, parseBody, type AppEnv, type Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';

/** AI/video jobs a person may start in one hour. Own budget on top of the general per-user limits: every job costs real provider money. */
export const JOBS_PER_HOUR = 20;

// Client-facing params. Same rules as services/worker/src/params.ts (test/jobs.test.ts compares both on a table of samples),
// with ONE difference on purpose: `inputPath` is not accepted here. A path chosen by the client would let it feed any file of the server
// to an AI provider; the selfie upload route (a later feature) will set the path itself.
const Language = z.enum(['uz', 'ru', 'en']);
const Name = z.string().trim().min(1).max(32).regex(/^[\p{L}][\p{L}\p{M}\p{N} '’ʻ‘`-]*$/u);
const Prompt = z.string().trim().min(1).max(500).refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s));
export const JobParams = {
  poem: z.strictObject({ prompt: Prompt, language: Language }),
  ai_image: z.strictObject({ prompt: Prompt }),
  ai_video: z.strictObject({ prompt: Prompt }),
  greeting_video: z.strictObject({ name: Name, recipientKind: z.enum(['friend', 'family', 'colleague', 'teacher']), language: Language }),
} as const;

/** `idempotencyKey` is the client's id of THIS request: a retry with the same key returns the same job and never charges twice. */
const Key = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);
export const JobBody = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('poem'), params: JobParams.poem, idempotencyKey: Key }),
  z.strictObject({ kind: z.literal('ai_image'), params: JobParams.ai_image, idempotencyKey: Key }),
  z.strictObject({ kind: z.literal('ai_video'), params: JobParams.ai_video, idempotencyKey: Key }),
  z.strictObject({ kind: z.literal('greeting_video'), params: JobParams.greeting_video, idempotencyKey: Key }),
]);

/** The ledger item that pays for a job kind. A poem has no price in the ledger: it is free (open question for the owner). */
export const JOB_ITEM: Record<keyof typeof JobParams, string | null> = { poem: null, ai_image: 'ai_image', ai_video: 'ai_video', greeting_video: 'video_greeting' };

export function registerJobs(app: Hono<AppEnv>, { sql, ledger }: Deps): void {
  app.post('/v1/jobs', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, JobBody);
    const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`jb:${uid}`}, 3600, ${JOBS_PER_HOUR}) as ok`;
    if (!lim!.ok) { c.header('retry-after', '3600'); throw new ApiError(429, 'RATE_LIMITED'); }

    // one key for the ledger spend AND the job row: both are idempotent on it, so a retry after any failure converges on one job and one charge
    const key = `job:${uid}:${b.idempotencyKey}`;
    const item = JOB_ITEM[b.kind];
    let charged = 0;
    let chargedNow = false;
    if (item) {
      try {
        const s = await ledger.spend({ userId: uid, itemId: item, idempotencyKey: key });
        chargedNow = !s.duplicate;
        charged = chargedNow ? s.charged : 0;
      } catch (e) {
        if (e instanceof LedgerError && e.code === 'INSUFFICIENT_POINTS') throw new ApiError(409, 'INSUFFICIENT_POINTS');
        if (e instanceof LedgerError && e.code === 'KEY_REUSED') throw new ApiError(409, 'JOB_KEY_REUSED');
        throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
      }
    }
    try {
      const [r] = await dbCall(() => sql<{ job_id: string; created: boolean }[]>`
        select job_id, created from jobs.enqueue(${uid}, ${b.kind}, ${sql.json(b.params as never)}, ${key}, ${item ? key : null}, ${randomUUID()}::uuid)`);
      return c.json({ jobId: r!.job_id, created: r!.created, charged }, 202);
    } catch (e) {
      // the job was not created: give back what THIS call charged (a replayed spend belongs to the job that already exists)
      if (chargedNow) await ledger.refundSpend({ userId: uid, idempotencyKey: key }).catch((x) => console.error('job spend refund failed', x instanceof Error ? x.name : 'unknown'));
      throw e;
    }
  });

  // Owner only by construction: the lookup is by (id, caller) inside a security-definer function; another person's job answers like a missing one.
  app.get('/v1/jobs/:id', async (c) => {
    const id = treeIdParam(c);
    const [j] = await sql<{ job_id: string; kind: string; state: string; created_at: Date; finished_at: Date | null; result_text: string | null; has_file: boolean; refunded: boolean }[]>`
      select * from jobs.job_status(${c.get('userId')}, ${id}::uuid)`;
    if (!j) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ id: j.job_id, kind: j.kind, state: j.state, createdAt: j.created_at, finishedAt: j.finished_at, text: j.result_text, hasFile: j.has_file, refunded: j.refunded });
  });
}
