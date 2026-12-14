import type postgres from 'postgres';
import { nextRun } from './cron.js';

/**
 * Runs the maintenance schedules stored in jobs.schedules. The database hands each due schedule to exactly one worker
 * (jobs.claim_schedule); this module runs the matching handler and reports back with the next tick.
 * Maintenance functions of other schemas are called through a MaintenancePort that connects with THAT schema's own role
 * (the worker never gets a role that can read another schema's tables).
 */
export interface MaintenancePort { run(schema: Handler['schema'], statement: string): Promise<unknown> }

export interface Handler { schema: 'core' | 'analytics' | 'ledger' | 'bot' | 'jobs'; statement: string }

/** schedule name -> the one SQL statement that does the work. Names must match the rows seeded by migration 0013. */
export const HANDLERS: Record<string, Handler> = {
  'core.purge_expired': { schema: 'core', statement: 'select * from core.purge_expired()' },
  'core.purge_soft_deleted': { schema: 'core', statement: 'select * from core.purge_soft_deleted()' },
  'core.ensure_audit_partitions': { schema: 'core', statement: 'select core.ensure_audit_partitions(1, 3)' },
  'analytics.ensure_event_partitions': { schema: 'analytics', statement: 'select analytics.ensure_event_partitions(1, 3)' },
  'analytics.drop_old_event_partitions': { schema: 'analytics', statement: 'select analytics.drop_old_event_partitions(90)' },
  'analytics.rollup_day': { schema: 'analytics', statement: 'select analytics.rollup_day(current_date - 1)' },   // yesterday is complete
  'analytics.purge_expired': { schema: 'analytics', statement: 'select * from analytics.purge_expired()' },
  'jobs.purge_expired': { schema: 'jobs', statement: 'select * from jobs.purge_expired()' },
  'bot.purge_expired': { schema: 'bot', statement: 'select * from bot.purge_expired()' },
  'ledger.purge_expired': { schema: 'ledger', statement: 'select * from ledger.purge_expired()' },
};

export interface SchedulerOpts {
  sql: postgres.Sql;
  port: MaintenancePort;
  workerId: string;
  leaseSeconds?: number;
  log: (m: string) => void;
  now?: () => Date;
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
      const h = HANDLERS[due.name];
      if (!h) error = `no handler for schedule "${due.name}"`;
      else {
        try { await o.port.run(h.schema, h.statement); } catch (e) { error = e instanceof Error ? e.message : String(e); }
      }
      // a bad cron or time zone must not make the schedule fire in a loop: retry in an hour
      let next: Date;
      try { next = nextRun(due.cron, now(), due.timezone); } catch (e) {
        next = new Date(now().getTime() + 3600_000);
        error = `${error ? `${error}; ` : ''}${e instanceof Error ? e.message : String(e)}`;
      }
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
export function pgMaintenance(urls: Partial<Record<Handler['schema'], string>>, jobs: postgres.Sql, connect: (url: string) => postgres.Sql): MaintenancePort & { close(): Promise<void> } {
  const pools = new Map<string, postgres.Sql>();
  return {
    async run(schema, statement) {
      if (schema === 'jobs') return jobs.unsafe(statement);
      const url = urls[schema];
      if (!url) throw new Error(`DATABASE_URL_${schema.toUpperCase()} is not configured`);
      let p = pools.get(schema);
      if (!p) { p = connect(url); pools.set(schema, p); }
      return p.unsafe(statement);
    },
    async close() { await Promise.all([...pools.values()].map((p) => p.end({ timeout: 5 }))); },
  };
}
