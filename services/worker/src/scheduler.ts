import type postgres from 'postgres';
import type { KeyRing } from '@archajon/shared';
import { nextRun } from './cron.js';
import { buildExports, expireExports } from './exports.js';
import { scanLetterMedia, telegramFiles } from './media-scan.js';
import { alertOwner, resolveOwnerAlert } from './alerts.js';
import { SCHEDULE_LABELS } from '@archajon/shared/incidents';
import { reconcileTelegram } from './reconcile-telegram.js';
import { payRewards, type LedgerCredit } from './rewards.js';
import { sweepExpiredFiles } from './files-sweep.js';
import { purge, windowDays } from './retention.js';
import { refreshRates } from './rates.js';
import { scanPendingInputs, type ScanOptions } from './scan.js';

/**
 * Runs the maintenance schedules stored in jobs.schedules. The database hands each due schedule to exactly one worker
 * (jobs.claim_schedule); this module runs the matching handler and reports back with the next tick.
 * Maintenance functions of other schemas are called through a MaintenancePort that connects with THAT schema's own role
 * (the worker never gets a role that can read another schema's tables).
 */
export type Schema = 'core' | 'analytics' | 'ledger' | 'bot' | 'jobs';
export interface MaintenancePort {
  query(schema: Schema, statement: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  /** One transaction on that schema's role (outbox batches need claim + ack to commit together). */
  tx<T>(schema: Schema, fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>): Promise<T>;
}

/** Either one SQL statement of a schema, or code that needs more than SQL (files, Telegram, the antivirus). */
export type Handler = { schema: Schema; statement: string } | { run: (c: HandlerCtx) => Promise<unknown> };
export interface HandlerCtx {
  port: MaintenancePort; sql: postgres.Sql; mediaDir: string; log: (m: string) => void;
  ring?: KeyRing | undefined; botToken?: string | undefined; ownerChatId?: number | undefined; credit?: LedgerCredit | undefined; engine?: ScanOptions['engine']; fetch?: typeof fetch;
}

/** The leaderboard refresh's own statement limit (see its handler). */
export const LEADERBOARD_REFRESH_TIMEOUT = '120s';

/** schedule name -> the one SQL statement that does the work. Names must match the rows seeded by migration 0013. */
export const HANDLERS: Record<string, Handler> = {
  'core.purge_expired': { schema: 'core', statement: 'select * from core.purge_expired()' },
  // the owner's daily report is computed once a day into a snapshot (0088): the scan takes minutes on prod, so its own timeout is set in the transaction
  'core.refresh_daily_report': { run: (c) => c.port.tx('core', async (q) => { await q("set local statement_timeout = '600s'"); return q('select core.refresh_daily_report()'); }) },
  // 2026-12-21: at 1M answers the full refresh takes ~20 s, longer than the core role's 15 s statement_timeout (0016), so it failed every
  // run and the boards went stale. Only this statement gets a longer limit, inside its own transaction; the role default is unchanged.
  'core.refresh_leaderboard': {
    run: (c) => c.port.tx('core', async (q) => { await q(`set local statement_timeout = '${LEADERBOARD_REFRESH_TIMEOUT}'`); return q('select * from core.refresh_leaderboard()'); }),
  },
  'exports.build': { run: (c) => buildExports(c) },
  'exports.expire': { run: (c) => expireExports(c) },
  'media.scan_letter_media': {
    run: (c) => {
      if (!c.botToken) throw new Error('BOT_TOKEN is not configured: cannot download letter media');
      return scanLetterMedia({ port: c.port, files: telegramFiles(c.botToken, c.fetch), log: c.log, ...(c.engine ? { engine: c.engine } : {}) });
    },
  },
  'inputs.scan_pending': { run: (c) => scanPendingInputs(c.sql, { mediaDir: c.mediaDir, options: { maxBytes: 10_000_000, allowedMime: new Set(['image/jpeg', 'image/png', 'image/webp']), ...(c.engine ? { engine: c.engine } : {}) } }) },
  'core.purge_soft_deleted': { schema: 'core', statement: 'select * from core.purge_soft_deleted()' },
  'core.broadcast_tick': { schema: 'core', statement: 'select core.broadcast_tick(500)' },
  'core.ensure_audit_partitions': { schema: 'core', statement: 'select core.ensure_audit_partitions(1, 3)' },
  'analytics.ensure_event_partitions': { schema: 'analytics', statement: 'select analytics.ensure_event_partitions(1, 3)' },
  'analytics.drop_old_event_partitions': { run: async (c) => c.port.query('analytics', 'select analytics.drop_old_event_partitions($1)', [await windowDays(c, 'retention.analytics_events_days', 90)]) },
  'analytics.rollup_day': { schema: 'analytics', statement: 'select analytics.rollup_day(current_date - 1)' },   // yesterday is complete
  'analytics.purge_expired': { run: (c) => purge(c, 'analytics', 'analytics.purge_expired', [['retention.analytics_events_days', 90]]) },
  // owner alert incidents: resolved > 30 days and digests > 14 days go, in batches of 1000 (at most 50 per run); ops rows only
  'ops.incident_purge': {
    run: async (c) => {
      let total = 0;
      for (let i = 0; i < 50; i++) {
        const n = Number((await c.port.query('jobs', 'select ops.incident_purge(1000) as n'))[0]?.['n'] ?? 0);
        total += n;
        if (n < 1000) break;
      }
      if (total > 0) c.log(`incident rows purged: ${total}`);
      return total;
    },
  },
  'jobs.purge_expired': { run: (c) => purge(c, 'jobs', 'jobs.purge_expired', [['retention.job_events_days', 90], ['retention.jobs_days', 180]]) },
  'jobs.ensure_job_event_partitions': { schema: 'jobs', statement: 'select jobs.ensure_job_event_partitions(1, 3)' },
  'jobs.sweep_expired_files': { run: (c) => sweepExpiredFiles(c) },
  'core.close_marathons': {
    run: async (c) => {
      const rows = await c.port.query('core', 'select o_marathon_id, o_day::text as o_day, o_timezone, o_winners from core.close_marathons()');
      for (const r of rows) c.log(`marathon ${String(r['o_day'])} ${String(r['o_timezone'])} closed, ${String(r['o_winners'])} prize(s)`);
      return rows.length;
    },
  },
  'core.notify_opened_letters': {
    run: async (c) => {
      const rows = await c.port.query('core', 'select o_user_id, o_count, o_queued from core.notify_opened_letters()');
      const queued = rows.filter((r) => r['o_queued'] === true).length;
      if (rows.length > 0) c.log(`wishes opened: ${rows.length} owner(s), ${queued} push(es) queued`);   // counts only, never ids
      return queued;
    },
  },
  'core.notify_opened_link_letters': {
    run: async (c) => {
      const rows = await c.port.query('core', 'select o_letter_id, o_queued from core.notify_opened_link_letters()');
      if (rows.length > 0) c.log(`link letters opened: ${rows.length}`);   // counts only, never ids
      return rows.length;
    },
  },
  'core.process_due_deletions': { schema: 'core', statement: 'select core.process_due_deletions(20)' },
  'core.enqueue_archa_reminders': { schema: 'core', statement: 'select core.enqueue_archa_reminders(500)' },   // decision 100: at most one reminder a day, queued like any push
  'core.santa_enqueue_reveals': { schema: 'core', statement: 'select core.santa_enqueue_reveals(500)' },   // Qorbobo: the rooms drawn on the reveal day close and tell their members
  'ledger.run_reconciliation': {
    run: async (c) => {
      const n = Number((await c.port.query('ledger', 'select ledger.run_reconciliation() as n'))[0]?.['n'] ?? 0);
      if (n > 0) {
        const names = (await c.port.query('ledger', `select distinct check_name from ledger.reconciliation_runs where not ok and at > now() - interval '5 minutes' order by 1`)).map((r) => String(r['check_name']));
        await alertOwner(c, 'ledger_reconciliation', `Pul tekshiruvi xato topdi: ${n} ta tekshiruv`, { severity: 'critical', service: 'ledger', detail: `checks: ${names.join(', ')} · ledger.reconciliation_runs` });
      } else await resolveOwnerAlert(c, 'ledger_reconciliation');
      return n;
    },
  },
  'ledger.pay_rewards': { run: (c) => payRewards(c) },
  'ledger.reconcile_telegram': { run: (c) => reconcileTelegram(c) },
  'ledger.scan_fraud': {
    run: async (c) => {
      const n = Number((await c.port.query('ledger', 'select ledger.scan_fraud() as n'))[0]?.['n'] ?? 0);
      if (n > 0) await alertOwner(c, `fraud_digest:${new Date().toISOString().slice(0, 13)}`, `Yangi firibgarlik belgilari: ${n} ta`, { severity: 'info', service: 'fraud', detail: 'ledger.fraud_flags · GET /v1/fraud-flags' });
      return n;
    },
  },
  'ledger.expire_subscriptions': { schema: 'ledger', statement: 'select ledger.expire_due_subscriptions()' },
  'ledger.refresh_rates': { run: (c) => refreshRates(c) },
  'bot.purge_expired': { run: (c) => purge(c, 'bot', 'bot.purge_expired', [['retention.bot_updates_days', 7], ['retention.bot_rate_days', 1]]) },
  'ledger.purge_expired': { run: (c) => purge(c, 'ledger', 'ledger.purge_expired', [['retention.ledger_raw_days', 180]]) },
};

export interface SchedulerOpts {
  sql: postgres.Sql;
  port: MaintenancePort;
  workerId: string;
  leaseSeconds?: number;
  log: (m: string) => void;
  now?: () => Date;
  mediaDir?: string;
  ring?: KeyRing | undefined;
  botToken?: string | undefined;
  ownerChatId?: number | undefined;
  credit?: LedgerCredit | undefined;
  engine?: ScanOptions['engine'];
  fetch?: typeof fetch;
}

/**
 * Every schedule failure reaches the owner (ARCHA.28 #3): the text holds the schedule NAME only (never the error text, which may carry data),
 * once per 6 hours per schedule. If the alert itself cannot be sent the reason is appended to last_error, so the failure stays loud there.
 */
async function alertScheduleFailure(c: HandlerCtx, name: string, error: string): Promise<string> {
  const label = SCHEDULE_LABELS[name] ?? name;
  try { await alertOwner(c, `schedule:${name}`, `Rejali ish bajarilmadi: ${label}`, { severity: name.startsWith('ledger.') ? 'critical' : 'degraded', service: 'schedule', detail: `${name} · jobs.schedules.last_error` }); return error; }
  catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return error.includes(why.slice(0, 40)) ? error : `${error}; ${why}`;
  }
}

