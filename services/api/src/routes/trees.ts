import type { Hono } from 'hono';
import { z } from 'zod';
import type postgres from 'postgres';
import type { Sql } from '../db.ts';
import {
  HIDDEN_NAME, LANGS, MAX_CUSTOM_QUESTIONS, MAX_LIST_LIMIT, MAX_ORNAMENTS_IN_TREE_VIEW, PERSONAL_TOPICS, QUESTIONS_PER_TREE,
  QUICK_QUESTIONS, QUICK_TOPIC, optionsFor, questionsFor,
  TREE_TOPICS, VISIBILITIES, ANY_TOPIC, anonLabel, emit, levelFor, nameQuestion,
} from '../domain.ts';
import { LOAD_TEST_MIN_USER_ID } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { trackSafe } from '../funnel.ts';
import { parseBody, parseQuery, treeIdParam, type AppEnv, type Deps } from '../http.ts';

const option = z.number().int().min(0).max(3);
export const QuestionRef = z.strictObject({ questionId: z.number().int().positive(), correct: option });
export const CustomQuestion = z
  .strictObject({
    body: z.string().trim().min(5).max(200),
    options: z.array(z.string().trim().min(1).max(100)).length(4),
    correct: option,
  })
  .refine((q) => new Set(q.options.map((o) => o.toLowerCase())).size === 4);

export const CreateTree = z
  .strictObject({
    title: z.string().trim().min(1).max(32),
    topic: z.enum(PERSONAL_TOPICS),
    visibility: z.enum(VISIBILITIES).optional(),
    questions: z.array(z.union([QuestionRef, CustomQuestion])).min(QUICK_QUESTIONS).max(QUESTIONS_PER_TREE),
  })
  // idea 1: a quick tree has 8 bank questions (two options each), every other tree 10
  .refine((t) => t.questions.length === questionsFor(t.topic) && (t.topic !== QUICK_TOPIC || t.questions.every((q) => 'questionId' in q)))
  .refine((t) => t.questions.filter((q) => 'body' in q).length <= MAX_CUSTOM_QUESTIONS)
  .refine((t) => {
    const ids = t.questions.flatMap((q) => ('questionId' in q ? [q.questionId] : []));
    return new Set(ids).size === ids.length;
  });

/** Decision 56: how many of the 10 questions the person has answered so far in the tree they are creating (the one number the bot's /start needs). */
export const DraftProgressBody = z.strictObject({ answered: z.number().int().min(0).max(QUESTIONS_PER_TREE) });
export const VisibilityBody = z.strictObject({ visibility: z.enum(VISIBILITIES) });
/** idea 20: the portrait needs this many friends' answers before anything is shown (anonymous answers count). */
export const PORTRAIT_MIN_ANSWERS = 5;
export const CurrentTree = z.strictObject({ treeId: z.uuid() });
export const EditTree = z.strictObject({ title: z.string().trim().min(1).max(32) });

export const QuestionsQuery = z.object({
  topic: z.enum(TREE_TOPICS).optional(),
  lang: z.enum(LANGS).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_LIST_LIMIT).default(10),
  // idea 49: a new round of this series: built-in questions the series already used are left out
  exceptSeries: z.string().uuid().optional(),
});

/** hideName: the guess keeps the guesser's id but every reader sees "Anonim" instead of a name; the name is then not needed and not stored. */
export const GuessBody = z
  .strictObject({
    answers: z.array(option).min(QUICK_QUESTIONS).max(QUESTIONS_PER_TREE),   // one per question of the tree: checked against it when scored
    displayName: z.string().trim().min(1).max(32).optional(),
    hideName: z.boolean().optional(),
  })
  .refine((b) => b.hideName === true || b.displayName !== undefined);

interface TreeRow { id: string; title: string; topic: string; level: string; owner_id: number; owner_name: string; visibility: string; find_number: string | null }

