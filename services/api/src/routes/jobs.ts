import { needFeature } from '../features.ts';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { Hono } from 'hono';
import { z } from 'zod';
import { LANGS } from '@archajon/shared';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import { treeIdParam, parseBody, parseQuery, type AppEnv, type Deps } from '../http.ts';
import { LedgerError } from '../ledger-client.ts';

/** AI/video jobs a person may start in one hour. Own budget on top of the general per-user limits: every job costs real provider money. */
export const JOBS_PER_HOUR = 20;

// Client-facing params. Same rules as services/worker/src/params.ts (test/jobs.test.ts compares both on a table of samples),
// with ONE difference on purpose: `inputPath` is not accepted here. A path chosen by the client would let it feed any file of the server
// to an AI provider; the selfie upload route (a later feature) will set the path itself.
const Language = z.enum(LANGS);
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

export const JobsQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20), cursor: z.string().uuid().optional() });
const FILE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', mp4: 'video/mp4' };

/**
 * The ONE way a job starts (the public POST /v1/jobs and the bot's card jobs): the ledger spend and the job row share one key, so a retry after any
 * failure converges on one job and one charge; when the job cannot be created, what THIS call charged is given back.
 */
export async function startJob({ sql, ledger, featureOn }: Pick<Deps, 'sql' | 'ledger' | 'featureOn'>, uid: number, kind: string, params: object, idempotencyKey: string, item: string | null): Promise<{ jobId: string; created: boolean; charged: number }> {
  await needFeature({ featureOn }, 'ai_jobs');   // before anything is charged
  const key = `job:${uid}:${idempotencyKey}`;
  let charged = 0;
  let chargedNow = false;
  if (item) {
    try {
      const s = await ledger.spend({ userId: uid, itemId: item, idempotencyKey: key });
      chargedNow = !s.duplicate;
      charged = chargedNow ? s.charged : 0;
    } catch (e) { if (e instanceof ApiError) throw e;
      if (e instanceof LedgerError && e.code === 'INSUFFICIENT_POINTS') throw new ApiError(409, 'INSUFFICIENT_POINTS');
      if (e instanceof LedgerError && e.code === 'KEY_REUSED') throw new ApiError(409, 'JOB_KEY_REUSED');
      throw new ApiError(502, 'PAYMENT_UNAVAILABLE');
    }
  }
  try {
    const [r] = await dbCall(() => sql<{ job_id: string; created: boolean }[]>`
      select job_id, created from jobs.enqueue(${uid}, ${kind}, ${sql.json(params as never)}, ${key}, ${item ? key : null}, ${randomUUID()}::uuid)`);
    return { jobId: r!.job_id, created: r!.created, charged };
  } catch (e) {
    if (chargedNow) await ledger.refundSpend({ userId: uid, idempotencyKey: key }).catch((x) => console.error('job spend refund failed', x instanceof Error ? x.name : 'unknown'));
    throw e;
  }
}

/** decision 94: true only when the worker reported this kind as available (no report = not available). */
export async function kindAvailable(sql: Deps['sql'], kind: string): Promise<boolean> {
  const [r] = await dbCall(() => sql<{ available: boolean }[]>`select available from jobs.kinds_available() where kind = ${kind}`);
  return r?.available === true;
}

/** The finished file of a job of this person. The path comes from the database row (written by the worker), never from the request. */
export async function jobFile({ sql, config }: Pick<Deps, 'sql' | 'config'>, uid: number, id: string): Promise<Response> {
  const [f] = await sql<{ path: string }[]>`select path from jobs.job_file(${uid}, ${id}::uuid)`;
  if (!f) throw new ApiError(404, 'NOT_FOUND');
  if (!config.MEDIA_DIR) throw new ApiError(503, 'NOT_CONFIGURED');
  const m = /^out\/([0-9a-f-]{36})\.(png|jpg|mp4)$/.exec(f.path);
  if (!m || m[1] !== id) throw new ApiError(404, 'NOT_FOUND');
  const full = join(config.MEDIA_DIR, f.path);
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) throw new ApiError(404, 'NOT_FOUND');   // the file was swept after its retention
  return new Response(Readable.toWeb(createReadStream(full)) as ReadableStream, { headers: { 'content-type': FILE_TYPES[m[2]!]!, 'content-length': String(info.size), 'content-disposition': `attachment; filename="archajon-${id.slice(0, 8)}.${m[2]}"`, 'cache-control': 'no-store' } });
}

export function registerJobs(app: Hono<AppEnv>, deps: Deps): void {
  const { sql, ledger, config } = deps;
  app.post('/v1/jobs', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, JobBody);
    // decision 94: a kind the worker cannot serve (no provider key) is refused before the rate limit counts it and before anything is charged
    if (!(await kindAvailable(sql, b.kind))) throw new ApiError(409, 'KIND_UNAVAILABLE');
    const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`jb:${uid}`}, 3600, ${JOBS_PER_HOUR}) as ok`;
    if (!lim!.ok) { c.header('retry-after', '3600'); throw new ApiError(429, 'RATE_LIMITED'); }

    const r = await startJob(deps, uid, b.kind, b.params, b.idempotencyKey, JOB_ITEM[b.kind]);
    return c.json(r, 202);
  });

  // decision 94: which kinds the worker can serve now (a kind that is not listed is not available). Registered before /v1/jobs/:id.
  app.get('/v1/jobs/availability', async (c) => {
    const rows = await dbCall(() => sql<{ kind: string; available: boolean }[]>`select kind, available from jobs.kinds_available()`);
    const on = new Map(rows.map((r) => [r.kind, r.available]));
    return c.json({ kinds: { poem: on.get('poem') === true, ai_image: on.get('ai_image') === true, ai_video: on.get('ai_video') === true, greeting_video: on.get('greeting_video') === true } });
  });

  // Owner only by construction: the lookup is by (id, caller) inside a security-definer function; another person's job answers like a missing one.
  app.get('/v1/jobs/:id', async (c) => {
    const id = treeIdParam(c);
    const [j] = await sql<{ job_id: string; kind: string; state: string; created_at: Date; finished_at: Date | null; result_text: string | null; has_file: boolean; refunded: boolean }[]>`
      select * from jobs.job_status(${c.get('userId')}, ${id}::uuid)`;
    if (!j) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ id: j.job_id, kind: j.kind, state: j.state, createdAt: j.created_at, finishedAt: j.finished_at, text: j.result_text, hasFile: j.has_file ?? false, refunded: j.refunded });
  });

  // API-GAPS #16: the caller's own jobs, newest first. `cursor` is the `nextCursor` of the previous page.
  app.get('/v1/jobs', async (c) => {
    const q = parseQuery(c, JobsQuery);
    const rows = await dbCall(() => sql<{ job_id: string; kind: string; state: string; created_at: Date; finished_at: Date | null; has_file: boolean; refunded: boolean }[]>`
      select * from jobs.job_list(${c.get('userId')}, ${q.limit + 1}, ${q.cursor ?? null}::uuid)`);
    const page = rows.slice(0, q.limit);
    return c.json({
      jobs: page.map((j) => ({ id: j.job_id, kind: j.kind, state: j.state, createdAt: j.created_at, finishedAt: j.finished_at, hasFile: j.has_file ?? false, refunded: j.refunded })),
      nextCursor: rows.length > q.limit ? page[page.length - 1]!.job_id : null,
    });
  });

  // The finished image/video of the caller's own job. The path comes from the database row (written by the worker), never from the request.
  app.get('/v1/jobs/:id/file', (c) => jobFile({ sql, config }, c.get('userId'), treeIdParam(c)));
}
