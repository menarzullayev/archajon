import type { Hono } from 'hono';
import { z } from 'zod';
import { COMPAT_QUESTION_COUNT } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { parseBody, type AppEnv, type Ctx, type Deps } from '../http.ts';
import * as C from '../compat.ts';

/** Moslik testi (B2): the invite, the join, one answer per question, the result. The rules live in compat.ts. */
export const CompatAnswerBody = z.strictObject({
  position: z.number().int().min(1).max(COMPAT_QUESTION_COUNT),
  answer: z.number().int().min(0).max(3),
});

export function registerCompat(app: Hono<AppEnv>, deps: Deps): void {
  const idParam = (c: Ctx): string => {
    const id = c.req.param('id') ?? '';
    if (!z.string().uuid().safeParse(id).success) throw new ApiError(400, 'INVALID_ID');
    return id;
  };

  app.post('/v1/compat', async (c) => c.json(await C.create(deps.sql, c.get('userId')), 201));
  app.get('/v1/compat', async (c) => c.json(await C.list(deps.sql, c.get('userId'))));
  app.get('/v1/compat/:id', async (c) => c.json(await C.detail(deps.sql, c.get('userId'), idParam(c))));
  app.post('/v1/compat/:id/join', async (c) => c.json(await C.join(deps.sql, c.get('userId'), idParam(c))));
  app.post('/v1/compat/:id/answers', async (c) => {
    const id = idParam(c);                       // the id is checked before the body, like every other id route
    const b = await parseBody(c, CompatAnswerBody);
    return c.json(await C.answer(deps.sql, c.get('userId'), id, b.position, b.answer as 0 | 1 | 2 | 3));
  });
}
