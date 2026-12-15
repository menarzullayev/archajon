import type { z } from 'zod';
import type { Sql } from '../db.ts';
import type { Deps } from '../http.ts';

/** ARCHA.30. `finance` is new (migration 0026); the other four existed in core.admin_users. */
export const ADMIN_ROLES = ['owner', 'moderator', 'support', 'viewer', 'finance'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
/** low = read, medium = reason (+ one click in the bot), high = reason + two-step confirmation inside 5 minutes. */
export type Risk = 'low' | 'medium' | 'high';
/** Who is asking: the web panel's session, or the owner's bot (HMAC channel, owner role only). */
export type Via = 'session' | 'bot';
export type ViewKind = 'user_card' | 'support_ticket' | 'closed_letter' | 'letter_media';

export interface AdminCtx {
  /** the transaction of this action: the effect, the audit row and the view log commit together or not at all */
  sql: Sql;
  deps: Deps;
  actor: { userId: number; role: AdminRole };
  via: Via;
  reason: string | null;
  trace: string | null;
  /** the confirmation token this run was released with (high risk), usable as an idempotency key */
  token: string | null;
  /** extra facts for the audit row (never text the person wrote) */
  audit: Record<string, unknown>;
  /** immutable "who looked at what, when, why": every action that shows private data calls it BEFORE returning the data */
  viewLog(kind: ViewKind, targetKind: string, targetId: string): Promise<void>;
  /** counts n uses against a limit; over the limit the owners are alerted and the action is refused (nothing is counted for a refused action) */
  limit(key: string, windowSeconds: number, max: number, n?: number): Promise<void>;
}

export interface AdminAction<S extends z.ZodType = z.ZodType> {
  name: string;
  risk: Risk;
  roles: readonly AdminRole[];
  input: S;
  /** what the action touches, for the audit row */
  target?(i: z.infer<S>): [kind: string, id: string];
  /** the data class this action SHOWS (personal data, support text, closed letters): needs a reason and a view-log row */
  reveals?: ViewKind;
  run(ctx: AdminCtx, input: z.infer<S>): Promise<unknown>;
}
export const defineAction = <S extends z.ZodType>(a: AdminAction<S>): AdminAction => a as unknown as AdminAction;

export interface AdminRequest {
  name?: string | undefined;
  input?: unknown;
  reason?: string | undefined;
  /** release a prepared (pending) action */
  confirm?: string | undefined;
  /** medium risk: ask for a confirmation token instead of running at once (the bot always does) */
  prepare?: boolean | undefined;
  /** drop a pending action */
  cancel?: string | undefined;
  trace?: string | undefined;
}
export type AdminResponse =
  | { status: 'done'; action: string; result: unknown }
  | { status: 'pending'; token: string; expiresAt: string; action: string; risk: Risk; preview: unknown }
  | { status: 'cancelled' };

export type { Sql };