/** Public tree view. Never contains correct answers or the owner's id. */
async function treeView(sql: Sql, t: TreeRow, viewerId: number) {
  // owner decision 54: a guesser who hid their photo (user_settings.hide_photo) has no photo for anybody, the tree's owner included
  const ornaments = await sql<{ id: number; display_name: string; name_hidden: boolean; score: number; slot: number; hide_photo: boolean; placed_slot: number | null; placed_branch: number | null; placed_color: string | null }[]>`
    select g.id, g.display_name, g.name_hidden, g.score::int as score, (row_number() over (order by g.score desc, g.created_at, g.id) - 1)::int as slot,
           coalesce(us.hide_photo, false) as hide_photo, o.slot as placed_slot, o.branch as placed_branch, o.color as placed_color
    from core.guesses g left join core.user_settings us on us.user_id = g.guesser_id left join core.tree_ornaments o on o.guess_id = g.id
    where g.tree_id = ${t.id} and g.deleted_at is null and (core.synthetic_visible() or g.guesser_id < 9000000000000)
    order by g.score desc, g.created_at, g.id limit ${MAX_ORNAMENTS_IN_TREE_VIEW}`;
  // real answers only (0090): a load-test person is not an answer a real owner sees
  const [{ n } = { n: 0 }] = await sql<{ n: number }[]>`select case when core.synthetic_visible() then guess_count else real_guess_count end as n from core.trees where id = ${t.id}`;
  const anon = ornaments.some((o) => o.name_hidden) ? await anonLabel(sql, viewerId) : '';
  return {
    id: t.id, title: t.title, topic: t.topic, level: t.level, ownerName: t.owner_name, isOwner: t.owner_id === viewerId,
    // the privacy setting is the owner's business; everybody else only learns whether guesses are open
    visibility: t.owner_id === viewerId ? t.visibility : null, acceptsGuesses: t.visibility !== 'closed',
    // idea 13: the number is the owner's own (null unless switched on); nobody else sees it
    findNumber: t.owner_id === viewerId ? t.find_number : null,
    guessCount: n,
    // `id` (to delete or restore a guess) only for the tree's owner; nobody else learns guess ids
    ornaments: ornaments.map((o) => ({ ...(t.owner_id === viewerId ? { id: o.id } : {}), displayName: o.name_hidden ? anon : o.display_name, hidden: o.name_hidden, score: o.score, slot: o.slot, photo: o.name_hidden || o.hide_photo ? null : `/v1/trees/${t.id}/avatars/${o.id}`, ...(o.placed_slot === null ? {} : { placement: { slot: o.placed_slot, branch: o.placed_branch!, color: o.placed_color! } }) })),
  };
}

const TREE_SELECT = (sql: Sql) => sql`t.id, t.title, t.topic, t.level, t.owner_id, t.visibility, t.find_number, u.first_name as owner_name`;

/** ARCHA.62 B5: pays the inviter's referral point once the newcomer did something real. Idempotent in the ledger (one point per friend, anti-fraud there); never fails the request. */
export async function creditReferral(sql: Sql, ledger: Deps['ledger'], userId: number, onlyInviter?: number): Promise<void> {
  try {
    const [u] = await sql<{ referrer_id: number | null }[]>`select referrer_id from core.users where id = ${userId}`;
    if (!u?.referrer_id || (onlyInviter !== undefined && u.referrer_id !== onlyInviter)) return;
    await ledger.creditReferral({ referrerId: Number(u.referrer_id), newUserId: userId });
  } catch (e) {
    console.warn('referral credit failed', e instanceof Error ? e.name : 'unknown');   // no ids or messages in the log
  }
}

export interface GuessRecord { treeId: string; uid: number; answers: number[]; displayName: string | undefined; hidden: boolean }

/**
 * One guess, inside the caller's transaction: the tree row lock, scoring against the correct answers, the insert (one per person and tree),
 * the level, the activity feed and the outbox event. Shared by the Telegram guess route and the guest claim (idea 31), so both score alike.
 */
