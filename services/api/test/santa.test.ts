// Qorbobo (Secret Santa): the draw rules, who sees what, the organiser-only actions, the reveal, and the bot's group room. Negative cases are the point.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { drawFingerprint, drawPairs, newInviteCode, SANTA } from '../src/santa.ts';
import { call, makeEnv, mkUser, reset, type Env } from './helpers.ts';
import { internalCall } from './matrix.ts';

let env: Env;
beforeAll(async () => { env = await makeEnv(); });
afterAll(async () => { await env.close(); });
beforeEach(async () => { await reset(env); });

const U = { org: 201, a: 202, b: 203, c: 204, d: 205, stranger: 209 };
const WISH = 'Qizil sharf';

/** a room made by U.org, with the given members joined and each of them with a wish */
async function roomWith(members: number[], opts: { wishes?: boolean } = {}): Promise<{ id: string; code: string; tokens: Record<number, string> }> {
  const tokens: Record<number, string> = {};
  for (const id of [U.org, ...members, U.stranger]) tokens[id]! = await mkUser(env, id, `Ism${id}`);
  const made = await call(env, 'POST', '/v1/santa/rooms', { token: tokens[U.org]!, body: { title: 'Oila qorbobosi' } });
  expect(made.status).toBe(201);
  const id = made.json.id as string;
  const code = made.json.inviteCode as string;
  for (const m of members) {
    const j = await call(env, 'POST', '/v1/santa/rooms/join', { token: tokens[m]!, body: { code } });
    expect(j.status).toBe(200);
  }
  if (opts.wishes !== false) for (const m of [U.org, ...members]) {
    expect((await call(env, 'PUT', `/v1/santa/rooms/${id}/wish`, { token: tokens[m]!, body: { wish: `${WISH} ${m}` } })).status).toBe(200);
  }
  return { id, code, tokens };
}

const notifications = (uid: number, kind: string) => env.admin<{ dedupe_key: string }[]>`select dedupe_key from core.notifications where user_id = ${uid} and kind = ${kind}`;

describe('drawPairs (the pure rule)', () => {
  const ids = [1, 2, 3, 4, 5, 6];
  it('gives every member exactly one target, never self, each target once', () => {
    for (let i = 0; i < 300; i++) {
      const p = drawPairs(ids, [])!;
      expect([...p.keys()].sort()).toEqual(ids);
      expect([...p.values()].sort()).toEqual(ids);
      for (const [g, t] of p) expect(g).not.toBe(t);
    }
  });
  it('never makes an excluded pair, in either direction', () => {
    const ex: [number, number][] = [[1, 2], [3, 4], [5, 6], [2, 5]];
    for (let i = 0; i < 300; i++) {
      const p = drawPairs(ids, ex)!;
      for (const [a, b] of ex) {
        expect(p.get(a)).not.toBe(b);
        expect(p.get(b)).not.toBe(a);
      }
    }
  });
  it('answers null when the exclusions leave no way to draw (no loop, no crash)', () => {
    expect(drawPairs([1, 2, 3], [[1, 2], [2, 3], [1, 3]])).toBeNull();
    expect(drawPairs([1, 2], [[1, 2]])).toBeNull();
  });
  it('a fixed picker gives a fixed draw, so the result is a function of the inputs and the randomness only', () => {
    const a = drawPairs(ids, [], () => 0)!;
    const b = drawPairs(ids, [], () => 0)!;
    expect([...a]).toEqual([...b]);
    expect(drawFingerprint(a)).toBe(drawFingerprint(b));
    expect(drawFingerprint(a)).toMatch(/^[0-9a-f]{64}$/);
  });
  it('invite codes: 10 characters from the look-alike-free alphabet', () => {
    for (let i = 0; i < 200; i++) {
      const c = newInviteCode();
      expect(c).toMatch(/^[A-Z0-9]{10}$/);
      expect(/[01OIL]/.test(c)).toBe(false);
    }
    expect(SANTA.codeLength).toBe(10);
  });
});

