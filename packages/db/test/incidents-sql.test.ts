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

// owner alert incidents (migration 0079): one row per fingerprint, the hourly repeat, the recovery message, the owner's three actions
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
const report = (sql: postgres.Sql, fp: string, severity: string, title = 'T', detail = 'D') =>
  sql`select ops.incident_report(${fp}, ${severity}, 'test', ${title}, ${detail}) as id`.then((r) => Number(r[0]!['id']));
const row = async (sql: postgres.Sql, fp: string) => (await sql`select * from ops.incidents where fingerprint = ${fp}`)[0]!;
const due = (sql: postgres.Sql) => sql`select id::int, kind from ops.incident_due(50)`;
const ageLastSent = (sql: postgres.Sql, fp: string, interval: string) => sql.unsafe(`update ops.incidents set last_sent_at = now() - interval '${interval}', send_pending = false where fingerprint = '${fp}'`);

describe('owner alert incidents', () => {
  it('a new problem is due once; the dispatcher marks it sent with its Telegram message id', async () => {
    const sql = await migrated('inc_open');
    try {
      const id = await report(sql, 'check:db', 'critical', 'Ma\'lumotlar bazasi ishlamayapti');
      expect(await due(sql)).toEqual([{ id, kind: 'open' }]);
      await sql`select ops.incident_sent(${id}, 'open', 555)`;
      expect(await due(sql)).toEqual([]);
      expect(await row(sql, 'check:db')).toMatchObject({ state: 'open', telegram_message_id: '555', event_count: 1 });
    } finally { await sql.end(); }
  });

  it('a repeat within the hour only counts; after an hour it is due again (one repeat an hour while open)', async () => {
    const sql = await migrated('inc_repeat');
    try {
      const id = await report(sql, 'check:api', 'critical');
      await sql`select ops.incident_sent(${id}, 'open', 1)`;
      await report(sql, 'check:api', 'critical');
      await report(sql, 'check:api', 'critical');
      expect(await due(sql)).toEqual([]);
      expect(await row(sql, 'check:api')).toMatchObject({ event_count: 3 });
      await ageLastSent(sql, 'check:api', '61 minutes');
      expect(await due(sql)).toEqual([{ id, kind: 'open' }]);
    } finally { await sql.end(); }
  });

  it('degraded repeats too; info is one message per fingerprint per 6 hours and never recovers', async () => {
    const sql = await migrated('inc_info');
    try {
      const d = await report(sql, 'daily:2026-12-21', 'info', '💚 Archajon — hammasi yaxshi');
      expect(await due(sql)).toEqual([{ id: d, kind: 'open' }]);
      await sql`select ops.incident_sent(${d}, 'open', 2)`;
      await report(sql, 'daily:2026-12-21', 'info');
      expect(await due(sql)).toEqual([]);
      expect(await sql`select ops.incident_resolve('daily:2026-12-21') as ok`).toEqual([{ ok: false }]);   // info has no recovery
      await ageLastSent(sql, 'daily:2026-12-21', '7 hours');
      await report(sql, 'daily:2026-12-21', 'info');
      expect(await due(sql)).toEqual([{ id: d, kind: 'open' }]);
    } finally { await sql.end(); }
  });

  it('recovery: "tuzaldi" only when the owner was told; a problem resolved before it was sent is never announced', async () => {
    const sql = await migrated('inc_recover');
    try {
      const told = await report(sql, 'schedule:core.close_marathons', 'degraded');
      await sql`select ops.incident_sent(${told}, 'open', 3)`;
      expect(await sql`select ops.incident_resolve('schedule:core.close_marathons') as ok`).toEqual([{ ok: true }]);
      expect(await due(sql)).toEqual([{ id: told, kind: 'recovered' }]);
      await sql`select ops.incident_sent(${told}, 'recovered', null)`;
      expect(await due(sql)).toEqual([]);

      await report(sql, 'schedule:ledger.scan_fraud', 'critical');
      await sql`select ops.incident_resolve('schedule:ledger.scan_fraud')`;
      expect(await due(sql)).toEqual([]);
    } finally { await sql.end(); }
  });

  it('a problem that comes back after its resolution is a new incident with a new message', async () => {
    const sql = await migrated('inc_back');
    try {
      const id = await report(sql, 'check:webhook', 'critical');
      await sql`select ops.incident_sent(${id}, 'open', 4)`;
      await sql`select ops.incident_resolve('check:webhook')`;
      await sql`select ops.incident_sent(${id}, 'recovered', null)`;
      await report(sql, 'check:webhook', 'critical');
      expect(await row(sql, 'check:webhook')).toMatchObject({ state: 'open', event_count: 1, send_pending: true, recovery_pending: false });
      expect(await due(sql)).toEqual([{ id, kind: 'open' }]);
    } finally { await sql.end(); }
  });

  it('owner actions: seen silences repeats; mute hides it for N hours; resolve ends it without a message', async () => {
    const sql = await migrated('inc_actions');
    try {
      const id = await report(sql, 'check:disk', 'degraded');
      await sql`select ops.incident_sent(${id}, 'open', 5)`;
      expect(await sql`select ops.incident_ack(${id}, 'seen', 1, 1) as s`).toEqual([{ s: 'acknowledged' }]);
      await ageLastSent(sql, 'check:disk', '3 hours');
      expect(await due(sql)).toEqual([]);

      expect(await sql`select ops.incident_ack(${id}, 'mute', 1, 24) as s`).toEqual([{ s: 'muted' }]);
      await ageLastSent(sql, 'check:disk', '3 hours');
      await report(sql, 'check:disk', 'degraded');
      expect(await due(sql)).toEqual([]);
      await sql`update ops.incidents set muted_until = now() - interval '1 minute' where id = ${id}`;
      expect(await due(sql)).toEqual([{ id, kind: 'open' }]);
      expect(await row(sql, 'check:disk')).toMatchObject({ state: 'open', muted_until: null });

      expect(await sql`select ops.incident_ack(${id}, 'resolve', 1, 1) as s`).toEqual([{ s: 'resolved' }]);
      expect(await due(sql)).toEqual([]);
    } finally { await sql.end(); }
  });

  it('bad owner actions are refused with their codes: not found AJ025, bad state or hours AJ024', async () => {
    const sql = await migrated('inc_refuse');
    try {
      await expect(sql`select ops.incident_ack(999999, 'seen', 1, 1)`).rejects.toMatchObject({ code: 'AJ025' });
      const id = await report(sql, 'check:x', 'critical');
      await expect(sql`select ops.incident_ack(${id}, 'mute', 1, 0)`).rejects.toMatchObject({ code: 'AJ024' });
      await expect(sql`select ops.incident_ack(${id}, 'explode', 1, 1)`).rejects.toMatchObject({ code: 'AJ024' });
      await sql`select ops.incident_ack(${id}, 'resolve', 1, 1)`;
      await expect(sql`select ops.incident_ack(${id}, 'seen', 1, 1)`).rejects.toMatchObject({ code: 'AJ024' });
    } finally { await sql.end(); }
  });

  it('a failed send stays due and stops after ten tries; the list and the detail show the recent reports', async () => {
    const sql = await migrated('inc_fail');
    try {
      const id = await report(sql, 'check:public-app', 'critical', 'Mini App', 'HTTP 502');
      for (let n = 0; n < 10; n++) await sql`select ops.incident_send_failed(${id})`;
      expect(await due(sql)).toEqual([]);
      for (let n = 1; n <= 25; n++) await report(sql, 'check:public-app', 'critical', 'Mini App', `HTTP 502 #${n}`);
      const got = (await sql`select recent from ops.incident_get(${id})`)[0]!['recent'] as { detail: string }[];
      expect(got).toHaveLength(20);
      expect(got[0]!.detail).toBe('HTTP 502 #25');
      const listed = await sql`select id, event_count from ops.incident_list(null, 10)`;
      expect(listed[0]).toMatchObject({ id: String(id), event_count: 26 });
    } finally { await sql.end(); }
  });
});

