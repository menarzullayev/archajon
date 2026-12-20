import type { Hono } from 'hono';
import { z } from 'zod';
import { verifyInternal } from './hmac.js';
import { t, type Lang } from './i18n.js';
import { BlockedError, type Button, type StatePort, type TelegramPort } from './ports.js';
import { SUPPORT_MAX_CHARS, type SupportStaff } from './support.js';

const Status = z.enum(['open', 'answered', 'closed']);
const Reply = z.strictObject({ text: z.string().trim().min(1).max(SUPPORT_MAX_CHARS), actor: z.number().int().positive() });
const Charge = z.strictObject({ chargeId: z.string().regex(/^[A-Za-z0-9_.:-]{1,200}$/) });
const Id = z.coerce.number().int().positive();

/**
 * ARCHA.30: the support side the API proxies to. The bot owns the support tables and the encryption keys, so decrypted text exists only here
 * and only for a caller that signs the request with the shared HMAC key (the API, after it checked the role and wrote the view log).
 */
export function registerSupportAdmin(app: Hono, d: { support: SupportStaff; tg: TelegramPort; state: StatePort; hmacKey: string; open?: (lang: Lang) => Button }): void {
  const guard = async (c: { req: { text(): Promise<string>; header(n: string): string | undefined } }): Promise<string | null> => {
    const raw = await c.req.text();
    return verifyInternal(d.hmacKey, c.req.header('x-internal-timestamp') ?? '', c.req.header('x-internal-signature') ?? '', raw) ? raw : null;
  };
  const json = (raw: string) => { try { return JSON.parse(raw); } catch { return null; } };

  app.get('/internal/admin/support/tickets', async (c) => {
    if ((await guard(c)) === null) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const s = Status.safeParse(c.req.query('status') ?? 'open');
    if (!s.success) return c.json({ error: 'BAD_REQUEST' }, 400);
    return c.json({ tickets: await d.support.list(s.data) });
  });
  app.get('/internal/admin/support/tickets/:id', async (c) => {
    if ((await guard(c)) === null) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const id = Id.safeParse(c.req.param('id'));
    if (!id.success) return c.json({ error: 'BAD_REQUEST' }, 400);
    const tk = await d.support.ticket(id.data);
    return tk ? c.json(tk) : c.json({ error: 'NOT_FOUND' }, 404);
  });
  app.post('/internal/admin/support/tickets/:id/reply', async (c) => {
    const raw = await guard(c);
    if (raw === null) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const id = Id.safeParse(c.req.param('id')); const b = Reply.safeParse(json(raw));
    if (!id.success || !b.success) return c.json({ error: 'BAD_REQUEST' }, 400);
    const userId = await d.support.staffReply(id.data, b.data.text);
    if (userId === null) return c.json({ error: 'NOT_FOUND' }, 404);
    // the answer reaches the person through the bot, in the language they chose
    const lang: Lang = (await d.state.get(userId).catch(() => ({ lang: null }))).lang ?? 'uz';
    try {
      await d.tg.sendMessage(userId, `${t(lang, 'supportReply')}\n${b.data.text}`, d.open ? [[d.open(lang)]] : undefined);   // decision 55a
      return c.json({ sent: true });
    } catch (e) {
      if (e instanceof BlockedError) return c.json({ sent: false });   // stored, but the person has blocked the bot
      throw e;
    }
  });
  app.post('/internal/admin/support/tickets/:id/close', async (c) => {
    if ((await guard(c)) === null) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const id = Id.safeParse(c.req.param('id'));
    if (!id.success) return c.json({ error: 'BAD_REQUEST' }, 400);
    return (await d.support.close(id.data)) ? c.json({ closed: true }) : c.json({ error: 'NOT_FOUND' }, 404);
  });
  app.post('/internal/admin/support/tickets/:id/charge', async (c) => {
    const raw = await guard(c);
    if (raw === null) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const id = Id.safeParse(c.req.param('id')); const b = Charge.safeParse(json(raw));
    if (!id.success || !b.success) return c.json({ error: 'BAD_REQUEST' }, 400);
    return (await d.support.linkCharge(id.data, b.data.chargeId)) ? c.json({ linked: true }) : c.json({ error: 'NOT_FOUND' }, 404);
  });
}
