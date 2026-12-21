import type { Sql } from 'postgres';
import { decryptField, encryptField, type KeyRing } from '@archajon/shared';

/** Max characters of one support message (bot.support_messages.body check). */
export const SUPPORT_MAX_CHARS = 2000;
/** W4: one intake, two topics. /paysupport = payment (support:payment), /feedback = other (support:feedback). */
const STEPS = { payment: 'support:payment', feedback: 'support:feedback' } as const;
const TOPIC = { 'support:payment': 'payment', 'support:feedback': 'other' } as const;
export type SupportTopic = keyof typeof STEPS;
const PENDING_WINDOW_MINUTES = 30;

export interface SupportPort {
  /** The next private text message of this user becomes a support message. B6: one open intake per person, so this closes the other one; returns the topic that was open (null when none, or it had expired). */
  begin(userId: number, topic?: SupportTopic): Promise<SupportTopic | null>;
  /** True while the user is in the "write your problem" step (expires after 30 minutes). */
  pending(userId: number): Promise<boolean>;
  cancel(userId: number): Promise<boolean>;
  /** Stores the message encrypted. Returns the ticket id, or null when the user hit the hourly limit. */
  submit(userId: number, text: string): Promise<number | null>;
}

/** Support messages are private text: only AES-GCM ciphertext (`body_enc`) and the key id reach the database. */
export function pgSupport(sql: Sql, ring: KeyRing) {
  const aad = (ticketId: number | string) => `bot.support_messages:${ticketId}`;
  const readThread = async (ticketId: number) => {
      const rows = await sql<{ author: string; body: string | null; body_enc: Buffer | null; key_id: number | null; at: Date }[]>`
        select author, body, body_enc, key_id, at from bot.support_messages where ticket_id = ${ticketId} order by id`;
      return rows.map((r) => ({ author: r.author, at: r.at, body: r.body_enc && r.key_id ? decryptField(ring, r.body_enc, r.key_id, aad(ticketId)) : (r.body ?? '') }));
  };
  return {
    async begin(userId: number, topic: SupportTopic = 'payment') {
      const step = STEPS[topic];
      return sql.begin(async (tx) => {
        const [prev] = await tx<{ step: string | null; fresh: boolean }[]>`select step, updated_at > now() - make_interval(mins => ${PENDING_WINDOW_MINUTES}) as fresh from bot.user_state where user_id = ${userId} for update`;
        await tx`insert into bot.user_state(user_id, step, updated_at) values (${userId}, ${step}, now())
                 on conflict (user_id) do update set step = ${step}, updated_at = now()`;
        if (!prev?.fresh || (prev.step !== STEPS.payment && prev.step !== STEPS.feedback)) return null;
        return prev.step === STEPS.feedback ? 'feedback' : 'payment';
      });
    },
    async pending(userId: number) {
      const [r] = await sql`select 1 from bot.user_state where user_id = ${userId} and step in (${STEPS.payment}, ${STEPS.feedback}) and updated_at > now() - make_interval(mins => ${PENDING_WINDOW_MINUTES})`;
      return !!r;
    },
    async cancel(userId: number) {
      const r = await sql`update bot.user_state set step = null, updated_at = now() where user_id = ${userId} and step in (${STEPS.payment}, ${STEPS.feedback}) returning 1`;
      return r.length > 0;
    },
    async submit(userId: number, text: string) {
      if (text.length < 1 || text.length > SUPPORT_MAX_CHARS) throw new Error('support message length out of range');
      return sql.begin(async (tx) => {
        const [st] = await tx<{ step: string | null }[]>`select step from bot.user_state where user_id = ${userId} for update`;
        const topic = TOPIC[st?.step as keyof typeof TOPIC] ?? 'payment';
        // 5 messages an hour per topic (a feedback flood cannot lock a person out of payment help)
        const [allowed] = await tx<{ ok: boolean }[]>`select bot.hit_rate_limit(${topic !== 'other' ? `support:${userId}` : `feedback:${userId}`}, 3600, 5) as ok`;
        if (!allowed!.ok) return null;
        // a user's open ticket of the same topic from the last 7 days collects follow-ups; otherwise a new ticket starts
        const [open] = await tx<{ id: number }[]>`select id from bot.support_tickets where user_id = ${userId} and topic = ${topic} and status <> 'closed' and created_at > now() - interval '7 days' order by id desc limit 1`;
        const ticketId = open?.id ?? (await tx<{ id: number }[]>`insert into bot.support_tickets(user_id, topic) values (${userId}, ${topic}) returning id`)[0]!.id;
        const { enc, keyId } = encryptField(ring, text, aad(ticketId));
        await tx`insert into bot.support_messages(ticket_id, author, body_enc, key_id) values (${ticketId}, 'user', ${enc}, ${keyId})`;
        await tx`update bot.support_tickets set updated_at = now(), status = 'open' where id = ${ticketId}`;
        await tx`update bot.user_state set step = null, updated_at = now() where user_id = ${userId} and step in (${STEPS.payment}, ${STEPS.feedback})`;
        return ticketId;
      });
    },
    /** ARCHA.30: staff side. Tickets without their text (list), one ticket with the decrypted thread, the staff's answer, closing, and the charge a ticket is about. */
    async list(status: string) {
      const rows = await sql<{ id: number; user_id: number; topic: string; status: string; charge_id: string | null; updated_at: Date; n: number }[]>`
        select t.id, t.user_id, t.topic, t.status, t.charge_id, t.updated_at, (select count(*)::int from bot.support_messages m where m.ticket_id = t.id) as n
        from bot.support_tickets t where t.status = ${status} order by t.updated_at desc limit 50`;
      return rows.map((r) => ({ id: Number(r.id), userId: Number(r.user_id), topic: r.topic, status: r.status, chargeId: r.charge_id, messages: r.n, updatedAt: r.updated_at.toISOString() }));
    },
    async ticket(ticketId: number) {
      const [t] = await sql<{ id: number; user_id: number; topic: string; status: string; charge_id: string | null; updated_at: Date }[]>`select id, user_id, topic, status, charge_id, updated_at from bot.support_tickets where id = ${ticketId}`;
      if (!t) return null;
      const thread = (await readThread(ticketId)).map((m) => ({ author: m.author as 'user' | 'staff', at: m.at.toISOString(), body: m.body }));
      return { id: Number(t.id), userId: Number(t.user_id), topic: t.topic, status: t.status, chargeId: t.charge_id, messages: thread.length, updatedAt: t.updated_at.toISOString(), thread };
    },
    /** Stores the staff's answer (encrypted like the user's text) and marks the ticket answered. Returns the user to write to, or null when there is no such ticket. */
    async staffReply(ticketId: number, text: string): Promise<number | null> {
      if (text.length < 1 || text.length > SUPPORT_MAX_CHARS) throw new Error('support message length out of range');
      return sql.begin(async (tx) => {
        const [t] = await tx<{ user_id: number }[]>`select user_id from bot.support_tickets where id = ${ticketId} for update`;
        if (!t) return null;
        const { enc, keyId } = encryptField(ring, text, aad(Number(ticketId)));
        await tx`insert into bot.support_messages(ticket_id, author, body_enc, key_id) values (${ticketId}, 'staff', ${enc}, ${keyId})`;
        await tx`update bot.support_tickets set status = 'answered', updated_at = now() where id = ${ticketId}`;
        return Number(t.user_id);
      });
    },
    async close(ticketId: number) { return (await sql`update bot.support_tickets set status = 'closed', updated_at = now() where id = ${ticketId} returning 1`).length > 0; },
    async linkCharge(ticketId: number, chargeId: string) { return (await sql`update bot.support_tickets set charge_id = ${chargeId}, updated_at = now() where id = ${ticketId} returning 1`).length > 0; },
    /** For staff tooling: the readable conversation (rows written before encryption existed are returned as stored). */
    messages: readThread,
  } satisfies SupportPort & Record<string, unknown>;
}

export type SupportStaff = Pick<ReturnType<typeof pgSupport>, 'list' | 'ticket' | 'staffReply' | 'close' | 'linkCharge'>;
