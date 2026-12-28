import { COMPAT_OPEN_MAX, COMPAT_QUESTION_COUNT, COMPAT_TTL_DAYS, compatScore, type CompatAnswer } from '@archajon/shared';
import { ApiError } from './errors.ts';
import type { Deps } from './http.ts';
import type { Sql } from './db.ts';

/**
 * Moslik testi (migration 0065). An invite is a test whose partner is still empty; the partner joins by opening the link.
 * Each person answers the ten questions about THEMSELVES. Only the two people in the test ever see its answers or its score.
 * Someone who is not in the test gets 404, never 403, so a test id cannot be probed.
 */
const INVITES_PER_HOUR = 10;

type Row = {
  id: string; user_a: number; user_b: number | null; state: string; score: number | null;
  created_at: Date; finished_at: Date | null;
};

async function visible(sql: Sql, uid: number, id: string): Promise<Row> {
  const [t] = await sql<Row[]>`
    select id, user_a, user_b, state, score, created_at, finished_at from core.compat_tests
     where id = ${id} and (user_a = ${uid} or user_b = ${uid})`;
  if (!t) throw new ApiError(404, 'NOT_FOUND');
  return t;
}

/** the lapse rule: an open test (no score yet) older than the TTL is 'expired' from then on */
async function lapseIfOld(sql: Sql, t: Row): Promise<Row> {
  if (t.state === 'done' || t.state === 'expired') return t;
  const [r] = await sql<{ old: boolean }[]>`select created_at < now() - make_interval(days => ${COMPAT_TTL_DAYS}) as old from core.compat_tests where id = ${t.id}`;
  if (!r?.old) return t;
  await sql`update core.compat_tests set state = 'expired' where id = ${t.id} and state in ('invited','answering')`;
  return { ...t, state: 'expired' };
}

