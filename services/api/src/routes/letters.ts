import type { Hono } from 'hono';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { parseBody, treeIdParam, type AppEnv, type Ctx, type Deps } from '../http.ts';
import * as L from '../letters-core.ts';

export const LetterBody = z.strictObject({ body: z.string().trim().min(1).max(500), self: z.boolean().optional() });

export const letterIdParam = (c: Ctx): number => {
  const id = Number(c.req.param('letterId') ?? c.req.param('id'));
  if (!Number.isSafeInteger(id) || id <= 0) throw new ApiError(400, 'INVALID_ID');
  return id;
};

export function registerLetters(app: Hono<AppEnv>, d: Deps): void {
  app.post('/v1/trees/:id/letters', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, LetterBody);
    // the response deliberately omits the body
    return c.json(await L.writeLetter(d, uid, id, b.body, b.self === true), 201);
  });

  // Opens one letter before its date for points (ARCHA.19). The ledger charges at its own price; the key makes a retry free.
  app.post('/v1/letters/:id/unlock', async (c) => c.json(await L.unlockOne(d, c.get('userId'), letterIdParam(c))));
  // ARCHA.63 M9: every closed letter of the box for one price
  app.post('/v1/letters/unlock-all', async (c) => c.json(await L.unlockAll(d, c.get('userId'))));
  // ARCHA.63 M9: the same two openings for Telegram Stars: an invoice link
  app.post('/v1/letters/:id/unlock-invoice', async (c) => c.json(await L.earlyInvoice(d, c.get('userId'), letterIdParam(c)), 201));
  app.post('/v1/letters/unlock-all-invoice', async (c) => c.json(await L.earlyInvoice(d, c.get('userId'), null), 201));

  // Owner only by construction: the tree is looked up by owner_id = caller.
  app.get('/v1/trees/me/letters', async (c) => c.json(await L.inbox(d, c.get('userId'))));
  app.get('/v1/letters/sent', async (c) => c.json(await L.sent(d, c.get('userId'))));
  app.get('/v1/letters/status', async (c) => c.json(await L.status(d, c.get('userId'))));
  app.get('/v1/letters/targets', async (c) => c.json(await L.targets(d, c.get('userId'))));
  app.post('/v1/letters/:id/block', async (c) => c.json(await L.block(d, c.get('userId'), letterIdParam(c), true)));
  app.delete('/v1/letters/:id/block', async (c) => c.json(await L.block(d, c.get('userId'), letterIdParam(c), false)));
}
