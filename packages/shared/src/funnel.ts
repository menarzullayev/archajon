import { z } from 'zod';
import { LANGS } from './i18n/index.js';

/**
 * ARCHA.32 funnel events. They carry NO personal data: the services send an anonymised id (HMAC with ANON_PEPPER), the event
 * name and these props only. The stored analytics name is `<name>.v<N>` (see funnelEventName): a breaking change is a NEW version,
 * like the outbox topics (docs/shared/funnel.schema.json is the committed snapshot).
 */
export const FUNNEL_VERSION = 1;
export const FunnelEvents = {
  start_pressed: z.strictObject({ source: z.enum(['plain', 'deep_link', 'referral']) }),
  language_changed: z.strictObject({ lang: z.enum(LANGS) }),
  miniapp_opened: z.strictObject({}),
  consent_given: z.strictObject({ kind: z.enum(['terms', 'privacy', 'marketing']) }),
  age_band: z.strictObject({ band: z.enum(['under13', '13_15', '16_17', '18plus']) }),   // the same values as core.users.age_band
  tree_created: z.strictObject({}),
  first_share: z.strictObject({}),
  notifications_opt_out: z.strictObject({}),
} as const;
export type FunnelEventName = keyof typeof FunnelEvents;
export type FunnelProps<T extends FunnelEventName> = z.infer<(typeof FunnelEvents)[T]>;
export const FUNNEL_EVENT_NAMES = Object.keys(FunnelEvents) as FunnelEventName[];
export const funnelEventName = (n: FunnelEventName): string => `${n}.v${FUNNEL_VERSION}`;
