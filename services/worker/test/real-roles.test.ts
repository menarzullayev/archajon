// Every schedule and every outbox reaction on REAL databases, each on its own schema role (the way production connects).
// The other tests use fake ports; this file is what proves the SQL the worker sends is allowed for the role that sends it.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { resetAlertThrottle } from '../src/alerts.js';
import { outboxHandler } from '../src/outbox-consumer.js';
import { HANDLERS, createScheduler } from '../src/scheduler.js';
import { mediaDir, quiet, realPort, uid } from './helpers.js';

const admin = quiet(inject('adminUrl'), 5);
const jobs = quiet(inject('jobsUrl'), 10);
const urls = { core: inject('coreUrl'), ledger: inject('ledgerUrl'), bot: inject('botUrl'), analytics: inject('analyticsUrl') };
const port = realPort(urls, jobs);
afterAll(async () => { await port.close(); await admin.end(); await jobs.end(); });
beforeEach(() => resetAlertThrottle());

/** Telegram and the two exchange-rate feeds, answered locally. */
const feeds = (async (url: string | URL | Request) => {
  const u = String(url);
  if (u.includes('open.er-api.com')) return new Response(JSON.stringify({ result: 'success', rates: { UZS: 12000, KZT: 500, KGS: 87, TJS: 10, RUB: 90, TRY: 30, EUR: 0.9, GBP: 0.8 } }));
  if (u.includes('api.telegram.org') && u.includes('getStarTransactions')) return new Response(JSON.stringify({ ok: true, result: { transactions: [] } }));
  if (u.includes('api.telegram.org')) return new Response(JSON.stringify({ ok: true }));
  return new Response('{}', { status: 404 });
}) as unknown as typeof fetch;

describe('every schedule runs on real databases with its schema role', () => {
  it('one tick over all schedules: nothing fails, so no schedule sends SQL its role may not run', async () => {
    await jobs`update jobs.schedules set next_run_at = now() - interval '1 minute', locked_by = null, locked_at = null, enabled = true, last_error = null`;
    const dir = mediaDir();
    const logs: string[] = [];
    const s = createScheduler({ sql: jobs, port, workerId: 'real-w1', log: (m) => logs.push(m), mediaDir: dir, botToken: 'test-token-1234', ownerChatId: 5, credit: async () => ({ duplicate: false }), fetch: feeds });
    const r = await s.tick();
    expect(r.failed, logs.filter((l) => l.includes('FAILED')).join('\n')).toEqual([]);
    const names = Object.keys(HANDLERS);
    expect([...r.ran].filter((n) => !names.includes(n)), 'ran but has no handler').toEqual([]);
    expect(names.filter((n) => !r.ran.includes(n)), `not run (log: ${logs.slice(-3).join(' | ')})`).toEqual([]);
    expect((await jobs`select count(*)::int as n from jobs.schedules where last_status = 'ok'`)[0]!.n).toBe(Object.keys(HANDLERS).length);
  });

  it('a schedule sent to the WRONG role is refused by the database (the jobs role cannot run core functions, the core role cannot run ledger ones)', async () => {
    const wrongCore = realPort({ core: inject('jobsUrl') }, jobs);
    await expect(wrongCore.query('core', 'select * from core.purge_expired()')).rejects.toMatchObject({ code: '42501' });
    await wrongCore.close();
    const wrongLedger = realPort({ ledger: inject('coreUrl') }, jobs);
    await expect(wrongLedger.query('ledger', 'select ledger.run_reconciliation()')).rejects.toMatchObject({ code: '42501' });
    await wrongLedger.close();
  });
});

