import { BotError } from 'grammy';
import { recordError } from '@archajon/shared/error-digest';
import { BlockedError } from './ports.js';

/**
 * Decision 47: an unexpected bot error goes to the owner's grouped summary. Class name and place only: for a handler error the place is the
 * update TYPE (message, callback_query, ...), never its content, user or text; for anything else it is `where`.
 * A person who blocked the bot is expected and not reported. Works for both entry points: `bot.catch` (polling) and the webhook route,
 * where grammY's handleUpdate throws the BotError to the caller (services/bot/src/app.ts).
 */
export function reportBotError(e: unknown, where = 'webhook:process'): void {
  try {
    let err = e;
    let place = where;
    if (e instanceof BotError) {
      err = e.error;
      place = `update:${Object.keys(e.ctx?.update ?? {}).find((k) => k !== 'update_id') ?? 'unknown'}`;
    }
    if (err instanceof BlockedError) return;
    recordError('bot', err, place);
  } catch { /* an error report must never become an error */ }
}
