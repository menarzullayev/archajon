import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing } from '@archajon/shared';
import { U, msg, setup } from './helpers.js';
import { pgSupport, SUPPORT_MAX_CHARS } from '../src/support.js';

const key = () => randomBytes(32).toString('base64');
const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: key() } }));
const h = setup();
const support = pgSupport(h.sql, ring);
const w = setup({ support });
afterAll(async () => { await h.sql.end(); await w.sql.end(); });

const SECRET = 'my card payment 4242 failed, order A-77';
beforeEach(async () => {
  w.tg.sent.length = 0;
  await h.sql`delete from bot.support_messages`; await h.sql`delete from bot.support_tickets`;
  await h.sql`delete from bot.user_state`; await h.sql`delete from bot.rate_limit_counters`;
});
const say = async (text: string) => { await w.deliver(msg(text)); return w.tg.sent.at(-1)?.text ?? ''; };

describe('payment support intake', () => {
  it('without a key ring /paysupport only shows the instructions and text is ignored', async () => {
    await h.deliver(msg('/paysupport'));
    expect(h.tg.sent.at(-1)!.text).toContain('/paysupport'.slice(0, 0) + 'Payment help');
    const before = h.tg.sent.length;
    await h.deliver(msg('hello there'));
    expect(h.tg.sent.length).toBe(before);
    expect((await h.sql`select count(*)::int as n from bot.support_messages`)[0]!.n).toBe(0);
  });

  it('the next private text after /paysupport becomes an encrypted ticket message; nothing readable reaches the database', async () => {
    expect(await say('/paysupport')).toContain('encrypted');
    expect(await say(SECRET)).toContain('received');
    const rows = await h.sql`select m.body, m.body_enc, m.key_id, t.user_id, t.topic from bot.support_messages m join bot.support_tickets t on t.id = m.ticket_id`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ body: null, key_id: 1, user_id: String(U.id), topic: 'payment' });
    expect(Buffer.from(rows[0]!.body_enc as Buffer).includes(Buffer.from('payment'))).toBe(false);   // ciphertext, not text
    const [t] = await h.sql<{ id: number }[]>`select id from bot.support_tickets`;
    expect((await support.messages(t!.id)).map((m) => m.body)).toEqual([SECRET]);
    // the raw text is nowhere else in the bot schema either
    expect((await h.sql`select count(*)::int as n from bot.user_state where data::text like '%card%'`)[0]!.n).toBe(0);
    // the step is over: the next ordinary message is not stored
    const before = (await h.sql`select count(*)::int as n from bot.support_messages`)[0]!.n;
    await say('thanks');
    expect((await h.sql`select count(*)::int as n from bot.support_messages`)[0]!.n).toBe(before);
  });

  it('follow-ups join the same open ticket; /cancel ends the step without storing anything', async () => {
    await say('/paysupport'); await say('first'); await say('/paysupport'); await say('second');
    expect((await h.sql`select count(*)::int as n from bot.support_tickets`)[0]!.n).toBe(1);
    expect((await h.sql`select count(*)::int as n from bot.support_messages`)[0]!.n).toBe(2);
    await say('/paysupport');
    expect(await say('/cancel')).toBe('Cancelled.');
    await say('should not be stored');
    expect((await h.sql`select count(*)::int as n from bot.support_messages`)[0]!.n).toBe(2);
  });

  it('a stale step (older than 30 minutes) does not capture a message', async () => {
    await say('/paysupport');
    await h.sql`update bot.user_state set updated_at = now() - interval '31 minutes'`;
    await say('too late');
    expect((await h.sql`select count(*)::int as n from bot.support_messages`)[0]!.n).toBe(0);
  });

  it('at most 5 messages per hour; too long messages are refused before storage; groups never start intake', async () => {
    for (let i = 0; i < 5; i++) { await say('/paysupport'); expect(await say(`m${i}`)).toContain('received'); }
    await say('/paysupport');
    expect(await say('m6')).toContain('At most 5');
    expect((await h.sql`select count(*)::int as n from bot.support_messages`)[0]!.n).toBe(5);
    await h.sql`delete from bot.rate_limit_counters`;
    await say('/paysupport');
    expect(await say('x'.repeat(SUPPORT_MAX_CHARS + 1))).toContain('Temporary error');
    expect((await h.sql`select count(*)::int as n from bot.support_messages`)[0]!.n).toBe(5);
    await w.deliver(msg('/paysupport', { chat: 'group' }));
    expect((await h.sql`select count(*)::int as n from bot.user_state where step is not null and user_id = ${U.id}`)[0]!.n).toBe(1);   // only the private step from above
  });

  it('a ciphertext moved to another ticket does not decrypt (bound to its ticket)', async () => {
    await say('/paysupport'); await say(SECRET);
    const [m] = await h.sql<{ ticket_id: number; body_enc: Buffer; key_id: number }[]>`select ticket_id, body_enc, key_id from bot.support_messages`;
    const [other] = await h.sql<{ id: number }[]>`insert into bot.support_tickets(user_id, topic) values (999, 'other') returning id`;
    await h.sql`insert into bot.support_messages(ticket_id, author, body_enc, key_id) values (${other!.id}, 'user', ${m!.body_enc}, ${m!.key_id})`;
    await expect(support.messages(other!.id)).rejects.toThrow();
  });
});

