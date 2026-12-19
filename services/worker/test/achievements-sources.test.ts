// FLOWS-1 (achievements by name) and marketing source purchases, on REAL databases with the roles production uses.
import { afterAll, describe, expect, it } from 'vitest';
import { inject } from './inject.js';
import { outboxHandler } from '../src/outbox-consumer.js';
import { quiet, realPort, uid } from './helpers.js';

const admin = quiet(inject('adminUrl'), 5);
const jobs = quiet(inject('jobsUrl'), 10);
const port = realPort({ core: inject('coreUrl'), ledger: inject('ledgerUrl'), bot: inject('botUrl'), analytics: inject('analyticsUrl') }, jobs);
afterAll(async () => { await port.close(); await admin.end(); await jobs.end(); });

const core = outboxHandler('core', port);
const ledger = outboxHandler('ledger', port);
const user = async () => { const id = uid(); await admin`insert into core.users(id, first_name) values (${id}, 'U')`; return id; };
const tree = async (owner: number) => (await admin<{ id: string }[]>`insert into core.trees(owner_id, title, topic) values (${owner}, 'T', 'friends') returning id`)[0]!.id;
const guess = async (treeId: string, by: number) => admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values (${treeId}, ${by}, 'G', 5, '[0,0,0,0,0,0,0,0,0,0]')`;
const codes = async (id: number) => (await admin<{ code: string }[]>`select code from core.user_achievements where user_id = ${id} order by code`).map((r) => r.code);
const ID = () => crypto.randomUUID();
const created = (owner: number, treeId: string) => core({ id: 1, topic: 'tree.created.v1', payload: { treeId, ownerId: owner } });
const guessed = (owner: number, treeId: string, by: number) => core({ id: 2, topic: 'guess.submitted.v1', payload: { treeId, ownerId: owner, guesserId: by, score: 5 } });

describe('FLOWS-1: achievements are granted from the outbox events, once', () => {
  it('tree.created grants first_tree to the owner; a repeated event changes nothing', async () => {
    const o = await user(); const t = await tree(o);
    await created(o, t); await created(o, t);
    expect(await codes(o)).toEqual(['first_tree']);
    expect(await admin`select 1 from core.pending_rewards(1000) where user_id = ${o} and ref = 'first_tree' and points = 1 and key = ${`ach:${o}:first_tree`}`).toHaveLength(1);
  });

  it('a guess grants first_guess (0 points) to the guesser and nothing to the owner; the ladder silver / five_friends / gold follows the tree', async () => {
    const o = await user(); const t = await tree(o); const friends = [await user(), await user(), await user(), await user(), await user()];
    for (const [i, f] of friends.slice(0, 2).entries()) { await guess(t, f); await guessed(o, t, f); expect(await codes(o), `after ${i + 1}`).toEqual([]); }
    expect(await codes(friends[0]!)).toEqual(['first_guess']);
    expect((await admin`select 1 from core.pending_rewards(1000) where user_id = ${friends[0]!}`)).toHaveLength(0);   // first_guess pays nothing: a friend's guess earns the owner no points
    await guess(t, friends[2]!); await admin`update core.trees set level = 'silver' where id = ${t}`; await guessed(o, t, friends[2]!);
    expect(await codes(o)).toEqual(['silver_tree']);
    await guess(t, friends[3]!); await guessed(o, t, friends[3]!);
    expect(await codes(o)).toEqual(['silver_tree']);                       // four friends are not five
    await guess(t, friends[4]!); await guessed(o, t, friends[4]!);
    expect(await codes(o)).toEqual(['five_friends', 'silver_tree']);
    await admin`update core.trees set level = 'gold' where id = ${t}`; await guessed(o, t, friends[4]!); await guessed(o, t, friends[4]!);
    expect(await codes(o)).toEqual(['five_friends', 'gold_tree', 'silver_tree']);
    expect((await admin`select sum(a.reward_points)::int as n from core.pending_rewards(1000) r join core.achievements a on a.code = r.ref where r.user_id = ${o}`)[0]!.n).toBe(6);   // 2 + 1 + 3; first_tree comes with the tree event: 7 in all
  });

  it('the owner\'s own tree level counts: a gold tree grants silver_tree too when the events arrive late', async () => {
    const o = await user(); const t = await tree(o); const f = await user();
    await guess(t, f); await admin`update core.trees set level = 'gold' where id = ${t}`;
    await guessed(o, t, f);
    expect(await codes(o)).toEqual(['gold_tree', 'silver_tree']);
  });

  it('streak_7 and midnight_open are never granted, whatever the events', async () => {
    const o = await user(); const t = await tree(o); const f = await user();
    await created(o, t); await guess(t, f); await guessed(o, t, f);
    expect((await admin`select 1 from core.user_achievements where code in ('streak_7', 'midnight_open')`)).toHaveLength(0);
  });

  it('streak_7 and midnight_open are refused by the grant function itself, and an unknown event topic is refused', async () => {
    const o = await user();
    for (const code of ['streak_7', 'midnight_open', 'nope']) await expect(admin`select core.grant_achievement(${o}::bigint, ${code})`, code).rejects.toMatchObject({ code: 'AJ011' });
    await expect(core({ id: 5, topic: 'tree.created.v1', payload: { treeId: ID(), ownerId: o } })).resolves.toBeUndefined();   // a tree that is not there: the grant is for the owner, the event is fine
    await expect(admin`select core.grant_achievements('tree.deleted.v1', ${o}::bigint, null::uuid)`).rejects.toMatchObject({ code: 'AJ011' });
  });

  it('a guess that was deleted does not count toward five_friends', async () => {
    const o = await user(); const t = await tree(o); const fs5 = [await user(), await user(), await user(), await user(), await user()];
    for (const f of fs5) await guess(t, f);
    await admin`update core.guesses set deleted_at = now() where tree_id = ${t} and guesser_id = ${fs5[0]!}`;
    await guessed(o, t, fs5[4]!);
    expect(await codes(o)).toEqual([]);
  });

  it('a deleted account is granted nothing, and an event of a deleted tree grants no level', async () => {
    const o = await user(); const t = await tree(o);
    await admin`update core.users set deleted_at = now() where id = ${o}`;
    await created(o, t);
    expect(await codes(o)).toEqual([]);
    const o2 = await user(); const t2 = await tree(o2); const f = await user();
    await guess(t2, f);
    await admin`update core.trees set level = 'gold', deleted_at = now() where id = ${t2}`;
    await guessed(o2, t2, f);
    expect(await codes(o2)).toEqual([]);
  });
});

describe('marketing source purchases from the ledger events', () => {
  const paid = (u: number, charge: string, stars = 50) => ledger({ id: 3, topic: 'payment.paid.v1', payload: { userId: u, kind: 'points_pack', stars, chargeId: charge } });
  const refunded = (u: number, charge: string) => ledger({ id: 4, topic: 'payment.refunded.v1', payload: { userId: u, chargeId: charge, kind: 'points_pack', stars: 50 } });
  const row = (charge: string) => admin<{ user_id: string; stars: number; refunded: boolean }[]>`select user_id::text, stars, refunded_at is not null as refunded from core.source_purchases where charge_id = ${charge}`;

  it('a purchase of a person with a source is stored once and marked on refund; a person without a source stores nothing', async () => {
    const a = await user(); const b = await user(); const ca = `ch_${a}`; const cb = `ch_${b}`;
    await admin`select core.record_source(${a}, 'ig')`;
    await paid(a, ca); await paid(a, ca); await paid(b, cb);
    expect(await row(ca)).toEqual([{ user_id: String(a), stars: 50, refunded: false }]);
    expect(await row(cb)).toEqual([]);
    await refunded(a, ca); await refunded(a, ca); await refunded(b, cb);
    expect(await row(ca)).toEqual([{ user_id: String(a), stars: 50, refunded: true }]);
  });

  it('the refund still notifies the person exactly as before', async () => {
    const a = await user(); await admin`select core.record_source(${a}, 'tg')`;
    await paid(a, `ch_n${a}`); await refunded(a, `ch_n${a}`);
    expect((await admin`select kind from core.notifications where user_id = ${a}`).map((r) => r.kind)).toEqual(['payment_refunded']);
  });
});
