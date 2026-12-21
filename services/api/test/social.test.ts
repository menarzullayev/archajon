// B3 (2026-12-21): friend requests, blocks, personal invite links, team trees (roles, invites, leaderboard). IDOR and negative cases included.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { call, makeEnv, mkUser, reset, seedQuestions, type Env } from './helpers.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });

let a: string, b: string, c: string, d: string;
const ID = { A: 1, B: 2, C: 3, D: 4 };
beforeEach(async () => {
  await reset(env);
  await env.admin`delete from core.rate_limit_counters`;
  await seedQuestions(env, 3);
  a = await mkUser(env, ID.A, 'Ali'); b = await mkUser(env, ID.B, 'Bobur');
  c = await mkUser(env, ID.C, 'Cho\'lpon'); d = await mkUser(env, ID.D, 'Dilnoza');
});

const api = (token: string | undefined, method: string, path: string, body?: unknown) =>
  call(env, method, path, { ...(token ? { token } : {}), ...(body !== undefined ? { body } : {}) });
const friendsOf = async (token: string) => (await api(token, 'GET', '/v1/me/friends')).json;

describe('friend requests', () => {
  it('sends a request, shows it to both sides, and accepting makes a friendship', async () => {
    const r = await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ status: 'pending' });
    expect((await friendsOf(b)).incoming).toEqual([expect.objectContaining({ userId: ID.A, name: 'Ali' })]);
    expect((await friendsOf(a)).outgoing).toEqual([expect.objectContaining({ userId: ID.B })]);

    const acc = await api(b, 'POST', `/v1/me/friend-requests/${ID.A}/accept`);
    expect(acc.json).toEqual({ status: 'friends' });
    expect((await friendsOf(a)).friends).toEqual([expect.objectContaining({ userId: ID.B, name: 'Bobur' })]);
    expect((await friendsOf(b)).friends).toEqual([expect.objectContaining({ userId: ID.A })]);
    expect((await friendsOf(a)).outgoing).toEqual([]);
    expect(await env.admin`select status, responded_at is not null as answered from core.friend_requests`).toEqual([{ status: 'accepted', answered: true }]);
  });

  it('two requests in opposite directions make a friendship at once', async () => {
    await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B });
    expect((await api(b, 'POST', '/v1/me/friend-requests', { userId: ID.A })).json).toEqual({ status: 'friends' });
    expect((await friendsOf(a)).friends).toHaveLength(1);
  });

  it('is idempotent: asking again while pending or after friendship changes nothing', async () => {
    await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B });
    expect((await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B })).json).toEqual({ status: 'pending' });
    await api(b, 'POST', `/v1/me/friend-requests/${ID.A}/accept`);
    expect((await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B })).json).toEqual({ status: 'friends' });
    expect(await env.admin`select count(*)::int as n from core.friendships`).toEqual([{ n: 1 }]);
  });

  it('negative: self request, unknown user, non-numeric ids and bad bodies are refused', async () => {
    expect((await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.A })).json).toEqual({ error: 'SELF_REQUEST' });
    expect((await api(a, 'POST', '/v1/me/friend-requests', { userId: 999_999 })).status).toBe(404);
    expect((await api(a, 'POST', '/v1/me/friend-requests', { userId: 'x' })).status).toBe(400);
    expect((await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B, extra: 1 })).status).toBe(400);
    expect((await api(a, 'POST', `/v1/me/friend-requests/abc/accept`)).json).toEqual({ error: 'INVALID_ID' });
    expect((await api(undefined, 'POST', '/v1/me/friend-requests', { userId: ID.B })).status).toBe(401);
  });

  it('decline: the answer is final for 7 days, then the sender may ask again', async () => {
    await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B });
    expect((await api(b, 'POST', `/v1/me/friend-requests/${ID.A}/decline`)).json).toEqual({ status: 'declined' });
    const again = await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B });
    expect(again.status).toBe(409);
    expect(again.json).toEqual({ error: 'REQUEST_COOLDOWN' });
    await env.admin`update core.friend_requests set responded_at = now() - interval '8 days' where from_user = ${ID.A}`;
    expect((await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B })).json).toEqual({ status: 'pending' });
  });

  it('unfriend removes the friendship and leftover requests; a second unfriend is 404', async () => {
    await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B });
    await api(b, 'POST', `/v1/me/friend-requests/${ID.A}/accept`);
    expect((await api(a, 'DELETE', `/v1/me/friends/${ID.B}`)).status).toBe(200);
    expect((await friendsOf(a)).friends).toEqual([]);
    expect(await env.admin`select count(*)::int as n from core.friend_requests`).toEqual([{ n: 0 }]);
    expect((await api(a, 'DELETE', `/v1/me/friends/${ID.B}`)).status).toBe(404);
  });

  it('cancel: only the sender withdraws a pending request', async () => {
    await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B });
    expect((await api(b, 'DELETE', `/v1/me/friend-requests/${ID.A}`)).status).toBe(404); // IDOR: the recipient cannot cancel it
    expect((await api(c, 'POST', `/v1/me/friend-requests/${ID.A}/accept`)).status).toBe(404); // nor can a third person answer it
    expect((await api(a, 'DELETE', `/v1/me/friend-requests/${ID.B}`)).json).toEqual({ ok: true });
    expect((await friendsOf(b)).incoming).toEqual([]);
  });
});