describe('outbox reactions on real databases', () => {
  const user = async (extra = '') => { const id = uid(); await admin.unsafe(`insert into core.users(id, first_name${extra ? ', ' + extra.split('=')[0] : ''}) values (${id}, 'U'${extra ? ', ' + extra.split('=')[1] : ''})`); return id; };
  const notes = (id: number) => admin<{ kind: string; payload: Record<string, unknown>; transactional: boolean; dedupe_key: string }[]>`select kind, payload, transactional, dedupe_key from core.notifications where user_id = ${id} order by id`;
  const ID = () => crypto.randomUUID();

  it('guess, job, refund and refund-rejected events become notifications whose payload is a real JSON OBJECT (not a double-encoded string)', async () => {
    const owner = await user(); const tree = ID(); const job = ID(); const h = outboxHandler('core', port);
    await h({ id: 1, topic: 'guess.submitted.v1', payload: { treeId: tree, ownerId: owner, guesserId: 8, score: 9 } });
    await outboxHandler('jobs', port)({ id: 2, topic: 'job.finished.v1', payload: { jobId: job, userId: owner, ok: true } });
    await outboxHandler('ledger', port)({ id: 3, topic: 'payment.refunded.v1', payload: { userId: owner, chargeId: 'ch_real_1', kind: 'points_pack', stars: 50 } });
    await outboxHandler('ledger', port)({ id: 4, topic: 'refund.rejected.v1', payload: { userId: owner, chargeId: 'ch_real_2' } });
    const n = await notes(owner);
    expect(n.map((x) => x.kind)).toEqual(['guess_received', 'job_done', 'payment_refunded', 'refund_rejected']);
    for (const x of n) expect(typeof x.payload, x.kind).toBe('object');
    expect(n.every((x) => !Array.isArray(x.payload))).toBe(true);
    expect(n[0]!.payload).toMatchObject({ treeId: tree, score: 9, lang: 'uz' });
    expect(n[1]!.payload).toMatchObject({ jobId: job, ok: true });
    expect(n[2]!.payload).toMatchObject({ kind: 'points_pack', stars: 50 });
    expect([n[0]!.transactional, n[1]!.transactional, n[2]!.transactional]).toEqual([false, true, true]);
    // delivered again: no second notification (the dedupe key)
    await h({ id: 1, topic: 'guess.submitted.v1', payload: { treeId: tree, ownerId: owner, guesserId: 8, score: 9 } });
    expect(await notes(owner)).toHaveLength(4);
  });

  it('user.deleted reaches bot, jobs and ledger, each on its own role', async () => {
    const u = uid();
    await admin`insert into core.users(id, first_name) values (${u}, 'D')`;
    await expect(outboxHandler('core', port)({ id: 9, topic: 'user.deleted.v1', payload: { userId: u } })).resolves.toBeUndefined();
    await expect(outboxHandler('core', port)({ id: 9, topic: 'user.deleted.v1', payload: { userId: u } })).resolves.toBeUndefined();   // at-least-once: the repeat is harmless
  });

  it('a paid Stars unlock opens a closed letter of the owner against the real core; a replay and another person\'s event change nothing, a self letter stays sealed', async () => {
    const owner = await user(); const author = await user(); const stranger = await user();
    const [t] = await admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (${owner}, 'u', 'friends') returning id`;
    const [a] = await admin<{ id: number }[]>`insert into core.letters(tree_id, author_id, body, opens_at) values (${t!.id}, ${author}, 'one', now() + interval '30 days') returning id`;
    const [b] = await admin<{ id: number }[]>`insert into core.letters(tree_id, author_id, body, opens_at) values (${t!.id}, ${author}, 'two', now() + interval '30 days') returning id`;
    const [s] = await admin<{ id: number }[]>`insert into core.letters(tree_id, author_id, body, opens_at, self_letter) values (${t!.id}, ${owner}, 'self', now() + interval '400 days', true) returning id`;
    const open = async (id: number) => (await admin`select core.letter_is_open(${id}) as o`)[0]!.o as boolean;
    const h = outboxHandler('ledger', port);
    await h({ id: 30, topic: 'letter.unlock_paid.v1', payload: { ownerId: stranger, letterId: Number(a!.id), chargeId: 'ch-s', stars: 15 } });
    expect([await open(Number(a!.id)), await open(Number(b!.id))]).toEqual([false, false]);   // not the owner: nothing opens
    await h({ id: 31, topic: 'letter.unlock_paid.v1', payload: { ownerId: owner, letterId: Number(a!.id), chargeId: 'ch-1', stars: 15 } });
    await h({ id: 31, topic: 'letter.unlock_paid.v1', payload: { ownerId: owner, letterId: Number(a!.id), chargeId: 'ch-1', stars: 15 } });
    expect([await open(Number(a!.id)), await open(Number(b!.id))]).toEqual([true, false]);
    await h({ id: 32, topic: 'letter.unlock_paid.v1', payload: { ownerId: owner, letterId: null, chargeId: 'ch-2', stars: 39 } });
    expect([await open(Number(a!.id)), await open(Number(b!.id)), await open(Number(s!.id))]).toEqual([true, true, false]);
    expect((await admin`select count(*)::int as n from core.letter_unlocks where owner_id = ${owner}`)[0]!.n).toBe(2);
  });

  it('a paid Stars unlock of a LINK letter opens it for its recipient only, a replay changes nothing, an already open one is left alone', async () => {
    const author = await user(); const rec = await user(); const stranger = await user();
    const [l] = await admin<{ id: number }[]>`insert into core.link_letters(code, author_id, body, recipient_id, claimed_at, opens_at) values (${'Zz' + String(author).padStart(14, '0').slice(-14)}, ${author}, 'Yangi yil muborak, do''st', ${rec}, now(), now() + interval '30 days') returning id`;
    const open = async () => (await admin`select core.link_letter_is_open(${l!.id}) as o`)[0]!.o as boolean;
    const h = outboxHandler('ledger', port);
    const ev = (ownerId: number, chargeId: string) => ({ topic: 'letter.unlock_paid.v1', payload: { ownerId, letterId: Number(l!.id), chargeId, stars: 15, link: true } });
    await h({ id: 40, ...ev(stranger, 'ch-ls') });
    expect(await open()).toBe(false);
    await h({ id: 41, ...ev(rec, 'ch-l1') });
    const at = (await admin`select unlocked_at from core.link_letters where id = ${l!.id}`)[0]!.unlocked_at as Date;
    expect(await open()).toBe(true);
    await h({ id: 41, ...ev(rec, 'ch-l1') });
    expect(((await admin`select unlocked_at from core.link_letters where id = ${l!.id}`)[0]!.unlocked_at as Date).getTime()).toBe(at.getTime());
  });

  it('gift paid and gift refunded work against the real core (record_gift / remove_gift) and repeat safely', async () => {
    const owner = await user(); const sender = await user();
    const [t] = await admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (${owner}, 'g', 'friends') returning id`;
    const order = ID(); const paid = { orderId: order, treeId: t!.id, senderId: sender, ownerId: owner, giftId: 'star', stars: 50 };
    const h = outboxHandler('ledger', port);
    await h({ id: 10, topic: 'gift.paid.v1', payload: paid });
    await h({ id: 10, topic: 'gift.paid.v1', payload: paid });
    expect((await admin`select count(*)::int as n from core.tree_gifts where id = ${order}`)[0]!.n).toBe(1);
    expect((await notes(owner)).map((x) => x.kind)).toEqual(['gift_received']);
    await h({ id: 11, topic: 'gift.refunded.v1', payload: { orderId: order } });
    await h({ id: 11, topic: 'gift.refunded.v1', payload: { orderId: order } });
    expect((await admin`select count(*)::int as n from core.tree_gifts where id = ${order} and deleted_at is null`)[0]!.n).toBe(0);   // soft delete: the gift is off the tree
  });
});
