// Qorbobo (Secret Santa): the Mini App's calls (session) and the bot's /santa in a group (HMAC). The room is always read through the caller's membership.
import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { internalBody } from '../internal-auth.ts';
import { parseBody, type AppEnv, type Ctx, type Deps } from '../http.ts';
import {
  createGroupRoom, createRoom, draw, joinRoom, leaveRoom, myRooms, roomView, setExclusions, setWish,
  SantaCreateBody, SantaExclusionsBody, SantaGroupBody, SantaJoinBody, SantaWishBody,
} from '../santa.ts';

export function registerSanta(app: Hono<AppEnv>, deps: Deps): void {
  const idParam = (c: Ctx): string => {
    const id = c.req.param('id') ?? '';
    if (!z.string().uuid().safeParse(id).success) throw new ApiError(400, 'INVALID_ID');
    return id.toLowerCase();
  };

  app.get('/v1/santa/rooms', async (c) => c.json(await myRooms(deps, c.get('userId'))));
  app.post('/v1/santa/rooms', async (c) => {
    const b = await parseBody(c, SantaCreateBody);
    return c.json(await createRoom(deps, c.get('userId'), b), 201);
  });
  app.post('/v1/santa/rooms/join', async (c) => {
    const b = await parseBody(c, SantaJoinBody);
    return c.json(await joinRoom(deps, c.get('userId'), b.code));
  });
  app.get('/v1/santa/rooms/:id', async (c) => c.json(await roomView(deps, c.get('userId'), idParam(c))));
  app.post('/v1/santa/rooms/:id/leave', async (c) => {
    await leaveRoom(deps, c.get('userId'), idParam(c));
    return c.json({ ok: true });
  });
  app.put('/v1/santa/rooms/:id/wish', async (c) => {
    const id = idParam(c);
    const b = await parseBody(c, SantaWishBody);
    return c.json(await setWish(deps, c.get('userId'), id, b.wish));
  });
  app.put('/v1/santa/rooms/:id/exclusions', async (c) => {
    const id = idParam(c);
    const b = await parseBody(c, SantaExclusionsBody);
    return c.json(await setExclusions(deps, c.get('userId'), id, b.pairs));
  });
  app.post('/v1/santa/rooms/:id/draw', async (c) => c.json(await draw(deps, c.get('userId'), idParam(c))));

  // the bot's /santa in a group: the group's open room (made once), the caller becomes its member
  app.post('/internal/santa/group-rooms', async (c) => {
    const raw = await internalBody(c, deps.config.INTERNAL_HMAC_KEY, deps.now());
    let b: z.infer<typeof SantaGroupBody>;
    try { b = SantaGroupBody.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    return c.json(await createGroupRoom(deps, b));
  });
}