/** idea 34: how many people the guesser invited who really played: they answered a guess or made a tree (no banned or load-test people) */
export const RETRY_INVITES = 3;
/** idea 49: the tree a link points at: the current round of its series, or the tree itself */
export async function currentRound(q: postgres.Sql | postgres.TransactionSql, id: string): Promise<string> {
  const [r] = await q<{ id: string }[]>`select coalesce((select current_id from core.tree_series where origin_id = ${id}), ${id}) as id`;
  return r?.id ?? id;
}
export async function retryInvites(q: postgres.Sql | postgres.TransactionSql, uid: number): Promise<number> {
  const [r] = await q<{ n: number }[]>`
    select count(*)::int as n from core.users u
    where u.referrer_id = ${uid} and u.banned_at is null and u.id < ${LOAD_TEST_MIN_USER_ID}
      and (exists (select 1 from core.guesses g where g.guesser_id = u.id and g.deleted_at is null)
           or exists (select 1 from core.trees t where t.owner_id = u.id and t.deleted_at is null))`;
  return r?.n ?? 0;
}
/** the quiz screen: whether the one retry of this tree is used, and the progress to unlock it */
export async function retryState(q: postgres.Sql, uid: number, treeId: string) {
  const [g] = await q<{ retried: boolean }[]>`select retried from core.guesses where tree_id = ${treeId} and guesser_id = ${uid} and deleted_at is null`;
  const invites = await retryInvites(q, uid);
  const used = g?.retried ?? false;
  return { used, invites: Math.min(invites, RETRY_INVITES), need: RETRY_INVITES, available: !used && invites >= RETRY_INVITES };
}

export async function recordGuessTx(tx: postgres.TransactionSql, g: GuessRecord) {
  const { treeId: id, uid, answers, displayName, hidden } = g;
  // Row lock serialises guesses per tree so the level is computed from every committed guess.
  const [t] = await tx<{ owner_id: number; visibility: string; level: string; topic: string }[]>`select owner_id, visibility, level, topic from core.trees where id = ${id} and deleted_at is null for update`;
  if (!t) throw new ApiError(404, 'NOT_FOUND');
  if (t.owner_id === uid) throw new ApiError(403, 'OWN_TREE');
  if (t.visibility === 'closed') throw new ApiError(403, 'TREE_CLOSED');

  const correct = await tx<{ correct_option: number }[]>`
    select correct_option::int as correct_option from core.tree_questions where tree_id = ${id} order by position`;
  if (correct.length !== questionsFor(t.topic)) throw new ApiError(404, 'NOT_FOUND');
  if (answers.length !== correct.length || answers.some((a) => a >= optionsFor(t.topic))) throw new ApiError(400, 'INVALID_BODY');
  const correctAnswers = correct.map((r) => r.correct_option);
  const score = answers.reduce((n, a, i) => n + (a === correctAnswers[i] ? 1 : 0), 0);

  // the partial UNIQUE (tree_id, guesser_id) where deleted_at is null decides duplicates
  const ins = await tx`
    insert into core.guesses (tree_id, guesser_id, display_name, name_hidden, score, answers)
    values (${id}, ${uid}, ${hidden ? HIDDEN_NAME : displayName!}, ${hidden}, ${score}, ${tx.json(answers)})
    on conflict (tree_id, guesser_id) where deleted_at is null do nothing returning id`;
  if (ins.length === 0) {
    // idea 34: the one retry, once RETRY_INVITES invitees really played. It adds no guess row, so no count, level, feed or stats change
    const [prev] = await tx<{ score: number; retried: boolean }[]>`select score::int as score, retried from core.guesses where tree_id = ${id} and guesser_id = ${uid} and deleted_at is null for update`;
    if (!prev || prev.retried) throw new ApiError(409, 'ALREADY_GUESSED');
    // not unlocked yet: the same answer as a repeat guess (the quiz screen shows the progress)
    if ((await retryInvites(tx, uid)) < RETRY_INVITES) throw new ApiError(409, 'ALREADY_GUESSED');
    if (score > prev.score) await tx`update core.guesses set answers = ${tx.json(answers)}, score = ${score}, retried = true where tree_id = ${id} and guesser_id = ${uid} and deleted_at is null`;
    else await tx`update core.guesses set retried = true where tree_id = ${id} and guesser_id = ${uid} and deleted_at is null`;
    const [{ n } = { n: 0 }] = await tx<{ n: number }[]>`select guess_count as n from core.trees where id = ${id}`;
    return { score: Math.max(prev.score, score), correctAnswers, level: levelFor(n), guessCount: n, ownerId: t.owner_id };
  }

  // core.trees.guess_count is kept exact by the guesses triggers (migration 0064); the insert above already counted this answer
  const [{ n } = { n: 0 }] = await tx<{ n: number }[]>`select guess_count as n from core.trees where id = ${id}`;
  const level = levelFor(n);
  await tx`update core.trees set level = ${level} where id = ${id}`;
  // idea 20: the owner's portrait can be shown from the 5th answer on; one push for it (the key makes a repeat a no-op)
  if (n === PORTRAIT_MIN_ANSWERS) await tx`select core.enqueue_notification(${t.owner_id}, 'portrait_ready', ${tx.json({ treeId: id } as never)}, ${'portrait:' + id}, false)`;
  // B4 item 1: the activity feed (guess, level_up) and the tree's guess counter
  await tx`select core.tree_record_guess(${id}, ${uid}, ${score}, ${t.level}, ${level}, ${n})`;
  // ARCHA.64 request: per-question answer stats (migration 0078)
  await tx`select core.question_stats_record(${id}, ${answers}::int[])`;
  await emit(tx, 'guess.submitted.v1', { treeId: id, ownerId: t.owner_id, guesserId: uid, score });
  return { score, correctAnswers, level, guessCount: n, ownerId: t.owner_id };
}

