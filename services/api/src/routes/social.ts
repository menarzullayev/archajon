import type { Hono } from 'hono';
import type { Op } from '../openapi.ts';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from '../errors.ts';
import { parseBody, parseQuery, type AppEnv, type Ctx, type Deps } from '../http.ts';

// B3 (2026-12-21): friend requests, blocks, personal invite links with stats, team trees with roles, team invites and team leaderboard.
export const FRIEND_REQUESTS_PER_HOUR = 30;
export const FRIEND_REQUEST_COOLDOWN_DAYS = 7;
export const MAX_INVITE_LINKS = 20;
export const MAX_OWNED_TEAMS = 5;
export const MAX_JOINED_TEAMS = 10;
export const MAX_ACTIVE_TEAM_INVITES = 20;
export const INVITE_LINK_SOURCES = ['story', 'link', 'qr', 'channel', 'group', 'other'] as const;
export const TEAM_ROLES = ['admin', 'member'] as const;

const TELEGRAM_ID_BODY = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const TargetBody = z.strictObject({ userId: TELEGRAM_ID_BODY }); // friend request, block
export const InviteLinkBody = z.strictObject({
  source: z.enum(INVITE_LINK_SOURCES),
  expiresInDays: z.number().int().min(1).max(90).nullable().default(30),
});
export const TeamBody = z.strictObject({ title: z.string().trim().min(1).max(32) });
export const TeamInviteBody = z.strictObject({
  expiresInDays: z.number().int().min(1).max(30).default(7),
  maxUses: z.number().int().min(1).max(200).default(50),
});
export const TeamRoleBody = z.strictObject({ role: z.enum(TEAM_ROLES) });
// Invite codes travel in the body or the query, never in the path: a path parameter would be read as an id.
const INVITE_CODE = z.string().regex(/^[A-Za-z0-9]{6,16}$/);
export const InviteCodeBody = z.strictObject({ code: INVITE_CODE });
export const InviteCodeQuery = z.strictObject({ code: INVITE_CODE });

const UUID = z.string().uuid();
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const newCode = (len: number) => Array.from(randomBytes(len), (b) => ALPHABET[b % ALPHABET.length]).join('');

type Role = 'owner' | 'admin' | 'member';

/** Other user's id from the path: a malformed id is INVALID_ID (400); a valid but unknown one is NOT_FOUND. */
function otherId(c: Ctx, name = 'userId'): number {
  const n = Number(c.req.param(name));
  if (!Number.isSafeInteger(n) || n <= 0) throw new ApiError(400, 'INVALID_ID');
  return n;
}

function teamId(c: Ctx): string {
  const r = UUID.safeParse(c.req.param('id'));
  if (!r.success) throw new ApiError(400, 'INVALID_ID');
  return r.data;
}

