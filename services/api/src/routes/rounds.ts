import type { Hono } from 'hono';
import { z } from 'zod';
import { QUESTIONS_PER_TREE, questionsFor } from '@archajon/shared';
import { ApiError } from '../errors.ts';
import { parseBody, treeIdParam, type AppEnv, type Deps } from '../http.ts';
import { CustomQuestion, QuestionRef } from './trees.ts';

/**
 * Idea 49 (a second round). The owner starts a new round once RETRY_ROUND_GUESSES friends answered the current one: the round is
 * a tree of its own (same title, topic, visibility), with its own questions; the links to the series answer the current round.
 * Built-in questions are not reused inside a series. Rankings and the one-guess-per-person rule stay per tree, so each round has its own.
 */
export const ROUND_GUESSES = 3;
const RoundBody = z.strictObject({ questions: z.array(z.union([QuestionRef, CustomQuestion])).min(1).max(QUESTIONS_PER_TREE) });
const SwitchBody = z.strictObject({ round: z.number().int().min(1).max(1000) });

type TreeRow = { id: string; owner_id: number; title: string; topic: string; visibility: string; series_id: string | null; round: number; deleted_at: Date | null };

/** The origin of a series: the tree itself, or the one it is a round of. */
const originOf = (t: TreeRow) => t.series_id ?? t.id;

export function registerRounds(app: Hono<AppEnv>, { sql }: Deps): void {
  // the owner's rounds, newest first, with the answers each has (the current one marked)
  app.get('/v1/trees/:id/rounds', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const [t] = await sql<TreeRow[]>`select id, owner_id, title, topic, visibility, series_id, round, deleted_at from core.trees where id = ${id} and deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    if (t.owner_id !== uid) throw new ApiError(403, 'NOT_OWNER');
    const origin = originOf(t);
    const rows = await sql<{ id: string; round: number; guess_count: number; current: boolean }[]>`
      select r.id, r.round::int as round, r.guess_count::int as guess_count, (r.id = coalesce((select current_id from core.tree_series where origin_id = ${origin}), ${origin})) as current
      from core.trees r where (r.id = ${origin} or r.series_id = ${origin}) and r.deleted_at is null order by r.round desc`;
    return c.json({ origin, rounds: rows.map((r) => ({ treeId: r.id, round: r.round, guessCount: r.guess_count, current: r.current })) });
  });

  // the owner switches the current round (the links to the series answer it)
  app.put('/v1/trees/:id/round', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, SwitchBody);
    const out = await sql.begin(async (tx) => {
      const [t] = await tx<TreeRow[]>`select id, owner_id, title, topic, visibility, series_id, round, deleted_at from core.trees where id = ${id} and deleted_at is null`;
      if (!t) throw new ApiError(404, 'NOT_FOUND');
      if (t.owner_id !== uid) throw new ApiError(403, 'NOT_OWNER');
      const origin = originOf(t);
      const [target] = await tx<{ id: string }[]>`select id from core.trees where (id = ${origin} or series_id = ${origin}) and round = ${b.round} and deleted_at is null`;
      if (!target) throw new ApiError(404, 'NO_ROUND');
      await tx`insert into core.tree_series (origin_id, owner_id, current_id) values (${origin}, ${uid}, ${target.id})
               on conflict (origin_id) do update set current_id = excluded.current_id, updated_at = now()`;
      return { origin, treeId: target.id, round: b.round };
    });
    return c.json(out);
  });

  // a new round: its questions are new (built-in ones not used in the series), it becomes the current round
  app.post('/v1/trees/:id/rounds', async (c) => {
    const uid = c.get('userId');
    const id = treeIdParam(c);
    const b = await parseBody(c, RoundBody);
    const out = await sql.begin(async (tx) => {
      const [t] = await tx<TreeRow[]>`select id, owner_id, title, topic, visibility, series_id, round, deleted_at from core.trees where id = ${id} and deleted_at is null for update`;
      if (!t) throw new ApiError(404, 'NOT_FOUND');
      if (t.owner_id !== uid) throw new ApiError(403, 'NOT_OWNER');
      const origin = originOf(t);
      const [cur] = await tx<{ id: string; guess_count: number }[]>`
        select r.id, r.guess_count::int as guess_count from core.trees r
        where r.id = coalesce((select current_id from core.tree_series where origin_id = ${origin}), ${origin}) and r.deleted_at is null`;
      if (!cur || cur.guess_count < ROUND_GUESSES) throw new ApiError(409, 'ROUND_LOCKED');
      if (b.questions.length !== questionsFor(t.topic)) throw new ApiError(400, 'INVALID_BODY');
      const refs = b.questions.flatMap((q) => ('questionId' in q ? [q.questionId] : []));
      if (refs.length > 0) {
        const ok = await tx<{ id: number }[]>`
          select id from core.questions where id in ${tx(refs)} and author_id is null and active and topic = ${t.topic}`;
        if (ok.length !== refs.length) throw new ApiError(400, 'UNKNOWN_QUESTION');
        const used = await tx<{ n: number }[]>`
          select count(*)::int as n from core.tree_questions tq join core.trees r on r.id = tq.tree_id
          where (r.id = ${origin} or r.series_id = ${origin}) and tq.question_id in ${tx(refs)}`;
        if (used[0]!.n > 0) throw new ApiError(409, 'QUESTIONS_REUSED');
      }
      const correctOk = b.questions.every((q) => !('questionId' in q) || q.correct < 4);
      if (!correctOk) throw new ApiError(400, 'INVALID_BODY');
      const [maxRow] = await tx<{ max: number }[]>`select max(r.round)::int as max from core.trees r where r.id = ${origin} or r.series_id = ${origin}`;
      const [me] = await tx<{ language_code: string }[]>`select language_code from core.users where id = ${uid}`;
      const [created] = await tx<{ id: string }[]>`
        insert into core.trees (owner_id, title, topic, visibility, series_id, round)
        values (${uid}, ${t.title}, ${t.topic}, ${t.visibility}, ${origin}, ${maxRow!.max + 1}) returning id`;
      const rows: { tree_id: string; position: number; question_id: number; correct_option: number }[] = [];
      for (const [i, q] of b.questions.entries()) {
        let questionId: number;
        if ('questionId' in q) questionId = q.questionId;
        else {
          const [ins] = await tx<{ id: number }[]>`
            insert into core.questions (topic, lang, body, options, author_id)
            values (${t.topic}, ${me?.language_code ?? 'uz'}, ${q.body}, ${tx.json(q.options)}, ${uid}) returning id`;
          questionId = ins!.id;
        }
        rows.push({ tree_id: created!.id, position: i + 1, question_id: questionId, correct_option: q.correct });
      }
      await tx`insert into core.tree_questions ${tx(rows)}`;
      await tx`insert into core.tree_series (origin_id, owner_id, current_id) values (${origin}, ${uid}, ${created!.id})
               on conflict (origin_id) do update set current_id = excluded.current_id, updated_at = now()`;
      return { origin, treeId: created!.id, round: maxRow!.max + 1 };
    });
    return c.json(out, 201);
  });
}
