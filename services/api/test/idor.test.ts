import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseKeyRing } from '@archajon/shared';
import { OPS } from '../src/openapi.ts';
import { CORRECT, call, guessBody, makeEnv, mkTree, mkUser, reset, seedQuestions, type Env } from './helpers.ts';
import { internalCall, opKey } from './matrix.ts';

const media = mkdtempSync(join(tmpdir(), 'archajon-idor-media-'));
mkdirSync(join(media, 'exports'));
const ring = parseKeyRing(JSON.stringify({ current: 1, keys: { 1: randomBytes(32).toString('base64') } }));
let env: Env;
beforeAll(async () => { env = await makeEnv({ MEDIA_DIR: media }, { secrets: { ring, pepper: 'p'.repeat(40) } }); });
afterAll(async () => { await env.close(); });

// A owns everything; B is the attacker; C is an ordinary friend of A who wrote a letter and a guess on A's tree.
const MARK = { name: 'Alisher-Marker-A', title: 'Marker-Tree-A', letter: 'secret-letter-body-of-C', guess: 'Marker-Guess-C' };
let a: string, b: string, c: string, staff: string;
let santaId: string, giftId: string, jobId: string, treeId: string, letterId: number, guessId: number, exportId: string, actionId: number, inboxId: number;
beforeEach(async () => {
  await reset(env);
  await env.admin`delete from core.group_members`;
  await seedQuestions(env, 30);
  a = await mkUser(env, 1, MARK.name, 'samarqand'); b = await mkUser(env, 2, 'Attacker-B', 'samarqand'); c = await mkUser(env, 3, 'Friend-C', 'samarqand'); staff = await mkUser(env, 9, 'Mod');
  await env.admin`insert into core.admin_users(user_id, role) values (9, 'moderator')`;
  treeId = await mkTree(env, a, CORRECT, MARK.title);
  santaId = (await call(env, 'POST', '/v1/santa/rooms', { token: a, body: {} })).json.id as string;
  await call(env, 'POST', `/v1/trees/${treeId}/guess`, { token: c, body: guessBody([...CORRECT], MARK.guess) });
  guessId = (await env.admin`select id from core.guesses where guesser_id = 3`)[0]!.id as number;
  letterId = (await call(env, 'POST', `/v1/trees/${treeId}/letters`, { token: c, body: { body: MARK.letter } })).json.id;
  await env.admin`update core.letters set opens_at = now() - interval '1 day' where id = ${letterId}`;
  giftId = randomUUID();
  await env.admin`select core.record_gift(${giftId}::uuid, ${treeId}::uuid, 3, 'candy', 15)`;
  const [e] = await env.admin`insert into core.data_exports(user_id) values (1) returning id`;
  exportId = e!.id as string;
  writeFileSync(join(media, 'exports', `${exportId}.json`), JSON.stringify({ userId: 1, marker: MARK.name }));
  await env.admin`update core.data_exports set status = 'ready', ready_at = now(), expires_at = now() + interval '6 days', asset_path = ${`exports/${exportId}.json`}, bytes = 10 where id = ${exportId}`;
  await call(env, 'POST', '/v1/me/deletion', { token: a });
  jobId = (await call(env, 'POST', '/v1/jobs', { token: a, body: { kind: 'poem', params: { prompt: 'Marker-Prompt-A', language: 'uz' }, idempotencyKey: 'idor-key-00001' } })).json.jobId;
  [{ id: inboxId }] = await env.admin`insert into core.inbox_events(user_id, kind, value) values (1, 'rank_up', 2) returning id`;
  actionId = (await call(env, 'POST', '/v1/admin/moderation', { token: staff, body: { kind: 'warn', targetKind: 'user', targetId: '1', reason: 'a warning about the marker user' } })).json.id;
  compatId = (await call(env, 'POST', '/v1/compat', { token: a })).json.id;
});

