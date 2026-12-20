import type { Hono } from 'hono';
import { linkLetterProblem } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import type { AppEnv, Deps } from '../http.ts';
import * as K from '../link-letters.ts';

/** decision 97: the Mini App writes a letter by link and reads its own lists. The rules, the limits and the take-over are the same as in the bot (link-letters.ts). */
export function registerLinkLetters(app: Hono<AppEnv>, deps: Deps): void {
  app.post('/v1/link-letters', async (c) => {
    const uid = c.get('userId');
    const b = (await c.req.json().catch(() => null)) as { body?: unknown; anonymous?: unknown } | null;
    if (!b || typeof b.body !== 'string' || typeof b.anonymous !== 'boolean' || Object.keys(b).some((k) => k !== 'body' && k !== 'anonymous')) throw new ApiError(400, 'INVALID_BODY');
    const text = b.body.trim();
    const problem = linkLetterProblem(text);
    if (problem === 'TOO_SHORT') throw new ApiError(422, 'TOO_SHORT');   // the same words the bot says
    if (problem === 'TOO_LONG') throw new ApiError(422, 'TOO_LONG');
    if (problem === 'HAS_LINK') throw new ApiError(422, 'HAS_LINK');
    // a double press (or a retry): the same text from the same person within 30 seconds is the same letter, not a second one
    const [dup] = await deps.sql<{ id: number; code: string; expires_at: Date }[]>`
      select id, code, expires_at from core.link_letters
       where author_id = ${uid} and body = ${text} and anonymous = ${b.anonymous} and deleted_at is null and created_at > now() - interval '30 seconds'
       order by id desc limit 1`;
    if (dup) return c.json({ id: dup.id, code: dup.code, expiresAt: dup.expires_at, duplicate: true });
    const r = await K.create(deps, uid, text, b.anonymous);
    return c.json({ id: r.id, code: r.code, expiresAt: r.expiresAt, remaining: r.remaining, duplicate: false }, 201);
  });

  /** the person's own letters: sent (with their link while nobody took them) and received (the text only once they are open) */
  app.get('/v1/link-letters', async (c) => c.json(await K.list(deps, c.get('userId'))));
}
