import { resolve } from 'node:path';
import postgres from 'postgres';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { migrate } from '../src/migrate.js';

declare module 'vitest' {
  export interface ProvidedContext {
    migrateUrl: string;
  }
}

// 0091: a greeting pushes its recipient only after the recipient asked for the reminder, and never pushes its sender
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

const AUTHOR = 501, RECIPIENT = 502;
async function seed(sql: postgres.Sql, o: { kind: string | null; asked: boolean; code: string }) {
  await sql`insert into core.users(id, first_name) values (${AUTHOR}, 'Sender'), (${RECIPIENT}, 'Recipient') on conflict do nothing`;
  // opened on New Year's night of the last year: the grace window of the push is still open
  await sql`insert into core.link_letters(code, author_id, body, anonymous, recipient_id, claimed_at, opens_at, greeting_kind, greeting_name, reminder_requested)
    values (${o.code}, ${AUTHOR}, 'Yangi yilingiz muborak bo''lsin!', false, ${RECIPIENT}, now() - interval '2 days', now() - interval '1 hour',
            ${o.kind}, ${o.kind ? 'Onajon' : null}, ${o.asked})`;
}
const queued = (sql: postgres.Sql) => sql`select user_id, kind, dedupe_key from core.notifications where kind = 'link_letter_opened' order by user_id`;

describe('greetings: reminders and the New Year push (0091)', () => {
  it('a greeting without a requested reminder pushes nobody; the same letter as an ordinary letter pushes both sides', async () => {
    const sql = await migrated('greet_none');
    try {
      await seed(sql, { kind: 'mother', asked: false, code: 'GREETINGNOREMIND' });
      await sql`select * from core.notify_opened_link_letters()`;
      expect(await queued(sql)).toEqual([]);
    } finally { await sql.end(); }
  });

  it('a greeting whose recipient asked for the reminder pushes that recipient, not the sender', async () => {
    const sql = await migrated('greet_asked');
    try {
      await seed(sql, { kind: 'mother', asked: true, code: 'GREETINGREMIND00' });
      await sql`select * from core.notify_opened_link_letters()`;
      const rows = await queued(sql);
      expect(rows.map((r) => Number(r.user_id))).toEqual([RECIPIENT]);
    } finally { await sql.end(); }
  });

  it('an ordinary (non-greeting) letter keeps its two pushes, to the recipient and the author', async () => {
    const sql = await migrated('greet_plain');
    try {
      await seed(sql, { kind: null, asked: false, code: 'PLAINLETTER00000' });
      await sql`select * from core.notify_opened_link_letters()`;
      expect((await queued(sql)).map((r) => Number(r.user_id)).sort()).toEqual([AUTHOR, RECIPIENT]);
    } finally { await sql.end(); }
  });

  it('the reminder can be asked only by the recipient, only before the greeting opens, and only once', async () => {
    const sql = await migrated('greet_request');
    try {
      await seed(sql, { kind: 'friend', asked: false, code: 'GREETINGREQUEST0' });
      await sql`update core.link_letters set opens_at = now() + interval '2 days' where code = 'GREETINGREQUEST0'`;
      const [row] = await sql<{ id: string }[]>`select id from core.link_letters where code = 'GREETINGREQUEST0'`;
      const id = row!.id;
      expect(await sql`select core.greeting_request_reminder(${id}, ${AUTHOR}) as ok`).toEqual([{ ok: false }]);
      expect(await sql`select core.greeting_request_reminder(${id}, ${RECIPIENT}) as ok`).toEqual([{ ok: true }]);
      expect(await sql`select core.greeting_request_reminder(${id}, ${RECIPIENT}) as ok`).toEqual([{ ok: false }]);
    } finally { await sql.end(); }
  });

  it('the greeting constraint: a greeting is never anonymous; an ordinary letter has no greeting fields', async () => {
    const sql = await migrated('greet_check');
    try {
      await sql`insert into core.users(id, first_name) values (${AUTHOR}, 'S')`;
      await sql`insert into core.users(id, first_name) values (${RECIPIENT}, 'R')`;
      await expect(sql`insert into core.link_letters(code, author_id, body, anonymous, greeting_kind, greeting_name)
        values ('ANONYMOUSGREET00', ${AUTHOR}, 'Yangi yilingiz muborak bo''lsin!', true, 'mother', 'Onajon')`).rejects.toThrow();
      await expect(sql`insert into core.link_letters(code, author_id, body, anonymous, opens_now)
        values ('ORDINARYNOWHERE0', ${AUTHOR}, 'Yangi yilingiz muborak bo''lsin!', false, true)`).rejects.toThrow();
    } finally { await sql.end(); }
  });
});

// 0092 (ARCHA.64 look step): a letter's look is one of three, 'night' by default; the switch starts OFF
const BODY = "Yangi yilingiz muborak bo'lsin, do'stim!";
describe('greeting look (0092)', () => {
  it('the default is night, a bad look is refused, and after all migrations the switch is off (0094)', async () => {
    const sql = await migrated('greeting_look_0092');
    try {
      const [u] = await sql<{ id: number }[]>`insert into core.users (id, first_name) values (1, 'A') returning id`;
      const [l] = await sql<{ greeting_look: string }[]>`insert into core.link_letters (code, author_id, body, anonymous, expires_at) values ('aaaaaaaaaaaaaaaa', ${u!.id}, ${BODY}, false, now() + interval '1 day') returning greeting_look`;
      expect(l!.greeting_look).toBe('night');
      await expect(sql`insert into core.link_letters (code, author_id, body, anonymous, expires_at, greeting_look) values ('bbbbbbbbbbbbbbbb', ${u!.id}, ${BODY}, false, now() + interval '1 day', 'boss')`).rejects.toThrow();
      const [f] = await sql<{ enabled: boolean }[]>`select enabled from core.feature_flags where key = 'greeting_look'`;
      expect(f!.enabled).toBe(false);   // 0094 turned it off again
    } finally { await sql.end(); }
  });
});
