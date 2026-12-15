import { z } from 'zod';
import { DAILY_TASK_CODES } from '@archajon/shared';
import { ApiError } from '../../errors.ts';
import { defineAction } from '../types.ts';

/**
 * The ONLY app_config keys the tools may change (ARCHA.30: whitelisted, two steps). Never a secret: the table itself refuses key names that look like one.
 * The retention keys are the ones the worker reads for its purge windows.
 */
export const ADMIN_CONFIG_KEYS = {
  'ui.maintenance': z.boolean(),
  'support.hours': z.strictObject({ tz: z.string().min(1).max(64), days: z.array(z.number().int().min(0).max(6)).max(7), from: z.string().regex(/^\d{2}:\d{2}$/), to: z.string().regex(/^\d{2}:\d{2}$/) }),
  // ARCHA.51c: the daily gift and tasks. Bounds keep every grant under the ledger's backstop earn limits (0037): gift <= 5 + 7, task <= 2.
  'retention.daily': z.strictObject({
    enabled: z.boolean(),
    gift: z.strictObject({ points: z.number().int().min(1).max(5), milestones: z.record(z.string().regex(/^[1-9]\d{0,2}$/), z.number().int().min(1).max(7)), cycle_days: z.number().int().min(7).max(365), require_tree: z.boolean() }),
    tasks: z.strictObject({
      points: z.number().int().min(1).max(2),
      targets: z.strictObject(Object.fromEntries(DAILY_TASK_CODES.map((c) => [c, z.number().int().min(1).max(10)])) as Record<(typeof DAILY_TASK_CODES)[number], z.ZodNumber>),
    }),
  }),
  'retention.analytics_events_days': z.number().int().min(30).max(365),
  'retention.notifications_days': z.number().int().min(7).max(365),
  'retention.tree_events_days': z.number().int().min(30).max(365),
  'retention.outbox_days': z.number().int().min(7).max(365),
} as const;
const ConfigKey = z.enum(Object.keys(ADMIN_CONFIG_KEYS) as [keyof typeof ADMIN_CONFIG_KEYS, ...(keyof typeof ADMIN_CONFIG_KEYS)[]]);

export const system = [
  defineAction({
    name: 'system.status', risk: 'low', roles: ['owner', 'moderator', 'support', 'viewer', 'finance'], input: z.strictObject({}),
    async run(c) {
      const schedules = await c.sql`select * from core.admin_schedules()`;
      const backups = await c.sql`select * from core.admin_backup_status()`;
      const a = c.deps.admin;
      const [ledger, bot] = await Promise.all([a?.ledger.health().catch(() => false) ?? false, a?.bot.health().catch(() => false) ?? false]);
      return {
        services: { api: true, ledger, bot },
        schedules: schedules.map((s) => ({ name: s.name, cron: s.cron, enabled: s.enabled, nextRunAt: s.next_run_at, lastRunAt: s.last_run_at, lastStatus: s.last_status, lastError: s.last_error, runCount: Number(s.run_count), failCount: Number(s.fail_count) })),
        failedSchedules: schedules.filter((s) => s.last_status === 'failed').map((s) => s.name),
        backups: backups.map((b) => ({ kind: b.kind, lastOkAt: b.last_ok_at, lastRunAt: b.last_run_at, failures7d: b.failures_7d })),
      };
    },
  }),
  defineAction({
    name: 'system.flags_list', risk: 'low', roles: ['owner', 'moderator', 'support', 'viewer', 'finance'], input: z.strictObject({}),
    async run(c) {
      const rows = await c.sql`select key, enabled, rollout_percent, updated_at from core.feature_flags order by key`;
      return { flags: rows.map((f) => ({ key: f.key, enabled: f.enabled, rolloutPercent: f.rollout_percent, updatedAt: f.updated_at })) };
    },
  }),
  defineAction({
    name: 'system.flag_set', risk: 'medium', roles: ['owner'],
    input: z.strictObject({ key: z.string().regex(/^[a-z0-9_]{2,48}$/), enabled: z.boolean(), rolloutPercent: z.number().int().min(0).max(100).optional() }), target: (i) => ['feature_flag', i.key],
    async run(c, i) {
      const r = await c.sql`update core.feature_flags set enabled = ${i.enabled}, rollout_percent = coalesce(${i.rolloutPercent ?? null}, rollout_percent), updated_at = now(), updated_by = ${c.actor.userId} where key = ${i.key} returning key`;
      if (r.length === 0) throw new ApiError(404, 'NOT_FOUND');   // flags are created by a migration, not from a chat
      return { key: i.key, enabled: i.enabled };
    },
  }),
  defineAction({
    name: 'system.config_list', risk: 'low', roles: ['owner', 'viewer'], input: z.strictObject({}),
    async run(c) {
      const rows = await c.sql`select key, value, version, updated_at from core.app_config where scope = 'global' and key = any(${Object.keys(ADMIN_CONFIG_KEYS)}) order by key`;
      return { config: rows.map((r) => ({ key: r.key, value: r.value, version: r.version, updatedAt: r.updated_at })), allowedKeys: Object.keys(ADMIN_CONFIG_KEYS) };
    },
  }),
  defineAction({
    name: 'system.config_set', risk: 'high', roles: ['owner'], input: z.strictObject({ key: ConfigKey, value: z.unknown() }), target: (i) => ['app_config', i.key],
    async run(c, i) {
      const v = ADMIN_CONFIG_KEYS[i.key].safeParse(i.value);
      if (!v.success) throw new ApiError(400, 'INVALID_BODY');
      await c.sql`insert into core.app_config(key, value, updated_by) values (${i.key}, ${c.sql.json(v.data as never)}, ${c.actor.userId})
                  on conflict (key, scope, scope_value) do update set value = excluded.value, updated_by = excluded.updated_by`;   // core.app_config_audit keeps the history
      return { key: i.key };
    },
  }),
];
