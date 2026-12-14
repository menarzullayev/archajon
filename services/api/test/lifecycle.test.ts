import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let owner: string, guest: string, stranger: string, staff: string, treeId: string;
beforeEach(async () => {
  await reset(env);
  await seedQuestions(env, 30);
  owner = await mkUser(env, 1, 'Owner'); guest = await mkUser(env, 2, 'Guest'); stranger = await mkUser(env, 3, 'Stranger'); staff = await mkUser(env, 9, 'Mod');
  await env.admin`insert into core.admin_users(user_id, role) values (9, 'moderator')`;
  treeId = await mkTree(env, owner);
});
const letter = async (token = guest) => (await call(env, 'POST', `/v1/trees/${treeId}/letters`, { token, body: { body: 'happy new year' } })).json.id as number;

describe('delete and restore', () => {
  it('a tree: owner deletes (idempotent), strangers cannot, it disappears, a new tree can be made, restore conflicts then works', async () => {
    expect((await call(env, 'DELETE', `/v1/trees/${treeId}`, { token: stranger })).status).toBe(403);
    expect((await call(env, 'DELETE', `/v1/trees/6f1b2d3e-1111-4222-8333-444455556666`, { token: owner })).status).toBe(404);
    expect((await call(env, 'DELETE', `/v1/trees/not-a-uuid`, { token: owner })).status).toBe(400);
    expect((await call(env, 'DELETE', `/v1/trees/${treeId}`, { token: owner })).json).toEqual({ deleted: true });
    expect((await call(env, 'DELETE', `/v1/trees/${treeId}`, { token: owner })).json).toEqual({ deleted: false });
    expect((await call(env, 'GET', `/v1/trees/${treeId}`, { token: guest })).status).toBe(404);
    const second = await mkTree(env, owner, CORRECT, 'Yangi');
    expect((await call(env, 'POST', `/v1/trees/${treeId}/restore`, { token: owner })).json).toMatchObject({ error: 'RESTORE_CONFLICT' });
    expect((await call(env, 'DELETE', `/v1/trees/${second}`, { token: owner })).status).toBe(200);
    expect((await call(env, 'POST', `/v1/trees/${treeId}/restore`, { token: owner })).json).toEqual({ restored: true });
    expect((await call(env, 'GET', `/v1/trees/${treeId}`, { token: guest })).status).toBe(200);
  });

  it('after the restore window the user cannot restore, and the purge removes the row', async () => {
    await call(env, 'DELETE', `/v1/trees/${treeId}`, { token: owner });
    await env.admin`update core.trees set deleted_at = now() - interval '40 days'`;
    const r = await call(env, 'POST', `/v1/trees/${treeId}/restore`, { token: owner });
    expect([r.status, r.json.error]).toEqual([410, 'RESTORE_EXPIRED']);
    await env.admin`select * from core.purge_soft_deleted()`;
    expect((await env.admin`select count(*)::int as n from core.trees where id = ${treeId}`)[0]!.n).toBe(0);
  });

  it('a letter: its author or the tree owner may delete it, nobody else; the owner no longer sees it', async () => {
    const id = await letter();
    expect((await call(env, 'DELETE', `/v1/letters/${id}`, { token: stranger })).status).toBe(403);
    expect((await call(env, 'DELETE', `/v1/letters/${id}`, { token: guest })).json).toEqual({ deleted: true });
    expect((await call(env, 'GET', '/v1/trees/me/letters', { token: owner })).json.letters).toHaveLength(0);
    expect((await call(env, 'POST', `/v1/letters/${id}/restore`, { token: guest })).json).toEqual({ restored: true });
    expect((await call(env, 'GET', '/v1/trees/me/letters', { token: owner })).json.letters).toHaveLength(1);
    expect((await call(env, 'DELETE', `/v1/letters/${id}`, { token: owner })).json).toEqual({ deleted: true });
    expect((await call(env, 'DELETE', '/v1/letters/abc', { token: owner })).status).toBe(400);
    expect((await call(env, 'DELETE', '/v1/letters/999999', { token: owner })).status).toBe(404);
  });

  it('a guess: the guesser or the tree owner may delete it; the guesser can guess again afterwards', async () => {
    const r = await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: guest, body: guessBody([...CORRECT], 'Jasur') });
    expect(r.status).toBe(201);
    const [g] = await env.admin`select id from core.guesses`;
    expect((await call(env, 'DELETE', `/v1/guesses/${g!.id}`, { token: stranger })).status).toBe(403);
    expect((await call(env, 'DELETE', `/v1/guesses/${g!.id}`, { token: guest })).json).toEqual({ deleted: true });
    expect((await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: guest, body: guessBody([...CORRECT], 'Jasur 2') })).status).toBe(201);
    expect((await call(env, 'POST', `/v1/guesses/${g!.id}/restore`, { token: guest })).json).toMatchObject({ error: 'RESTORE_CONFLICT' });   // a live guess exists again
  });
});

