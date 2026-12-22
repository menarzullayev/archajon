import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FEATURE_SWITCHES } from '@archajon/shared';
import { FEATURES_TTL_MS } from '../src/features.ts';
import { makeEnv, reset, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

// Kill switches (core.feature_flags, migration 0048): ai_jobs, link_letters, send_points, card_chat. Only `enabled` counts; off = 503 FEATURE_PAUSED before anything is charged.
const media = mkdtempSync(join(tmpdir(), 'archajon-feat-media-'));
mkdirSync(join(media, 'out'));
let env: Env;
let leap = 0;
beforeAll(async () => { env = await makeEnv({ MEDIA_DIR: media }); });
afterAll(async () => { await env.close(); });
beforeEach(async () => {
  await reset(env);
  await env.admin`truncate jobs.jobs, core.rate_limit_counters cascade`;
  await env.admin`insert into core.users(id, first_name, language_code) values (6001, 'A', 'uz'), (6002, 'B', 'uz')`;
  await env.admin`delete from core.feature_flags where key = any(${[...FEATURE_SWITCHES]})`;
  await env.admin`insert into core.feature_flags(key, enabled) select k, true from unnest(${[...FEATURE_SWITCHES]}::text[]) k`;
  env.ledger.spends = []; env.ledger.invoices = [];
  env.clock.ms = Date.now() + (++leap) * 3_600_000;   // far later than any earlier test's cached read: every test starts with a fresh read
});
const set = async (key: string, enabled: boolean) => { await env.admin`update core.feature_flags set enabled = ${enabled} where key = ${key}`; env.clock.ms += FEATURES_TTL_MS + 1; };
const look = { name: 'Aziza', recipientKind: 'mother', language: 'uz', design: 'classic', style: 'script', wish: 'Onajon, mehringiz mening eng katta boyligim.', mark: true };
const cardImage = (key: string) => internalCall(env, 'POST', '/internal/users/6001/card/jobs', { kind: 'card_image', params: look, idempotencyKey: key });
const transfer = () => internalCall(env, 'POST', '/internal/users/6001/points/transfer', { toUserId: 6002, amount: 1, key: `t${Math.random().toString(36).slice(2, 12)}` });
const unlockPoints = () => internalCall(env, 'POST', '/internal/users/6001/card/unlock-points', { key: `u${Math.random().toString(36).slice(2, 12)}` });
const letters = (uid: number, body: Record<string, unknown>) => internalCall(env, 'POST', `/internal/users/${uid}/letters`, { profile: { firstName: 'X' }, ...body });
const pass = async (uid: number) => { await letters(uid, { op: 'consent' }); await letters(uid, { op: 'age', band: '18plus' }); };

describe('migration 0048', () => {
  it('seeds the four switches on (the real migration file); the look-step switch: 0092 seeds it OFF, 0093 on, 0094 OFF again', async () => {
    const sql = (await import('node:fs')).readFileSync(new URL('../../../packages/db/migrations/0048_feature_switches.sql', import.meta.url), 'utf8');
    for (const k of FEATURE_SWITCHES.filter((k) => k !== 'greeting_look')) expect(sql).toContain(`'${k}', true, 100`);
    const look = (await import('node:fs')).readFileSync(new URL('../../../packages/db/migrations/0092_greeting_look.sql', import.meta.url), 'utf8');
    expect(look).toContain("('greeting_look', false, 100)");
    const on = (await import('node:fs')).readFileSync(new URL('../../../packages/db/migrations/0093_greeting_look_on.sql', import.meta.url), 'utf8');
    expect(on).toContain("set enabled = true where key = 'greeting_look'");
    const off = (await import('node:fs')).readFileSync(new URL('../../../packages/db/migrations/0094_greeting_look_off.sql', import.meta.url), 'utf8');
    expect(off).toContain("set enabled = false where key = 'greeting_look'");
    const back = (await import('node:fs')).readFileSync(new URL('../../../packages/db/migrations/0113_greeting_look_on.sql', import.meta.url), 'utf8');
    expect(back).toContain("set enabled = true where key = 'greeting_look'");
    const off2 = (await import('node:fs')).readFileSync(new URL('../../../packages/db/migrations/0114_greeting_look_off.sql', import.meta.url), 'utf8');
    expect(off2).toContain("set enabled = false where key = 'greeting_look'");
    const on3 = (await import('node:fs')).readFileSync(new URL('../../../packages/db/migrations/0115_greeting_look_on.sql', import.meta.url), 'utf8');
    expect(on3).toContain("set enabled = true where key = 'greeting_look'");
  });
});

describe('ai_jobs', () => {
  it('on: a card picture starts; off: 503 FEATURE_PAUSED, no job and nothing charged; the other switches keep working', async () => {
    expect((await cardImage('feat-img-0001')).status).toBe(202);
    await set('ai_jobs', false);
    const r = await cardImage('feat-img-0002');
    expect([r.status, r.json.error]).toEqual([503, 'FEATURE_PAUSED']);
    expect((await env.admin`select count(*)::int as n from jobs.jobs`)[0]!.n).toBe(1);
    expect((await transfer()).status).not.toBe(503);
    await set('ai_jobs', true);
    expect((await cardImage('feat-img-0003')).status).toBe(202);
  });
});
describe('card_chat', () => {
  it('off: the card routes refuse (jobs, unlock with points) while ai_jobs stays on', async () => {
    await set('card_chat', false);
    for (const r of [await cardImage('feat-cc-0001'), await unlockPoints()]) { expect(r.status).toBe(503); expect(r.json).toEqual({ error: 'FEATURE_PAUSED' }); }
    expect(env.ledger.spends).toEqual([]);
    expect((await internalCall(env, 'GET', '/internal/users/6001/card')).status).toBe(200);   // reads stay open
  });
});
describe('send_points', () => {
  it('off: sending points is refused before the ledger is touched', async () => {
    await set('send_points', false);
    const r = await transfer();
    expect([r.status, r.json.error]).toEqual([503, 'FEATURE_PAUSED']);
  });
});
describe('link_letters', () => {
  it('off: writing and taking are refused, the lists stay open', async () => {
    await pass(6001); await pass(6002);
    await set('link_letters', false);
    const w = await letters(6001, { op: 'linkCreate', body: 'Yangi yilingiz muborak bo\'lsin, do\'stim!', anonymous: false });
    expect([w.status, w.json.error]).toEqual([503, 'FEATURE_PAUSED']);
    const t = await letters(6002, { op: 'linkClaim', code: 'AbCdEfGhIjKlMnOp' });
    expect([t.status, t.json.error]).toEqual([503, 'FEATURE_PAUSED']);
    expect((await internalCall(env, 'POST', '/internal/users/6001/letters', { op: 'linkList' })).status).toBe(200);
    await set('link_letters', true);
    expect((await letters(6001, { op: 'linkCreate', body: 'Yangi yilingiz muborak bo\'lsin, do\'stim!', anonymous: false })).status).toBe(201);
  });
});
describe('safety of the reader', () => {
  it('a missing row never turns a feature off, and a change shows only after the cache time', async () => {
    await env.admin`delete from core.feature_flags where key = 'send_points'`;
    env.clock.ms += FEATURES_TTL_MS + 1;
    expect((await transfer()).status).not.toBe(503);
    await env.admin`insert into core.feature_flags(key, enabled) values ('send_points', false)`;
    expect((await transfer()).status).not.toBe(503);   // still the cached state
    env.clock.ms += FEATURES_TTL_MS + 1;
    expect((await transfer()).status).toBe(503);
  });
});
