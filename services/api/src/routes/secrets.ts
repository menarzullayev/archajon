import type { Hono } from 'hono';
import { z } from 'zod';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import { parseBody, type AppEnv, type Ctx, type Deps } from '../http.ts';
import { SECRET_MAX_CHARS, SECRET_MIN_CHARS } from '../secrets.ts';

export const SecretBody = z.strictObject({ body: z.string().trim().min(SECRET_MIN_CHARS).max(SECRET_MAX_CHARS) });
export const GuessBody = z.strictObject({ guessedUserId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
const chatIdParam = (c: Ctx): number => {
  const r = z.coerce.number().int().refine((n) => n !== 0 && Math.abs(n) <= Number.MAX_SAFE_INTEGER).safeParse(c.req.param('chatId'));
  if (!r.success) throw new ApiError(400, 'INVALID_ID');
  return r.data;
};
const secretIdParam = (c: Ctx): string => {
  const id = c.req.param('id') ?? '';
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(400, 'INVALID_ID');
  return id;
};

/** Anonymous group secrets and "Kim bu?" (B2). Only people the BOT confirmed as members of that group (core.group_members, 30 days) may read, write or guess. */
export function registerSecrets(app: Hono<AppEnv>, { sql, secrets }: Deps): void {
  const gate = async (c: Ctx): Promise<number> => {
    if (!secrets) throw new ApiError(404, 'FEATURE_OFF');
    const chatId = chatIdParam(c);
    const [m] = await sql<{ ok: boolean }[]>`select core.is_member(${chatId}, ${c.get('userId')}) as ok`;
    if (!m!.ok) throw new ApiError(403, 'NOT_MEMBER');
    return chatId;
  };

  app.post('/v1/groups/:chatId/secrets', async (c) => {
    const chatId = await gate(c);
    const b = await parseBody(c, SecretBody);
    // the same blocklist as letters and gift replies: a secret that breaks it is refused before anything is stored
    const [me] = await sql<{ blocked: string | null }[]>`select core.text_blocked(${b.body}, language_code) as blocked from core.users where id = ${c.get('userId')}`;
    if (me?.blocked) throw new ApiError(422, 'TEXT_BLOCKED');
    const id = await dbCall(() => secrets!.create(chatId, c.get('userId'), b.body));
    if (id === null) throw new ApiError(429, 'RATE_LIMITED');
    return c.json({ id }, 201);
  });

  app.get('/v1/groups/:chatId/secrets', async (c) => {
    const chatId = await gate(c);
    const uid = c.get('userId');
    const rows = await secrets!.listOpen(chatId);
    const round = await secrets!.round(chatId, uid, rows.map((r) => r.id));
    return c.json({
      secrets: rows.map((r) => {
        const s = round.get(r.id);
        return {
          id: r.id, body: r.body, createdAt: r.createdAt,
          closed: s?.closed ?? false, guessCount: s?.guessCount ?? 0, isMine: s?.isMine ?? false,
          mine: s?.mine ?? null, revealed: s?.revealed ?? null,
        };
      }),
    });
  });

  /** the group's members to choose from when guessing: names and ids, nothing else */
  app.get('/v1/groups/:chatId/members', async (c) => {
    const chatId = await gate(c);
    return c.json({ members: await secrets!.members(chatId) });
  });

  app.post('/v1/groups/:chatId/secrets/:id/guess', async (c) => {
    const chatId = await gate(c);
    const id = secretIdParam(c);
    const b = await parseBody(c, GuessBody);
    const r = await secrets!.guess(chatId, id, c.get('userId'), b.guessedUserId);
    return c.json(r, 201);
  });
}
