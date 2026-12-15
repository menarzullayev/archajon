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
});
export type Config = z.infer<typeof Env>;

export function loadEnv(env: NodeJS.ProcessEnv): Config {
  const r = Env.safeParse(env);
  // Report only variable names, never values.
  if (!r.success) throw new Error(`invalid env: ${r.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  return r.data;
}
