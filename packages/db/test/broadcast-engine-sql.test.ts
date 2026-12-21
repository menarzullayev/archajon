import { readFileSync } from 'node:fs';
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

// people: 9400-9403 and 9407 (ru) get it; 9404 has notifications off; 9405 banned; 9406 deleted; 9000000000001 synthetic
async function people(sql: postgres.Sql) {
  await sql`insert into core.users(id, first_name, language_code) values (9390, 'Owner', 'uz'), (9400, 'A', 'uz'), (9401, 'B', 'uz'), (9402, 'C', 'uz'), (9403, 'D', 'uz'), (9404, 'E', 'uz'), (9405, 'F', 'uz'), (9406, 'G', 'uz'), (9407, 'H', 'ru'), (9000000000001, 'Sintetik', 'uz')`;
  await sql`insert into core.user_settings(user_id, notify_all) values (9404, false)`;
  await sql`update core.users set banned_at = now() where id = 9405`;
  await sql`update core.users set deleted_at = now() where id = 9406`;
}

const create = (sql: postgres.Sql, text: string, lang: string | null = null) =>
  sql<{ broadcast_id: number; admin_broadcast_id: number }[]>`select broadcast_id, admin_broadcast_id from core.broadcast_create_approved(9390, ${text}, ${lang})`.then((r) => r[0]!);
const tick = (sql: postgres.Sql, n = 500) => sql<{ n: number }[]>`select core.broadcast_tick(${n}) as n`.then((r) => r[0]!.n);
const deliveries = (sql: postgres.Sql, id: number) => sql<{ user_id: string; status: string; error: string | null }[]>`select user_id::text, status, error from bot.broadcast_deliveries where broadcast_id = ${id} order by user_id`;
const bcStatus = async (sql: postgres.Sql, id: number) => (await sql<{ status: string }[]>`select status from bot.broadcasts where id = ${id}`)[0]!.status;