export function registerTrees(app: Hono<AppEnv>, { sql, config, ledger }: Deps): void {
  app.get('/v1/questions', async (c) => {
    const q = parseQuery(c, QuestionsQuery);
    const uid = c.get('userId');
    const [me] = await sql<{ language_code: string; country_code: string | null; first_name: string }[]>`select language_code, country_code, first_name from core.users where id = ${uid}`;
    const lang = q.lang ?? me?.language_code ?? 'uz';
    // ARCHA.64 request: restricted questions are not offered in the person's country (answer stats are shown to admins only)
    const rows = await sql<{ id: number; body: string; options: string[]; emojis: string[] | null }[]>`
      select id, body, options, emojis from core.questions
      where active and author_id is null and lang = ${lang} ${q.topic && !ANY_TOPIC.includes(q.topic) ? sql`and topic = ${q.topic}` : sql`and topic <> ${QUICK_TOPIC}`}
        and not core.is_restricted('question', id::text, ${me?.country_code ?? '*'})
        ${q.exceptSeries ? sql`and not exists (select 1 from core.tree_questions tq join core.trees r on r.id = tq.tree_id where tq.question_id = core.questions.id and (r.id = ${q.exceptSeries} or r.series_id = ${q.exceptSeries}))` : sql``}
      order by random() limit ${q.limit}`;
    return c.json({ questions: rows.map((r) => ({ ...r, body: nameQuestion(r.body, me?.first_name ?? '', lang) })) });
  });

  app.post('/v1/trees', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, CreateTree);
    const refs = b.questions.flatMap((q) => ('questionId' in q ? [q.questionId] : []));
    // ARCHA.64 request: a restricted topic or question is refused in the person's country (CONTENT_RESTRICTED)
    const [{ restricted } = { restricted: false }] = await sql<{ restricted: boolean }[]>`
      select core.is_restricted('topic', ${b.topic}, coalesce((select country_code from core.users where id = ${uid}), '*'))
          or exists (select 1 from core.content_restrictions r join core.users u on u.id = ${uid}
                     where r.target_kind = 'question' and r.target_id = any(${refs.map(String)}::text[])
                       and r.country_code = u.country_code and r.lifted_at is null) as restricted`;
    if (restricted) throw new ApiError(403, 'CONTENT_RESTRICTED');

    const id = await sql.begin(async (tx) => {
      const [tree] = await tx<{ id: string }[]>`
        insert into core.trees (owner_id, title, topic, visibility) values (${uid}, ${b.title}, ${b.topic}, ${b.visibility ?? 'link'})
        on conflict do nothing returning id`;
      // one tree per topic: the partial UNIQUE index trees_one_per_topic decides (idea 43)
      if (!tree) throw new ApiError(409, 'TREE_EXISTS');

      if (refs.length > 0) {
        // only built-in, active questions: another user's custom question must not be referenced
        // a quick tree takes quick questions only, every other tree none of them (two options against four)
        const ok = await tx<{ id: number; n: number }[]>`
          select id, jsonb_array_length(options)::int as n from core.questions where id in ${tx(refs)} and author_id is null and active and (topic = ${QUICK_TOPIC}) = ${b.topic === QUICK_TOPIC}`;
        if (ok.length !== refs.length) throw new ApiError(400, 'UNKNOWN_QUESTION');
        const n = new Map(ok.map((r) => [r.id, r.n]));
        if (b.questions.some((q) => 'questionId' in q && q.correct >= n.get(q.questionId)!)) throw new ApiError(400, 'INVALID_BODY');
      }
      const [me] = await tx<{ language_code: string }[]>`select language_code from core.users where id = ${uid}`;
      const rows: { tree_id: string; position: number; question_id: number; correct_option: number }[] = [];
      for (const [i, q] of b.questions.entries()) {
        let questionId: number;
        if ('questionId' in q) questionId = q.questionId;
        else {
          const [ins] = await tx<{ id: number }[]>`
            insert into core.questions (topic, lang, body, options, author_id)
            values (${b.topic}, ${me?.language_code ?? 'uz'}, ${q.body}, ${tx.json(q.options)}, ${uid}) returning id`;
          questionId = ins!.id;
        }
        rows.push({ tree_id: tree.id, position: i + 1, question_id: questionId, correct_option: q.correct });
      }
      await tx`insert into core.tree_questions ${tx(rows)}`;
      await tx`update core.users set draft_answered = null, draft_answered_at = null where id = ${uid}`;   // decision 56: the draft is a tree now
      // the tree just made is the one the person sees next (a first tree is current anyway: no settings row for it)
      await tx`
        insert into core.user_settings(user_id, language, current_tree_id)
          select u.id, coalesce((select l.code from core.languages l where l.code = u.language_code), 'uz'), ${tree.id}::uuid from core.users u where u.id = ${uid}
             and exists (select 1 from core.trees o where o.owner_id = ${uid} and o.id <> ${tree.id} and o.kind = 'personal' and o.deleted_at is null)
        on conflict (user_id) do update set current_tree_id = excluded.current_tree_id, updated_at = now()`;
      await emit(tx, 'tree.created.v1', { treeId: tree.id, ownerId: uid });
      return tree.id;
    });
    // the funnel event carries the person's marketing source (the code only) when there is one; a failed lookup never fails the request
    const src = await sql<{ source: string }[]>`select source from core.user_sources where user_id = ${uid}`.then((r) => r[0]?.source, () => undefined);
    await trackSafe(sql, config.ANON_PEPPER, uid, 'tree_created', src ? { src } : {});
    await creditReferral(sql, ledger, uid);
    return c.json({ id }, 201);
  });

  // decision 56: the Mini App reports (debounced) how many questions of the draft are answered; the bot's /start says how many are left.
  // A person who already has a tree has no draft: the number is not stored (and nothing is said about it).
  app.put('/v1/me/draft-progress', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, DraftProgressBody);
    await sql`
      update core.users set draft_answered = ${b.answered}, draft_answered_at = now()
      where id = ${uid} and deleted_at is null and not exists (select 1 from core.trees where owner_id = ${uid} and kind = 'personal' and deleted_at is null)`;
    return c.json({ ok: true });
  });

  // Registered before /v1/trees/:id so "me" is not parsed as an id.
  app.get('/v1/trees/me', async (c) => {
    const uid = c.get('userId');
    const [t] = await sql<TreeRow[]>`
      select ${TREE_SELECT(sql)} from core.trees t join core.users u on u.id = t.owner_id
      where t.id = core.current_tree(${uid})`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    return c.json(await treeView(sql, t, uid));
  });

  // idea 43, "Archalarim": every personal tree of the caller, oldest first; `current` is the one /v1/trees/me shows
  app.get('/v1/me/trees', async (c) => {
    const uid = c.get('userId');
    const rows = await sql<{ id: string; title: string; topic: string; level: string; visibility: string; created_at: Date; n: number; current: boolean }[]>`
      select t.id, t.title, t.topic, t.level, t.visibility, t.created_at,
        (select case when core.synthetic_visible() then r.guess_count else r.real_guess_count end from core.trees r where r.id = coalesce((select current_id from core.tree_series where origin_id = t.id), t.id))::int as n,
        (t.id = core.current_tree(${uid}) or coalesce((select current_id from core.tree_series where origin_id = t.id), t.id) = core.current_tree(${uid})) as current
      from core.trees t where t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null and t.series_id is null order by t.created_at, t.id`;
    return c.json({ trees: rows.map((t) => ({ id: t.id, title: t.title, topic: t.topic, level: t.level, visibility: t.visibility, guessCount: t.n, createdAt: t.created_at, current: t.current })) });
  });

  app.put('/v1/me/current-tree', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, CurrentTree);
    const [ok] = await sql<{ id: string }[]>`
      insert into core.user_settings(user_id, language, current_tree_id)
        select u.id, coalesce((select l.code from core.languages l where l.code = u.language_code), 'uz'), t.id
          from core.users u join core.trees t on t.owner_id = u.id and t.id = ${b.treeId} and t.kind = 'personal' and t.deleted_at is null where u.id = ${uid}
      on conflict (user_id) do update set current_tree_id = excluded.current_tree_id, updated_at = now() returning current_tree_id as id`;
    if (!ok) throw new ApiError(404, 'NOT_FOUND');   // someone else's tree and a missing one look the same
    return c.json({ id: ok.id });
  });

  // ARCHA idea 20: the friends' portrait of the owner. The owner only; nothing until PORTRAIT_MIN_ANSWERS friends answered (anonymous ones count too);
  // only aggregates leave: per question, the share of friends who matched the owner and their most common pick. No name, no person's answers.
  app.get('/v1/trees/:id/portrait', async (c) => {
    const id = treeIdParam(c);
    const [t] = await sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.owner_id !== c.get('userId')) throw new ApiError(403, 'NOT_OWNER');
    const guesses = await sql<{ answers: number[] }[]>`select answers from core.guesses where tree_id = ${id}`;
    const n = guesses.length;
    if (n < PORTRAIT_MIN_ANSWERS) return c.json({ ready: false, answers: n, need: PORTRAIT_MIN_ANSWERS });
    const questions = await sql<{ position: number; body: string; options: string[]; correct: number }[]>`
      select tq.position::int as position, q.body, q.options, tq.correct_option::int as correct
        from core.tree_questions tq join core.questions q on q.id = tq.question_id where tq.tree_id = ${id} order by tq.position`;
    // the friends' answers are seen only in aggregate: each question's most common pick, and one overall bucket over all answers.
    // No per-question count or share is returned: with the named friends' totals known, those could be subtracted to a single friend's answers.
    let matches = 0, picks = 0;
    const perQuestion = questions.map((q) => {
      const counts = new Map<number, number>();
      for (const g of guesses) {
        const a = g.answers[q.position - 1];
        if (typeof a !== 'number') continue;
        counts.set(a, (counts.get(a) ?? 0) + 1);
        picks++;
        if (a === q.correct) matches++;
      }
      let top = q.correct, best = -1;
      for (const [opt, k] of [...counts].sort((x, y) => x[0] - y[0])) if (k > best) { best = k; top = opt; }   // ties: the lower option
      return { position: q.position, body: q.body, options: q.options, ownerOption: q.correct, friendsTopOption: top };
    });
    const share = picks ? matches / picks : 0;
    const overall = share >= 0.6 ? 'majority' : share >= 0.4 ? 'half' : 'minority';   // ko'pchilik / yarmi / ozchilik
    return c.json({ ready: true, answers: n, overall, questions: perQuestion });
  });

  app.get('/v1/trees/:id', async (c) => {
    const [t] = await sql<TreeRow[]>`
      select ${TREE_SELECT(sql)} from core.trees t join core.users u on u.id = t.owner_id where t.id = ${treeIdParam(c)} and t.deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    // ARCHA.51c: the first time a person opens someone else's tree is counted for the owner's referral numbers; never blocks the read
    // (not for a person who has not accepted the terms yet: nothing about them is recorded until they do)
    if (c.get('gateOpen')) await sql`select core.record_tree_open(${t.id}, ${c.get('userId')})`.catch(() => undefined);
    // B4 item 1: views of a tree by others are counted in core.tree_stats; never blocks the read
    if (t.owner_id !== c.get('userId')) await sql`select core.tree_record_view(${t.id})`.catch(() => undefined);
    return c.json(await treeView(sql, t, c.get('userId')));
  });

  app.patch('/v1/trees/:id', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, EditTree);
    const [t] = await sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.owner_id !== uid) throw new ApiError(403, 'NOT_OWNER');
    // owner re-checked in the WHERE so a stale read cannot edit someone else's tree
    await sql`update core.trees set title = ${b.title} where id = ${id} and owner_id = ${uid} and deleted_at is null`;
    return c.json({ id, title: b.title });
  });

  // ARCHA.35: only the owner changes who may guess and where the tree is listed; closing is reversible (PUT link again)
  app.put('/v1/trees/:id/visibility', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, VisibilityBody);
    const [t] = await sql<{ owner_id: number }[]>`select owner_id from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.owner_id !== uid) throw new ApiError(403, 'NOT_OWNER');
    await sql`update core.trees set visibility = ${b.visibility} where id = ${id} and owner_id = ${uid} and deleted_at is null`;
    return c.json({ id, visibility: b.visibility });
  });

  app.get('/v1/trees/:id/quiz', async (c) => {
    const uid = c.get('userId');
    const id = await currentRound(sql, treeIdParam(c));   // idea 49: a link to the series answers its current round
    const [t] = await sql<{ title: string; visibility: string; guessed: boolean; owner_name: string }[]>`
      select title, visibility, (select first_name from core.users where id = owner_id) as owner_name, exists(select 1 from core.guesses where tree_id = ${id} and guesser_id = ${uid} and deleted_at is null) as guessed
      from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.visibility === 'closed') throw new ApiError(403, 'TREE_CLOSED');
    // correct_option is deliberately not selected
    const qs = await sql<{ position: number; id: number; body: string; options: string[]; emojis: string[] | null; lang: string }[]>`
      select tq.position::int as position, q.id, q.body, q.options, q.emojis, q.lang
      from core.tree_questions tq join core.questions q on q.id = tq.question_id
      where tq.tree_id = ${id} order by tq.position`;
    return c.json({ treeId: id, title: t.title, alreadyGuessed: t.guessed, ...(t.guessed ? { retry: await retryState(sql, uid, id) } : {}), questions: qs.map(({ lang, ...q }) => ({ ...q, body: nameQuestion(q.body, t.owner_name, lang) })) });
  });

  app.post('/v1/trees/:id/guess', async (c) => {
    const uid = c.get('userId');
    const id = await currentRound(sql, treeIdParam(c));   // idea 49: a guess on the series answers its current round
    const b = await parseBody(c, GuessBody);
    const hidden = b.hideName === true;

    const out = await sql.begin((tx) => recordGuessTx(tx, { treeId: id, uid, answers: b.answers, displayName: b.displayName, hidden }));
    await creditReferral(sql, ledger, uid, out.ownerId);
    const { ownerId: _owner, ...answer } = out;
    return c.json(answer, 201);
  });
}
