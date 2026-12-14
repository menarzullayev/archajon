import type { Api } from 'grammy';
import { links } from '@archajon/shared';

/**
 * The ONE list of update types Telegram delivers to the webhook. Every handler in bot.ts must listen for a type from this list
 * (test/allowed-updates.test.ts fails otherwise). `chat_member` is not delivered by default: without it group membership is never confirmed.
 */
export const ALLOWED_UPDATES = ['message', 'callback_query', 'inline_query', 'pre_checkout_query', 'chat_member'] as const;

/** Registers the webhook with Telegram. The URL carries the secret path: never log it. */
export async function registerWebhook(api: Pick<Api, 'setWebhook'>, o: { baseUrl: string; pathSecret: string; secret: string }): Promise<void> {
  await api.setWebhook(links.webhook(o.baseUrl, o.pathSecret), { allowed_updates: [...ALLOWED_UPDATES], secret_token: o.secret });
}
