import { Hono } from 'hono';
import type { Bot } from 'grammy';
import type { Update } from 'grammy/types';
import type { Sql } from 'postgres';
import { z } from 'zod';
import { reportBotError } from './error-report.js';
import { safeEqual, verifyInternal } from './hmac.js';
import { registerSupportAdmin } from './admin-internal.js';
import { registerLanguageSync } from './language-internal.js';
import type { Lang } from './i18n.js';
import { BlockedError, type Button, type PayQueuePort, type StatePort, type TelegramPort } from './ports.js';
import type { SupportStaff } from './support.js';

export interface AppDeps {
  sql: Sql;
  bot: Bot;
  tg: TelegramPort;
  hmacKey: string;
  webhookSecret: string;
  webhookPathSecret: string;
  /** ARCHA.30: the support tickets the API reads and answers for the staff (only with FIELD_KEYS, like the intake) */
  supportStaff?: SupportStaff;
  state?: StatePort;
  /** the menu button text in the person's language (decision 104); set by main with the Telegram port */
  menuButton?: (userId: number, lang: Lang) => Promise<void>;
  /** Shown on /health: how many payments wait for the ledger and how many gave up. */
  payQueue?: PayQueuePort;
  /** decision 55a: the "Ochish" Mini App button under the messages this app sends on its own (the API's /internal/notify with no buttons, a staff reply to a ticket) */
  openButton?: (lang: Lang) => Button;
}

const MAX_BODY = 1_000_000;
const UpdateHead = z.object({ update_id: z.number().int().nonnegative() }).loose();
const Notify = z.object({
  userId: z.number().int().positive(),
  text: z.string().min(1).max(4096),
  buttons: z.array(z.object({ text: z.string().min(1).max(64), url: z.string().url().startsWith('https://') })).max(8).optional(),
});

export function createApp(d: AppDeps) {
  const app = new Hono();
  const pending = new Set<Promise<void>>();
  /** Background work; tests await drain(). Never rejects. */
  const background = (fn: () => Promise<void>) => {
    // decision 47: through the webhook a handler error arrives HERE (grammY's handleUpdate throws the BotError; bot.catch only runs when polling): it goes to the owner's grouped error summary
    const p = fn().catch((e) => { console.error('update processing failed:', e instanceof Error ? e.name : 'unknown'); reportBotError(e); }).finally(() => pending.delete(p));
    pending.add(p);
  };

  async function process(update: Update) {
    const rows = await d.sql`
      insert into bot.processed_updates(update_id) values (${update.update_id})
      on conflict (update_id) do nothing returning update_id`;
    if (rows.length === 0) return; // replayed delivery
    await d.bot.handleUpdate(update);
  }

  app.get('/health', async (c) => {
    try {
      await d.sql`select 1`;
      return c.json({ ok: true, db: 'up', ...(d.payQueue ? { paymentQueue: await d.payQueue.stats() } : {}) });
    } catch {
      return c.json({ ok: false, db: 'down' }, 503);
    }
  });

  app.post('/tg/:secretPath', async (c) => {
    // Evaluate both checks before deciding, so timing does not reveal which one failed.
    const pathOk = safeEqual(c.req.param('secretPath'), d.webhookPathSecret);
    const headerOk = safeEqual(c.req.header('x-telegram-bot-api-secret-token') ?? '', d.webhookSecret);
    if (!pathOk) return c.body(null, 404);
    if (!headerOk) return c.body(null, 401);
    try {
      const raw = await c.req.text();
      if (raw.length > MAX_BODY) return c.body(null, 200);
      const update = JSON.parse(raw) as Update;
      UpdateHead.parse(update);
      background(() => process(update));
    } catch {
      // Malformed body: acknowledge anyway so Telegram does not retry garbage.
    }
    return c.body(null, 200);
  });

  app.post('/internal/notify', async (c) => {
    const raw = await c.req.text();
    if (!verifyInternal(d.hmacKey, c.req.header('x-internal-timestamp') ?? '', c.req.header('x-internal-signature') ?? '', raw)) {
      return c.json({ error: 'UNAUTHORIZED' }, 401);
    }
    let parsed: z.infer<typeof Notify>;
    try {
      parsed = Notify.parse(JSON.parse(raw));
    } catch {
      return c.json({ error: 'BAD_REQUEST' }, 400);
    }
    let buttons: Button[][] | undefined = parsed.buttons?.map((b) => [{ text: b.text, url: b.url }]);
    if (!buttons?.length && d.openButton) buttons = [[d.openButton((await d.state?.get(parsed.userId).catch(() => null))?.lang ?? 'uz')]];   // decision 55a: a message from the bot always has a button
    try {
      await d.tg.sendMessage(parsed.userId, parsed.text, buttons);
      return c.json({ sent: true });
    } catch (e) {
      if (e instanceof BlockedError) return c.json({ sent: false, reason: 'blocked' });
      console.error('notify failed:', e instanceof Error ? e.name : 'unknown');
      reportBotError(e, 'POST /internal/notify');   // decision 47: a 502 is a 5xx
      return c.json({ sent: false, reason: 'error' }, 502);
    }
  });

  if (d.state) registerLanguageSync(app, { state: d.state, hmacKey: d.hmacKey, ...(d.menuButton ? { menuButton: d.menuButton } : {}) });
  if (d.supportStaff && d.state) registerSupportAdmin(app, { support: d.supportStaff, tg: d.tg, state: d.state, hmacKey: d.hmacKey, ...(d.openButton ? { open: d.openButton } : {}) });

  return Object.assign(app, { drain: async () => { while (pending.size) await Promise.all([...pending]); } });
}