/** Operations that take an id and are open to ANY signed-in user on purpose: what they return must still be free of private data. */
let compatId = '';
// Moslik testi: an open invite is joinable by whoever holds its link (by design); the rest of the test is for its two people only
const PUBLIC_BY_DESIGN = new Set(['get /v1/trees/by-number/:id', 'get /v1/guest/trees/:id', 'post /v1/guest/trees/:id/score', 'get /v1/trees/:id','get /v1/trees/:id/quiz', 'post /v1/trees/:id/guess', 'post /v1/trees/:id/letters', 'get /v1/trees/:id/ornaments', 'post /v1/compat/:id/join', 'get /v1/trees/:id/share-card/:kind', 'post /v1/trees/:id/share-card/:kind/shared', 'post /v1/compat/:id/join']);
/** Operations that never take a session, only the bot's HMAC: covered by the signature matrix in security.test.ts. */
const HMAC_ONLY = new Set(OPS.filter((o) => o.auth === 'hmac').map(opKey));

type Attempt = { status: number; error?: string; run: () => Promise<{ status: number; json: any; text: string }>; after?: () => Promise<void> };
const forbidden = (error: string) => ({ status: 403, error });

let matrixTeam: string | undefined;
const teamOfA = async (): Promise<string> => (matrixTeam ??= (await call(env, 'POST', '/v1/teams', { token: a, body: { title: 'Matrix' } })).json.id as string);

