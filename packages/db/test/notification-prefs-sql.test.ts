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

// decision 98 (migration 0059): a push the person muted is cancelled when the bot claims pushes, never sent; the other pushes still go out
let seq = 0;
async function queue(sql: postgres.Sql, user: number, kind: string, transactional = false) {
  const key = `k98-${++seq}`;
  const [r] = await sql<{ id: string }[]>`insert into core.notifications(user_id, kind, payload, dedupe_key, transactional, status, send_after)
    values (${user}, ${kind}, '{"lang":"uz"}'::jsonb, ${key}, ${transactional}, 'pending', now() - interval '1 second') returning id`;
  // the 0011 quiet-hours trigger defers a non-transactional push that is inserted at night (Tashkent): the mute rule under test does not depend on the clock
  await sql`update core.notifications set send_after = now() - interval '1 second' where id = ${r!.id}`;
  return Number(r!.id);
}
const claimedFor = async (sql: postgres.Sql) => (await sql<{ id: string; user_id: string; kind: string }[]>`select id, user_id, kind from core.notification_claim(100)`).map((r) => ({ id: Number(r.id), user: Number(r.user_id), kind: r.kind }));
const statusOf = async (sql: postgres.Sql, id: number) => (await sql<{ status: string; error: string | null }[]>`select status, error from core.notifications where id = ${id}`)[0]!;

describe('0059 notification prefs: muted pushes are never sent', () => {
  it('friend answers muted: the guess push is cancelled and nothing is sent for it; the other kinds of the same person still go out', async () => {
    const sql = await migrated('mig_notif_prefs_a');
    await sql`insert into core.users(id, first_name) select x, 'T' from (values (9801), (9802)) v(x)`;
    await sql`insert into core.user_settings(user_id, notify_guess) values (9801, false)`;
    const muted = await queue(sql, 9801, 'guess_received');
    const other = await queue(sql, 9801, 'job_done');
    const stillOn = await queue(sql, 9802, 'guess_received');
    const sent = await claimedFor(sql);
    expect(sent.map((x) => x.id).sort()).toEqual([other, stillOn].sort());
    expect(await statusOf(sql, muted)).toEqual({ status: 'cancelled', error: 'muted by the person' });
    await sql.end();
  });

  it('new letters muted: letter_received is cancelled; friend answers and everything else still go out', async () => {
    const sql = await migrated('mig_notif_prefs_b');
    await sql`insert into core.users(id, first_name) select x, 'T' from (values (9811)) v(x)`;
    await sql`insert into core.user_settings(user_id, notify_letters) values (9811, false)`;
    const letter = await queue(sql, 9811, 'letter_received');
    const guess = await queue(sql, 9811, 'guess_received');
    const sent = await claimedFor(sql);
    expect(sent.map((x) => x.id)).toEqual([guess]);
    expect(await statusOf(sql, letter)).toMatchObject({ status: 'cancelled' });
    await sql.end();
  });

  it('transactional pushes are never muted (a payment or a moderation notice still reaches the person)', async () => {
    const sql = await migrated('mig_notif_prefs_c');
    await sql`insert into core.users(id, first_name) select x, 'T' from (values (9821)) v(x)`;
    await sql`insert into core.user_settings(user_id, notify_guess, notify_letters) values (9821, false, false)`;
    const tx = await queue(sql, 9821, 'guess_received', true);
    const tx2 = await queue(sql, 9821, 'letter_received', true);
    expect((await claimedFor(sql)).map((x) => x.id).sort()).toEqual([tx, tx2].sort());
    await sql.end();
  });

  it('no settings row means on: a friend answer is sent', async () => {
    const sql = await migrated('mig_notif_prefs_d');
    await sql`insert into core.users(id, first_name) select x, 'T' from (values (9831)) v(x)`;
    const g = await queue(sql, 9831, 'guess_received');
    expect((await claimedFor(sql)).map((x) => x.id)).toEqual([g]);
    await sql.end();
  });

  it('a push queued BEFORE the person muted it is cancelled when the bot claims: the switch wins at send time', async () => {
    const sql = await migrated('mig_notif_prefs_e');
    await sql`insert into core.users(id, first_name) select x, 'T' from (values (9841)) v(x)`;
    const g = await queue(sql, 9841, 'guess_received');
    await sql`insert into core.user_settings(user_id, notify_guess) values (9841, false)`;
    expect(await claimedFor(sql)).toEqual([]);
    expect(await statusOf(sql, g)).toMatchObject({ status: 'cancelled' });
    await sql.end();
  });
});