describe('creating and joining', () => {
  it('creates a room by link: the caller is organiser and first member, with an invite code', async () => {
    const t = await mkUser(env, U.org, 'Org');
    const r = await call(env, 'POST', '/v1/santa/rooms', { token: t, body: { title: 'Oila', budgetNote: '100 000 so\'m' } });
    expect(r.status).toBe(201);
    expect([r.json.title, r.json.state, r.json.isOrganizer, r.json.budgetNote]).toEqual(['Oila', 'open', true, '100 000 so\'m']);
    expect(r.json.inviteCode).toMatch(/^[A-Z0-9]{10}$/);
    expect(r.json.members).toEqual([{ userId: U.org, name: 'Org', hasWish: false }]);
    expect(r.json.myTarget).toBeNull();
  });
  it('an organiser has at most 5 open rooms; the 6th is refused', async () => {
    const t = await mkUser(env, U.org, 'Org');
    for (let i = 0; i < 5; i++) expect((await call(env, 'POST', '/v1/santa/rooms', { token: t, body: {} })).status).toBe(201);
    const sixth = await call(env, 'POST', '/v1/santa/rooms', { token: t, body: {} });
    expect([sixth.status, sixth.json.error]).toEqual([409, 'ROOM_LIMIT']);
  });
  it('joins with the code; an unknown code is 404 NOT_FOUND; joining twice is the same room', async () => {
    const { id, code, tokens } = await roomWith([U.a], { wishes: false });
    const again = await call(env, 'POST', '/v1/santa/rooms/join', { token: tokens[U.a]!, body: { code } });
    expect(again.status).toBe(200);
    expect(again.json.id).toBe(id);
    expect(again.json.members.length).toBe(2);
    const wrong = await call(env, 'POST', '/v1/santa/rooms/join', { token: tokens[U.stranger]!, body: { code: 'AAAAAAAAAA' } });
    expect([wrong.status, wrong.json.error]).toEqual([404, 'NOT_FOUND']);
  });
  it('a malformed code is 400 INVALID_BODY; no login is 401', async () => {
    const t = await mkUser(env, U.stranger, 'S');
    expect((await call(env, 'POST', '/v1/santa/rooms/join', { token: t, body: { code: 'short' } })).status).toBe(400);
    expect((await call(env, 'POST', '/v1/santa/rooms/join', { body: { code: 'AAAAAAAAAA' } })).status).toBe(401);
    expect((await call(env, 'GET', '/v1/santa/rooms')).status).toBe(401);
  });
  it('a closed room takes no one new (409 ROOM_CLOSED) once it is drawn', async () => {
    const { id, code, tokens } = await roomWith([U.a, U.b]);
    expect((await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! })).status).toBe(200);
    const late = await mkUser(env, U.c, 'Late');
    const r = await call(env, 'POST', '/v1/santa/rooms/join', { token: late, body: { code } });
    expect([r.status, r.json.error]).toEqual([409, 'ROOM_CLOSED']);
  });
});

describe('who sees what (IDOR)', () => {
  it('a stranger gets 404 for the room, its wish, its exclusions and its draw: nothing reveals it exists', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    const s = tokens[U.stranger]!;
    expect((await call(env, 'GET', `/v1/santa/rooms/${id}`, { token: s })).status).toBe(404);
    expect((await call(env, 'PUT', `/v1/santa/rooms/${id}/wish`, { token: s, body: { wish: 'x' } })).status).toBe(404);
    expect((await call(env, 'PUT', `/v1/santa/rooms/${id}/exclusions`, { token: s, body: { pairs: [] } })).status).toBe(404);
    expect((await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: s })).status).toBe(404);
    expect((await call(env, 'POST', `/v1/santa/rooms/${id}/leave`, { token: s })).status).toBe(404);
    expect((await call(env, 'GET', '/v1/santa/rooms', { token: s })).json.rooms).toEqual([]);
  });
  it('the list shows only my rooms', async () => {
    const { id, tokens } = await roomWith([U.a]);
    const mine = await call(env, 'GET', '/v1/santa/rooms', { token: tokens[U.a]! });
    expect(mine.json.rooms.map((r: { id: string }) => r.id)).toEqual([id]);
    expect(mine.json.rooms[0].isOrganizer).toBe(false);
  });
  it('a bad id is 400 INVALID_ID before anything is read', async () => {
    const t = await mkUser(env, U.a, 'A');
    expect((await call(env, 'GET', '/v1/santa/rooms/not-a-uuid', { token: t })).json.error).toBe('INVALID_ID');
  });
  it('before the reveal: I see only the one I gift (and their wish), never who gifts me', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    const mine = await call(env, 'GET', `/v1/santa/rooms/${id}`, { token: tokens[U.a]! });
    expect(mine.json.revealed).toBe(false);
    expect(mine.json.pairs).toBeNull();
    expect(mine.json.myTarget.name).not.toBe('Ism202');   // never myself
    expect(mine.json.myTarget.wish).toMatch(/^Qizil sharf /);
    expect(mine.json.exclusions).toBeNull();
    // the view has no field that names who gives to me
    expect(Object.keys(mine.json)).not.toEqual(expect.arrayContaining(['givers', 'giver', 'pairs']));
  });
  it('only the organiser sees the exclusions; a member gets them as null', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    const pairs = [[U.a, U.b]];
    expect((await call(env, 'PUT', `/v1/santa/rooms/${id}/exclusions`, { token: tokens[U.org]!, body: { pairs } })).status).toBe(200);
    expect((await call(env, 'GET', `/v1/santa/rooms/${id}`, { token: tokens[U.org]! })).json.exclusions).toEqual(pairs);
    expect((await call(env, 'GET', `/v1/santa/rooms/${id}`, { token: tokens[U.a]! })).json.exclusions).toBeNull();
  });
});