describe('0075 broadcast engine: one entry point, approval, batches, one delivery per person', () => {
  it('create writes an approved broadcast and its history row; bad text is refused', async () => {
    const sql = await migrated('mig_bc_create');
    await people(sql);
    const r = await create(sql, 'Salom');
    expect(await bcStatus(sql, r.broadcast_id)).toBe('approved');
    const row = (await sql<{ approved_by: string; scheduled_at: Date | null; texts: object }[]>`select approved_by::text, scheduled_at, texts from bot.broadcasts where id = ${r.broadcast_id}`)[0]!;
    expect(row.approved_by).toBe('9390');
    expect(row.texts).toEqual({ any: 'Salom' });
    expect((await sql`select count(*)::int as n from core.admin_broadcasts where id = ${r.admin_broadcast_id} and created_by = 9390`)[0]!.n).toBe(1);
    await expect(create(sql, '')).rejects.toThrow('AJ_BAD_BROADCAST_TEXT');
    await expect(create(sql, 'x'.repeat(1001))).rejects.toThrow('AJ_BAD_BROADCAST_TEXT');
    await expect(create(sql, 'Salom', 'UZ!')).rejects.toThrow('AJ_BAD_BROADCAST_TEXT');
    expect((await sql`select count(*)::int as n from core.notifications where kind = 'broadcast'`)[0]!.n).toBe(0);
    await sql.end();
  });

  it('the tick targets real active people only; blocked-by-setting people get a blocked delivery and no message', async () => {
    const sql = await migrated('mig_bc_targets');
    await people(sql);
    const r = await create(sql, 'Salom');
    expect(await tick(sql)).toBe(7);
    const d = await deliveries(sql, r.broadcast_id);
    expect(d.map((x) => x.user_id)).toEqual(['9390', '9400', '9401', '9402', '9403', '9404', '9407']);
    expect(d.find((x) => x.user_id === '9404')).toMatchObject({ status: 'blocked', error: 'notifications off' });
    expect(d.filter((x) => x.status === 'pending')).toHaveLength(6);
    expect((await sql`select count(*)::int as n from core.notifications where kind = 'broadcast'`)[0]!.n).toBe(6);
    expect(await bcStatus(sql, r.broadcast_id)).toBe('running');
    await sql.end();
  });

  it('the synthetic, banned and deleted people never get a delivery, even when the broadcast is for everyone', async () => {
    const sql = await migrated('mig_bc_excluded');
    await people(sql);
    const r = await create(sql, 'Salom');
    await tick(sql);
    const ids = (await deliveries(sql, r.broadcast_id)).map((x) => x.user_id);
    expect(ids).not.toContain('9000000000001');
    expect(ids).not.toContain('9405');
    expect(ids).not.toContain('9406');
    await sql.end();
  });

  it('a language broadcast reaches only that language, with that language text', async () => {
    const sql = await migrated('mig_bc_lang');
    await people(sql);
    const r = await create(sql, 'Привет', 'ru');
    expect(await tick(sql)).toBe(1);
    expect((await deliveries(sql, r.broadcast_id)).map((x) => x.user_id)).toEqual(['9407']);
    expect((await sql`select payload->>'text' as t from core.notifications where kind = 'broadcast' and user_id = 9407`)[0]!.t).toBe('Привет');
    await sql.end();
  });

  it('pacing: the notifications of one batch leave at different moments (20 a second)', async () => {
    const sql = await migrated('mig_bc_pace');
    await people(sql);
    await create(sql, 'Salom');
    await tick(sql);
    const [c] = await sql<{ n: number; distinct_n: number }[]>`select count(*)::int as n, count(distinct send_after)::int as distinct_n from core.notifications where kind = 'broadcast'`;
    expect(c!.n).toBe(6);
    expect(c!.distinct_n).toBe(6);
    await sql.end();
  });

  it('after the notifier finishes, deliveries take its result; the broadcast is done once nothing is pending', async () => {
    const sql = await migrated('mig_bc_sync');
    await people(sql);
    const r = await create(sql, 'Salom');
    await tick(sql);
    await sql`update core.notifications set status = 'sent', sent_at = now() where kind = 'broadcast' and user_id in (9400, 9401)`;
    await sql`update core.notifications set status = 'blocked', error = 'bot blocked by the user' where kind = 'broadcast' and user_id = 9402`;
    await sql`update core.notifications set status = 'failed', error = 'boom' where kind = 'broadcast' and user_id = 9403`;
    await tick(sql);
    const d = await deliveries(sql, r.broadcast_id);
    expect(d.find((x) => x.user_id === '9400')!.status).toBe('sent');
    expect(d.find((x) => x.user_id === '9402')!.status).toBe('blocked');
    expect(d.find((x) => x.user_id === '9403')).toMatchObject({ status: 'failed', error: 'boom' });
    expect(await bcStatus(sql, r.broadcast_id)).toBe('running');
    await sql`update core.notifications set status = 'sent', sent_at = now() where kind = 'broadcast' and status = 'pending'`;
    await tick(sql);
    await tick(sql);
    expect(await bcStatus(sql, r.broadcast_id)).toBe('done');
    expect((await sql<{ audience: number }[]>`select audience from core.admin_broadcasts where id = ${r.admin_broadcast_id}`)[0]!.audience).toBe(7);
    await sql.end();
  });

  it('crash and restart: a rolled-back batch leaves nothing; a replayed cursor never sends twice', async () => {
    const sql = await migrated('mig_bc_crash');
    await people(sql);
    const r = await create(sql, 'Salom');
    await sql.begin(async (t) => { await t`select core.broadcast_tick(2)`; throw new Error('crash before commit'); }).catch(() => {});
    expect(await deliveries(sql, r.broadcast_id)).toHaveLength(0);
    expect((await sql<{ cursor_user_id: string }[]>`select cursor_user_id::text from bot.broadcasts where id = ${r.broadcast_id}`)[0]!.cursor_user_id).toBe('0');
    await tick(sql, 2);
    expect(await deliveries(sql, r.broadcast_id)).toHaveLength(2);
    // the cursor is lost (restart from an old copy): the whole list is planned again, and nothing is duplicated
    await sql`update bot.broadcasts set cursor_user_id = 0 where id = ${r.broadcast_id}`;
    await tick(sql);
    await tick(sql);
    expect(await deliveries(sql, r.broadcast_id)).toHaveLength(7);
    const [n] = await sql<{ rows: number; people: number }[]>`select count(*)::int as rows, count(distinct user_id)::int as people from core.notifications where dedupe_key = ${'bc:' + r.broadcast_id}`;
    expect(n).toEqual({ rows: 6, people: 6 });
    await sql.end();
  });

  it('cancel stops the people who have not got it; the ones already sent keep theirs; cancelling twice is refused', async () => {
    const sql = await migrated('mig_bc_cancel');
    await people(sql);
    const r = await create(sql, 'Salom');
    await tick(sql, 2);
    const stopped = await sql<{ n: number }[]>`select core.broadcast_cancel(${r.broadcast_id}, 9390) as n`.then((x) => x[0]!.n);
    expect(stopped).toBe(2);
    expect(await bcStatus(sql, r.broadcast_id)).toBe('cancelled');
    expect((await deliveries(sql, r.broadcast_id)).filter((x) => x.status === 'pending')).toHaveLength(0);
    expect((await sql`select count(*)::int as n from core.notifications where kind = 'broadcast' and status = 'cancelled'`)[0]!.n).toBe(2);
    await tick(sql);
    expect((await deliveries(sql, r.broadcast_id)).length).toBe(2);
    await expect(sql`select core.broadcast_cancel(${r.broadcast_id}, 9390)`).rejects.toThrow('AJ_BAD_BROADCAST_STATE');
    await sql.end();
  });

  it('the seed covers every status of both tables, is idempotent, and nothing in it can be picked up', async () => {
    const sql = await migrated('mig_bc_seed');
    const seed = readFileSync(new URL('../seed/broadcast-engine.sql', import.meta.url), 'utf8');
    await sql.unsafe(seed);
    await sql.unsafe(seed);
    const bc = await sql<{ status: string }[]>`select distinct status from bot.broadcasts where id >= 9000000000000`;
    expect(bc.map((x) => x.status).sort()).toEqual(['approved', 'cancelled', 'done', 'draft', 'running']);
    const dl = await sql<{ status: string }[]>`select distinct status from bot.broadcast_deliveries where broadcast_id >= 9000000000000`;
    expect(dl.map((x) => x.status).sort()).toEqual(['blocked', 'failed', 'pending', 'sent']);
    expect(await tick(sql)).toBe(0);
    expect(await sql`select 1 from core.notifications where kind = 'broadcast'`).toHaveLength(0);
    await sql.end();
  });
});