describe('incident retention (ops.incident_purge)', () => {
  it('deletes resolved incidents older than 30 days and digests older than 14 days, in batches; keeps everything else', async () => {
    const sql = await migrated('inc_purge');
    try {
      const old = await report(sql, 'check:old-resolved', 'critical');
      await sql`select ops.incident_resolve('check:old-resolved')`;
      await sql`update ops.incidents set resolved_at = now() - interval '31 days' where id = ${old}`;
      const recent = await report(sql, 'check:recent-resolved', 'critical');
      await sql`select ops.incident_resolve('check:recent-resolved')`;
      await sql`update ops.incidents set resolved_at = now() - interval '29 days' where id = ${recent}`;
      const open = await report(sql, 'check:still-open', 'critical');
      await sql`update ops.incidents set first_seen_at = now() - interval '90 days', last_seen_at = now() - interval '90 days' where id = ${open}`;
      const digestOld = await report(sql, 'digest:worker:1', 'info');
      await sql`update ops.incidents set last_seen_at = now() - interval '15 days', send_pending = false where id = ${digestOld}`;
      const digestNew = await report(sql, 'digest:worker:2', 'info');
      await sql`update ops.incidents set last_seen_at = now() - interval '13 days', send_pending = false where id = ${digestNew}`;

      expect(await sql`select ops.incident_purge(1) as n`).toEqual([{ n: 1 }]);   // batch of one
      expect(await sql`select ops.incident_purge(10) as n`).toEqual([{ n: 1 }]);  // the second; the rest is kept
      expect(await sql`select ops.incident_purge(10) as n`).toEqual([{ n: 0 }]);
      const left = (await sql`select fingerprint from ops.incidents order by fingerprint`).map((r) => r.fingerprint);
      expect(left).toEqual(['check:recent-resolved', 'check:still-open', 'digest:worker:2']);
    } finally { await sql.end(); }
  });
});