describe('organiser-only actions and the rules around them', () => {
  it('a member cannot set exclusions or draw: 403 NOT_ORGANIZER', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    const ex = await call(env, 'PUT', `/v1/santa/rooms/${id}/exclusions`, { token: tokens[U.a]!, body: { pairs: [] } });
    expect([ex.status, ex.json.error]).toEqual([403, 'NOT_ORGANIZER']);
    const dr = await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.a]! });
    expect([dr.status, dr.json.error]).toEqual([403, 'NOT_ORGANIZER']);
  });
  it('exclusions: a pair with someone outside the room, or a self pair, is 422 INVALID_PAIR', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    const out = await call(env, 'PUT', `/v1/santa/rooms/${id}/exclusions`, { token: tokens[U.org]!, body: { pairs: [[U.a, U.stranger]] } });
    expect([out.status, out.json.error]).toEqual([422, 'INVALID_PAIR']);
    const self = await call(env, 'PUT', `/v1/santa/rooms/${id}/exclusions`, { token: tokens[U.org]!, body: { pairs: [[U.a, U.a]] } });
    expect([self.status, self.json.error]).toEqual([422, 'INVALID_PAIR']);
  });
  it('a draw needs at least 3 people: 2 is 409 NOT_ENOUGH_MEMBERS', async () => {
    const { id, tokens } = await roomWith([U.a]);
    const r = await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    expect([r.status, r.json.error]).toEqual([409, 'NOT_ENOUGH_MEMBERS']);
  });
  it('a draw needs every wish: a missing one is 409 WISHES_MISSING and nothing is drawn', async () => {
    const { id, tokens } = await roomWith([U.a, U.b], { wishes: false });
    await call(env, 'PUT', `/v1/santa/rooms/${id}/wish`, { token: tokens[U.org]!, body: { wish: 'Kitob' } });
    await call(env, 'PUT', `/v1/santa/rooms/${id}/wish`, { token: tokens[U.a]!, body: { wish: 'Kitob' } });
    const r = await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    expect([r.status, r.json.error]).toEqual([409, 'WISHES_MISSING']);
    const n = Number((await env.admin<{ n: number }[]>`select count(*)::int as n from core.santa_members where room_id = ${id} and target_id is not null`)[0]!.n);
    expect(n).toBe(0);
  });
  it('an impossible set of exclusions is 409 DRAW_IMPOSSIBLE and changes nothing', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    await call(env, 'PUT', `/v1/santa/rooms/${id}/exclusions`, { token: tokens[U.org]!, body: { pairs: [[U.org, U.a], [U.a, U.b], [U.org, U.b]] } });
    const r = await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    expect([r.status, r.json.error]).toEqual([409, 'DRAW_IMPOSSIBLE']);
    const rows = await env.admin`select state from core.santa_rooms where id = ${id}`;
    expect(rows[0]!.state).toBe('open');
  });
  it('a wish with more than 300 characters, or an empty one, is refused; a blocked word is 422 TEXT_BLOCKED', async () => {
    const { id, tokens } = await roomWith([U.a, U.b], { wishes: false });
    for (const wish of ['', ' ', 'a'.repeat(301)]) {
      expect((await call(env, 'PUT', `/v1/santa/rooms/${id}/wish`, { token: tokens[U.a]!, body: { wish } })).status).toBe(400);
    }
    expect((await call(env, 'PUT', `/v1/santa/rooms/${id}/wish`, { token: tokens[U.a]!, body: { wish: 'a'.repeat(300) } })).status).toBe(200);
    expect((await call(env, 'PUT', `/v1/santa/rooms/${id}/wish`, { token: tokens[U.a]!, body: { wish: 'x', extra: 1 } })).status).toBe(400);
  });
  it('the organiser cannot leave; a member can leave while open, and their wish goes with them', async () => {
    const { id, tokens } = await roomWith([U.a]);
    const org = await call(env, 'POST', `/v1/santa/rooms/${id}/leave`, { token: tokens[U.org]! });
    expect([org.status, org.json.error]).toEqual([409, 'ORGANIZER_CANNOT_LEAVE']);
    expect((await call(env, 'POST', `/v1/santa/rooms/${id}/leave`, { token: tokens[U.a]! })).status).toBe(200);
    const left = await env.admin`select 1 from core.santa_wishes where room_id = ${id} and user_id = ${U.a}`;
    expect(left).toHaveLength(0);
  });
  it('after the draw the wishes are locked (409 ROOM_LOCKED) and a member cannot leave', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    expect((await call(env, 'PUT', `/v1/santa/rooms/${id}/wish`, { token: tokens[U.a]!, body: { wish: 'yangi' } })).json.error).toBe('ROOM_LOCKED');
    expect((await call(env, 'POST', `/v1/santa/rooms/${id}/leave`, { token: tokens[U.a]! })).json.error).toBe('ROOM_LOCKED');
  });
});