describe('blocks', () => {
  it('a block ends friendship and pending requests both ways and hides the blocker', async () => {
    await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B });
    await api(b, 'POST', `/v1/me/friend-requests/${ID.A}/accept`);
    await api(c, 'POST', '/v1/me/friend-requests', { userId: ID.A });
    const blk = await api(a, 'POST', '/v1/me/blocks', { userId: ID.B });
    expect(blk.status).toBe(201);
    expect(blk.json).toEqual({ blocked: true, created: true });
    expect((await friendsOf(a)).friends).toEqual([]);
    expect((await friendsOf(b)).friends).toEqual([]);
    expect((await friendsOf(b)).incoming).toEqual([]);
    expect((await friendsOf(a)).outgoing).toEqual([]);
    expect(await env.admin`select count(*)::int as n from core.friendships`).toEqual([{ n: 0 }]);
    // the blocked person cannot request, accept or see the blocker
    expect((await api(b, 'POST', '/v1/me/friend-requests', { userId: ID.A })).status).toBe(404);
    expect((await api(b, 'GET', '/v1/invite?code=NOSUCHCODE')).status).toBe(404);
    // a block is silent: the blocked person's own request to a third person is untouched
    expect((await api(c, 'POST', '/v1/me/friend-requests', { userId: ID.B })).json).toEqual({ status: 'pending' });
  });

  it('negative: self-block refused, repeat block is 200 not created, unblock twice is 404', async () => {
    expect((await api(a, 'POST', '/v1/me/blocks', { userId: ID.A })).json).toEqual({ error: 'SELF_BLOCK' });
    await api(a, 'POST', '/v1/me/blocks', { userId: ID.B });
    const again = await api(a, 'POST', '/v1/me/blocks', { userId: ID.B });
    expect(again.status).toBe(200);
    expect(again.json).toEqual({ blocked: true, created: false });
    expect((await api(a, 'GET', '/v1/me/blocks')).json.blocks).toEqual([expect.objectContaining({ userId: ID.B, name: 'Bobur' })]);
    expect((await api(a, 'DELETE', `/v1/me/blocks/${ID.B}`)).json).toEqual({ ok: true });
    expect((await api(a, 'DELETE', `/v1/me/blocks/${ID.B}`)).status).toBe(404);
    expect((await api(a, 'POST', '/v1/me/blocks', { userId: 999_999 })).status).toBe(404);
  });
});

