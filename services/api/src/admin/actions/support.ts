import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { defineAction, type AdminCtx } from '../types.ts';

const B = (c: AdminCtx) => {
  const b = c.deps.admin?.bot;
  if (!b) throw new ApiError(503, 'NOT_CONFIGURED');
  return b;
};
const Ticket = z.strictObject({ ticketId: z.number().int().positive() });
const target = (i: { ticketId: number }): [string, string] => ['support_ticket', String(i.ticketId)];

export const support = [
  // metadata only: who (id), what topic, when. Never the text.
  defineAction({
    name: 'support.tickets_list', risk: 'low', roles: ['owner', 'support'], input: z.strictObject({ status: z.enum(['open', 'answered', 'closed']).default('open') }),
    async run(c, i) { return { tickets: await B(c).tickets(i.status) }; },
  }),
  // the decrypted conversation: explicit "show", a reason, and an immutable view-log row written first
  defineAction({
    name: 'support.ticket_show', risk: 'medium', roles: ['owner', 'support'], input: Ticket, target, reveals: 'support_ticket',
    async run(c, i) {
      await c.viewLog('support_ticket', 'support_ticket', String(i.ticketId));
      const t = await B(c).ticket(i.ticketId);
      if (!t) throw new ApiError(404, 'NOT_FOUND');
      return t;
    },
  }),
  // the answer reaches the user through the bot (it holds the chat); the text itself is never written to the audit log
  defineAction({
    name: 'support.reply', risk: 'medium', roles: ['owner', 'support'], input: z.strictObject({ ticketId: z.number().int().positive(), text: z.string().trim().min(1).max(1500) }), target,
    async run(c, i) {
      const r = await B(c).reply(i.ticketId, i.text, c.actor.userId);
      c.audit['chars'] = i.text.length;
      return r;
    },
  }),
  // links /paysupport's ticket to the charge it is about, so the refund decision sees both
  defineAction({
    name: 'support.link_charge', risk: 'medium', roles: ['owner', 'support'], input: z.strictObject({ ticketId: z.number().int().positive(), chargeId: z.string().trim().min(1).max(200) }), target,
    async run(c, i) { c.audit['chargeId'] = i.chargeId; return B(c).linkCharge(i.ticketId, i.chargeId); },
  }),
  defineAction({
    name: 'support.close', risk: 'medium', roles: ['owner', 'support'], input: Ticket, target,
    async run(c, i) { return B(c).close(i.ticketId); },
  }),
];