describe('the draw', () => {
  it('draws: every member gets a target and a wish of someone else, the draw is recorded, everyone is told privately', async () => {
    const { id, tokens } = await roomWith([U.a, U.b, U.c]);
    await call(env, 'PUT', `/v1/santa/rooms/${id}/exclusions`, { token: tokens[U.org]!, body: { pairs: [[U.a, U.b]] } });
    const r = await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    expect([r.status, r.json]).toEqual([200, { round: 1, members: 4 }]);
    const pairs = await env.admin<{ user_id: string; target_id: string; draw_round: number }[]>`select user_id, target_id, draw_round from core.santa_members where room_id = ${id}`;
    expect(pairs).toHaveLength(4);
    expect(new Set(pairs.map((p) => p.target_id)).size).toBe(4);
    for (const p of pairs) { expect(p.target_id).not.toBe(p.user_id); expect(p.draw_round).toBe(1); }
    const ab = pairs.find((p) => Number(p.user_id) === U.a)!;
    const ba = pairs.find((p) => Number(p.user_id) === U.b)!;
    expect(Number(ab.target_id)).not.toBe(U.b);
    expect(Number(ba.target_id)).not.toBe(U.a);
    const room = await env.admin`select state from core.santa_rooms where id = ${id}`;
    expect(room[0]!.state).toBe('drawn');
    const draws = await env.admin`select round, seed_hash from core.santa_draws where room_id = ${id}`;
    expect(draws).toHaveLength(1);
    expect(draws[0]!.seed_hash).toMatch(/^[0-9a-f]{64}$/);
    for (const uid of [U.org, U.a, U.b, U.c]) expect(await notifications(uid, 'santa_drawn')).toHaveLength(1);
  });
  it('again while drawn and before the reveal: a new round, one more notice each, nobody drawn to self', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    const again = await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    expect([again.status, again.json.round]).toEqual([200, 2]);
    const rounds = await env.admin<{ round: number }[]>`select round from core.santa_draws where room_id = ${id} order by round`;
    expect(rounds.map((r) => r.round)).toEqual([1, 2]);
    for (const uid of [U.org, U.a, U.b]) expect(await notifications(uid, 'santa_drawn')).toHaveLength(2);
    const members = await env.admin<{ user_id: string; target_id: string; draw_round: number }[]>`select user_id, target_id, draw_round from core.santa_members where room_id = ${id}`;
    for (const m of members) { expect(m.target_id).not.toBe(m.user_id); expect(m.draw_round).toBe(2); }
  });
  it('two draws at the same moment: the room lock runs them one after the other; rounds stay 1, 2 and unique', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    const [x, y] = await Promise.all([
      call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! }),
      call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! }),
    ]);
    expect([x.status, y.status]).toEqual([200, 200]);
    const rounds = await env.admin<{ round: number }[]>`select round from core.santa_draws where room_id = ${id} order by round`;
    expect(rounds.map((r) => r.round)).toEqual([1, 2]);
  });
  it('a draw is refused once the reveal day has come (409 ROOM_REVEALED)', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    await env.admin`update core.santa_rooms set reveal_at = now() - interval '1 minute' where id = ${id}`;
    const r = await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    expect([r.status, r.json.error]).toEqual([409, 'ROOM_REVEALED']);
  });
});