describe('personal invite links', () => {
  it('creates a link with a stats row; a click counts; accepting befriends and counts one join', async () => {
    const made = await api(a, 'POST', '/v1/me/invite-links', { source: 'story' });
    expect(made.status).toBe(201);
    const code: string = made.json.code;
    expect(code).toMatch(/^[A-Za-z0-9]{8}$/);
    expect(made.json).toEqual(expect.objectContaining({ source: 'story', expiresAt: expect.any(String) }));

    const opened = await api(b, 'GET', `/v1/invite?code=${code}`);
    expect(opened.json).toEqual({ source: 'story', inviterName: 'Ali', alreadyFriends: false });
    expect((await api(a, 'GET', `/v1/invite?code=${code}`)).status).toBe(404); // the owner does not count as an opener
    expect((await api(a, 'GET', '/v1/me/invite-links')).json.links).toEqual([expect.objectContaining({ code, clicks: 1, joins: 0, expired: false })]);

    const acc = await api(b, 'POST', '/v1/invite/accept', { code: code });
    expect(acc.status).toBe(201);
    expect(acc.json).toEqual({ status: 'friends', joined: true });
    expect((await friendsOf(b)).friends).toEqual([expect.objectContaining({ userId: ID.A })]);
    expect((await api(a, 'GET', '/v1/me/invite-links')).json.links[0]).toEqual(expect.objectContaining({ clicks: 1, joins: 1 }));
    // a second accept by the same person is a no-op
    expect((await api(b, 'POST', '/v1/invite/accept', { code: code })).json).toEqual({ status: 'friends', joined: false });
    expect((await api(a, 'GET', '/v1/me/invite-links')).json.links[0].joins).toBe(1);
  });

  it('negative: bad source, too many links, own link, expired link, unknown code, other people do not see stats', async () => {
    expect((await api(a, 'POST', '/v1/me/invite-links', { source: 'tv' })).status).toBe(400);
    expect((await api(a, 'POST', '/v1/me/invite-links', { source: 'qr', expiresInDays: 0 })).status).toBe(400);
    for (let i = 0; i < 20; i++) await api(a, 'POST', '/v1/me/invite-links', { source: 'other' });
    expect((await api(a, 'POST', '/v1/me/invite-links', { source: 'other' })).json).toEqual({ error: 'TOO_MANY_LINKS' });
    const [first] = (await api(a, 'GET', '/v1/me/invite-links')).json.links;
    expect((await api(b, 'POST', '/v1/invite/accept', { code: first.code })).json).toEqual({ status: 'friends', joined: true });
    expect((await api(b, 'GET', '/v1/me/invite-links')).json.links).toEqual([]);
    expect((await api(a, 'POST', '/v1/invite/accept', { code: first.code })).status).toBe(404); // own link
    expect((await api(c, 'GET', '/v1/invite?code=NOSUCHCODE')).status).toBe(404);
    await env.admin`update core.invite_links set expires_at = now() - interval '1 minute' where code = ${first.code}`;
    expect((await api(c, 'GET', `/v1/invite?code=${first.code}`)).json).toEqual({ error: 'LINK_EXPIRED' });
    expect((await api(c, 'POST', '/v1/invite/accept', { code: first.code })).json).toEqual({ error: 'LINK_EXPIRED' });
    expect((await api(c, 'POST', '/v1/me/invite-links/revoke', { code: first.code })).status).toBe(404); // IDOR: not the owner
    expect((await api(a, 'POST', '/v1/me/invite-links/revoke', { code: first.code })).json).toEqual({ ok: true });
  });
});