export async function create(sql: Sql, uid: number): Promise<{ id: string; expiresAt: Date }> {
  const [lim] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${`cp:${uid}`}, 3600, ${INVITES_PER_HOUR}) as ok`;
  if (!lim!.ok) throw new ApiError(429, 'RATE_LIMITED');
  const [open] = await sql<{ n: number }[]>`
    select count(*)::int as n from core.compat_tests
     where user_a = ${uid} and state = 'invited' and created_at > now() - make_interval(days => ${COMPAT_TTL_DAYS})`;
  if (open!.n >= COMPAT_OPEN_MAX) throw new ApiError(409, 'TOO_MANY_OPEN');
  const [r] = await sql<{ id: string; created_at: Date }[]>`
    insert into core.compat_tests (user_a, state) values (${uid}, 'invited') returning id, created_at`;
  return { id: r!.id, expiresAt: new Date(r!.created_at.getTime() + COMPAT_TTL_DAYS * 86_400_000) };
}

/** the second person opens the link: the test gets its partner and the inviter is told */
export async function join(sql: Sql, uid: number, id: string): Promise<{ state: string }> {
  // the one route where a stranger may act: an open invite is public to whoever holds its link; anything else is a plain 404
  const [raw] = await sql<Row[]>`select id, user_a, user_b, state, score, created_at, finished_at from core.compat_tests where id = ${id}`;
  if (!raw) throw new ApiError(404, 'NOT_FOUND');
  if (raw.user_a === uid) throw new ApiError(409, 'OWN_INVITE');
  if (raw.user_b === uid) return { state: raw.state };                  // a second tap is not an error
  const t = await lapseIfOld(sql, raw);
  if (t.state === 'expired' && t.user_b === null) throw new ApiError(410, 'EXPIRED');
  if (t.state !== 'invited' || t.user_b !== null) throw new ApiError(404, 'NOT_FOUND');
  await sql.begin(async (tx) => {
    const r = await tx`update core.compat_tests set user_b = ${uid}, state = 'answering' where id = ${id} and state = 'invited' and user_b is null`;
    if (r.count === 0) throw new ApiError(404, 'NOT_FOUND');
    await tx`select core.enqueue_notification(${t.user_a}, 'compat_joined', ${tx.json({ id } as never)}, ${`compat-joined:${id}`}, true)`;
  });
  return { state: 'answering' };
}

/** one answer per question; the tenth answer of the second person finishes the test and tells both people the result */
export async function answer(sql: Sql, uid: number, id: string, position: number, value: CompatAnswer): Promise<{ finished: boolean }> {
  const t = await lapseIfOld(sql, await visible(sql, uid, id));
  if (t.state === 'expired') throw new ApiError(410, 'EXPIRED');
  if (t.state !== 'answering') throw new ApiError(409, 'NOT_ANSWERING');
  return sql.begin(async (tx) => {
    const ins = await tx`insert into core.compat_answers (test_id, user_id, position, answer) values (${id}, ${uid}, ${position}, ${value}) on conflict do nothing`;
    if (ins.count === 0) throw new ApiError(409, 'ALREADY_ANSWERED');
    const sheets = await tx<{ user_id: number; position: number; answer: number }[]>`select user_id, position, answer from core.compat_answers where test_id = ${id}`;
    const mine = sheets.filter((s) => s.user_id === t.user_a), theirs = sheets.filter((s) => s.user_id === t.user_b);
    if (mine.length < COMPAT_QUESTION_COUNT || theirs.length < COMPAT_QUESTION_COUNT) return { finished: false };
    const a = [...mine].sort((x, y) => x.position - y.position).map((s) => s.answer);
    const b = [...theirs].sort((x, y) => x.position - y.position).map((s) => s.answer);
    const { score } = compatScore(a, b);
    const done = await tx`update core.compat_tests set state = 'done', score = ${score}, finished_at = now() where id = ${id} and state = 'answering'`;
    if (done.count === 0) return { finished: false };
    for (const who of [t.user_a, t.user_b!]) {
      await tx`select core.enqueue_notification(${who}, 'compat_done', ${tx.json({ id, score } as never)}, ${`compat-done:${id}:${who}`}, true)`;
    }
    return { finished: true };
  });
}

/** the test as one of its two people sees it: the questions are not here (the apps hold the text), only the state, my own answers and the result */
export async function detail(sql: Sql, uid: number, id: string) {
  const t = await lapseIfOld(sql, await visible(sql, uid, id));
  const mine = await sql<{ position: number; answer: number }[]>`select position, answer from core.compat_answers where test_id = ${id} and user_id = ${uid} order by position`;
  const theirs = await sql<{ position: number }[]>`select position from core.compat_answers where test_id = ${id} and user_id <> ${uid} order by position`;
  const other = t.user_a === uid ? t.user_b : t.user_a;
  const [who] = other === null ? [] : await sql<{ first_name: string }[]>`select first_name from core.users where id = ${other}`;
  const base = {
    id: t.id, state: t.state, isInviter: t.user_a === uid, expiresAt: new Date(t.created_at.getTime() + COMPAT_TTL_DAYS * 86_400_000),
    partnerName: who?.first_name ?? null, myAnswers: mine.map((m) => ({ position: m.position, answer: m.answer })), partnerAnsweredCount: theirs.length,
  };
  if (t.state !== 'done') return { ...base, score: null, labels: null, categories: null };
  // both sheets are needed for the labels; the caller is one of the two, so this reveals nothing the caller does not already hold
  const sheets = await sql<{ user_id: number; position: number; answer: number }[]>`select user_id, position, answer from core.compat_answers where test_id = ${id}`;
  const a = sheets.filter((s) => s.user_id === t.user_a).sort((x, y) => x.position - y.position).map((s) => s.answer);
  const b = sheets.filter((s) => s.user_id === t.user_b).sort((x, y) => x.position - y.position).map((s) => s.answer);
  const { labels, categories } = compatScore(a, b);
  return { ...base, score: t.score, labels, categories };
}

export async function list(sql: Sql, uid: number) {
  const rows = await sql<{ id: string; state: string; score: number | null; created_at: Date; finished_at: Date | null; is_inviter: boolean }[]>`
    select id, state, score, created_at, finished_at, (user_a = ${uid}) as is_inviter from core.compat_tests
     where user_a = ${uid} or user_b = ${uid}
     order by created_at desc, id limit 20`;
  return { tests: rows.map((r) => ({ id: r.id, state: r.state, score: r.score, isInviter: r.is_inviter, createdAt: r.created_at, finishedAt: r.finished_at })) };
}