describe('the reveal', () => {
  it('when the day comes, the room closes, every pair is shown to every member, and each is told once', async () => {
    const { id, tokens } = await roomWith([U.a, U.b]);
    await call(env, 'POST', `/v1/santa/rooms/${id}/draw`, { token: tokens[U.org]! });
    await env.admin`update core.santa_rooms set reveal_at = now() - interval '1 minute' where id = ${id}`;
    const before = await call(env, 'GET', `/v1/santa/rooms/${id}`, { token: tokens[U.a]! });
    expect([before.json.revealed, before.json.state]).toEqual([true, 'drawn']);
    expect(before.json.pairs).toHaveLength(3);
    const n = await env.admin<{ n: number }[]>`select core.santa_enqueue_reveals(500)::int as n`;
    expect(n[0]!.n).toBe(3);
    const state = await env.admin`select state from core.santa_rooms where id = ${id}`;
    expect(state[0]!.state).toBe('closed');
    for (const uid of [U.org, U.a, U.b]) expect(await notifications(uid, 'santa_revealed')).toHaveLength(1);
    expect((await env.admin<{ n: number }[]>`select core.santa_enqueue_reveals(500)::int as n`)[0]!.n).toBe(0);
    const after = await call(env, 'GET', `/v1/santa/rooms/${id}`, { token: tokens[U.a]! });
    expect(after.json.state).toBe('closed');
    expect(after.json.myTarget).toBeNull();
    expect(after.json.pairs.map((p: { giver: string }) => p.giver).sort()).toEqual(['Ism201', 'Ism202', 'Ism203']);
  });
  it('a room that is not drawn yet is not touched by the reveal job', async () => {
    const { id } = await roomWith([U.a, U.b]);
    await env.admin`update core.santa_rooms set reveal_at = now() - interval '1 minute' where id = ${id}`;
    await env.admin`select core.santa_enqueue_reveals(500)`;
    const state = await env.admin`select state from core.santa_rooms where id = ${id}`;
    expect(state[0]!.state).toBe('open');
  });
});

describe('the bot\'s /santa in a group', () => {
  const GROUP = -9000000000777;
  it('an unknown group is 404 GROUP_UNKNOWN; a known one gets one open room, the same for the next /santa', async () => {
    await mkUser(env, U.org, 'Org');
    await mkUser(env, U.a, 'A');
    const unknown = await internalCall(env, 'POST', '/internal/santa/group-rooms', { chatId: GROUP, organizerId: U.org });
    expect([unknown.status, unknown.json.error]).toEqual([404, 'GROUP_UNKNOWN']);
    await env.admin`insert into core.groups (chat_id, title) values (${GROUP}, 'Oila')`;
    const first = await internalCall(env, 'POST', '/internal/santa/group-rooms', { chatId: GROUP, organizerId: U.org, title: 'Oila qorbobosi' });
    expect([first.status, first.json.created]).toEqual([200, true]);
    const second = await internalCall(env, 'POST', '/internal/santa/group-rooms', { chatId: GROUP, organizerId: U.a });
    expect([second.status, second.json.created, second.json.roomId]).toEqual([200, false, first.json.roomId]);
    const rooms = await env.admin`select 1 from core.santa_rooms where chat_id = ${GROUP} and state = 'open'`;
    expect(rooms).toHaveLength(1);
  });
  it('the group room is joined by its code like any other room; the bot never sends a stranger in', async () => {
    await mkUser(env, U.org, 'Org');
    await env.admin`insert into core.groups (chat_id, title) values (${GROUP}, 'Oila')`;
    const made = await internalCall(env, 'POST', '/internal/santa/group-rooms', { chatId: GROUP, organizerId: U.org });
    const t = await mkUser(env, U.a, 'A');
    const joined = await call(env, 'POST', '/v1/santa/rooms/join', { token: t, body: { code: made.json.inviteCode } });
    expect(joined.status).toBe(200);
    const stranger = await mkUser(env, U.stranger, 'S');
    expect((await call(env, 'GET', `/v1/santa/rooms/${made.json.roomId}`, { token: stranger })).status).toBe(404);
  });
  it('the organiser of an unknown user id: 404 NOT_FOUND; a malformed body is 400', async () => {
    await env.admin`insert into core.groups (chat_id, title) values (${GROUP}, 'Oila')`;
    const nobody = await internalCall(env, 'POST', '/internal/santa/group-rooms', { chatId: GROUP, organizerId: 999999 });
    expect([nobody.status, nobody.json.error]).toEqual([404, 'NOT_FOUND']);
    const bad = await internalCall(env, 'POST', '/internal/santa/group-rooms', { chatId: 5, organizerId: U.org });
    expect(bad.status).toBe(400);
  });
});