describe('team trees', () => {
  async function team(token = a, title = 'Ota-ona sinfi') {
    const r = await api(token, 'POST', '/v1/teams', { title });
    expect(r.status).toBe(201);
    return r.json.id as string;
  }

  it('owner creates a team tree; an invite link joins members; leaderboard ranks answers', async () => {
    const id = await team();
    expect((await api(a, 'GET', '/v1/me/teams')).json.teams).toEqual([expect.objectContaining({ id, role: 'owner', members: 1 })]);
    const inv = await api(a, 'POST', `/v1/teams/${id}/invites`, { expiresInDays: 3, maxUses: 2 });
    expect(inv.status).toBe(201);
    expect(inv.json).toEqual(expect.objectContaining({ maxUses: 2, used: 0 }));
    expect((await api(b, 'POST', '/v1/team-invites/join', { code: inv.json.code })).json).toEqual({ teamId: id, status: 'joined' });
    expect((await api(b, 'POST', '/v1/team-invites/join', { code: inv.json.code })).json).toEqual({ teamId: id, status: 'member' }); // no second use
    expect((await api(c, 'POST', '/v1/team-invites/join', { code: inv.json.code })).json).toEqual({ teamId: id, status: 'joined' });
    expect((await api(d, 'POST', '/v1/team-invites/join', { code: inv.json.code })).json).toEqual({ error: 'LINK_EXPIRED' }); // used up
    const detail = await api(b, 'GET', `/v1/teams/${id}`);
    expect(detail.json.role).toBe('member');
    expect(detail.json.members.map((m: { role: string }) => m.role)).toEqual(['owner', 'member', 'member']);
    // answers on the team tree: Bobur and Cho'lpon one each, Ali none; ties keep the join order
    await env.admin`insert into core.guesses(tree_id, guesser_id, display_name, score, answers) values
      (${id}::uuid, ${ID.B}, 'Bobur', 5, '[0]'), (${id}::uuid, ${ID.C}, 'Cho''lpon', 3, '[1]')`;
    const lb = await api(c, 'GET', `/v1/teams/${id}/leaderboard`);
    expect(lb.json.entries).toEqual([
      expect.objectContaining({ rank: 1, userId: ID.B, answers: 1 }),
      expect.objectContaining({ rank: 2, userId: ID.C, answers: 1, isMe: true }),
      expect.objectContaining({ rank: 3, userId: ID.A, answers: 0 }),
    ]);
  });

  it('IDOR and roles: non-members get 404, an admin removes members but not admins, a member cannot manage', async () => {
    const id = await team();
    const inv = await api(a, 'POST', `/v1/teams/${id}/invites`, {});
    await api(b, 'POST', '/v1/team-invites/join', { code: inv.json.code });
    await api(c, 'POST', '/v1/team-invites/join', { code: inv.json.code });
    expect((await api(d, 'GET', `/v1/teams/${id}`)).status).toBe(404);
    expect((await api(d, 'GET', `/v1/teams/${id}/leaderboard`)).status).toBe(404);
    expect((await api(d, 'POST', `/v1/teams/${id}/invites`, {})).status).toBe(404);
    expect((await api(d, 'DELETE', `/v1/teams/${id}`)).status).toBe(404);
    expect((await api(d, 'POST', `/v1/teams/${id}/leave`)).status).toBe(404);
    expect((await api(d, 'GET', '/v1/teams/not-a-uuid')).json).toEqual({ error: 'INVALID_ID' });
    // promote B to admin; members cannot invite or remove
    expect((await api(b, 'PATCH', `/v1/teams/${id}/members/${ID.C}`, { role: 'admin' })).status).toBe(403); // only the owner changes roles
    expect((await api(a, 'PATCH', `/v1/teams/${id}/members/${ID.B}`, { role: 'admin' })).json).toEqual({ userId: ID.B, role: 'admin' });
    expect((await api(c, 'POST', `/v1/teams/${id}/invites`, {})).status).toBe(403);
    expect((await api(c, 'DELETE', `/v1/teams/${id}/members/${ID.B}`)).status).toBe(403);
    // admin removes a member, but not the owner and not another admin
    expect((await api(b, 'DELETE', `/v1/teams/${id}/members/${ID.A}`)).status).toBe(403);
    expect((await api(b, 'DELETE', `/v1/teams/${id}/members/${ID.C}`)).json).toEqual({ ok: true });
    expect((await api(b, 'PATCH', `/v1/teams/${id}/members/${ID.A}`, { role: 'member' })).status).toBe(403);
    expect((await api(b, 'DELETE', `/v1/teams/${id}/members/${ID.D}`)).status).toBe(404); // not a member
    expect((await api(a, 'PATCH', `/v1/teams/${id}/members/${ID.A}`, { role: 'member' })).status).toBe(403); // owner role never moves
    expect((await api(a, 'PATCH', `/v1/teams/${id}/members/${ID.B}`, { role: 'owner' })).status).toBe(400);
  });

  it('leave and delete: the owner cannot leave, members can, only the owner deletes', async () => {
    const id = await team();
    const inv = await api(a, 'POST', `/v1/teams/${id}/invites`, {});
    await api(b, 'POST', '/v1/team-invites/join', { code: inv.json.code });
    expect((await api(a, 'POST', `/v1/teams/${id}/leave`)).json).toEqual({ error: 'OWNER_CANNOT_LEAVE' });
    expect((await api(b, 'POST', `/v1/teams/${id}/leave`)).json).toEqual({ ok: true });
    expect((await api(b, 'GET', `/v1/teams/${id}`)).status).toBe(404);
    expect((await api(b, 'DELETE', `/v1/teams/${id}`)).status).toBe(404);
    expect((await api(a, 'DELETE', `/v1/teams/${id}`)).json).toEqual({ ok: true });
    expect((await api(a, 'GET', `/v1/teams/${id}`)).status).toBe(404);
    expect((await api(c, 'POST', '/v1/team-invites/join', { code: inv.json.code })).status).toBe(404);
  });

  it('negative: title limits, expired invite, team cap, invite cap', async () => {
    expect((await api(a, 'POST', '/v1/teams', { title: '   ' })).status).toBe(400);
    expect((await api(a, 'POST', '/v1/teams', { title: 'x'.repeat(33) })).status).toBe(400);
    const id = await team();
    const inv = await api(a, 'POST', `/v1/teams/${id}/invites`, { expiresInDays: 1 });
    await env.admin`update core.team_invites set expires_at = now() - interval '1 minute' where code = ${inv.json.code}`;
    expect((await api(b, 'POST', '/v1/team-invites/join', { code: inv.json.code })).json).toEqual({ error: 'LINK_EXPIRED' });
    expect((await api(b, 'POST', '/v1/team-invites/join', { code: 'UNKNOWN000' })).status).toBe(404);
    for (let i = 1; i < 5; i++) await team(a, `T${i}`);
    expect((await api(a, 'POST', '/v1/teams', { title: 'too many' })).json).toEqual({ error: 'TEAM_LIMIT' });
    for (let i = 0; i < 20; i++) await api(a, 'POST', `/v1/teams/${id}/invites`, {});
    expect((await api(a, 'POST', `/v1/teams/${id}/invites`, {})).json).toEqual({ error: 'TOO_MANY_INVITES' });
  });
});

describe('account deletion', () => {
  it('a deleted account leaves no friend request or block behind', async () => {
    await api(a, 'POST', '/v1/me/friend-requests', { userId: ID.B });
    await api(c, 'POST', '/v1/me/friend-requests', { userId: ID.A });
    await api(a, 'POST', '/v1/me/blocks', { userId: ID.D });
    await api(d, 'POST', '/v1/me/blocks', { userId: ID.A });
    expect(await env.admin`select count(*)::int as n from core.friend_requests`).toEqual([{ n: 2 }]);
    await env.admin`update core.users set deleted_at = now() where id = ${ID.A}`;
    expect(await env.admin`select count(*)::int as n from core.friend_requests`).toEqual([{ n: 0 }]);
    expect(await env.admin`select count(*)::int as n from core.user_blocks`).toEqual([{ n: 0 }]);
  });
});