describe('W4 /feedback', () => {
  it('without a key ring /feedback says it is not available and stores nothing', async () => {
    await h.deliver(msg('/feedback'));
    expect(h.tg.sent.at(-1)!.text).toContain('not available');
    await h.deliver(msg('my idea'));
    expect((await h.sql`select count(*)::int as n from bot.support_messages`)[0]!.n).toBe(0);
  });

  it('the next private text becomes an ENCRYPTED topic `other` ticket; the owner can read it and answer it like a support message', async () => {
    expect(await say('/feedback')).toContain('encrypted');
    expect(await say('please add a night theme for the tree 4242')).toContain('received');
    const rows = await h.sql`select m.body, m.body_enc, m.key_id, t.topic, t.user_id, t.id as tid from bot.support_messages m join bot.support_tickets t on t.id = m.ticket_id`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ body: null, topic: 'other', user_id: String(U.id) });
    expect(Buffer.from(rows[0]!.body_enc as Buffer).includes('night theme')).toBe(false);
    expect((await support.ticket(rows[0]!.tid as number))!.thread[0]!.body).toBe('please add a night theme for the tree 4242');
    expect(await support.staffReply(rows[0]!.tid as number, 'thanks, planned')).toBe(U.id);
    expect((await support.list('answered')).map((t) => t.topic)).toEqual(['other']);
  });

  it('feedback and payment support keep separate tickets and separate hourly limits; /cancel stops either', async () => {
    await say('/paysupport'); await say('pay problem');
    await say('/feedback'); await say('feedback one');
    const topics = (await h.sql`select topic from bot.support_tickets order by id`).map((r) => r.topic);
    expect(topics).toEqual(['payment', 'other']);
    for (let i = 0; i < 4; i++) { await say('/feedback'); expect(await say(`f${i}`)).toContain('received'); }   // 5 feedback messages in total
    await say('/feedback');
    expect(await say('f6')).toContain('At most 5');
    await say('/paysupport');
    expect(await say('still can ask for payment help')).toContain('received');   // not locked out
    await say('/feedback');
    expect(await say('/cancel')).toContain('Cancelled');
    expect((await h.sql`select count(*)::int as n from bot.user_state where step is not null and user_id = ${U.id}`)[0]!.n).toBe(0);
  });

  it('a group chat never starts feedback intake', async () => {
    await w.deliver(msg('/feedback', { chat: 'group' }));
    expect((await h.sql`select count(*)::int as n from bot.user_state where step is not null`)[0]!.n).toBe(0);
    expect(w.tg.sent.at(-1)!.text).toContain('not available');
  });
});
