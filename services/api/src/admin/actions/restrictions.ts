import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { defineAction } from '../types.ts';

// ARCHA.64 request (2026-12-21): restrict a piece of content in one country. Rows are never deleted: lifting sets lifted_at.
export const RESTRICTION_KINDS = ['design', 'gift', 'question', 'season', 'topic'] as const;

const Restriction = z.strictObject({
  targetKind: z.enum(RESTRICTION_KINDS),
  targetId: z.string().trim().min(1).max(64),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  reason: z.string().trim().min(3).max(300).optional(),
  restricted: z.boolean(),
});

export const restrictions = [
  defineAction({
    name: 'content.restriction_set', risk: 'medium', roles: ['owner', 'moderator'], input: Restriction,
    target: (i) => ['content_restriction', `${i.targetKind}:${i.targetId}:${i.countryCode}`],
    async run(c, i) {
      if (i.restricted) {
        await c.sql`insert into core.content_restrictions(target_kind, target_id, country_code, reason, lifted_at)
          values (${i.targetKind}, ${i.targetId}, ${i.countryCode}, ${i.reason ?? null}, null)
          on conflict (target_kind, target_id, country_code) do update set reason = coalesce(excluded.reason, core.content_restrictions.reason), lifted_at = null`;
      } else {
        const r = await c.sql`update core.content_restrictions set lifted_at = now() where target_kind = ${i.targetKind} and target_id = ${i.targetId} and country_code = ${i.countryCode} and lifted_at is null returning id`;
        if (r.length === 0) throw new ApiError(404, 'NOT_FOUND');
      }
      return { targetKind: i.targetKind, targetId: i.targetId, countryCode: i.countryCode, restricted: i.restricted };
    },
  }),
  defineAction({
    name: 'content.restriction_list', risk: 'low', roles: ['owner', 'moderator', 'support', 'viewer'],
    input: z.strictObject({ targetKind: z.enum(RESTRICTION_KINDS).optional(), limit: z.number().int().min(1).max(100).default(50) }),
    async run(c, i) {
      const rows = await c.sql`select target_kind, target_id, country_code, reason, lifted_at, (lifted_at is null) as active
        from core.content_restrictions ${i.targetKind ? c.sql`where target_kind = ${i.targetKind}` : c.sql``}
        order by id desc limit ${i.limit}`;
      return { restrictions: rows.map((r) => ({ targetKind: r.target_kind, targetId: r.target_id, countryCode: r.country_code, reason: r.reason, active: r.active })) };
    },
  }),
];

// ARCHA.64 request: answer stats of the built-in questions, for admins only (the public picker never shows correctness)
export const questionStats = [
  defineAction({
    name: 'content.question_stats', risk: 'low', roles: ['owner', 'moderator', 'support', 'viewer'],
    input: z.strictObject({ limit: z.number().int().min(1).max(100).default(50) }),
    async run(c, i) {
      const rows = await c.sql`select q.id, left(q.body, 120) as body, coalesce(s.shown, 0)::int as shown, coalesce(s.correct, 0)::int as correct,
          round(s.correct::numeric / nullif(s.shown, 0), 3)::float8 as correct_rate
        from core.questions q left join core.question_stats s on s.question_id = q.id
        where q.author_id is null order by coalesce(s.shown, 0) desc, q.id limit ${i.limit}`;
      return { questions: rows.map((r) => ({ id: r.id, body: r.body, shown: r.shown, correct: r.correct, correctRate: r.correct_rate })) };
    },
  }),
];
