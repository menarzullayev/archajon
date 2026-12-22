// Idea 47 (migration 0120): friend answers "Har safar" (each) / "Jamlab" (digest) / "O'chiq" (off).
import { resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

const base = inject('migrateUrl');
const admin = postgres(base, { max: 2, onnotice: () => {} });
let sql: postgres.Sql;
beforeAll(async () => {
  await admin.unsafe('drop database if exists mig_friend_digest');
  await admin.unsafe("create database mig_friend_digest encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'");
  sql = postgres(base.replace(/\/archajon$/, '/mig_friend_digest'), { max: 2, onnotice: () => {} });
  await migrate(sql, resolve(import.meta.dirname, '../migrations'));
}, 120_000);
afterAll(async () => { await sql?.end(); await admin.end(); });

const answer = async (owner: number, key: string) => (await sql<{ id: string | null }[]>`select core.enqueue_notification(${owner}, 'guess_received', '{"score": 7, "count": 1}', ${'answer-' + key}) as id`)[0]!.id;
const rows = (owner: number) => sql<{ kind: string; count: number | null; due: number; status: string }[]>`
  select kind, (payload->>'count')::int as count, extract(epoch from send_after - now())::int as due, status from core.notifications where user_id = ${owner} order by id`;
const mode = async (owner: number, m: string) => { await sql`insert into core.user_settings(user_id, language, guess_mode, quiet_enabled) values (${owner}, 'uz', ${m}, false) on conflict (user_id) do update set guess_mode = ${m}, quiet_enabled = false`; };

describe('0120: friend answers each / digest / off', () => {
  it('each (the default, no settings row): every answer is its own push', async () => {
    await sql`insert into core.users(id, first_name) values (9501, 'Each')`;
    await answer(9501, 'e1'); await answer(9501, 'e2');
    expect((await rows(9501)).map((r) => r.kind)).toEqual(['guess_received', 'guess_received']);
  });

  it('digest: a burst of answers is ONE push that counts them, gathered for 10 minutes; the next one waits 3 hours after the last sent one', async () => {
    await sql`insert into core.users(id, first_name) values (9502, 'Digest')`;
    await mode(9502, 'digest');
    for (let i = 0; i < 9; i++) await answer(9502, `d${i}`);   // the burst of 9 seen after 0111
    let r = await rows(9502);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: 'guess_digest', count: 9, status: 'pending' });
    expect(r[0]!.due).toBeGreaterThanOrEqual(9 * 60);
    // it was sent; the next answer starts a new digest, due 3 hours after the last one
    await sql`update core.notifications set status = 'sent', sent_at = now(), send_after = now() where user_id = 9502`;
    await answer(9502, 'd-next');
    r = await rows(9502);
    expect(r).toHaveLength(2);
    expect(r[1]).toMatchObject({ kind: 'guess_digest', count: 1, status: 'pending' });
    expect(r[1]!.due).toBeGreaterThanOrEqual(3 * 3600 - 5);
  });

  it('digest respects quiet hours: one gathered at night waits for the morning', async () => {
    await sql`insert into core.users(id, first_name) values (9503, 'Night')`;
    await sql`insert into core.user_settings(user_id, language, guess_mode, quiet_enabled, quiet_start, quiet_end) values (9503, 'uz', 'digest', true, '00:00', '23:59')`;   // practically always quiet
    await answer(9503, 'n1');
    const [r] = await sql<{ ok: boolean }[]>`select send_after >= core.next_allowed_send(9503, now() + interval '10 minutes') as ok from core.notifications where user_id = 9503`;
    expect(r!.ok).toBe(true);
  });

  it('off: nothing is queued; a digest waiting when the person switched off is cancelled at the claim', async () => {
    await sql`insert into core.users(id, first_name) values (9504, 'Off')`;
    await mode(9504, 'digest');
    await answer(9504, 'o1');
    await sql`update core.notifications set send_after = now() - interval '1 second' where user_id = 9504`;
    await mode(9504, 'off');
    expect(await answer(9504, 'o2')).toBeNull();
    await sql`select * from core.notification_claim(50)`;
    expect((await rows(9504)).map((r) => r.status)).toEqual(['cancelled']);
  });

  it('the old switch and the mode stay in step both ways; a stored off is carried over', async () => {
    await sql`insert into core.users(id, first_name) values (9505, 'Sync')`;
    await sql`insert into core.user_settings(user_id, language, notify_guess) values (9505, 'uz', false)`;
    const read = async () => (await sql<{ guess_mode: string; notify_guess: boolean }[]>`select guess_mode, notify_guess from core.user_settings where user_id = 9505`)[0]!;
    expect(await read()).toEqual({ guess_mode: 'off', notify_guess: false });
    await sql`update core.user_settings set guess_mode = 'digest' where user_id = 9505`;
    expect(await read()).toEqual({ guess_mode: 'digest', notify_guess: true });
    await sql`update core.user_settings set notify_guess = false where user_id = 9505`;
    expect(await read()).toEqual({ guess_mode: 'off', notify_guess: false });
    await sql`update core.user_settings set notify_guess = true where user_id = 9505`;
    expect(await read()).toEqual({ guess_mode: 'each', notify_guess: true });
    await expect(sql`update core.user_settings set guess_mode = 'grouped' where user_id = 9505`).rejects.toThrow();
  });
});
