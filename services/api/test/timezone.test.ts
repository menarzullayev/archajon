// W3 (ARCHA.45): PUT /v1/me { timezone } stores the device zone and moves the owner's STILL CLOSED wishes to his local New Year midnight, once per wish.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
let a: string;
beforeEach(async () => { await reset(env); a = await mkUser(env, 1, 'Alisher'); await mkUser(env, 2, 'Other'); });

const put = (token: string, timezone: unknown, extra: object = {}) => call(env, 'PUT', '/v1/me', { token, body: { timezone, ...extra } });
const tzOf = async (id: number) => (await env.admin`select timezone, tz_changes from core.users where id = ${id}`)[0]!;
async function tree(owner: number) { return (await env.admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (${owner}, 't', 'friends') returning id`)[0]!.id; }
/** A wish written by user 2. opens_at is the default (the trigger gives the owner's local New Year); `o` can override columns. */
async function wish(treeId: string, o: { opensAt?: string; createdAt?: string; notified?: boolean } = {}) {
  const [l] = await env.admin<{ id: string }[]>`insert into core.letters(tree_id, author_id, body, created_at, opens_at, open_notified_at)
    values (${treeId}, 2, 'Yangi yil muborak', ${o.createdAt ?? new Date().toISOString()}::timestamptz, coalesce(${o.opensAt ?? null}::timestamptz, timestamptz '2027-01-01 00:00:00+05'), ${o.notified ? new Date() : null}) returning id`;
  return l!.id;
}
const opensAt = async (id: string) => (await env.admin`select opens_at, reschedule_count from core.letters where id = ${id}`)[0]!;
/** The expected opening: local New Year midnight of the year after `from`, in zone `tz`. */
const expected = async (tz: string, from: string) => (await env.admin<{ t: Date }[]>`select core.next_new_year(${tz}, ${from}::timestamptz) as t`)[0]!.t;

describe('PUT /v1/me { timezone }', () => {
  it('saves the zone, GET /v1/me shows it, the same zone again changes nothing; default is Asia/Tashkent', async () => {
    expect((await call(env, 'GET', '/v1/me', { token: a })).json.timezone).toBe('Asia/Tashkent');
    expect((await put(a, 'Europe/Istanbul')).json).toMatchObject({ timezone: 'Europe/Istanbul' });
    expect((await call(env, 'GET', '/v1/me', { token: a })).json.timezone).toBe('Europe/Istanbul');
    await put(a, 'Europe/Istanbul');
    expect(await tzOf(1)).toMatchObject({ timezone: 'Europe/Istanbul', tz_changes: 1 });   // not counted twice
    expect((await put(a, 'UTC', { languageCode: 'ru' })).json).toMatchObject({ timezone: 'UTC', languageCode: 'ru' });
  });

  it('refuses unknown or malformed zones and leaves the stored one alone', async () => {
    for (const z of ['Mars/Base', 'Not a zone', 'x'.repeat(65), '', 5, null, 'Asia/Tashkent; drop table core.users']) expect((await put(a, z)).status, String(z)).toBe(400);
    expect((await put(a, 'Mars/Base')).json).toEqual({ error: 'BAD_TIMEZONE' });
    expect((await call(env, 'PUT', '/v1/me', { token: a, body: { timezone: 'UTC', userId: 2 } })).status).toBe(400);
    expect((await call(env, 'PUT', '/v1/me', { token: a, body: {} })).status).toBe(400);
    expect((await call(env, 'PUT', '/v1/me', { body: { timezone: 'UTC' } })).status).toBe(401);
    expect(await tzOf(1)).toMatchObject({ timezone: 'Asia/Tashkent', tz_changes: 0 });
  });

  it('moves a closed wish to the new local New Year midnight, ONCE; the second change leaves it', async () => {
    const t = await tree(1);
    const w = await wish(t);
    const created = (await env.admin<{ c: Date }[]>`select created_at as c from core.letters where id = ${w}`)[0]!.c.toISOString();
    expect((await opensAt(w)).opens_at).toEqual(await expected('Asia/Tashkent', created));
    await put(a, 'America/New_York');
    expect(await opensAt(w)).toMatchObject({ opens_at: await expected('America/New_York', created), reschedule_count: 1 });
    expect((await put(a, 'Europe/Istanbul')).status).toBe(200);   // the zone is saved even though this wish is not moved again
    expect(await opensAt(w)).toMatchObject({ opens_at: await expected('America/New_York', created), reschedule_count: 1 });
    expect((await tzOf(1)).timezone).toBe('Europe/Istanbul');
  });

  it('touches nothing that is open, announced, unlocked early, or somebody else\'s; and never moves a wish into the past', async () => {
    const t = await tree(1), t2 = await tree(2);
    const open = await wish(t, { opensAt: new Date(Date.now() - 3600_000).toISOString() });
    const notified = await wish(t, { notified: true });
    const unlocked = await wish(t);
    await env.admin`insert into core.letter_unlocks(letter_id, owner_id, ledger_ref) values (${unlocked}, 1, ${'unlock-ref-' + unlocked})`;
    const old = await wish(t, { createdAt: new Date(Date.now() - 400 * 86400_000).toISOString(), opensAt: new Date(Date.now() + 86400_000).toISOString() });   // New Year after its creation is long past
    const others = await wish(t2);
    const before = await Promise.all([open, notified, unlocked, old, others].map(opensAt));
    await put(a, 'Pacific/Auckland');
    expect(await Promise.all([open, notified, unlocked, old, others].map(opensAt))).toEqual(before);
  });

  it('date line, DST and hemisphere: the wish opens at local midnight of Jan 1 in UTC+14, UTC-12 and a summer-time zone', async () => {
    const created = new Date().toISOString();
    for (const [i, tz] of (['Pacific/Kiritimati', 'Etc/GMT+12', 'Australia/Sydney', 'Pacific/Apia', 'Asia/Kolkata'] as const).entries()) {
      const id = 10 + i; await mkUser(env, id, 'U' + id);
      const w = await wish(await tree(id), { createdAt: created });
      await put(await mkUser(env, id, 'U' + id), tz);
      const got = (await opensAt(w)).opens_at as Date;
      const local = (await env.admin<{ s: string }[]>`select to_char(${got.toISOString()}::timestamptz at time zone ${tz}, 'MM-DD HH24:MI') as s`)[0]!.s;
      expect(local, tz).toBe('01-01 00:00');
    }
    // UTC+14 opens 26 hours before UTC-12
    const k = await env.admin`select (select opens_at from core.letters where tree_id in (select id from core.trees where owner_id = 10)) as a, (select opens_at from core.letters where tree_id in (select id from core.trees where owner_id = 11)) as b`;
    expect((k[0]!.b as Date).getTime() - (k[0]!.a as Date).getTime()).toBe(26 * 3600_000);
  });

  it('a wish written on Dec 31 / Jan 1 keeps the year rule of next_new_year (the year after the zone-local date of writing)', async () => {
    const t = await tree(1);
    const dec31 = await wish(t, { createdAt: '2026-12-31T20:00:00Z', opensAt: new Date(Date.now() + 86400_000).toISOString() });
    await put(a, 'Asia/Tokyo');   // 2027-01-01 05:00 in Tokyo: the next New Year is 2028-01-01
    const got = (await opensAt(dec31)).opens_at as Date;
    expect(got.toISOString()).toBe(new Date('2027-12-31T15:00:00Z').toISOString());
  });

  it('at most 5 real changes in 24 hours (429 TIMEZONE_LIMIT), then it works again; the last write wins (two devices)', async () => {
    for (const z of ['UTC', 'Europe/Paris', 'Asia/Tokyo', 'America/Chicago', 'Asia/Dubai']) expect((await put(a, z)).status, z).toBe(200);
    const r = await put(a, 'Europe/Istanbul');
    expect([r.status, r.json]).toEqual([429, { error: 'TIMEZONE_LIMIT' }]);
    expect((await tzOf(1)).timezone).toBe('Asia/Dubai');
    await env.admin`update core.users set tz_changed_at = now() - interval '25 hours' where id = 1`;
    expect((await put(a, 'Europe/Istanbul')).status).toBe(200);
    expect(await tzOf(1)).toMatchObject({ timezone: 'Europe/Istanbul', tz_changes: 1 });
  });
});