export function registerSocial(app: Hono<AppEnv>, { sql }: Deps): void {
  // Blocked in either direction, or deleted/banned: the caller gets the same 404 as for a missing user.
  const blockedOrGone = async (uid: number, other: number): Promise<boolean> => {
    const [r] = await sql<{ bad: boolean }[]>`
      select (exists(select 1 from core.user_blocks b where (b.blocker = ${uid} and b.blocked = ${other}) or (b.blocker = ${other} and b.blocked = ${uid}))
           or not exists(select 1 from core.users u where u.id = ${other} and u.deleted_at is null and u.banned_at is null)) as bad`;
    return r!.bad;
  };
  const areFriends = async (a: number, b: number): Promise<boolean> => {
    const [r] = await sql`select 1 from core.friendships where a = least(${a}::bigint, ${b}::bigint) and b = greatest(${a}::bigint, ${b}::bigint)`;
    return !!r;
  };
  const teamRole = async (team: string, uid: number): Promise<Role | null> => {
    const [r] = await sql<{ role: Role }[]>`select tm.role from core.team_members tm join core.trees t on t.id = tm.tree_id
      where tm.tree_id = ${team}::uuid and tm.user_id = ${uid} and t.kind = 'team' and t.deleted_at is null`;
    return r?.role ?? null;
  };
  const needRole = async (team: string, uid: number, allowed: Role[]): Promise<Role> => {
    const role = await teamRole(team, uid);
    if (!role) throw new ApiError(404, 'NOT_FOUND');
    if (!allowed.includes(role)) throw new ApiError(403, 'FORBIDDEN');
    return role;
  };

  // ---- friends -------------------------------------------------------------------------

  app.get('/v1/me/friends', async (c) => {
    const uid = c.get('userId');
    const friends = await sql<{ id: string; first_name: string; since: Date }[]>`
      select u.id, u.first_name, f.since from core.friendships f
        join core.users u on u.id = case when f.a = ${uid} then f.b else f.a end
       where (f.a = ${uid} or f.b = ${uid}) and u.deleted_at is null
         and not exists (select 1 from core.user_blocks b where (b.blocker = ${uid} and b.blocked = u.id) or (b.blocker = u.id and b.blocked = ${uid}))
       order by f.since desc`;
    const incoming = await sql<{ id: string; first_name: string; created_at: Date }[]>`
      select u.id, u.first_name, r.created_at from core.friend_requests r join core.users u on u.id = r.from_user
       where r.to_user = ${uid} and r.status = 'pending' and u.deleted_at is null
         and not exists (select 1 from core.user_blocks b where (b.blocker = ${uid} and b.blocked = u.id) or (b.blocker = u.id and b.blocked = ${uid}))
       order by r.created_at desc`;
    const outgoing = await sql<{ id: string; first_name: string; created_at: Date }[]>`
      select u.id, u.first_name, r.created_at from core.friend_requests r join core.users u on u.id = r.to_user
       where r.from_user = ${uid} and r.status = 'pending' and u.deleted_at is null
         and not exists (select 1 from core.user_blocks b where (b.blocker = ${uid} and b.blocked = u.id) or (b.blocker = u.id and b.blocked = ${uid}))
       order by r.created_at desc`;
    const row = (r: { id: string; first_name: string }, at: Date) => ({ userId: Number(r.id), name: r.first_name, at });
    return c.json({
      friends: friends.map((r) => row(r, r.since)),
      incoming: incoming.map((r) => row(r, r.created_at)),
      outgoing: outgoing.map((r) => row(r, r.created_at)),
    });
  });

  // Send a request. If the other person already asked us, the two requests make a friendship at once.
  app.post('/v1/me/friend-requests', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, TargetBody);
    if (b.userId === uid) throw new ApiError(422, 'SELF_REQUEST');
    const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`fr:${uid}`}, 3600, ${FRIEND_REQUESTS_PER_HOUR}) as ok`;
    if (!lim!.ok) { c.header('retry-after', '3600'); throw new ApiError(429, 'RATE_LIMITED'); }
    if (await blockedOrGone(uid, b.userId)) throw new ApiError(404, 'NOT_FOUND');
    if (await areFriends(uid, b.userId)) return c.json({ status: 'friends' });
    return sql.begin(async (tx) => {
      const [back] = await tx`select 1 from core.friend_requests where from_user = ${b.userId} and to_user = ${uid} and status = 'pending' for update`;
      if (back) {
        await tx`update core.friend_requests set status = 'accepted', responded_at = now() where from_user = ${b.userId} and to_user = ${uid}`;
        await tx`select core.befriend(${uid}, ${b.userId})`;
        return c.json({ status: 'friends' });
      }
      const [mine] = await tx<{ status: string; responded_at: Date | null }[]>`select status, responded_at from core.friend_requests where from_user = ${uid} and to_user = ${b.userId} for update`;
      if (mine?.status === 'declined' && mine.responded_at && Date.now() - mine.responded_at.getTime() < FRIEND_REQUEST_COOLDOWN_DAYS * 86_400_000) {
        throw new ApiError(409, 'REQUEST_COOLDOWN');
      }
      if (mine?.status === 'pending') return c.json({ status: 'pending' });
      await tx`insert into core.friend_requests(from_user, to_user) values (${uid}, ${b.userId})
        on conflict (from_user, to_user) do update set status = 'pending', created_at = now(), responded_at = null`;
      return c.json({ status: 'pending' }, 201);
    });
  });

  app.post('/v1/me/friend-requests/:userId/accept', async (c) => {
    const uid = c.get('userId');
    const from = otherId(c);
    if (await blockedOrGone(uid, from)) throw new ApiError(404, 'NOT_FOUND');
    return sql.begin(async (tx) => {
      const [r] = await tx`update core.friend_requests set status = 'accepted', responded_at = now()
        where from_user = ${from} and to_user = ${uid} and status = 'pending' returning from_user`;
      if (!r) throw new ApiError(404, 'NOT_FOUND');
      await tx`select core.befriend(${uid}, ${from})`;
      return c.json({ status: 'friends' });
    });
  });

  app.post('/v1/me/friend-requests/:userId/decline', async (c) => {
    const uid = c.get('userId');
    const from = otherId(c);
    const [r] = await sql`update core.friend_requests set status = 'declined', responded_at = now()
      where from_user = ${from} and to_user = ${uid} and status = 'pending' returning from_user`;
    if (!r) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ status: 'declined' });
  });

  // Withdraw my own pending request.
  app.delete('/v1/me/friend-requests/:userId', async (c) => {
    const uid = c.get('userId');
    const to = otherId(c);
    const [r] = await sql`delete from core.friend_requests where from_user = ${uid} and to_user = ${to} and status = 'pending' returning to_user`;
    if (!r) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ ok: true });
  });

  app.delete('/v1/me/friends/:userId', async (c) => {
    const uid = c.get('userId');
    const other = otherId(c);
    const [r] = await sql`delete from core.friendships where a = least(${uid}::bigint, ${other}::bigint) and b = greatest(${uid}::bigint, ${other}::bigint) returning a`;
    if (!r) throw new ApiError(404, 'NOT_FOUND');
    await sql`delete from core.friend_requests where (from_user = ${uid} and to_user = ${other}) or (from_user = ${other} and to_user = ${uid})`;
    return c.json({ ok: true });
  });

  // ---- blocks --------------------------------------------------------------------------

  app.get('/v1/me/blocks', async (c) => {
    const uid = c.get('userId');
    const rows = await sql<{ id: string; first_name: string | null; at: Date }[]>`
      select u.id, u.first_name, b.at from core.user_blocks b left join core.users u on u.id = b.blocked
       where b.blocker = ${uid} order by b.at desc`;
    return c.json({ blocks: rows.map((r) => ({ userId: Number(r.id), name: r.first_name ?? 'Deleted user', at: r.at })) });
  });

  // A block ends any friendship and any pending request in both directions. It is silent: the blocked person is not told.
  app.post('/v1/me/blocks', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, TargetBody);
    if (b.userId === uid) throw new ApiError(422, 'SELF_BLOCK');
    const [exists] = await sql`select 1 from core.users where id = ${b.userId}`;
    if (!exists) throw new ApiError(404, 'NOT_FOUND');
    return sql.begin(async (tx) => {
      const [ins] = await tx`insert into core.user_blocks(blocker, blocked) values (${uid}, ${b.userId}) on conflict do nothing returning blocked`;
      await tx`delete from core.friendships where a = least(${uid}::bigint, ${b.userId}::bigint) and b = greatest(${uid}::bigint, ${b.userId}::bigint)`;
      await tx`delete from core.friend_requests where (from_user = ${uid} and to_user = ${b.userId}) or (from_user = ${b.userId} and to_user = ${uid})`;
      return c.json({ blocked: true, created: !!ins }, ins ? 201 : 200);
    });
  });

  app.delete('/v1/me/blocks/:userId', async (c) => {
    const uid = c.get('userId');
    const other = otherId(c);
    const [r] = await sql`delete from core.user_blocks where blocker = ${uid} and blocked = ${other} returning blocked`;
    if (!r) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ ok: true });
  });

  // ---- personal invite links -----------------------------------------------------------

  // A link shows who invited you; opening it counts a click, accepting it makes you friends and counts a join.
  app.post('/v1/me/invite-links', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, InviteLinkBody);
    const [n] = await sql<{ n: number }[]>`select count(*)::int as n from core.invite_links where owner_id = ${uid} and (expires_at is null or expires_at > now())`;
    if (n!.n >= MAX_INVITE_LINKS) throw new ApiError(429, 'TOO_MANY_LINKS');
    const code = newCode(8);
    const [r] = await sql<{ code: string; created_at: Date; expires_at: Date | null }[]>`
      insert into core.invite_links(code, owner_id, source, expires_at)
      values (${code}, ${uid}, ${b.source}, ${b.expiresInDays === null ? null : sql`now() + make_interval(days => ${b.expiresInDays})`})
      returning code, created_at, expires_at`;
    return c.json({ code: r!.code, source: b.source, createdAt: r!.created_at, expiresAt: r!.expires_at }, 201);
  });

  app.get('/v1/me/invite-links', async (c) => {
    const uid = c.get('userId');
    const rows = await sql<{ code: string; source: string; clicks: number; joins: number; created_at: Date; expires_at: Date | null }[]>`
      select code, source, clicks, joins, created_at, expires_at from core.invite_links where owner_id = ${uid} order by created_at desc`;
    return c.json({
      links: rows.map((r) => ({ code: r.code, source: r.source, clicks: r.clicks, joins: r.joins, createdAt: r.created_at, expiresAt: r.expires_at,
        expired: r.expires_at !== null && r.expires_at.getTime() <= Date.now() })),
    });
  });

  app.post('/v1/me/invite-links/revoke', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, InviteCodeBody);
    const [r] = await sql`delete from core.invite_links where code = ${b.code} and owner_id = ${uid} returning code`;
    if (!r) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ ok: true });
  });

  // Opening a link: counts a click (not for the owner). Shows the inviter's first name only.
  app.get('/v1/invite', async (c) => {
    const uid = c.get('userId');
    const { code } = parseQuery(c, InviteCodeQuery);
    const [l] = await sql<{ owner_id: string; source: string; first_name: string | null; expired: boolean }[]>`
      select l.owner_id, l.source, u.first_name, (l.expires_at is not null and l.expires_at <= now()) as expired
        from core.invite_links l join core.users u on u.id = l.owner_id
       where l.code = ${code} and u.deleted_at is null`;
    if (!l || Number(l.owner_id) === uid || await blockedOrGone(uid, Number(l.owner_id))) throw new ApiError(404, 'NOT_FOUND');
    if (l.expired) throw new ApiError(410, 'LINK_EXPIRED');
    await sql`update core.invite_links set clicks = clicks + 1 where code = ${code}`;
    return c.json({ source: l.source, inviterName: l.first_name ?? 'Archajon', alreadyFriends: await areFriends(uid, Number(l.owner_id)) });
  });

  app.post('/v1/invite/accept', async (c) => {
    const uid = c.get('userId');
    const { code } = await parseBody(c, InviteCodeBody);
    return sql.begin(async (tx) => {
      const [l] = await tx<{ owner_id: string; expired: boolean }[]>`
        select owner_id, (expires_at is not null and expires_at <= now()) as expired from core.invite_links where code = ${code} for update`;
      if (!l || Number(l.owner_id) === uid || await blockedOrGone(uid, Number(l.owner_id))) throw new ApiError(404, 'NOT_FOUND');
      if (l.expired) throw new ApiError(410, 'LINK_EXPIRED');
      const owner = Number(l.owner_id);
      const [f] = await tx`select 1 from core.friendships where a = least(${uid}::bigint, ${owner}::bigint) and b = greatest(${uid}::bigint, ${owner}::bigint)`;
      if (f) return c.json({ status: 'friends', joined: false });
      await tx`select core.befriend(${uid}, ${owner})`;
      await tx`delete from core.friend_requests where (from_user = ${uid} and to_user = ${owner}) or (from_user = ${owner} and to_user = ${uid})`;
      await tx`update core.invite_links set joins = joins + 1 where code = ${code}`;
      return c.json({ status: 'friends', joined: true }, 201);
    });
  });

  // ---- team trees ----------------------------------------------------------------------

  app.post('/v1/teams', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, TeamBody);
    const [n] = await sql<{ n: number }[]>`select count(*)::int as n from core.trees where owner_id = ${uid} and kind = 'team' and deleted_at is null`;
    if (n!.n >= MAX_OWNED_TEAMS) throw new ApiError(429, 'TEAM_LIMIT');
    return sql.begin(async (tx) => {
      const [t] = await tx<{ id: string }[]>`insert into core.trees(owner_id, kind, title, topic) values (${uid}, 'team', ${b.title}, 'team') returning id`;
      await tx`insert into core.team_members(tree_id, user_id, role) values (${t!.id}::uuid, ${uid}, 'owner')`;
      return c.json({ id: t!.id, title: b.title, role: 'owner', members: 1 }, 201);
    });
  });

  app.get('/v1/me/teams', async (c) => {
    const uid = c.get('userId');
    const rows = await sql<{ id: string; title: string; role: Role; members: number }[]>`
      select t.id, t.title, tm.role, (select count(*)::int from core.team_members x where x.tree_id = t.id) as members
        from core.team_members tm join core.trees t on t.id = tm.tree_id
       where tm.user_id = ${uid} and t.kind = 'team' and t.deleted_at is null order by t.created_at`;
    return c.json({ teams: rows });
  });

  app.get('/v1/teams/:id', async (c) => {
    const uid = c.get('userId');
    const team = teamId(c);
    const role = await needRole(team, uid, ['owner', 'admin', 'member']);
    const [t] = await sql<{ title: string }[]>`select title from core.trees where id = ${team}::uuid`;
    const members = await sql<{ id: string; first_name: string | null; role: Role; joined_at: Date }[]>`
      select u.id, u.first_name, tm.role, tm.joined_at from core.team_members tm join core.users u on u.id = tm.user_id
       where tm.tree_id = ${team}::uuid and u.deleted_at is null
       order by case tm.role when 'owner' then 0 when 'admin' then 1 else 2 end, tm.joined_at`;
    return c.json({
      id: team, title: t!.title, role,
      members: members.map((m) => ({ userId: Number(m.id), name: m.first_name ?? 'Deleted user', role: m.role, joinedAt: m.joined_at })),
    });
  });

  app.delete('/v1/teams/:id', async (c) => {
    const uid = c.get('userId');
    const team = teamId(c);
    await needRole(team, uid, ['owner']);
    await sql`update core.trees set deleted_at = now() where id = ${team}::uuid`;
    return c.json({ ok: true });
  });

  app.post('/v1/teams/:id/invites', async (c) => {
    const uid = c.get('userId');
    const team = teamId(c);
    const b = await parseBody(c, TeamInviteBody);
    await needRole(team, uid, ['owner', 'admin']);
    const [n] = await sql<{ n: number }[]>`select count(*)::int as n from core.team_invites where tree_id = ${team}::uuid and expires_at > now() and used < max_uses`;
    if (n!.n >= MAX_ACTIVE_TEAM_INVITES) throw new ApiError(429, 'TOO_MANY_INVITES');
    const code = newCode(10);
    const [r] = await sql<{ code: string; expires_at: Date }[]>`
      insert into core.team_invites(code, tree_id, created_by, expires_at, max_uses)
      values (${code}, ${team}::uuid, ${uid}, now() + make_interval(days => ${b.expiresInDays}), ${b.maxUses})
      returning code, expires_at`;
    return c.json({ code: r!.code, expiresAt: r!.expires_at, maxUses: b.maxUses, used: 0 }, 201);
  });

  app.get('/v1/teams/:id/invites', async (c) => {
    const uid = c.get('userId');
    const team = teamId(c);
    await needRole(team, uid, ['owner', 'admin']);
    const rows = await sql<{ code: string; expires_at: Date; max_uses: number; used: number }[]>`
      select code, expires_at, max_uses, used from core.team_invites where tree_id = ${team}::uuid order by expires_at desc`;
    return c.json({ invites: rows.map((r) => ({ code: r.code, expiresAt: r.expires_at, maxUses: r.max_uses, used: r.used,
      expired: r.expires_at.getTime() <= Date.now() || r.used >= r.max_uses })) });
  });

  app.post('/v1/team-invites/join', async (c) => {
    const uid = c.get('userId');
    const { code } = await parseBody(c, InviteCodeBody);
    return sql.begin(async (tx) => {
      const [i] = await tx<{ tree_id: string; expires_at: Date; max_uses: number; used: number }[]>`
        select i.tree_id, i.expires_at, i.max_uses, i.used from core.team_invites i join core.trees t on t.id = i.tree_id
         where i.code = ${code} and t.kind = 'team' and t.deleted_at is null for update of i`;
      if (!i) throw new ApiError(404, 'NOT_FOUND');
      const [m] = await tx`select 1 from core.team_members where tree_id = ${i.tree_id}::uuid and user_id = ${uid}`;
      if (m) return c.json({ teamId: i.tree_id, status: 'member' });
      if (i.expires_at.getTime() <= Date.now() || i.used >= i.max_uses) throw new ApiError(410, 'LINK_EXPIRED');
      const [n] = await tx<{ n: number }[]>`select count(*)::int as n from core.team_members where user_id = ${uid}`;
      if (n!.n >= MAX_JOINED_TEAMS) throw new ApiError(429, 'TEAM_LIMIT');
      await tx`update core.team_invites set used = used + 1 where code = ${code}`;
      await tx`insert into core.team_members(tree_id, user_id, role) values (${i.tree_id}::uuid, ${uid}, 'member')`;
      return c.json({ teamId: i.tree_id, status: 'joined' }, 201);
    });
  });

  // The owner cannot leave: the team is deleted instead (DELETE /v1/teams/:id).
  app.post('/v1/teams/:id/leave', async (c) => {
    const uid = c.get('userId');
    const team = teamId(c);
    const role = await needRole(team, uid, ['admin', 'member', 'owner']);
    if (role === 'owner') throw new ApiError(409, 'OWNER_CANNOT_LEAVE');
    await sql`delete from core.team_members where tree_id = ${team}::uuid and user_id = ${uid}`;
    return c.json({ ok: true });
  });

  // Owner removes anyone else; an admin removes plain members only.
  app.delete('/v1/teams/:id/members/:userId', async (c) => {
    const uid = c.get('userId');
    const team = teamId(c);
    const target = otherId(c);
    const me = await needRole(team, uid, ['owner', 'admin']);
    if (target === uid) throw new ApiError(422, 'USE_LEAVE');
    const their = await teamRole(team, target);
    if (!their) throw new ApiError(404, 'NOT_FOUND');
    if (their === 'owner' || (me === 'admin' && their === 'admin')) throw new ApiError(403, 'FORBIDDEN');
    await sql`delete from core.team_members where tree_id = ${team}::uuid and user_id = ${target}`;
    return c.json({ ok: true });
  });

  // Only the owner changes roles, between admin and member. The owner role itself never moves.
  app.patch('/v1/teams/:id/members/:userId', async (c) => {
    const uid = c.get('userId');
    const team = teamId(c);
    const target = otherId(c);
    const b = await parseBody(c, TeamRoleBody);
    await needRole(team, uid, ['owner']);
    const their = await teamRole(team, target);
    if (!their) throw new ApiError(404, 'NOT_FOUND');
    if (their === 'owner') throw new ApiError(403, 'FORBIDDEN');
    await sql`update core.team_members set role = ${b.role} where tree_id = ${team}::uuid and user_id = ${target}`;
    return c.json({ userId: target, role: b.role });
  });

  // Team ranking: members by the answers they gave on the team tree. Only members see it.
  app.get('/v1/teams/:id/leaderboard', async (c) => {
    const uid = c.get('userId');
    const team = teamId(c);
    await needRole(team, uid, ['owner', 'admin', 'member']);
    const rows = await sql<{ id: string; first_name: string | null; answers: number }[]>`
      select u.id, u.first_name, (select count(*)::int from core.guesses g where g.tree_id = ${team}::uuid and g.guesser_id = tm.user_id) as answers
        from core.team_members tm join core.users u on u.id = tm.user_id
       where tm.tree_id = ${team}::uuid and u.deleted_at is null
       order by answers desc, tm.joined_at, tm.user_id`;
    return c.json({
      entries: rows.map((r, i) => ({ rank: i + 1, userId: Number(r.id), name: r.first_name ?? 'Deleted user', answers: r.answers, isMe: Number(r.id) === uid })),
    });
  });
}

// OpenAPI entries (test/openapi.test.ts requires every route to be listed). Responses are described loosely on purpose: the handlers are the contract.
const anyJson = z.looseObject({});
const social = (method: 'get' | 'post' | 'patch' | 'delete', path: string, summary: string, o: Partial<Op> = {}): Op =>
  ({ method, path, tag: 'social', summary, auth: 'session', status: method === 'post' ? 201 : 200, response: anyJson, ...o });
const E2 = (status: number, ...codes: string[]) => ({ [status]: codes });
export const SOCIAL_OPS: Op[] = [
  social('get', '/v1/me/friends', 'Friends, incoming and outgoing friend requests (blocked people hidden)'),
  social('post', '/v1/me/friend-requests', 'Send a friend request; a mutual request makes a friendship at once. Declined requests wait 7 days', { body: TargetBody, status: 201, errors: { ...E2(404, 'NOT_FOUND'), ...E2(409, 'REQUEST_COOLDOWN'), ...E2(422, 'SELF_REQUEST'), ...E2(429, 'RATE_LIMITED') } }),
  social('post', '/v1/me/friend-requests/:userId/accept', 'Accept a request addressed to me', { params: { userId: 'integer' }, status: 200, errors: E2(404, 'NOT_FOUND') }),
  social('post', '/v1/me/friend-requests/:userId/decline', 'Decline a request addressed to me', { params: { userId: 'integer' }, status: 200, errors: E2(404, 'NOT_FOUND') }),
  social('delete', '/v1/me/friend-requests/:userId', 'Withdraw my pending request', { params: { userId: 'integer' }, errors: E2(404, 'NOT_FOUND') }),
  social('delete', '/v1/me/friends/:userId', 'Remove a friend', { params: { userId: 'integer' }, errors: E2(404, 'NOT_FOUND') }),
  social('get', '/v1/me/blocks', 'People I blocked'),
  social('post', '/v1/me/blocks', 'Block a person: ends friendship and pending requests both ways', { body: TargetBody, errors: { ...E2(404, 'NOT_FOUND'), ...E2(422, 'SELF_BLOCK') } }),
  social('delete', '/v1/me/blocks/:userId', 'Unblock', { params: { userId: 'integer' }, errors: E2(404, 'NOT_FOUND') }),
  social('post', '/v1/me/invite-links', 'Create a personal invite link (max 20 active)', { body: InviteLinkBody, errors: { ...E2(429, 'TOO_MANY_LINKS') } }),
  social('get', '/v1/me/invite-links', 'My invite links with clicks and joins'),
  social('post', '/v1/me/invite-links/revoke', 'Delete my invite link', { body: InviteCodeBody, status: 200, errors: E2(404, 'NOT_FOUND') }),
  social('get', '/v1/invite', 'Open an invite link by ?code= (counts a click; first name of the inviter only)', { query: InviteCodeQuery, errors: { ...E2(404, 'NOT_FOUND'), ...E2(410, 'LINK_EXPIRED') } }),
  social('post', '/v1/invite/accept', 'Accept an invite link: friendship, one join counted', { body: InviteCodeBody, errors: { ...E2(404, 'NOT_FOUND'), ...E2(410, 'LINK_EXPIRED') } }),
  social('post', '/v1/teams', 'Create a team tree (max 5 owned)', { body: TeamBody, errors: E2(429, 'TEAM_LIMIT') }),
  social('get', '/v1/me/teams', 'My team trees with my role'),
  social('get', '/v1/teams/:id', 'Team detail for members (non-members get 404)', { params: { id: 'uuid' }, errors: E2(404, 'NOT_FOUND') }),
  social('delete', '/v1/teams/:id', 'Delete a team (owner)', { params: { id: 'uuid' }, errors: { ...E2(403, 'FORBIDDEN'), ...E2(404, 'NOT_FOUND') } }),
  social('post', '/v1/teams/:id/invites', 'Create a team invite (owner or admin; max 20 active)', { params: { id: 'uuid' }, body: TeamInviteBody, errors: { ...E2(403, 'FORBIDDEN'), ...E2(404, 'NOT_FOUND'), ...E2(429, 'TOO_MANY_INVITES') } }),
  social('get', '/v1/teams/:id/invites', 'Team invites (owner or admin)', { params: { id: 'uuid' }, errors: { ...E2(403, 'FORBIDDEN'), ...E2(404, 'NOT_FOUND') } }),
  social('post', '/v1/team-invites/join', 'Join a team by invite code (idempotent for members)', { body: InviteCodeBody, errors: { ...E2(404, 'NOT_FOUND'), ...E2(410, 'LINK_EXPIRED'), ...E2(429, 'TEAM_LIMIT') } }),
  social('post', '/v1/teams/:id/leave', 'Leave a team (the owner cannot)', { params: { id: 'uuid' }, status: 200, errors: { ...E2(404, 'NOT_FOUND'), ...E2(409, 'OWNER_CANNOT_LEAVE') } }),
  social('delete', '/v1/teams/:id/members/:userId', 'Remove a member (owner: anyone but the owner; admin: plain members)', { params: { id: 'uuid', userId: 'integer' }, errors: { ...E2(403, 'FORBIDDEN'), ...E2(404, 'NOT_FOUND'), ...E2(422, 'USE_LEAVE') } }),
  social('patch', '/v1/teams/:id/members/:userId', 'Change a member role between admin and member (owner only)', { params: { id: 'uuid', userId: 'integer' }, body: TeamRoleBody, errors: { ...E2(400, 'INVALID_BODY'), ...E2(403, 'FORBIDDEN'), ...E2(404, 'NOT_FOUND') } }),
  social('get', '/v1/teams/:id/leaderboard', 'Team ranking by answers on the team tree (members only)', { params: { id: 'uuid' }, errors: E2(404, 'NOT_FOUND') }),
];
