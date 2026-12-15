import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing } from '@archajon/shared';
import { pgSupport } from '../src/support.js';
import { t } from '../src/i18n.js';
import { U, msg, setup, uid } from './helpers.js';

const base = setup();
const support = pgSupport(base.sql, parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } })));
const w = setup({ support });
afterAll(async () => { await base.sql.end(); await w.sql.end(); });
beforeEach(async () => { w.tg.sent.length = 0; await w.sql`delete from bot.user_state`; await w.sql`delete from bot.support_messages`; await w.sql`delete from bot.support_tickets`; await w.sql`delete from bot.rate_limit_counters`; });
const count = async (table: string) => Number((await w.sql.unsafe(`select count(*) as n from bot.${table}`))[0]!.n);

describe('who may do what (permissions)', () => {
  it('support state is per user: user B cannot capture, cancel or read user A\'s pending step', async () => {
    const a = { ...U, id: uid() }, b = { ...U, id: uid() };
    await w.deliver(msg('/paysupport', { from: a }));
    await w.deliver(msg('/cancel', { from: b }));                       // B has no step: nothing to cancel
    expect(w.tg.sent.at(-1)!.text).toBe(t('en', 'unknown'));
    await w.deliver(msg('b writes something', { from: b }));            // B is not in the step: ignored
    expect(await count('support_messages')).toBe(0);
    await w.deliver(msg('a writes the real problem', { from: a }));     // A is still pending
    expect(await count('support_messages')).toBe(1);
    expect((await w.sql`select user_id from bot.support_tickets`).map((r) => Number(r.user_id))).toEqual([a.id]);
  });
  it('text sent in a group is never captured by a pending support step of the same user', async () => {
    await w.deliver(msg('/paysupport'));
    await w.deliver(msg('this is said in a group', { chat: 'group' }));
    expect(await count('support_messages')).toBe(0);
    expect(w.tg.sent.at(-1)!.text).toBe(t('en', 'supportAsk'));          // and the group got no reply
  });
  it('20 parallel /paysupport in a group never create state or tickets', async () => {
    await Promise.all(Array.from({ length: 20 }, () => w.deliver(msg('/paysupport', { chat: 'group', from: { ...U, id: uid() } }))));
    expect(Number((await w.sql`select count(*) as n from bot.user_state where step is not null`)[0]!.n)).toBe(0);   // a stored language is not support state
    expect(await count('support_tickets')).toBe(0);
  });
  it('a support ticket opened by one user collects no follow-up from another user', async () => {
    const a = { ...U, id: uid() }, b = { ...U, id: uid() };
    for (const u of [a, b]) { await w.deliver(msg('/paysupport', { from: u })); await w.deliver(msg('problem of ' + u.id, { from: u })); }
    const rows = await w.sql`select user_id, count(*) over (partition by user_id) as n from bot.support_tickets order by id`;
    expect(rows.map((r) => Number(r.user_id)).sort()).toEqual([a.id, b.id].sort());
    expect(await count('support_messages')).toBe(2);
  });
  it('in a group the bot answers only commands it owns: plain text and unknown commands get silence', async () => {
    await base.deliver(msg('hello everyone', { chat: 'group' }));
    await base.deliver(msg('/somebotelse', { chat: 'group' }));
    expect(base.tg.sent).toHaveLength(0);
  });
});
