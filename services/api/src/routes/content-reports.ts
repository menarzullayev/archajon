import type { Hono } from 'hono';
import { z } from 'zod';
import { LANGS } from '../domain.ts';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import { parseBody, type AppEnv, type Deps } from '../http.ts';

export const CONTENT_REPORTS_PER_HOUR = 20;

export const ContentReportBody = z
  .strictObject({
    targetKind: z.enum(['question', 'translation', 'bot_text', 'job']),
    questionId: z.number().int().positive().max(2_147_483_647).optional(),
    textKey: z.string().regex(/^[a-z0-9_.]{1,100}$/).optional(),
    jobId: z.string().uuid().optional(), // kind job: the result of the caller's own AI job
    lang: z.enum(LANGS),
    reason: z.enum(['translation_error', 'wrong_meaning', 'offensive', 'typo', 'other']),
    comment: z.string().trim().max(500).optional(),
  })
  .refine((b) => {
    if (b.targetKind === 'bot_text') return b.textKey !== undefined && b.questionId === undefined && b.jobId === undefined;
    if (b.targetKind === 'job') return b.jobId !== undefined && b.questionId === undefined && b.textKey === undefined;
    return b.questionId !== undefined && b.textKey === undefined && b.jobId === undefined;
  });

/** A user reports an error in a question, a translation, a bot text or the result of their own AI job. Data model only: review of these reports is a separate, later feature. */
export function registerContentReports(app: Hono<AppEnv>, { sql }: Deps): void {
  // POST /v1/reports is taken by moderation reports (abuse), so content errors have their own path.
  app.post('/v1/content-reports', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, ContentReportBody);
    // own, stricter budget on top of the general per-user limits: reports are cheap to spam and expensive to read
    const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`cr:${uid}`}, 3600, ${CONTENT_REPORTS_PER_HOUR}) as ok`;
    if (!lim!.ok) { c.header('retry-after', '3600'); throw new ApiError(429, 'RATE_LIMITED'); }
    if (b.questionId !== undefined) {
      const [q] = await sql`select 1 from core.questions where id = ${b.questionId}`;
      if (!q) throw new ApiError(404, 'NOT_FOUND');
    }
    if (b.jobId !== undefined) {
      // only the owner: the lookup is by (job, caller) in a security-definer function, so another person's job answers like a missing one
      const [j] = await sql`select 1 from jobs.job_status(${uid}, ${b.jobId}::uuid)`;
      if (!j) throw new ApiError(404, 'NOT_FOUND');
    }
    const [r] = await dbCall(() => sql<{ id: string; created: boolean }[]>`
      select id, created from core.file_content_report(${uid}, ${b.targetKind}, ${b.questionId ?? null}, ${b.textKey ?? null}, ${b.lang}, ${b.reason}, ${b.comment ?? null}, ${b.jobId ?? null}::uuid)`);
    return c.json({ id: Number(r!.id), created: r!.created }, 201);
  });
}
