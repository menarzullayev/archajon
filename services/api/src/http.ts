import type { Context } from 'hono';
import type { z } from 'zod';
import type { Config } from './config.ts';
import type { Sql } from './db.ts';
import { ApiError } from './errors.ts';
import type { LedgerClient } from './ledger-client.ts';

export interface Deps {
  sql: Sql;
  config: Config;
  ledger: LedgerClient;
  /** set by createApp: is the maintenance switch on (cached 10 s) */
  maintenanceOn?: () => Promise<boolean>;
  /** set by createApp: is a kill switch on (core.feature_flags, cached 10 s) */
  featureOn?: (key: import('@archajon/shared').FeatureSwitch) => Promise<boolean>;
  /** Injectable clock (ms). Letters use the DB clock, not this one. */
  now: () => number;
  /** requests per 60 s window: any call, writes only, and /v1/auth per client IP. Tests lower them. */
  limits?: { perUser: number; writesPerUser: number; authPerIp: number };
  /** anonymous group secrets; absent when FIELD_KEYS / ANON_PEPPER are not configured (the routes then answer 404 FEATURE_OFF) */
  secrets?: ReturnType<typeof import('./secrets.ts').pgSecrets>;
  /** ARCHA.35: Telegram's token endpoint and key set for the web login; absent = POST /v1/auth/oidc answers 503 NOT_CONFIGURED. Tests inject fixtures. */
  oidc?: import('./oidc.ts').OidcPort;
  /** ARCHA.30: the services the admin actions reach (ledger: refunds, flags, promo, prices; bot: support tickets). Absent = those actions answer 503 NOT_CONFIGURED. */
  admin?: { ledger: import('./admin/ports.ts').LedgerAdmin; bot: import('./admin/ports.ts').BotAdmin };
  /** Onboarding v2: the bot's language of a person (asked at login while none is chosen, told when the Mini App chooses). Absent = the two are not linked. */
  botLanguage?: import('./admin/ports.ts').BotLanguage;
  /** idea 23: the person's stored card video (the prepared share of kind video) */
  botVideo?: import('./admin/ports.ts').BotVideo;
  /** Owner decision 32: Telegram profile photos of guessers. Absent = every avatar answers 404 (no photo). */
  avatars?: import('./avatars.ts').AvatarPort;
  /** decision 90: the export file to the person's bot chat. Absent = POST .../send answers 503. */
  documents?: import('./documents.ts').DocumentPort;
}
/** `gateOpen`: this caller has accepted the terms and declared an allowed age. False only on the few read-only routes the gate leaves open (GATE_OPEN_READ). */
export type AppEnv = { Variables: { userId: number; gateOpen: boolean; sessionJti: string | null } };
export type Ctx = Context<AppEnv>;

/** Parses and validates a JSON body. Zod details are never echoed to the client. */
export async function parseBody<S extends z.ZodType>(c: Ctx, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiError(400, 'INVALID_JSON');
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(400, 'INVALID_BODY');
  return r.data;
}

export function parseQuery<S extends z.ZodType>(c: Ctx, schema: S): z.infer<S> {
  const r = schema.safeParse(c.req.query());
  if (!r.success) throw new ApiError(400, 'INVALID_QUERY');
  return r.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function treeIdParam(c: Ctx, name = 'id'): string {
  const id = c.req.param(name) ?? '';
  if (!UUID.test(id)) throw new ApiError(400, 'INVALID_ID');
  return id.toLowerCase();
}
