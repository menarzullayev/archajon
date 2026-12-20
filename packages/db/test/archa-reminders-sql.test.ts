import { resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    migrateUrl: string;
  }
}

const base = inject('migrateUrl');
const admin = postgres(base, { max: 2, onnotice: () => {} });
afterAll(async () => { await admin.end(); });

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

/** A person with an unfinished draft (3 of 10 answered, reported today). */
async function draftUser(sql: postgres.Sql, id: number) {
  await sql`insert into core.users(id, first_name, draft_answered, draft_answered_at) values (${id}, 'T', 3, now())`;
}

/** Each run is "the next local day": the last reminder was yesterday and the person has not opened the app since (its daily key is retired). */
async function nextDay(sql: postgres.Sql, id: number) {
  await sql`update core.user_settings set reminder_last_at = now() - interval '1 day' where user_id = ${id}`;
  await sql`update core.users set last_seen_at = now() - interval '2 days' where id = ${id}`;
  await sql`update core.notifications set dedupe_key = dedupe_key || '-old-' || id where user_id = ${id} and kind = 'archa_reminder'`;
}

const run = async (sql: postgres.Sql) => Number((await sql<{ n: number }[]>`select core.enqueue_archa_reminders() as n`)[0]!.n);
const queued = (sql: postgres.Sql, id: number) => sql<{ kind: string; payload: Record<string, unknown>; send_after: Date }[]>`
  select kind, payload, send_after from core.notifications where user_id = ${id} and kind = 'archa_reminder' order by id`;

// decision 100 (migration 0060): one reminder a day while the archa is unfinished; muted, blocked and removed people get none; 3 unanswered in a row stop it
describe('0060 archa reminders', () => {
  it('an unfinished draft gets one reminder today; a second run the same day queues nothing', async () => {
    const sql = await migrated('mig_archa_reminders_a');
    await draftUser(sql, 9001);
    expect(await run(sql)).toBe(1);
    expect(await run(sql)).toBe(0);
    const rows = await queued(sql, 9001);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload['draft']).toBe(true);
    await sql.end();
  });

  it('a person with a personal tree below the top level gets the tree reminder with the tree id; a finished archa gets none', async () => {
    const sql = await migrated('mig_archa_reminders_b');
    await sql`insert into core.users(id, first_name) values (9011, 'T'), (9012, 'T')`;
    const [tree] = await sql<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (9011, 'Mening archam', 'friends') returning id`;
    expect(await run(sql)).toBe(1);
    const rows = await queued(sql, 9011);
    expect(rows[0]!.payload['draft']).toBe(false);
    expect(rows[0]!.payload['treeId']).toBe(tree!.id);
    expect(await queued(sql, 9012)).toHaveLength(0);
    await sql.end();
  });

  it('muted (Eslatmalar off): nothing is queued, and a reminder muted after queueing is cancelled by the claim', async () => {
    const sql = await migrated('mig_archa_reminders_c');
    await draftUser(sql, 9021);
    await sql`insert into core.user_settings(user_id, notify_reminders) values (9021, false)`;
    expect(await run(sql)).toBe(0);
    await draftUser(sql, 9022);
    expect(await run(sql)).toBe(1);
    await sql`update core.user_settings set notify_reminders = false where user_id = 9022`;
    await sql`update core.notifications set send_after = now() - interval '1 second' where user_id = 9022 and kind = 'archa_reminder'`;   // due now, whatever the clock says about quiet hours
    const claimed = await sql<{ user_id: string }[]>`select user_id from core.notification_claim(100) where kind = 'archa_reminder'`;
    expect(claimed).toHaveLength(0);
    const [row] = await sql<{ status: string; error: string | null }[]>`select status, error from core.notifications where user_id = 9022 and kind = 'archa_reminder'`;
    expect(row).toEqual({ status: 'cancelled', error: 'muted by the person' });
    await sql.end();
  });

  it('quiet hours: the reminder is deferred past the quiet window, never dropped', async () => {
    const sql = await migrated('mig_archa_reminders_d');
    await draftUser(sql, 9031);
    await sql`insert into core.user_settings(user_id, quiet_enabled, quiet_start, quiet_end) values (9031, true, '00:00', '23:59:59')`;
    expect(await run(sql)).toBe(1);
    const [row] = await queued(sql, 9031);
    expect(new Date(row!.send_after).getTime()).toBeGreaterThan(Date.now());
    await sql.end();
  });

  it('stops after 3 unanswered reminders in a row; opening the app starts the count again', async () => {
    const sql = await migrated('mig_archa_reminders_e');
    await draftUser(sql, 9041);
    expect(await run(sql)).toBe(1);
    await nextDay(sql, 9041);
    expect(await run(sql)).toBe(1);
    await nextDay(sql, 9041);
    expect(await run(sql)).toBe(1);
    await nextDay(sql, 9041);
    expect(await run(sql)).toBe(0);   // the 4th unanswered one is not sent
    await sql`update core.users set last_seen_at = now() + interval '1 second' where id = 9041`;   // the person opened the Mini App after the last reminder
    await sql`update core.user_settings set reminder_last_at = now() - interval '1 day' where user_id = 9041`;
    await sql`update core.notifications set dedupe_key = dedupe_key || '-old-' || id where user_id = 9041 and kind = 'archa_reminder'`;
    expect(await run(sql)).toBe(1);
    expect(await queued(sql, 9041)).toHaveLength(4);
    await sql.end();
  });

  it('blocked the bot in the last 30 days, deleted or banned: nothing is queued; no draft and no tree: nothing', async () => {
    const sql = await migrated('mig_archa_reminders_f');
    await draftUser(sql, 9051);
    await sql`insert into core.notifications(user_id, kind, payload, dedupe_key, status) values (9051, 'job_done', '{}', 'old-block', 'blocked')`;
    await draftUser(sql, 9052);
    await sql`update core.users set deleted_at = now() where id = 9052`;
    await draftUser(sql, 9053);
    await sql`update core.users set banned_at = now() where id = 9053`;
    await sql`insert into core.users(id, first_name) values (9054, 'T')`;
    expect(await run(sql)).toBe(0);
    await sql.end();
  });
});
