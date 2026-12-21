import type { Hono } from 'hono';
import { cardName, GREETING_KINDS, linkLetterProblem, type GreetingKind } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import type { AppEnv, Deps } from '../http.ts';
import * as K from '../link-letters.ts';

/** decision 97: the Mini App writes a letter by link and reads its own lists. The rules, the limits and the take-over are the same as in the bot (link-letters.ts). */
export function registerLinkLetters(app: Hono<AppEnv>, deps: Deps): void {
  app.post('/v1/link-letters', async (c) => {
    const uid = c.get('userId');
    const b = (await c.req.json().catch(() => null)) as { body?: unknown; anonymous?: unknown; greeting?: unknown } | null;
    if (!b || typeof b.body !== 'string' || typeof b.anonymous !== 'boolean' || Object.keys(b).some((k) => k !== 'body' && k !== 'anonymous' && k !== 'greeting')) throw new ApiError(400, 'INVALID_BODY');
    // a greeting (ideas 16-18): a recipient type, the envelope's name, and "now" or the New Year; never anonymous
    let greeting: K.Greeting | null = null;
    if (b.greeting !== undefined) {
      const g = b.greeting as { kind?: unknown; name?: unknown; opensNow?: unknown } | null;
      if (!g || typeof g !== 'object' || !(GREETING_KINDS as readonly string[]).includes(String(g.kind)) || typeof g.opensNow !== 'boolean') throw new ApiError(400, 'INVALID_BODY');
      if (b.anonymous) throw new ApiError(422, 'GREETING_NOT_ANONYMOUS');
      const name = cardName(typeof g.name === 'string' ? g.name : '');
      if (!name.ok) throw new ApiError(422, 'GREETING_NAME_INVALID');
      greeting = { kind: g.kind as GreetingKind, name: name.name, opensNow: g.opensNow };
    }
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
    const r = await K.create(deps, uid, text, b.anonymous, greeting);
    return c.json({ id: r.id, code: r.code, expiresAt: r.expiresAt, remaining: r.remaining, duplicate: false }, 201);
  });

  /** the recipient asks for a reminder on a sealed greeting (opt-in; nothing is sent to anyone who did not tap it) */
  app.post('/v1/link-letters/:id/reminder', async (c) => {
    const raw = c.req.param('id');
    if (!/^\d{1,15}$/.test(raw) || Number(raw) < 1) throw new ApiError(400, 'INVALID_ID');
    const id = Number(raw);
    return c.json(await K.requestReminder(deps, c.get('userId'), id));
  });

  /** the person's own letters: sent (with their link while nobody took them) and received (the text only once they are open) */
  app.get('/v1/link-letters', async (c) => c.json(await K.list(deps, c.get('userId'))));
}
