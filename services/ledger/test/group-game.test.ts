// Owner decision 81: free points of the group game ("group_game"): credits only, 5 a day, one booking per (game, person) key.
import { afterAll, describe, expect, it } from 'vitest';
import { post, sql, uid } from './helpers.js';

afterAll(async () => { await sql.end(); });
const grant = (u: number, delta: number, key: string) => post('/v1/entries', { userId: u, delta, reason: 'group_game', ref: 'game', idempotencyKey: key });

describe('group_game entries', () => {
  it('are credits only and book once per key', async () => {
    const u = uid();
    expect((await grant(u, -1, `gg-${u}-neg`)).json).toEqual({ error: 'CREDIT_ONLY_REASON' });
    const key = `groupgame:g1:${u}`;
    expect((await grant(u, 5, key)).json).toMatchObject({ balance: 5, duplicate: false });
    expect((await grant(u, 5, key)).json).toMatchObject({ balance: 5, duplicate: true });
    expect((await sql`select reason, delta from ledger.entries where user_id = ${u}`).map((r) => [r.reason, Number(r.delta)])).toEqual([['group_game', 5]]);
  });
  it('the last wall holds: at most 5 points an event and 5 a day, whatever the bot says', async () => {
    const u = uid();
    expect((await grant(u, 6, `gg-${u}-big`)).json).toEqual({ error: 'EARN_LIMIT' });
    expect((await grant(u, 3, `gg-${u}-a`)).status).toBe(200);
    expect((await grant(u, 3, `gg-${u}-b`)).json).toEqual({ error: 'EARN_LIMIT' });   // 3 + 3 > 5
    expect((await grant(u, 2, `gg-${u}-c`)).status).toBe(200);
  });
});
