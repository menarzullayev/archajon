import type { Hono } from 'hono';
import { z } from 'zod';
import { dbCall } from '../db-errors.ts';
import { ApiError } from '../errors.ts';
import { parseBody, type AppEnv, type Ctx, type Deps } from '../http.ts';
import { SECRET_MAX_CHARS, SECRET_MIN_CHARS } from '../secrets.ts';

export const SecretBody = z.strictObject({ body: z.string().trim().min(SECRET_MIN_CHARS).max(SECRET_MAX_CHARS) });
const chatIdParam = (c: Ctx): number => {
  const r = z.coerce.number().int().refine((n) => n !== 0 && Math.abs(n) <= Number.MAX_SAFE_INTEGER).safeParse(c.req.param('chatId'));
  if (!r.success) throw new ApiError(400, 'INVALID_ID');
  return r.data;
};

/** Anonymous group secrets. Only people the BOT confirmed as members of that group (core.group_members, 30 days) may read or write. */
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
    const id = await dbCall(() => secrets!.create(chatId, c.get('userId'), b.body));
    if (id === null) throw new ApiError(429, 'RATE_LIMITED');
    return c.json({ id }, 201);
  });

  app.get('/v1/groups/:chatId/secrets', async (c) => {
    const chatId = await gate(c);
    return c.json({ secrets: await secrets!.listOpen(chatId) });
  });
}
