import type { Sql } from 'postgres';
import { decryptField, encryptField, type KeyRing } from '@archajon/shared';

/** Max characters of one support message (bot.support_messages.body check). */
export const SUPPORT_MAX_CHARS = 2000;
const STEP = 'support:payment';
const PENDING_WINDOW_MINUTES = 30;

export interface SupportPort {
  /** The next private text message of this user becomes a support message. */
  begin(userId: number): Promise<void>;
  /** True while the user is in the "write your problem" step (expires after 30 minutes). */
  pending(userId: number): Promise<boolean>;
  cancel(userId: number): Promise<boolean>;
  /** Stores the message encrypted. Returns the ticket id, or null when the user hit the hourly limit. */
  submit(userId: number, text: string): Promise<number | null>;
}

/** Support messages are private text: only AES-GCM ciphertext (`body_enc`) and the key id reach the database. */
export function pgSupport(sql: Sql, ring: KeyRing) {
  const aad = (ticketId: number | string) => `bot.support_messages:${ticketId}`;
  return {
    async begin(userId: number) {
      await sql`insert into bot.user_state(user_id, step, updated_at) values (${userId}, ${STEP}, now())
                on conflict (user_id) do update set step = ${STEP}, updated_at = now()`;
    },
    async pending(userId: number) {
      const [r] = await sql`select 1 from bot.user_state where user_id = ${userId} and step = ${STEP} and updated_at > now() - make_interval(mins => ${PENDING_WINDOW_MINUTES})`;
      return !!r;
    },
    async cancel(userId: number) {
      const r = await sql`update bot.user_state set step = null, updated_at = now() where user_id = ${userId} and step = ${STEP} returning 1`;
      return r.length > 0;
    },
    async submit(userId: number, text: string) {
      if (text.length < 1 || text.length > SUPPORT_MAX_CHARS) throw new Error('support message length out of range');
      return sql.begin(async (tx) => {
        const [allowed] = await tx<{ ok: boolean }[]>`select bot.hit_rate_limit(${`support:${userId}`}, 3600, 5) as ok`;
        if (!allowed!.ok) return null;
        // a user's open payment ticket of the last 7 days collects follow-ups; otherwise a new ticket starts
        const [open] = await tx<{ id: number }[]>`select id from bot.support_tickets where user_id = ${userId} and topic = 'payment' and status <> 'closed' and created_at > now() - interval '7 days' order by id desc limit 1`;
        const ticketId = open?.id ?? (await tx<{ id: number }[]>`insert into bot.support_tickets(user_id, topic) values (${userId}, 'payment') returning id`)[0]!.id;
        const { enc, keyId } = encryptField(ring, text, aad(ticketId));
        await tx`insert into bot.support_messages(ticket_id, author, body_enc, key_id) values (${ticketId}, 'user', ${enc}, ${keyId})`;
        await tx`update bot.support_tickets set updated_at = now(), status = 'open' where id = ${ticketId}`;
        await tx`update bot.user_state set step = null, updated_at = now() where user_id = ${userId} and step = ${STEP}`;
        return ticketId;
      });
    },
    /** For staff tooling: the readable conversation (rows written before encryption existed are returned as stored). */
    async messages(ticketId: number) {
      const rows = await sql<{ author: string; body: string | null; body_enc: Buffer | null; key_id: number | null; at: Date }[]>`
        select author, body, body_enc, key_id, at from bot.support_messages where ticket_id = ${ticketId} order by id`;
      return rows.map((r) => ({ author: r.author, at: r.at, body: r.body_enc && r.key_id ? decryptField(ring, r.body_enc, r.key_id, aad(ticketId)) : (r.body ?? '') }));
    },
  } satisfies SupportPort & { messages(ticketId: number): Promise<{ author: string; at: Date; body: string }[]> };
}
