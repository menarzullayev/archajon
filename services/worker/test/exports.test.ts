import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encryptField, parseKeyRing } from '@archajon/shared';
import { buildExports, expireExports } from '../src/exports.js';
import type { MaintenancePort, Schema } from '../src/scheduler.js';
import { mediaDir } from './helpers.js';

const ID = '11111111-2222-4333-8444-555555555555';
const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } }));

/** A scripted maintenance port: records every call and answers like the database functions do. */
function port(o: { claims?: Record<string, unknown>[]; fail?: Schema; bot?: unknown; expired?: string[] } = {}) {
  const calls: { schema: Schema; sql: string; params: unknown[] }[] = [];
  const claims = [...(o.claims ?? [{ id: ID, user_id: 42 }])];
  const p: MaintenancePort = {
    tx: (schema, fn) => fn((sql, params) => p.query(schema, sql, params)),
    async query(schema, sql, params = []) {
      calls.push({ schema, sql, params });
      if (sql.includes('claim_export')) { const c = claims.shift(); return c ? [c] : []; }
      if (sql.includes('expire_exports')) return (o.expired ?? []).map((asset_path) => ({ asset_path }));
      if (o.fail === schema && sql.includes('export_user_data')) throw new Error(`${schema} down`);
      if (sql.includes('core.export_user_data')) return [{ d: { profile: { name: 'Ali' } } }];
      if (sql.includes('ledger.export_user_data')) return [{ d: { entries: [] } }];
      if (sql.includes('bot.export_user_data')) return [{ d: o.bot ?? { tickets: [] } }];
      if (sql.includes('jobs.export_user_data')) return [{ d: [] }];
      return [];
    },
  };
  return { p, calls };
}

describe('export builder', () => {
  it('writes one private JSON file with all four schemas and records the size', async () => {
    const dir = mediaDir(); const { p, calls } = port();
    expect(await buildExports({ port: p, mediaDir: dir, log: () => {}, now: () => new Date('2026-12-14T10:00:00Z') })).toBe(1);
    const file = join(dir, 'exports', `${ID}.json`);
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    expect(doc).toMatchObject({ exportedAt: '2026-12-14T10:00:00.000Z', userId: 42, core: { profile: { name: 'Ali' } }, ledger: { entries: [] }, jobs: [] });
    expect(process.platform === 'win32' || (statSync(file).mode & 0o077) === 0).toBe(true);   // not readable by other users
    const fin = calls.find((c) => c.sql.includes('finish_export'))!;
    expect(fin.params).toEqual([ID, `exports/${ID}.json`, statSync(file).size]);
    expect(calls.map((c) => c.schema).filter((s) => s !== 'core' || true)).toEqual(expect.arrayContaining(['core', 'ledger', 'bot', 'jobs']));
  });

  it('decrypts support messages for the user and never leaves ciphertext or key ids in the file', async () => {
    const dir = mediaDir();
    const { enc, keyId } = encryptField(ring, 'my card payment failed', 'bot.support_messages:7');
    const bot = { tickets: [{ id: 7, messages: [{ author: 'user', body: null, body_enc: enc.toString('base64'), key_id: keyId }, { author: 'staff', body: 'plain old reply', body_enc: null, key_id: null }] }] };
    await buildExports({ port: port({ bot }).p, mediaDir: dir, ring, log: () => {} });
    const text = readFileSync(join(dir, 'exports', `${ID}.json`), 'utf8');
    expect(JSON.parse(text).bot.tickets[0].messages.map((m: { body: string }) => m.body)).toEqual(['my card payment failed', 'plain old reply']);
    expect(text).not.toContain('body_enc');
    expect(text).not.toContain('key_id');
  });

  it('a failing schema fails the export (no half-empty file), records the reason, and the next export still runs', async () => {
    const dir = mediaDir(); const logs: string[] = [];
    const { p, calls } = port({ fail: 'ledger', claims: [{ id: ID, user_id: 42 }, { id: '22222222-2222-4333-8444-555555555555', user_id: 43 }] });
    await buildExports({ port: p, mediaDir: dir, log: (m) => logs.push(m) });
    expect(existsSync(join(dir, 'exports', `${ID}.json`))).toBe(false);
    const fails = calls.filter((c) => c.sql.includes('fail_export'));
    expect(fails).toHaveLength(2);
    expect(fails[0]!.params).toEqual([ID, 'ledger down']);
    expect(logs[0]).toContain('failed');
  });

  it('encrypted messages without a key ring fail the export instead of leaking ciphertext or dropping messages', async () => {
    const dir = mediaDir(); const { enc, keyId } = encryptField(ring, 'secret', 'bot.support_messages:1');
    const { p, calls } = port({ bot: { tickets: [{ id: 1, messages: [{ body: null, body_enc: enc.toString('base64'), key_id: keyId }] }] } });
    await buildExports({ port: p, mediaDir: dir, log: () => {} });
    expect(calls.find((c) => c.sql.includes('fail_export'))!.params[1]).toContain('FIELD_KEYS');
    expect(existsSync(join(dir, 'exports', `${ID}.json`))).toBe(false);
  });

  it('builds at most 5 per tick', async () => {
    const dir = mediaDir();
    const claims = Array.from({ length: 8 }, (_, i) => ({ id: `3333333${i}-2222-4333-8444-555555555555`, user_id: 100 + i }));
    expect(await buildExports({ port: port({ claims }).p, mediaDir: dir, log: () => {} })).toBe(5);
  });
});

describe('export expiry', () => {
  it('deletes the files of expired exports and ignores names it does not recognise', async () => {
    const dir = mediaDir(); const { p } = port();
    await buildExports({ port: p, mediaDir: dir, log: () => {} });
    const file = join(dir, 'exports', `${ID}.json`);
    expect(existsSync(file)).toBe(true);
    const logs: string[] = [];
    expect(await expireExports({ port: port({ expired: [`exports/${ID}.json`, '../../etc/passwd', 'exports/not-a-uuid.json'] }).p, mediaDir: dir, log: (m) => logs.push(m) })).toBe(3);
    expect(existsSync(file)).toBe(false);
    expect(logs).toHaveLength(2);   // both odd names were refused, nothing outside the exports folder was touched
  });
});