export interface TickResult { ran: string[]; failed: string[] }

export function createScheduler(o: SchedulerOpts) {
  const lease = o.leaseSeconds ?? 900;
  const now = o.now ?? (() => new Date());

  /** Claims and runs every schedule that is due right now; returns what ran. Safe to call from many workers at once. */
  async function tick(): Promise<TickResult> {
    const res: TickResult = { ran: [], failed: [] };
    for (;;) {
      const [due] = await o.sql<{ name: string; cron: string; timezone: string }[]>`select * from jobs.claim_schedule(${o.workerId}, ${lease})`;
      if (!due) return res;
      let error: string | null = null;
      const ctx: HandlerCtx = { port: o.port, sql: o.sql, mediaDir: o.mediaDir ?? '', log: o.log, ring: o.ring, botToken: o.botToken, ownerChatId: o.ownerChatId, credit: o.credit, engine: o.engine, ...(o.fetch ? { fetch: o.fetch } : {}) };
      const h = HANDLERS[due.name];
      if (!h) error = `no handler for schedule "${due.name}"`;
      else {
        try {
          if ('run' in h) await h.run(ctx);
          else await o.port.query(h.schema, h.statement);
        } catch (e) { error = e instanceof Error ? e.message : String(e); }
      }
      // a bad cron or time zone must not make the schedule fire in a loop: retry in an hour
      let next: Date;
      try { next = nextRun(due.cron, now(), due.timezone); } catch (e) {
        next = new Date(now().getTime() + 3600_000);
        error = `${error ? `${error}; ` : ''}${e instanceof Error ? e.message : String(e)}`;
      }
      if (error !== null) error = await alertScheduleFailure(ctx, due.name, error);
      else await resolveOwnerAlert(ctx, `schedule:${due.name}`).catch(() => false);   // the schedule works again: "tuzaldi" if the owner was told
      await o.sql`select jobs.finish_schedule(${due.name}, ${o.workerId}, ${error === null}, ${error}, ${next})`;
      (error === null ? res.ran : res.failed).push(due.name);
      o.log(error === null ? `schedule ${due.name} ok, next ${next.toISOString()}` : `schedule ${due.name} FAILED: ${error}`);
    }
  }

  let timer: ReturnType<typeof setInterval> | undefined;
  let running = false;
  return {
    tick,
    start(everyMs = 60_000) {
      const go = () => { if (running) return; running = true; tick().catch((e) => o.log(`scheduler tick failed: ${e}`)).finally(() => { running = false; }); };
      go();
      timer = setInterval(go, everyMs);
    },
    stop() { if (timer) clearInterval(timer); },
  };
}

