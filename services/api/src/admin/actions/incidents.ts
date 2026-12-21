import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { defineAction } from '../types.ts';

/**
 * The owner alert incident center (decision 2/16 and 7/16 of 2026-12-21): list, one incident with its recent reports, and the three owner
 * actions. Owner only, server-side. The actions change only ops.incidents (the bot keeps sending what is due; "Hal qilindi" sends nothing).
 */
const row = (r: Record<string, unknown>) => ({
  id: Number(r['id']), fingerprint: r['fingerprint'], severity: r['severity'], service: r['service'], title: r['title'], state: r['state'],
  eventCount: r['event_count'], firstSeenAt: r['first_seen_at'], lastSeenAt: r['last_seen_at'], resolvedAt: r['resolved_at'],
  mutedUntil: r['muted_until'] ?? null, ackedAt: r['acked_at'] ?? null,
});
const mapErr = (e: unknown): never => {
  const code = (e as { code?: string } | null)?.code;
  if (code === 'AJ025') throw new ApiError(404, 'NOT_FOUND');
  if (code === 'AJ024') throw new ApiError(409, 'BAD_INCIDENT_STATE');
  throw e;
};

export const incidents = [
  defineAction({
    name: 'incidents.list', risk: 'low', roles: ['owner'], input: z.strictObject({ state: z.enum(['open', 'acknowledged', 'muted', 'resolved']).optional(), limit: z.number().int().min(1).max(200).default(50) }),
    async run(c, i) {
      const rows = await c.sql`select * from ops.incident_list(${i.state ?? null}, ${i.limit})`;
      return { incidents: rows.map((r) => row(r)) };
    },
  }),
  defineAction({
    name: 'incidents.get', risk: 'low', roles: ['owner'], input: z.strictObject({ id: z.number().int().positive() }),
    async run(c, i) {
      const [r] = await c.sql`select * from ops.incident_get(${i.id})`;
      if (!r) throw new ApiError(404, 'NOT_FOUND');
      return { ...row(r), detail: r['detail'], lastSentAt: r['last_sent_at'], recent: r['recent'] };
    },
  }),
  defineAction({
    name: 'incidents.ack', risk: 'low', roles: ['owner'],
    input: z.strictObject({ id: z.number().int().positive(), action: z.enum(['seen', 'mute', 'resolve']), hours: z.number().int().min(1).max(168).default(1) }),
    target: (i) => ['incident', String(i.id)],
    async run(c, i) {
      try {
        const [r] = await c.sql`select ops.incident_ack(${i.id}, ${i.action}, ${c.actor.userId}, ${i.hours}) as state`;
        return { state: r?.['state'] };
      } catch (e) { return mapErr(e); }
    },
  }),
];
