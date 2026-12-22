import type { Hono } from 'hono';
import { z } from 'zod';
import { verifyInternal } from './hmac.js';
import { LANGS, type Lang } from './i18n.js';
import type { StatePort } from './ports.js';

const Id = z.coerce.number().int().positive();
const Body = z.strictObject({ lang: z.enum(LANGS as unknown as [Lang, ...Lang[]]) });

/**
 * Onboarding v2: the language of a person is ONE value kept on the account; the bot keeps its own copy (bot.user_state.lang) because it speaks to people who never opened the Mini App.
 * The API asks it (GET) when a person has not chosen yet, and tells it (POST) when the person chooses in the Mini App. Only a caller that signs with the shared HMAC key gets an answer.
 */
export function registerLanguageSync(app: Hono, d: { state: StatePort; hmacKey: string; menuButton?: (userId: number, lang: Lang) => Promise<void> }): void {
  const guard = async (c: { req: { text(): Promise<string>; header(n: string): string | undefined } }): Promise<string | null> => {
    const raw = await c.req.text();
    return verifyInternal(d.hmacKey, c.req.header('x-internal-timestamp') ?? '', c.req.header('x-internal-signature') ?? '', raw) ? raw : null;
  };
  app.get('/internal/users/:id/language', async (c) => {
    if ((await guard(c)) === null) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const id = Id.safeParse(c.req.param('id'));
    if (!id.success) return c.json({ error: 'BAD_REQUEST' }, 400);
    return c.json({ lang: (await d.state.get(id.data)).lang });   // null: the person never chose in the bot
  });
  // idea 23: the file_id of the person's latest card video (the Video share tile); null when there is none
  app.get('/internal/users/:id/video', async (c) => {
    if ((await guard(c)) === null) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const id = Id.safeParse(c.req.param('id'));
    if (!id.success) return c.json({ error: 'BAD_REQUEST' }, 400);
    return c.json({ fileId: d.state.videoOf ? await d.state.videoOf(id.data) : null });
  });
  app.post('/internal/users/:id/language', async (c) => {
    const raw = await guard(c);
    if (raw === null) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const id = Id.safeParse(c.req.param('id'));
    let body: unknown;
    try { body = JSON.parse(raw); } catch { body = null; }
    const b = Body.safeParse(body);
    if (!id.success || !b.success) return c.json({ error: 'BAD_REQUEST' }, 400);
    await d.state.setLang(id.data, b.data.lang);
    // owner decision 104: the menu button follows the new language at once (the API cannot call Telegram; this is the bot's own call); a failure is cosmetic
    await d.menuButton?.(id.data, b.data.lang).catch(() => undefined);
    return c.json({ updated: true });
  });
}
