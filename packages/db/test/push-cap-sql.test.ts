// Owner decision 2026-12-22 (migration 0111): friend answers are exempt from the daily cap (quiet hours still apply); the cap of other pushes is 50.
// Here: the pending rows the old cap of 3 had moved come back when 0111 runs, and running it again changes nothing.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

const base = inject('migrateUrl');
const admin = postgres(base, { max: 2, onnotice: () => {} });
afterAll(async () => { await admin.end(); });
const M0111 = readFileSync(resolve(import.meta.dirname, '../migrations/0111_push_cap_friend_answers.sql'), 'utf8');

async function migrated(name: string) {
  await admin.unsafe(`drop database if exists ${name}`);
  await admin.unsafe(`create database ${name} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  const sql = postgres(base.replace(/\/archajon$/, `/${name}`), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
  return sql;
}

describe('0111: pending pushes moved by the old cap of 3', () => {
  it('a friend answer waiting on a later day is due now; other moved pushes are placed again under 50 a day; a muted person still gets nothing; a second run changes nothing', async () => {
    const sql = await migrated('mig_push_cap');
    // no quiet hours for 9801 (so "now" is never quiet), the default 22:00-08:00 for 9802
    await sql`insert into core.users(id, first_name) values (9801, 'A'), (9802, 'B'), (9803, 'Muted')`;
    await sql`insert into core.user_settings(user_id, language, quiet_enabled) values (9801, 'uz', false)`;
    await sql`insert into core.user_settings(user_id, language, notify_guess) values (9803, 'uz', false)`;
    // rows as the old cap left them: queued now, then pushed two and three days on (an update, so the trigger does not run)
    const add = async (user: number, kind: string, key: string, days: number) => {
      const [r] = await sql<{ id: string }[]>`insert into core.notifications(user_id, kind, dedupe_key) values (${user}, ${kind}, ${key}) returning id`;
      await sql`update core.notifications set send_after = now() + ${days} * interval '1 day' where id = ${r!.id}`;
      return r!.id;
    };
    const friend = await add(9801, 'guess_received', 'old-friend', 2);
    const nightFriend = await add(9802, 'guess_received', 'old-friend-quiet', 2);   // 9802 keeps the default 22:00-08:00
    const job = await add(9801, 'job_done', 'old-job', 3);
    const fresh = await add(9802, 'gift_received', 'fresh', 0);   // never moved: stays as it is
    await sql.unsafe(M0111);
    const due = async (id: string) => (await sql<{ s: number; quiet: string | null }[]>`select extract(epoch from send_after - now())::int as s, payload->>'quiet' as quiet from core.notifications where id = ${id}`)[0]!;
    expect((await due(friend)).s).toBeLessThanOrEqual(1);
    expect((await due(job)).s).toBeLessThanOrEqual(1);            // one push that day: well under 50, due now (no quiet hours)
    // quiet hours still apply: 9802's friend answer comes back to its first allowed time from now, never later than tomorrow morning
    const nf = await sql<{ ok: boolean }[]>`select abs(extract(epoch from send_after - core.next_allowed_send(9802, now()))) < 5 as ok from core.notifications where id = ${nightFriend}`;
    expect(nf[0]!.ok).toBe(true);
    const freshBefore = (await due(fresh)).s;
    await sql.unsafe(M0111);                                      // idempotent: nothing moves again
    expect((await due(friend)).s).toBeLessThanOrEqual(1);
    expect((await due(job)).s).toBeLessThanOrEqual(1);
    expect(Math.abs((await due(fresh)).s - freshBefore)).toBeLessThanOrEqual(1);
    // the person's own switch still wins: a friend answer for someone who muted them is never queued
    expect((await sql<{ id: string | null }[]>`select core.enqueue_notification(9803, 'guess_received', '{}', 'muted-1') as id`)[0]!.id).toBeNull();
    await sql.end();
  }, 120_000);
});
