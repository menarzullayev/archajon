import { z } from 'zod';
import { ApiError } from '../../errors.ts';
import { defineAction } from '../types.ts';

const Id = z.strictObject({ id: z.number().int().positive() });

export const content = [
  defineAction({
    name: 'content.reports_list', risk: 'low', roles: ['owner', 'moderator', 'support', 'viewer'],
    input: z.strictObject({ status: z.enum(['new', 'reviewed', 'fixed', 'dismissed']).default('new'), limit: z.number().int().min(1).max(100).default(50) }),
    async run(c, i) {
      const rows = await c.sql`select id, target_kind, question_id, text_key, job_id, lang, reason, left(comment, 120) as comment, status, created_at from core.content_reports where status = ${i.status} order by id limit ${i.limit}`;
      return { reports: rows.map((r) => ({ id: r.id, targetKind: r.target_kind, questionId: r.question_id, textKey: r.text_key, jobId: r.job_id, lang: r.lang, reason: r.reason, comment: r.comment, status: r.status, createdAt: r.created_at })) };
    },
  }),
  defineAction({
    name: 'content.report_status', risk: 'medium', roles: ['owner', 'moderator'],
    input: z.strictObject({ id: z.number().int().positive(), status: z.enum(['reviewed', 'fixed', 'dismissed']) }), target: (i) => ['content_report', String(i.id)],
    async run(c, i) {
      const r = await c.sql`update core.content_reports set status = ${i.status} where id = ${i.id} and status in ('new', 'reviewed') returning id`;
      if (r.length === 0) throw new ApiError(404, 'NOT_FOUND');   // unknown, or already closed (fixed/dismissed are final)
      return { id: i.id, status: i.status };
    },
  }),
  // a question that trees already use cannot be deleted (foreign key): "hide" stops it being offered, and that is also what "delete" means here
  defineAction({
    name: 'content.question_hide', risk: 'medium', roles: ['owner', 'moderator'], input: Id, target: (i) => ['question', String(i.id)],
    async run(c, i) {
      const r = await c.sql`update core.questions set active = false where id = ${i.id} returning id`;
      if (r.length === 0) throw new ApiError(404, 'NOT_FOUND');
      return { id: i.id, active: false };
    },
  }),
  defineAction({
    name: 'content.question_restore', risk: 'medium', roles: ['owner', 'moderator'], input: Id, target: (i) => ['question', String(i.id)],
    async run(c, i) {
      const r = await c.sql`update core.questions set active = true where id = ${i.id} returning id`;
      if (r.length === 0) throw new ApiError(404, 'NOT_FOUND');
      return { id: i.id, active: true };
    },
  }),
  defineAction({
    name: 'content.blocklist_list', risk: 'low', roles: ['owner', 'moderator', 'support', 'viewer'], input: z.strictObject({}),
    async run(c) {
      const rows = await c.sql`select id, pattern, kind, lang, severity, active from core.text_blocklist order by id`;
      return { rules: rows.map((r) => ({ id: r.id, pattern: r.pattern, kind: r.kind, lang: r.lang, severity: r.severity, active: r.active })) };
    },
  }),
  defineAction({
    name: 'content.blocklist_add', risk: 'medium', roles: ['owner', 'moderator'],
    input: z.strictObject({ pattern: z.string().trim().min(1).max(200), kind: z.enum(['word', 'regex', 'url']), lang: z.string().regex(/^[a-z]{2,3}$/).nullable().default(null), severity: z.enum(['block', 'review']).default('block') })
      .refine((r) => { if (r.kind !== 'regex') return true; try { new RegExp(r.pattern); return true; } catch { return false; } }),
    target: (i) => ['blocklist', i.pattern.slice(0, 40)],
    async run(c, i) {
      // the table's UNIQUE (kind, pattern, lang) does not see two NULL languages as equal, so "the same rule again" is looked up here
      const [same] = await c.sql<{ id: number }[]>`select id from core.text_blocklist where kind = ${i.kind} and pattern = ${i.pattern} and lang is not distinct from ${i.lang} limit 1`;
      if (same) {
        await c.sql`update core.text_blocklist set active = true, severity = ${i.severity} where id = ${same.id}`;
        return { id: same.id };
      }
      const [r] = await c.sql<{ id: number }[]>`insert into core.text_blocklist(pattern, kind, lang, severity) values (${i.pattern}, ${i.kind}, ${i.lang}, ${i.severity}) returning id`;
      return { id: r!.id };
    },
  }),
  defineAction({
    name: 'content.blocklist_toggle', risk: 'medium', roles: ['owner', 'moderator'], input: z.strictObject({ id: z.number().int().positive(), active: z.boolean() }), target: (i) => ['blocklist', String(i.id)],
    async run(c, i) {
      const r = await c.sql`update core.text_blocklist set active = ${i.active} where id = ${i.id} returning id`;
      if (r.length === 0) throw new ApiError(404, 'NOT_FOUND');
      return { id: i.id, active: i.active };
    },
  }),
  defineAction({
    name: 'content.legal_list', risk: 'low', roles: ['owner', 'moderator', 'support', 'viewer', 'finance'], input: z.strictObject({}),
    async run(c) {
      const rows = await c.sql`select id, kind, version, lang, jurisdiction, url, effective_at, retired_at from core.legal_documents order by kind, lang, effective_at desc, id desc limit 200`;
      return { documents: rows.map((r) => ({ id: r.id, kind: r.kind, version: r.version, lang: r.lang, jurisdiction: r.jurisdiction, url: r.url, effectiveAt: r.effective_at, retiredAt: r.retired_at })) };
    },
  }),
  // a new version of terms / privacy / children policy: users who accepted the old one are asked again by the Mini App (user_consents keeps the document id)
  defineAction({
    name: 'content.legal_publish', risk: 'high', roles: ['owner'],
    input: z.strictObject({
      kind: z.enum(['terms', 'privacy', 'children']), version: z.string().trim().min(1).max(32), lang: z.string().regex(/^[a-z]{2,3}(_[a-z0-9]{2,8})?$/),
      jurisdiction: z.string().regex(/^(\*|[A-Z]{2})$/).default('*'), url: z.string().url().startsWith('https://'), effectiveAt: z.iso.datetime(),
    }),
    target: (i) => ['legal_document', `${i.kind}:${i.lang}:${i.version}`],
    async run(c, i) {
      const [d] = await c.sql<{ id: number }[]>`
        insert into core.legal_documents(kind, version, lang, jurisdiction, url, effective_at) values (${i.kind}, ${i.version}, ${i.lang}, ${i.jurisdiction}, ${i.url}, ${i.effectiveAt}) returning id`;
      await c.sql`update core.legal_documents set retired_at = ${i.effectiveAt} where kind = ${i.kind} and lang = ${i.lang} and jurisdiction = ${i.jurisdiction} and id <> ${d!.id} and retired_at is null and effective_at < ${i.effectiveAt}`;
      return { id: d!.id };
    },
  }),
];