const MATRIX: Record<string, Attempt> = {
  // Moslik testi: a stranger gets 404 (never 403) for a test they are not in, so an id cannot be probed
  'post /v1/link-letters/:id/reminder': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'POST', '/v1/link-letters/999999/reminder', { token: b }) },
  'get /v1/compat/:id': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'GET', `/v1/compat/${compatId}`, { token: b }) },
  'post /v1/compat/:id/answers': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'POST', `/v1/compat/${compatId}/answers`, { token: b, body: { position: 1, answer: 0 } }) },
  // idea 20: the owner's friends' portrait; a stranger is refused (403) for the owner's tree
  'get /v1/trees/:id/portrait': { ...forbidden('NOT_OWNER'), run: () => call(env, 'GET', `/v1/trees/${treeId}/portrait`, { token: b }) },
  'patch /v1/trees/:id': { ...forbidden('NOT_OWNER'), run: () => call(env, 'PATCH', `/v1/trees/${treeId}`, { token: b, body: { title: 'hijacked' } }),
    after: async () => expect((await env.admin`select title from core.trees where id = ${treeId}`)[0]!.title).toBe(MARK.title) },
  'put /v1/trees/:id/ornament': { ...forbidden('NOT_GUESSED'), run: () => call(env, 'PUT', `/v1/trees/${treeId}/ornament`, { token: b, body: { slot: 1, branch: 1, color: '#e53935' } }) },
  'delete /v1/trees/:id/ornament': { status: 200, run: async () => { await env.admin`insert into core.tree_ornaments(tree_id, guess_id, slot, branch, color) values (${treeId}, ${guessId}, 30, 1, '#e53935') on conflict do nothing`; return call(env, 'DELETE', `/v1/trees/${treeId}/ornament`, { token: b }); },
    after: async () => { expect((await env.admin`select count(*)::int as n from core.tree_ornaments where guess_id = ${guessId}`)[0]!.n).toBe(1); await env.admin`delete from core.tree_ornaments where guess_id = ${guessId}`; } },
  'post /v1/trees/:id/prepared-share': { ...forbidden('NOT_OWNER'), run: () => call(env, 'POST', `/v1/trees/${treeId}/prepared-share`, { token: b, body: { link: `https://t.me/archajon_game?startapp=tree_${treeId}` } }) },
  'get /v1/trees/:id/rounds': { ...forbidden('NOT_OWNER'), run: () => call(env, 'GET', `/v1/trees/${treeId}/rounds`, { token: b }) },
  'put /v1/trees/:id/round': { ...forbidden('NOT_OWNER'), run: () => call(env, 'PUT', `/v1/trees/${treeId}/round`, { token: b, body: { round: 1 } }) },
  'post /v1/trees/:id/rounds': { ...forbidden('NOT_OWNER'), run: () => call(env, 'POST', `/v1/trees/${treeId}/rounds`, { token: b, body: { questions: Array.from({ length: 10 }, (_, i) => ({ body: 'Savol idor ' + (i + 1) + ' qanday?', options: ['a', 'b', 'c', 'd'], correct: i % 4 })) } }) },
  'put /v1/trees/:id/find-number': { ...forbidden('NOT_OWNER'), run: () => call(env, 'PUT', `/v1/trees/${treeId}/find-number`, { token: b, body: { on: true } }),
  },
  'put /v1/trees/:id/visibility': { ...forbidden('NOT_OWNER'), run: () => call(env, 'PUT', `/v1/trees/${treeId}/visibility`, { token: b, body: { visibility: 'closed' } }),
    after: async () => expect((await env.admin`select visibility from core.trees where id = ${treeId}`)[0]!.visibility).toBe('link') },
  'delete /v1/trees/:id': { ...forbidden('FORBIDDEN'), run: () => call(env, 'DELETE', `/v1/trees/${treeId}`, { token: b }),
    after: async () => expect((await env.admin`select deleted_at from core.trees where id = ${treeId}`)[0]!.deleted_at).toBeNull() },
  'delete /v1/letters/:id': { ...forbidden('FORBIDDEN'), run: () => call(env, 'DELETE', `/v1/letters/${letterId}`, { token: b }),
    after: async () => expect((await env.admin`select deleted_at from core.letters where id = ${letterId}`)[0]!.deleted_at).toBeNull() },
  'delete /v1/guesses/:id': { ...forbidden('FORBIDDEN'), run: () => call(env, 'DELETE', `/v1/guesses/${guessId}`, { token: b }),
    after: async () => expect((await env.admin`select deleted_at from core.guesses where id = ${guessId}`)[0]!.deleted_at).toBeNull() },
  'post /v1/trees/:id/restore': { ...forbidden('FORBIDDEN'), run: async () => { await env.admin`update core.trees set deleted_at = now() where id = ${treeId}`; return call(env, 'POST', `/v1/trees/${treeId}/restore`, { token: b }); },
    after: async () => { expect((await env.admin`select deleted_at from core.trees where id = ${treeId}`)[0]!.deleted_at).not.toBeNull(); await env.admin`update core.trees set deleted_at = null where id = ${treeId}`; } },
  'post /v1/letters/:id/restore': { ...forbidden('FORBIDDEN'), run: async () => { await env.admin`update core.letters set deleted_at = now() where id = ${letterId}`; return call(env, 'POST', `/v1/letters/${letterId}/restore`, { token: b }); },
    after: async () => { expect((await env.admin`select deleted_at from core.letters where id = ${letterId}`)[0]!.deleted_at).not.toBeNull(); await env.admin`update core.letters set deleted_at = null where id = ${letterId}`; } },
  'post /v1/guesses/:id/restore': { ...forbidden('FORBIDDEN'), run: async () => { await env.admin`update core.guesses set deleted_at = now() where id = ${guessId}`; return call(env, 'POST', `/v1/guesses/${guessId}/restore`, { token: b }); },
    after: async () => { expect((await env.admin`select deleted_at from core.guesses where id = ${guessId}`)[0]!.deleted_at).not.toBeNull(); await env.admin`update core.guesses set deleted_at = null where id = ${guessId}`; } },
  'post /v1/letters/:id/unlock': { ...forbidden('NOT_OWNER'), run: () => call(env, 'POST', `/v1/letters/${letterId}/unlock`, { token: b }),
    after: async () => expect(env.ledger.spends).toEqual([]) },
  'post /v1/letters/:id/unlock-invoice': { ...forbidden('NOT_OWNER'), run: () => call(env, 'POST', `/v1/letters/${letterId}/unlock-invoice`, { token: b }),
    after: async () => expect(env.ledger.invoices).toEqual([]) },
  'post /v1/letters/:id/block': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'POST', `/v1/letters/${letterId}/block`, { token: b }),
    after: async () => expect(await env.admin`select 1 from core.user_blocks`).toHaveLength(0) },
  'delete /v1/letters/:id/block': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'DELETE', `/v1/letters/${letterId}/block`, { token: b }) },
  'get /v1/jobs/:id': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'GET', `/v1/jobs/${jobId}`, { token: b }) },
  'get /v1/jobs/:id/file': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'GET', `/v1/jobs/${jobId}/file`, { token: b }) },
  'get /v1/me/export/:id/download': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'GET', `/v1/me/export/${exportId}/download`, { token: b }) },
  'post /v1/me/export/:id/send': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'POST', `/v1/me/export/${exportId}/send`, { token: b }) },
  'post /v1/moderation/:id/appeal': { ...forbidden('APPEAL_FORBIDDEN'), run: () => call(env, 'POST', `/v1/moderation/${actionId}/appeal`, { token: b, body: { body: 'I am not the person affected by this' } }),
    after: async () => expect((await env.admin`select count(*)::int as n from core.moderation_appeals`)[0]!.n).toBe(0) },
  'post /v1/admin/appeals/:id/decision': { ...forbidden('NOT_MODERATOR'), run: () => call(env, 'POST', '/v1/admin/appeals/1/decision', { token: b, body: { accept: true } }) },
  'post /v1/groups/:chatId/secrets': { ...forbidden('NOT_MEMBER'), run: () => call(env, 'POST', '/v1/groups/-1001/secrets', { token: b, body: { body: 'let me in please' } }),
    after: async () => expect((await env.admin`select count(*)::int as n from core.anon_secrets`)[0]!.n).toBe(0) },
  'get /v1/groups/:chatId/members': { ...forbidden('NOT_MEMBER'), run: () => call(env, 'GET', '/v1/groups/-1001/members', { token: b }) },
  'post /v1/groups/:chatId/secrets/:id/guess': { ...forbidden('NOT_MEMBER'), run: () => call(env, 'POST', '/v1/groups/-1001/secrets/00000000-0000-4000-8000-000000000001/guess', { token: b, body: { guessedUserId: 1 } }) },
  'get /v1/groups/:chatId/secrets': { ...forbidden('NOT_MEMBER'), run: async () => { await internalCall(env, 'POST', '/internal/groups/-1001/members', { userId: 1, title: 'A group', present: true }); return call(env, 'GET', '/v1/groups/-1001/secrets', { token: b }); } },
  'post /v1/me/notifications/:id/read': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'POST', `/v1/me/notifications/e${inboxId}/read`, { token: b }) },
  // Qorbobo: a room is read and changed only by its members (and its organiser for the organiser's acts): a stranger gets 404 everywhere
  'get /v1/santa/rooms/:id': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'GET', `/v1/santa/rooms/${santaId}`, { token: b }) },
  'post /v1/santa/rooms/:id/leave': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'POST', `/v1/santa/rooms/${santaId}/leave`, { token: b }) },
  'put /v1/santa/rooms/:id/wish': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'PUT', `/v1/santa/rooms/${santaId}/wish`, { token: b, body: { wish: 'not my room' } }),
    after: async () => expect(await env.admin`select 1 from core.santa_wishes`).toHaveLength(0) },
  'put /v1/santa/rooms/:id/exclusions': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'PUT', `/v1/santa/rooms/${santaId}/exclusions`, { token: b, body: { pairs: [[1, 2]] } }),
    after: async () => expect(await env.admin`select 1 from core.santa_exclusions`).toHaveLength(0) },
  'post /v1/santa/rooms/:id/draw': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'POST', `/v1/santa/rooms/${santaId}/draw`, { token: b }),
    after: async () => expect(await env.admin`select 1 from core.santa_draws`).toHaveLength(0) },
  'post /v1/me/gifts/:id/reply': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'POST', `/v1/me/gifts/${giftId}/reply`, { token: b, body: { text: 'not my gift' } }),
    after: async () => expect(await env.admin`select 1 from core.gift_replies`).toHaveLength(0) },
  'get /v1/trees/:treeId/avatars/:guessId': { status: 404, error: 'NOT_FOUND', run: () => call(env, 'GET', `/v1/trees/${treeId}/avatars/999999`, { token: b }) },
  'post /v1/me/friend-requests/:userId/accept': { status: 404, error: 'NOT_FOUND', run: async () => { await env.admin`insert into core.friend_requests(from_user, to_user, status) values (1, 3, 'pending') on conflict do nothing`; return call(env, 'POST', '/v1/me/friend-requests/1/accept', { token: b }); },
    after: async () => expect((await env.admin`select status from core.friend_requests where from_user = 1`)[0]!.status).toBe('pending') },
  'post /v1/me/friend-requests/:userId/decline': { status: 404, error: 'NOT_FOUND', run: async () => { await env.admin`insert into core.friend_requests(from_user, to_user, status) values (1, 3, 'pending') on conflict do nothing`; return call(env, 'POST', '/v1/me/friend-requests/1/decline', { token: b }); },
    after: async () => expect((await env.admin`select status from core.friend_requests where from_user = 1`)[0]!.status).toBe('pending') },
  'delete /v1/me/friend-requests/:userId': { status: 404, error: 'NOT_FOUND', run: async () => { await env.admin`insert into core.friend_requests(from_user, to_user, status) values (1, 3, 'pending') on conflict do nothing`; return call(env, 'DELETE', '/v1/me/friend-requests/3', { token: b }); },
    after: async () => expect(await env.admin`select 1 from core.friend_requests where from_user = 1`).toHaveLength(1) },
  'delete /v1/me/friends/:userId': { status: 404, error: 'NOT_FOUND', run: async () => { await env.admin`insert into core.friendships(a, b) values (1, 3)`; return call(env, 'DELETE', '/v1/me/friends/1', { token: b }); },
    after: async () => expect(await env.admin`select 1 from core.friendships`).toHaveLength(1) },
  'delete /v1/me/blocks/:userId': { status: 404, error: 'NOT_FOUND', run: async () => { await env.admin`insert into core.user_blocks(blocker, blocked) values (1, 3)`; return call(env, 'DELETE', '/v1/me/blocks/1', { token: b }); },
    after: async () => expect(await env.admin`select 1 from core.user_blocks`).toHaveLength(1) },
  'post /v1/me/invite-links/revoke': { status: 404, error: 'NOT_FOUND', run: async () => { await env.admin`insert into core.invite_links(code, owner_id, source) values ('IDORLINK1', 1, 'story')`; return call(env, 'POST', '/v1/me/invite-links/revoke', { token: b, body: { code: 'IDORLINK1' } }); },
    after: async () => expect(await env.admin`select 1 from core.invite_links where code = 'IDORLINK1'`).toHaveLength(1) },
  'get /v1/teams/:id': { status: 404, error: 'NOT_FOUND', run: async () => call(env, 'GET', `/v1/teams/${await teamOfA()}`, { token: b }) },
  'delete /v1/teams/:id': { status: 404, error: 'NOT_FOUND', run: async () => call(env, 'DELETE', `/v1/teams/${await teamOfA()}`, { token: b }),
    after: async () => expect(await env.admin`select 1 from core.trees where kind = 'team' and deleted_at is null`).toHaveLength(1) },
  'post /v1/teams/:id/invites': { status: 404, error: 'NOT_FOUND', run: async () => call(env, 'POST', `/v1/teams/${await teamOfA()}/invites`, { token: b, body: {} }),
    after: async () => expect(await env.admin`select 1 from core.team_invites`).toHaveLength(0) },
  'get /v1/teams/:id/invites': { status: 404, error: 'NOT_FOUND', run: async () => call(env, 'GET', `/v1/teams/${await teamOfA()}/invites`, { token: b }) },
  'post /v1/teams/:id/leave': { status: 404, error: 'NOT_FOUND', run: async () => call(env, 'POST', `/v1/teams/${await teamOfA()}/leave`, { token: b }) },
  'delete /v1/teams/:id/members/:userId': { status: 404, error: 'NOT_FOUND', run: async () => call(env, 'DELETE', `/v1/teams/${await teamOfA()}/members/1`, { token: b }) },
  'patch /v1/teams/:id/members/:userId': { status: 404, error: 'NOT_FOUND', run: async () => call(env, 'PATCH', `/v1/teams/${await teamOfA()}/members/1`, { token: b, body: { role: 'admin' } }),
    after: async () => expect((await env.admin`select role from core.team_members where user_id = 1`)[0]!.role).toBe('owner') },
  'get /v1/teams/:id/leaderboard': { status: 404, error: 'NOT_FOUND', run: async () => call(env, 'GET', `/v1/teams/${await teamOfA()}/leaderboard`, { token: b }) },
};