describe('reports and moderation', () => {
  it('reports: created once per target, validated', async () => {
    const body = { targetKind: 'letter', targetId: '1', reason: 'abuse' };
    expect((await call(env, 'POST', '/v1/reports', { token: guest, body })).status).toBe(201);
    expect((await call(env, 'POST', '/v1/reports', { token: guest, body })).json).toMatchObject({ error: 'ALREADY_EXISTS' });
    expect((await call(env, 'POST', '/v1/reports', { token: guest, body: { ...body, reason: 'rude' } })).status).toBe(400);
    expect((await call(env, 'POST', '/v1/reports', { token: guest, body: { ...body, extra: 1 } })).status).toBe(400);
  });

  it('only moderators act and see queues; removal by moderation cannot be undone by the user; an accepted appeal restores', async () => {
    const id = await letter();
    const act = { kind: 'remove', targetKind: 'letter', targetId: String(id), reason: 'insult' };
    expect((await call(env, 'POST', '/v1/admin/moderation', { token: guest, body: act })).json).toMatchObject({ error: 'NOT_MODERATOR' });
    expect((await call(env, 'GET', '/v1/admin/reports', { token: guest })).status).toBe(403);
    expect((await call(env, 'GET', '/v1/admin/appeals', { token: guest })).status).toBe(403);
    await call(env, 'POST', '/v1/reports', { token: stranger, body: { targetKind: 'letter', targetId: String(id), reason: 'abuse' } });
    expect((await call(env, 'GET', '/v1/admin/reports', { token: staff })).json.reports).toHaveLength(1);
    const reportId = (await env.admin`select id from core.user_reports`)[0]!.id as number;
    const done = await call(env, 'POST', '/v1/admin/moderation', { token: staff, body: { ...act, reportId } });
    expect(done.status).toBe(201);
    expect((await call(env, 'GET', '/v1/admin/reports', { token: staff })).json.reports).toHaveLength(0);
    expect((await call(env, 'POST', `/v1/letters/${id}/restore`, { token: guest })).json).toMatchObject({ error: 'REMOVED_BY_MODERATION' });
    // the affected user sees the action and appeals
    const mine = await call(env, 'GET', '/v1/me/moderation', { token: guest });
    expect(mine.json.actions).toHaveLength(1);
    expect((await call(env, 'POST', `/v1/moderation/${done.json.id}/appeal`, { token: stranger, body: { body: 'this is not my letter at all' } })).json).toMatchObject({ error: 'APPEAL_FORBIDDEN' });
    const ap = await call(env, 'POST', `/v1/moderation/${done.json.id}/appeal`, { token: guest, body: { body: 'it was a joke between friends' } });
    expect(ap.status).toBe(201);
    expect((await call(env, 'POST', `/v1/moderation/${done.json.id}/appeal`, { token: guest, body: { body: 'a second appeal for the same action' } })).json).toMatchObject({ error: 'APPEAL_EXISTS' });
    expect((await call(env, 'GET', '/v1/admin/appeals', { token: staff })).json.appeals).toHaveLength(1);
    expect((await call(env, 'POST', `/v1/admin/appeals/${ap.json.id}/decision`, { token: guest, body: { accept: true } })).json).toMatchObject({ error: 'NOT_MODERATOR' });
    expect((await call(env, 'POST', `/v1/admin/appeals/${ap.json.id}/decision`, { token: staff, body: { accept: true, note: 'fine' } })).json).toEqual({ id: ap.json.id, status: 'accepted' });
    expect((await call(env, 'POST', `/v1/admin/appeals/${ap.json.id}/decision`, { token: staff, body: { accept: false } })).json).toMatchObject({ error: 'APPEAL_ALREADY_DECIDED' });
    expect((await call(env, 'GET', '/v1/trees/me/letters', { token: owner })).json.letters).toHaveLength(1);   // restored by the accepted appeal
    expect((await call(env, 'GET', '/v1/me/moderation', { token: guest })).json.actions[0].appealStatus).toBe('accepted');
  });

  it('a ban is applied through moderation and lifted by an accepted appeal', async () => {
    const ban = await call(env, 'POST', '/v1/admin/moderation', { token: staff, body: { kind: 'ban', targetKind: 'user', targetId: '2', reason: 'spam in letters', expiresAt: new Date(Date.now() + 86_400_000).toISOString() } });
    expect(ban.status).toBe(201);
    expect((await env.admin`select core.is_banned(2) as b`)[0]!.b).toBe(true);
    // while banned: everything else is closed, but the decision, the appeal and the data rights stay open
    expect((await call(env, 'GET', '/v1/trees/me', { token: guest })).json).toEqual({ error: 'BANNED' });
    expect((await call(env, 'GET', '/v1/me/moderation', { token: guest })).status).toBe(200);
    expect((await call(env, 'POST', '/v1/me/export', { token: guest })).status).toBe(202);
    expect((await call(env, 'POST', '/v1/me/deletion', { token: guest })).status).toBe(202);
    const ap = await call(env, 'POST', `/v1/moderation/${ban.json.id}/appeal`, { token: guest, body: { body: 'my account was used by someone else' } });
    await call(env, 'POST', `/v1/admin/appeals/${ap.json.id}/decision`, { token: staff, body: { accept: true } });
    expect((await env.admin`select core.is_banned(2) as b`)[0]!.b).toBe(false);
    expect((await call(env, 'POST', '/v1/admin/moderation', { token: staff, body: { kind: 'ban', targetKind: 'letter', targetId: '1', reason: 'wrong target kind' } })).json).toMatchObject({ error: 'BAD_MODERATION_TARGET' });
  });
});

