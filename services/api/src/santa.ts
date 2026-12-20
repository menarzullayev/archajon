// Qorbobo (Secret Santa). Rooms live in core.santa_* (migration 0062). A room starts in a group (/santa, bot) or by a link alone; members join with the
// invite code, write a wish, the organiser sets exclusions and draws. Each member learns only whom they gift and that person's wish until the reveal on
// New Year (Asia/Tashkent), when the room closes and every pair is shown to everyone in it.
import { createHash, randomInt } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from './errors.ts';
import { dbCall } from './db-errors.ts';
import type { Deps } from './http.ts';

export const SANTA = {
  minMembers: 3,
  maxMembers: 30,
  maxOpenRoomsPerOrganiser: 5,
  wishMax: 300,
  titleMax: 60,
  budgetMax: 120,
  roomsPerHour: 20,
  codeLength: 10,
  /** no 0/O/1/I/L: a code is read aloud and typed by hand */
  codeAlphabet: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
} as const;

const wish = z.string().trim().min(1).max(SANTA.wishMax);
const title = z.string().trim().min(1).max(SANTA.titleMax);
const budget = z.string().trim().min(1).max(SANTA.budgetMax);
const userId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const SantaCreateBody = z.strictObject({ title: title.optional(), budgetNote: budget.optional() });
export const SantaJoinBody = z.strictObject({ code: z.string().regex(/^[A-Za-z0-9]{10}$/) });
export const SantaWishBody = z.strictObject({ wish });
export const SantaExclusionsBody = z.strictObject({ pairs: z.array(z.tuple([userId, userId])).max(200) });
export const SantaGroupBody = z.strictObject({ chatId: z.number().int().max(-1), organizerId: userId, title: title.optional() });

export interface RoomRow {
  id: string; chat_id: string | null; organizer_id: string; state: 'open' | 'drawn' | 'closed'; title: string; invite_code: string;
  budget_note: string | null; reveal_at: Date;
}

/** A new invite code: 10 characters from an alphabet without look-alikes, from the system's CSPRNG. */
export function newInviteCode(): string {
  let s = '';
  for (let i = 0; i < SANTA.codeLength; i++) s += SANTA.codeAlphabet[randomInt(SANTA.codeAlphabet.length)];
  return s;
}

/**
 * Who gives to whom. Every member gives to exactly one other member and receives from exactly one; nobody gives to self; a pair in
 * `exclusions` (either way round) is never made. Randomised depth-first search with a step budget, so a room that cannot be drawn answers null
 * instead of looping. `pick(n)` returns an integer in [0, n).
 */
export function drawPairs(ids: number[], exclusions: [number, number][], pick: (n: number) => number = (n) => randomInt(n), budget = 200_000): Map<number, number> | null {
  const blocked = new Set<string>();
  for (const [a, b] of exclusions) { blocked.add(`${a}:${b}`); blocked.add(`${b}:${a}`); }
  const shuffle = <T>(xs: T[]): T[] => { const out = xs.slice(); for (let i = out.length - 1; i > 0; i--) { const j = pick(i + 1); [out[i], out[j]] = [out[j]!, out[i]!]; } return out; };
  const givers = shuffle(ids);
  const taken = new Set<number>();
  const result = new Map<number, number>();
  let steps = 0;
  const step = (i: number): boolean => {
    if (i === givers.length) return true;
    if (++steps > budget) throw new Error('budget');
    const g = givers[i]!;
    for (const t of shuffle(ids)) {
      if (t === g || taken.has(t) || blocked.has(`${g}:${t}`)) continue;
      taken.add(t); result.set(g, t);
      if (step(i + 1)) return true;
      taken.delete(t); result.delete(g);
    }
    return false;
  };
  try { return step(0) ? result : null; } catch { return null; }
}

/** The fingerprint of one draw (audit): a hash of the pairs in a fixed order. The pairs themselves are the record. */
export function drawFingerprint(pairs: Map<number, number>): string {
  const flat = [...pairs.entries()].sort((a, b) => a[0] - b[0]).map(([g, t]) => `${g}>${t}`).join(',');
  return createHash('sha256').update(flat).digest('hex');
}

export function revealed(room: Pick<RoomRow, 'state' | 'reveal_at'>, now: Date): boolean {
  return room.state === 'closed' || (room.state === 'drawn' && room.reveal_at <= now);
}

/** the caller's room, or 404: a stranger learns nothing, not even that the room exists */
async function memberRoom(d: Pick<Deps, 'sql'>, uid: number, id: string): Promise<RoomRow> {
  const [r] = await d.sql<RoomRow[]>`
    select r.id, r.chat_id, r.organizer_id, r.state, r.title, r.invite_code, r.budget_note, r.reveal_at
      from core.santa_rooms r join core.santa_members m on m.room_id = r.id
     where r.id = ${id} and m.user_id = ${uid}`;
  if (!r) throw new ApiError(404, 'NOT_FOUND');
  return r;
}