/** Production port: one small postgres.js pool per schema role. A schema with no URL fails its schedules with a clear message. */
export function pgMaintenance(urls: Partial<Record<Schema, string>>, jobs: postgres.Sql, connect: (url: string) => postgres.Sql): MaintenancePort & { close(): Promise<void> } {
  const pools = new Map<string, postgres.Sql>();
  return {
    async query(schema, statement, params = []) {
      if (schema === 'jobs') return jobs.unsafe(statement, params as never[]) as unknown as Record<string, unknown>[];
      const url = urls[schema];
      if (!url) throw new Error(`DATABASE_URL_${schema.toUpperCase()} is not configured`);
      let p = pools.get(schema);
      if (!p) { p = connect(url); pools.set(schema, p); }
      return p.unsafe(statement, params as never[]) as unknown as Record<string, unknown>[];
    },
    async tx(schema, fn) {
      const sql = schema === 'jobs' ? jobs : (() => { const url = urls[schema]; if (!url) throw new Error(`DATABASE_URL_${schema.toUpperCase()} is not configured`); let p = pools.get(schema); if (!p) { p = connect(url); pools.set(schema, p); } return p; })();
      return sql.begin((t) => fn(async (statement, params = []) => t.unsafe(statement, params as never[]) as unknown as Record<string, unknown>[])) as unknown as Promise<never>;
    },
    async close() { await Promise.all([...pools.values()].map((p) => p.end({ timeout: 5 }))); },
  };
}
