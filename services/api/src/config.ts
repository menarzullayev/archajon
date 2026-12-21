import { LEGAL_VERSION } from '@archajon/shared';
import { z } from 'zod';

const Env = z.object({
  BOT_TOKEN: z.string().min(10),
  // Must differ from BOT_TOKEN: a leaked session key must not expose initData validation, and vice versa.
  SESSION_KEY: z.string().min(32),
  INTERNAL_HMAC_KEY: z.string().min(16),
  DATABASE_URL_CORE: z.string().url(),
  LEDGER_URL: z.string().url().default('http://127.0.0.1:8031'),
  /** JSON key ring (packages/shared crypto.ts) and the pepper for anonymous author hashes; both optional until the secrets feature is exposed. */
  FIELD_KEYS: z.string().min(1).optional(),
  ANON_PEPPER: z.string().min(32).optional(),
  /** where the worker writes user data exports (exports/<id>.json); without it the download route answers 503 */
  MEDIA_DIR: z.string().min(1).optional(),
  /** ARCHA.32: the version of each legal text a person must accept; bump it when the text changes and everybody is asked again. */
  CONSENT_TERMS_VERSION: z.string().min(1).max(32).default(LEGAL_VERSION),
  CONSENT_PRIVACY_VERSION: z.string().min(1).max(32).default(LEGAL_VERSION),
  CONSENT_MARKETING_VERSION: z.string().min(1).max(32).default('v1'),
  // idea 31: base64 key (32+ bytes) for the guest result tokens; unset = the browser-play routes answer 404
  GUEST_TOKEN_KEY: z.string().min(40).max(200).optional(),
  /** the built Mini App (apps/miniapp/dist); served under /app/. Unset = the API serves no static files at all. */
  MINIAPP_DIST_DIR: z.string().min(1).optional(),
  /** built apps/admin served under /admin/ (same rules as MINIAPP_DIST_DIR); unset = off */
  ADMIN_DIST_DIR: z.string().min(1).optional(),
  /** the built legal pages (pnpm --filter @archajon/api build:legal -> services/api/legal-dist), served as /privacy and /terms; unset = off */
  /** the public https origin (no trailing slash); the landing page writes it into its canonical and share-card links. Unset = the origin of the request. */
  PUBLIC_BASE_URL: z.string().url().refine((u) => u.startsWith('https://') && !u.endsWith('/'), 'https URL without trailing slash').optional(),
  /** built apps/landing: the landing page at / and its files under /l/ (same rules as the other dist directories); unset = off */
  LANDING_DIST_DIR: z.string().min(1).optional(),
  LEGAL_DIST_DIR: z.string().min(1).optional(),
  /** where the bot's internal admin routes (support tickets) live */
  BOT_URL: z.string().url().default('http://127.0.0.1:8032'),
  /** ARCHA.30: most points the manual-adjustment tool may move in one UTC day, in total (each call is also capped at 500) */
  ADMIN_ADJUST_DAILY_LIMIT: z.coerce.number().int().min(1).max(100_000).default(2000),
  /** ARCHA.35 web login (Log In With Telegram, OIDC): BotFather Client ID/Secret and the exact redirect URIs (comma separated). Any of the three unset = POST /v1/auth/oidc answers 503 NOT_CONFIGURED. */
  TG_OIDC_CLIENT_ID: z.string().min(1).max(64).optional(),
  TG_OIDC_CLIENT_SECRET: z.string().min(8).max(256).optional(),
  TG_OIDC_REDIRECT_URIS: z.string().min(1).max(2000).optional(),
  /** how long a web (OIDC) staff session lives */
  ADMIN_SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  PORT_API: z.coerce.number().int().min(1).max(65535).default(8030),
  INITDATA_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(86_400),
  SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(900),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const cfg = Env.parse(env);
  if (cfg.SESSION_KEY === cfg.BOT_TOKEN) throw new Error('SESSION_KEY must differ from BOT_TOKEN');
  return cfg;
}
