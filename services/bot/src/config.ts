import { z } from 'zod';
import { BaseConfig } from '@archajon/shared';

const Env = BaseConfig.extend({
  BOT_TOKEN: z.string().min(1),
  BOT_USERNAME: z.string().regex(/^[A-Za-z0-9_]{3,64}$/),
  WEBHOOK_SECRET: z.string().min(16),
  WEBHOOK_PATH_SECRET: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/),
  DATABASE_URL_BOT: z.string().min(1),
  INTERNAL_HMAC_KEY: z.string().min(32, 'INTERNAL_HMAC_KEY must be at least 32 chars'),
  /** JSON key ring for field encryption, see packages/shared/src/crypto.ts. Without it payment-support intake stays off. */
  FIELD_KEYS: z.string().min(1).optional(),
  PORT_BOT: z.coerce.number().int().min(1).max(65535).default(8032),
  LEDGER_URL: z.string().url().default('http://127.0.0.1:8031'),
  /** `1` = register the webhook (with ALLOWED_UPDATES) with Telegram at start-up. Off by default so a staging copy never steals the live bot's webhook. */
  SET_WEBHOOK_ON_START: z.enum(['0', '1']).default('0'),
  /** `1` = send the pack's custom emoji (entities + button icons). Needs the bot owner to have Telegram Premium; off by default, Unicode emoji stay as the fallback. */
  CUSTOM_EMOJI: z.enum(['0', '1']).default('0'),
  API_URL: z.string().url().default('http://127.0.0.1:8030'),
  /** ARCHA.30 A2: the one Telegram user (the owner) whose private chat gets the admin commands, decision buttons and pushes. Without it the admin tools are off. */
  OWNER_CHAT_ID: z.coerce.number().int().positive().optional(),
  /** the hour (UTC) after which the daily summary is sent to the owner once a day */
  ADMIN_SUMMARY_HOUR_UTC: z.coerce.number().int().min(0).max(23).default(4),
  /** the admin panel address: the owner alerts link to /incidents/<id> there (decision 7/16). Unset = no button. */
  ADMIN_PANEL_URL: z.string().url().optional(),
  /** ARCHA.32: Telegram file_id (or https URL) of the animation the first /start message shows. Default none: the message is text only. Set by the owner's media flow once the animation exists. */
  /** ARCHA.61: `0` = /karta only opens the Mini App (the card flow in the chat is off). */
  CARD_CHAT: z.enum(['0', '1']).default('1'),
  /** ARCHA.61: `1` = show the "✨ AI tilak" button. Set it only when the worker has a language-model key (OPENAI_API_KEY or GEMINI_API_KEY): without a key every AI wish would fail. */
  CARD_AI_WISH: z.enum(['0', '1']).default('0'),
  /** ARCHA.64 K7: the "AI portrait" entry of /karta. Needs the worker to have an image-model key (OPENAI_API_KEY or GEMINI_API_KEY); hidden while 0. */
  CARD_AI_PORTRAIT: z.enum(['0', '1']).default('0'),
  START_ANIMATION: z.string().min(1).max(512).optional(),
  /** Owner 2026-12-20: folder with banner-<lang>[-<days>].mp4; when set, the first message uses these before START_ANIMATION. */
  START_BANNER_DIR: z.string().min(1).max(512).optional(),
});
export type Config = z.infer<typeof Env>;

export function loadEnv(env: NodeJS.ProcessEnv): Config {
  const r = Env.safeParse(env);
  // Report only variable names, never values.
  if (!r.success) throw new Error(`invalid env: ${r.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  return r.data;
}