describe('IDOR matrix: a second user against the first user\'s resources', () => {
  it('another user cannot read or change a resource of the first user on any operation that takes an id', async () => {
    for (const [key, m] of Object.entries(MATRIX)) {
      const r = await m.run();
      expect([r.status, r.json?.error], `${key}: ${r.text}`).toEqual([m.status, m.error]);
      expect(r.text, `${key} must not echo private data`).not.toContain(MARK.letter);
      await m.after?.();
    }
    // the owner's own calls on the same ids DO work (the matrix refuses by identity, not because the calls are broken)
    await env.admin`update core.trees set deleted_at = null where id = ${treeId}`;
    expect((await call(env, 'PATCH', `/v1/trees/${treeId}`, { token: a, body: { title: 'owner edit' } })).status).toBe(200);
    expect((await call(env, 'DELETE', `/v1/letters/${letterId}`, { token: a })).json).toEqual({ deleted: true });
    expect((await call(env, 'GET', `/v1/jobs/${jobId}`, { token: a })).json).toMatchObject({ id: jobId, kind: 'poem', state: 'queued' });
  });

  it('operations open to any signed-in user on purpose leak no private data', async () => {
    for (const key of PUBLIC_BY_DESIGN) {
      const [method, path] = key.split(' ') as [string, string];
      const url = path.replace(':id', treeId);
      const body = key === 'post /v1/trees/:id/guess' ? guessBody([0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'Attacker') : key === 'post /v1/trees/:id/letters' ? { body: 'hello from B' } : undefined;
      const r = await call(env, method.toUpperCase(), url, { token: b, ...(body ? { body } : {}) });
      expect(r.status, `${key}: ${r.text}`).toBeLessThan(500);
      expect(r.text, key).not.toMatch(/owner_id|ownerId|"correct"|correct_option|secret-letter-body/);
      if (key === 'get /v1/trees/:id') expect(r.json.isOwner).toBe(false);
      if (key === 'get /v1/trees/:id/quiz') expect(JSON.stringify(r.json)).not.toMatch(/correct/);
    }
    // letters written by C on A's tree are never readable by B, even after they opened
    expect((await call(env, 'GET', '/v1/trees/me/letters', { token: b })).json).toEqual({ error: 'NOT_FOUND' });
  });

  it('user-scoped reads never contain data of another user', async () => {
    const reads: [string, string][] = [['GET', '/v1/me'], ['GET', '/v1/trees/me'], ['GET', '/v1/trees/me/letters'], ['GET', '/v1/me/deletion'], ['GET', '/v1/me/export'], ['GET', '/v1/me/moderation'], ['GET', '/v1/me/balance'], ['GET', '/v1/me/entitlements'], ['GET', '/v1/me/consents']];
    for (const [m, p] of reads) {
      const r = await call(env, m, p, { token: b });
      expect(r.text, `${m} ${p} as B`).not.toMatch(new RegExp(`${MARK.name}|${MARK.title}|${MARK.letter}|${MARK.guess}|${exportId}`));
    }
    expect((await call(env, 'GET', '/v1/me/deletion', { token: b })).json).toEqual({ status: 'none' });
    expect((await call(env, 'GET', '/v1/me/export', { token: b })).json).toEqual({ exports: [] });
    expect((await call(env, 'GET', '/v1/me/moderation', { token: b })).json).toEqual({ actions: [] });
    expect((await call(env, 'GET', '/v1/me', { token: b })).json).toMatchObject({ id: 2, firstName: 'Attacker-B', hasTree: false });
    // and the same reads for A DO contain A's data (the assertions above are not vacuous)
    expect((await call(env, 'GET', '/v1/me/export', { token: a })).text).toContain(exportId);
    expect((await call(env, 'GET', '/v1/trees/me', { token: a })).text).toContain(MARK.title);
    expect((await call(env, 'GET', '/v1/me/moderation', { token: a })).json.actions).toHaveLength(1);
  });

  it('money operations act on the session user only: the caller id sent to the ledger is the session user, never a body field', async () => {
    await call(env, 'POST', '/v1/me/transfers', { token: b, body: { toUserId: 3, amount: 5, key: 'transfer-key-1' } });
    await call(env, 'POST', '/v1/me/promo', { token: b, body: { code: 'WELCOME2027' } });
    await call(env, 'POST', '/v1/me/refund-requests', { token: b, body: { chargeId: 'charge-1' } });
    await call(env, 'POST', '/v1/me/refund-requests', { token: b, body: { paymentId: 7 } });
    await call(env, 'GET', '/v1/me/payments?userId=1', { token: b, headers: { 'x-user-id': '1' } });
    await call(env, 'POST', '/v1/invoices', { token: b, body: { itemId: 'pack_5' } });
    expect(env.ledger.transfers.map((t) => t.fromUserId)).toEqual([2]);
    expect(env.ledger.promos.map((p) => p.userId)).toEqual([2]);
    expect(env.ledger.refundAsks.map((p) => p.userId)).toEqual([2, 2]);
    expect(env.ledger.paymentsAsked.map((p) => p.userId)).toEqual([2]);
    expect(env.ledger.invoices.map((p) => p.userId)).toEqual([2]);
    // extra identity fields are refused by the strict schemas
    for (const [p, body] of [['/v1/me/transfers', { toUserId: 3, amount: 5, key: 'transfer-key-2', fromUserId: 1 }], ['/v1/me/promo', { code: 'WELCOME2027', userId: 1 }], ['/v1/me/refund-requests', { chargeId: 'c', userId: 1 }], ['/v1/me/refund-requests', { paymentId: 1, userId: 1 }], ['/v1/invoices', { itemId: 'pack_5', userId: 1 }]] as const)
      expect((await call(env, 'POST', p, { token: b, body })).status, p).toBe(400);
  });

  it('every operation with a path id is classified in the matrix', () => {
    const withIds = OPS.filter((o) => o.params).map(opKey);
    const classified = new Set([...Object.keys(MATRIX), ...PUBLIC_BY_DESIGN, ...HMAC_ONLY]);
    expect(withIds.filter((k) => !classified.has(k)), 'operations with an id that no IDOR case covers').toEqual([]);
    expect([...classified].filter((k) => !OPS.some((o) => opKey(o) === k)), 'matrix entries for operations that do not exist').toEqual([]);
  });
});