function organiserOnly(room: RoomRow, uid: number): void {
  if (Number(room.organizer_id) !== uid) throw new ApiError(403, 'NOT_ORGANIZER');
}

async function rateLimit(d: Pick<Deps, 'sql'>, uid: number): Promise<void> {
  const [lim] = await d.sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`santa:${uid}`}, 3600, ${SANTA.roomsPerHour}) as ok`;
  if (!lim!.ok) throw new ApiError(429, 'RATE_LIMITED');
}

/** Creates a room by link: the caller is its organiser and first member. The invite code is retried on the (very rare) collision. */
export async function createRoom(d: Pick<Deps, 'sql'>, uid: number, body: z.infer<typeof SantaCreateBody>) {
  await rateLimit(d, uid);
  const [open] = await d.sql<{ n: number }[]>`select count(*)::int as n from core.santa_rooms where organizer_id = ${uid} and state = 'open'`;
  if (open!.n >= SANTA.maxOpenRoomsPerOrganiser) throw new ApiError(409, 'ROOM_LIMIT');
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const room = await d.sql.begin(async (tx) => {
        const [r] = await tx<RoomRow[]>`
          insert into core.santa_rooms(organizer_id, title, budget_note, invite_code)
          values (${uid}, ${body.title ?? 'Qorbobo'}, ${body.budgetNote ?? null}, ${newInviteCode()})
          returning id, chat_id, organizer_id, state, title, invite_code, budget_note, reveal_at`;
        await tx`insert into core.santa_members(room_id, user_id) values (${r!.id}, ${uid})`;
        return r!;
      });
      return roomView(d, uid, room.id);
    } catch (e) {
      if ((e as { code?: string }).code !== '23505' || attempt === 4) throw e;
    }
  }
  throw new ApiError(503, 'TRY_AGAIN');
}

/** The bot's /santa in a group: the group's open room (created once; a second /santa answers the same room). The organiser joins it. */
export async function createGroupRoom(d: Pick<Deps, 'sql'>, body: z.infer<typeof SantaGroupBody>) {
  const [g] = await d.sql<{ chat_id: string }[]>`select chat_id from core.groups where chat_id = ${body.chatId}`;
  if (!g) throw new ApiError(404, 'GROUP_UNKNOWN');
  const [u] = await d.sql<{ id: string }[]>`select id from core.users where id = ${body.organizerId} and deleted_at is null`;
  if (!u) throw new ApiError(404, 'NOT_FOUND');
  const { row, created } = await d.sql.begin(async (tx) => {
    const [made] = await tx<RoomRow[]>`
      insert into core.santa_rooms(chat_id, organizer_id, title, invite_code) values (${body.chatId}, ${body.organizerId}, ${body.title ?? 'Qorbobo'}, ${newInviteCode()})
      on conflict (chat_id) where state = 'open' and chat_id is not null do nothing
      returning id, chat_id, organizer_id, state, title, invite_code, budget_note, reveal_at`;
    if (made) return { row: made, created: true };
    const [open] = await tx<RoomRow[]>`select id, chat_id, organizer_id, state, title, invite_code, budget_note, reveal_at from core.santa_rooms where chat_id = ${body.chatId} and state = 'open'`;
    if (!open) throw new ApiError(503, 'TRY_AGAIN');
    return { row: open, created: false };
  });
  await d.sql`insert into core.santa_members(room_id, user_id) values (${row.id}, ${body.organizerId}) on conflict do nothing`;
  return { roomId: row.id, inviteCode: row.invite_code, title: row.title, created };
}

export async function joinRoom(d: Pick<Deps, 'sql'>, uid: number, code: string) {
  await rateLimit(d, uid);
  const [room] = await d.sql<RoomRow[]>`select id, chat_id, organizer_id, state, title, invite_code, budget_note, reveal_at from core.santa_rooms where invite_code = ${code}`;
  if (!room) throw new ApiError(404, 'NOT_FOUND');
  const [mine] = await d.sql<{ user_id: string }[]>`select user_id from core.santa_members where room_id = ${room.id} and user_id = ${uid}`;
  if (mine) return roomView(d, uid, room.id);
  if (room.state !== 'open') throw new ApiError(409, 'ROOM_CLOSED');
  const joined = await dbCall(() => d.sql.begin(async (tx) => {
    const [cnt] = await tx<{ n: number }[]>`select count(*)::int as n from core.santa_members where room_id = ${room.id}`;
    if (cnt!.n >= SANTA.maxMembers) throw new ApiError(409, 'ROOM_FULL');
    const r = await tx`insert into core.santa_members(room_id, user_id) values (${room.id}, ${uid}) on conflict do nothing returning user_id`;
    return r.length === 1;
  }));
  if (!joined) throw new ApiError(409, 'ALREADY_JOINED');
  return roomView(d, uid, room.id);
}

export async function leaveRoom(d: Pick<Deps, 'sql'>, uid: number, id: string): Promise<void> {
  const room = await memberRoom(d, uid, id);
  if (Number(room.organizer_id) === uid) throw new ApiError(409, 'ORGANIZER_CANNOT_LEAVE');
  if (room.state !== 'open') throw new ApiError(409, 'ROOM_LOCKED');
  await d.sql.begin(async (tx) => {
    await tx`delete from core.santa_exclusions where room_id = ${id} and (a = ${uid} or b = ${uid})`;
    await tx`delete from core.santa_wishes where room_id = ${id} and user_id = ${uid}`;
    await tx`delete from core.santa_members where room_id = ${id} and user_id = ${uid}`;
  });
}

export async function setWish(d: Pick<Deps, 'sql'>, uid: number, id: string, text: string) {
  const room = await memberRoom(d, uid, id);
  if (room.state !== 'open') throw new ApiError(409, 'ROOM_LOCKED');
  const [me] = await d.sql<{ blocked: string | null }[]>`select core.text_blocked(${text}, language_code) as blocked from core.users where id = ${uid}`;
  if (me?.blocked) throw new ApiError(422, 'TEXT_BLOCKED');
  await d.sql`insert into core.santa_wishes(room_id, user_id, wish) values (${id}, ${uid}, ${text})
              on conflict (room_id, user_id) do update set wish = excluded.wish`;
  return { wish: text };
}

/** Replaces the whole list of exclusions (organiser only, before the draw). Both people must be members; a pair blocks the two directions. */
export async function setExclusions(d: Pick<Deps, 'sql'>, uid: number, id: string, pairs: [number, number][]) {
  const room = await memberRoom(d, uid, id);
  organiserOnly(room, uid);
  if (room.state !== 'open') throw new ApiError(409, 'ROOM_LOCKED');
  const members = new Set((await d.sql<{ user_id: string }[]>`select user_id from core.santa_members where room_id = ${id}`).map((r) => Number(r.user_id)));
  const uniq = new Map<string, [number, number]>();
  for (const [a, b] of pairs) {
    if (a === b || !members.has(a) || !members.has(b)) throw new ApiError(422, 'INVALID_PAIR');
    uniq.set(`${Math.min(a, b)}:${Math.max(a, b)}`, [Math.min(a, b), Math.max(a, b)]);
  }
  await d.sql.begin(async (tx) => {
    await tx`delete from core.santa_exclusions where room_id = ${id}`;
    for (const [a, b] of uniq.values()) await tx`insert into core.santa_exclusions(room_id, a, b) values (${id}, ${a}, ${b})`;
  });
  return { pairs: [...uniq.values()] };
}

/**
 * The draw (organiser only; again later is allowed while the room is drawn and before the reveal: a new round, new pairs, the same wishes).
 * The room row is locked, so two draws at once run one after the other. Every member is told (dedupe per round).
 */
export async function draw(d: Pick<Deps, 'sql'>, uid: number, id: string) {
  const room = await memberRoom(d, uid, id);
  organiserOnly(room, uid);
  if (room.state === 'closed' || revealed(room, new Date())) throw new ApiError(409, 'ROOM_REVEALED');
  return d.sql.begin(async (tx) => {
    await tx`select 1 from core.santa_rooms where id = ${id} for update`;
    const members = (await tx<{ user_id: string; has_wish: boolean }[]>`
      select m.user_id, exists(select 1 from core.santa_wishes w where w.room_id = m.room_id and w.user_id = m.user_id) as has_wish
        from core.santa_members m where m.room_id = ${id}`).map((r) => ({ id: Number(r.user_id), hasWish: r.has_wish }));
    if (members.length < SANTA.minMembers) throw new ApiError(409, 'NOT_ENOUGH_MEMBERS');
    if (members.some((m) => !m.hasWish)) throw new ApiError(409, 'WISHES_MISSING');
    const exclusions = (await tx<{ a: string; b: string }[]>`select a, b from core.santa_exclusions where room_id = ${id}`).map((e) => [Number(e.a), Number(e.b)] as [number, number]);
    const pairs = drawPairs(members.map((m) => m.id), exclusions);
    if (!pairs) throw new ApiError(409, 'DRAW_IMPOSSIBLE');
    const [last] = await tx<{ round: number | null }[]>`select max(round)::int as round from core.santa_draws where room_id = ${id}`;
    const round = (last?.round ?? 0) + 1;
    await tx`insert into core.santa_draws(room_id, round, seed_hash) values (${id}, ${round}, ${drawFingerprint(pairs)})`;
    for (const [giver, target] of pairs) {
      await tx`update core.santa_members set target_id = ${target}, draw_round = ${round} where room_id = ${id} and user_id = ${giver}`;
    }
    await tx`update core.santa_rooms set state = 'drawn' where id = ${id}`;
    for (const m of members) {
      await tx`select core.enqueue_notification(${m.id}, 'santa_drawn', jsonb_build_object('roomId', ${id}::text, 'round', ${round}::int), ${`santa:draw:${id}:${round}`}, true)`;
    }
    return { round, members: members.length };
  });
}

/**
 * What the caller sees of a room. Before the reveal: the members, the caller's own wish, and the one person the caller gifts (with that person's
 * wish). Nobody sees who gives to them. The organiser also sees the exclusions. After the reveal: every pair, to every member.
 */
export async function roomView(d: Pick<Deps, 'sql'>, uid: number, id: string) {
  const room = await memberRoom(d, uid, id);
  const now = new Date();
  const isRevealed = revealed(room, now);
  const members = await d.sql<{ user_id: string; name: string; has_wish: boolean }[]>`
    select m.user_id, u.first_name as name, exists(select 1 from core.santa_wishes w where w.room_id = m.room_id and w.user_id = m.user_id) as has_wish
      from core.santa_members m join core.users u on u.id = m.user_id where m.room_id = ${id} order by m.joined_at, m.user_id`;
  const [mine] = await d.sql<{ wish: string | null; target_id: string | null; target_name: string | null; target_wish: string | null }[]>`
    select w.wish, m.target_id, tu.first_name as target_name, tw.wish as target_wish
      from core.santa_members m
      left join core.santa_wishes w on w.room_id = m.room_id and w.user_id = m.user_id
      left join core.users tu on tu.id = m.target_id
      left join core.santa_wishes tw on tw.room_id = m.room_id and tw.user_id = m.target_id
     where m.room_id = ${id} and m.user_id = ${uid}`;
  const [draws] = await d.sql<{ n: number }[]>`select count(*)::int as n from core.santa_draws where room_id = ${id}`;
  const out: Record<string, unknown> = {
    id: room.id, title: room.title, inviteCode: room.invite_code, budgetNote: room.budget_note, state: room.state,
    isOrganizer: Number(room.organizer_id) === uid, revealAt: room.reveal_at, revealed: isRevealed, rounds: draws!.n,
    members: members.map((m) => ({ userId: Number(m.user_id), name: m.name, hasWish: m.has_wish })),
    myWish: mine?.wish ?? null,
    myTarget: !isRevealed && mine?.target_id ? { name: mine.target_name!, wish: mine.target_wish } : null,
    pairs: null as null | { giver: string; target: string; wish: string | null }[],
    exclusions: null as null | [number, number][],
  };
  if (isRevealed && room.state !== 'open') {
    const rows = await d.sql<{ giver: string; target: string; wish: string | null }[]>`
      select gu.first_name as giver, tu.first_name as target, w.wish
        from core.santa_members m join core.users gu on gu.id = m.user_id
        join core.users tu on tu.id = m.target_id left join core.santa_wishes w on w.room_id = m.room_id and w.user_id = m.target_id
       where m.room_id = ${id} and m.target_id is not null order by gu.first_name`;
    out['pairs'] = rows.map((r) => ({ giver: r.giver, target: r.target, wish: r.wish }));
  }
  if (Number(room.organizer_id) === uid) {
    const ex = await d.sql<{ a: string; b: string }[]>`select a, b from core.santa_exclusions where room_id = ${id}`;
    out['exclusions'] = ex.map((e) => [Number(e.a), Number(e.b)] as [number, number]);
  }
  return out;
}

/** Rooms the caller is in (as organiser or member), newest first. */
export async function myRooms(d: Pick<Deps, 'sql'>, uid: number) {
  const rows = await d.sql<{ id: string; title: string; state: string; organizer_id: string; members: number; invite_code: string }[]>`
    select r.id, r.title, r.state, r.organizer_id, r.invite_code,
           (select count(*)::int from core.santa_members x where x.room_id = r.id) as members
      from core.santa_rooms r join core.santa_members m on m.room_id = r.id
     where m.user_id = ${uid} order by r.created_at desc, r.id limit 50`;
  return { rooms: rows.map((r) => ({ id: r.id, title: r.title, state: r.state, isOrganizer: Number(r.organizer_id) === uid, members: r.members, inviteCode: r.invite_code })) };
}