describe('account deletion and export', () => {
  it('deletion: request once, status, cancel, cancel again is 404', async () => {
    expect((await call(env, 'GET', '/v1/me/deletion', { token: guest })).json).toEqual({ status: 'none' });
    const r = await call(env, 'POST', '/v1/me/deletion', { token: guest });
    expect([r.status, r.json.status]).toEqual([202, 'grace']);
    expect(Date.parse(r.json.graceUntil)).toBeGreaterThan(Date.now() + 13 * 86_400_000);
    expect((await call(env, 'POST', '/v1/me/deletion', { token: guest })).json).toMatchObject({ error: 'ALREADY_EXISTS' });
    expect((await call(env, 'GET', '/v1/me/deletion', { token: guest })).json.status).toBe('grace');
    expect((await call(env, 'DELETE', '/v1/me/deletion', { token: guest })).json).toEqual({ cancelled: true });
    expect((await call(env, 'DELETE', '/v1/me/deletion', { token: guest })).status).toBe(404);
    expect((await env.admin`select count(*)::int as n from core.outbox where topic = 'user.deletion_requested.v1'`)[0]!.n).toBe(1);
  });

  it('export: one per 24 hours, listed with status', async () => {
    const r = await call(env, 'POST', '/v1/me/export', { token: guest });
    expect([r.status, r.json.status]).toEqual([202, 'requested']);
    const again = await call(env, 'POST', '/v1/me/export', { token: guest });
    expect([again.status, again.json.error]).toEqual([429, 'EXPORT_RATE_LIMIT']);
    const list = await call(env, 'GET', '/v1/me/export', { token: guest });
    expect(list.json.exports).toHaveLength(1);
    expect(list.json.exports[0]).toMatchObject({ id: r.json.id, status: 'requested', readyAt: null });
    expect((await call(env, 'GET', '/v1/me/export', { token: stranger })).json.exports).toHaveLength(0);
  });

  it('every new route needs a session', async () => {
    for (const [m, p] of [['DELETE', `/v1/trees/${treeId}`], ['POST', '/v1/me/export'], ['POST', '/v1/reports'], ['POST', '/v1/admin/moderation'], ['GET', '/v1/me/moderation']] as const)
      expect((await call(env, m, p)).status, `${m} ${p}`).toBe(401);
  });
});
